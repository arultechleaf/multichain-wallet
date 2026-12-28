'use client';
import { Input, cx } from './ui';

/** 0 weak … 4 strong, from length and character variety, minus common patterns. */
export function passwordScore(pw: string) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (kinds >= 2) s++;
  if (kinds >= 3) s++;
  if (/^(.)\1+$/.test(pw) || /(password|qwerty|123456|abc123|letmein|wallet)/i.test(pw)) s = Math.min(s, 1);
  return Math.min(s, 4);
}

const LABELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
const COLORS = ['bg-red-500', 'bg-red-500', 'bg-amber-500', 'bg-emerald-500', 'bg-emerald-600'];

/** New password + confirm: at least 12 characters, strength "Fair" or better, and matching. */
export function passwordError(pw: string, pw2: string) {
  if (pw.length < 12) return 'At least 12 characters';
  if (passwordScore(pw) < 2) return 'Password is too weak: make it longer or mix letters, numbers and symbols';
  if (pw !== pw2) return 'Passwords do not match';
  return null;
}

export function PasswordFields({ pw, pw2, setPw, setPw2 }: { pw: string; pw2: string; setPw: (v: string) => void; setPw2: (v: string) => void }) {
  const score = passwordScore(pw);
  return (
    <div className="space-y-3">
      <Input label="Password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)}
        hint="Encrypts your phrase in this browser. It cannot be recovered; your phrase can." />
      {pw && (
        <div>
          <div className="flex gap-1">
            {[1, 2, 3, 4].map((i) => <div key={i} className={cx('h-1.5 flex-1 rounded-full', i <= Math.max(score, 1) ? COLORS[score] : 'bg-gray-200')} />)}
          </div>
          <p className="mt-1 text-xs text-muted">Strength: <span className="font-medium">{LABELS[score]}</span></p>
        </div>
      )}
      <Input label="Confirm password" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
    </div>
  );
}
