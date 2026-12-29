'use client';
import { AlertTriangle, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { TxRisk } from '../security/txRisk';

const styles = {
  green: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  yellow: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  red: 'border-red-500/50 bg-red-500/10 text-red-200',
} as const;
const icons = { green: ShieldCheck, yellow: AlertTriangle, red: ShieldAlert } as const;
const labels = { green: 'Green - no scam patterns found', yellow: 'Yellow - caution', red: 'Red - high risk' } as const;

export function TxRiskPanel({ risk, acknowledged, onAcknowledged }: {
  risk: TxRisk;
  acknowledged?: boolean;
  onAcknowledged?: (value: boolean) => void;
}) {
  const Icon = icons[risk.level];
  return (
    <div className={`space-y-2 rounded-xl border p-3 text-sm ${styles[risk.level]}`} role={risk.level === 'red' ? 'alert' : undefined}>
      <p className="flex items-center gap-2 font-semibold"><Icon className="h-4 w-4" /> Scam check: {labels[risk.level]}</p>
      <p>{risk.summary}</p>
      <ul className="space-y-1.5">
        {risk.findings.map((f, i) => (
          <li key={i} className="break-words">
            <span className="font-semibold">{f.title}.</span> <span className="opacity-90">{f.detail}</span>
          </li>
        ))}
      </ul>
      {risk.level === 'red' && onAcknowledged && (
        <label className="flex items-start gap-2 pt-1 font-medium">
          <input type="checkbox" checked={!!acknowledged} onChange={(e) => onAcknowledged(e.target.checked)} className="mt-1" />
          <span>I understand this is high risk and I still want to continue. I will re-enter my wallet password to confirm.</span>
        </label>
      )}
    </div>
  );
}
