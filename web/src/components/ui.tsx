'use client';
import { Check, Copy, Eye, EyeOff, Loader2, Lock, X } from 'lucide-react';
import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, useEffect, useState } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-2xl border border-line bg-white p-5', className)}>{children}</div>;
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({
  variant = 'primary', loading, className, children, ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-primary text-white hover:bg-primary-dark',
    secondary: 'bg-tint text-primary hover:bg-[#e2dbff]',
    ghost: 'text-muted hover:bg-surface',
    danger: 'border border-[#f5c2c2] text-danger hover:bg-red-50',
  };
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50', styles[variant], className)}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Input({ label, hint, className, type, ...p }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: ReactNode }) {
  const pw = type === 'password';
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      {label && <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>}
      <span className="relative block">
        {pw && <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" />}
        <input
          {...p}
          type={pw && show ? 'text' : type}
          className={cx('w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-tint', pw && 'pr-11 pl-10', className)}
        />
        {pw && (
          <button type="button" onClick={(e) => { e.preventDefault(); setShow((v) => !v); }}
            aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-muted hover:bg-surface hover:text-primary">
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </span>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-primary', className)} />;
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{children}</p>;
}

/** `secret`: wipe the clipboard after 60 s if it still holds this text (phrases, private keys). */
export function CopyButton({ text, className, secret }: { text: string; className?: string; secret?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setDone(true); setTimeout(() => setDone(false), 1500);
    if (secret) setTimeout(async () => {
      try { if ((await navigator.clipboard.readText()) === text) await navigator.clipboard.writeText(''); }
      catch { await navigator.clipboard.writeText('').catch(() => {}); }
    }, 60_000);
  };
  return (
    <button
      type="button"
      title={secret ? 'Copy (clipboard clears in 60 s)' : 'Copy'}
      onClick={copy}
      className={cx('inline-flex items-center gap-1 rounded-lg p-1.5 text-muted hover:bg-surface hover:text-primary', className)}
    >
      {done ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onMouseDown={onClose}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={cx('flex max-h-[88vh] w-full flex-col rounded-t-3xl bg-white sm:rounded-3xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h3 className="text-base font-bold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-surface"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: T[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-xl bg-surface p-1">
      {options.map((o) => (
        <button key={o} onClick={() => onChange(o)}
          className={cx('rounded-lg px-3 py-1 text-xs font-semibold', o === value ? 'bg-white text-primary shadow-sm' : 'text-muted')}>
          {o}
        </button>
      ))}
    </div>
  );
}

export const pct = (v: number | null | undefined) => (v == null ? '--' : `${v >= 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(2)}%`);
export const tone = (v: number | null | undefined) => (v == null ? 'text-muted' : v >= 0 ? 'text-success' : 'text-danger');
