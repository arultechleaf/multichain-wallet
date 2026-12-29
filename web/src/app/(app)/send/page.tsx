'use client';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ClipboardPaste, ExternalLink, HelpCircle, Info, Wallet } from 'lucide-react';
import { assessTxRisk } from '../../../security/txRisk';
import { TxRiskPanel } from '../../../components/TxRiskPanel';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import type { FeeChoice, FeeOption, FeeSpeed } from '../../../chains/types';
import { ChainIcon } from '../../../components/TokenIcon';
import { Button, Card, ErrorText, cx } from '../../../components/ui';
import { getChain, txLink } from '../../../constants/chains';
import { useBalance } from '../../../hooks/useBalance';
import { useFiat } from '../../../hooks/useFx';
import { usePrice } from '../../../hooks/usePrice';
import { usePreview } from '../../../hooks/usePreview';
import { useSend } from '../../../hooks/useSend';
import { chainService } from '../../../services/chain.service';
import { useAppStore, useChainAddress } from '../../../store';
import { contactsFor, findContact, useContacts } from '../../../store/contacts';
import { useHistory } from '../../../hooks/useHistory';
import { checkAddress, riskText } from '../../../utils/addressCheck';
import { formatAmount, shortAddress } from '../../../utils/format';
import { parsePaymentUri } from '../../../utils/paymentUri';
import { isValidAmount } from '../../../utils/validation';

const LABEL: Record<FeeSpeed, string> = { slow: 'Slow', avg: 'Avg', fast: 'Fast' };
const trim8 = (n: number | string) => Number(n).toFixed(8).replace(/\.?0+$/, '');
/** Rounds down so MAX never exceeds the balance. */
const floor = (n: number, d: number) => {
  if (n <= 0) return '0';
  const f = 10 ** Math.min(d, 8);
  return (Math.floor(n * f) / f).toFixed(Math.min(d, 8)).replace(/\.?0+$/, '');
};

export default function SendPage() {
  return <Suspense><Send /></Suspense>;
}

function Send() {
  const params = useSearchParams();
  const { chainId, send, busy, status, sentHash, reset } = useSend();
  const chain = getChain(chainId);
  const isBtc = chain.family === 'bitcoin';
  const from = useChainAddress();
  const { balance } = useBalance();
  const { price } = usePrice(chain.coingeckoId);
  const { value: fiat, money } = useFiat();

  const [to, setTo] = useState(params.get('to') ?? '');
  const [amount, setAmount] = useState(params.get('amount') ?? '');
  const [options, setOptions] = useState<FeeOption[] | null>(null);
  const [speed, setSpeed] = useState<FeeSpeed | 'custom'>('avg');
  const [custom, setCustom] = useState('');
  const [rbf, setRbf] = useState(false);
  const [fee, setFee] = useState<string | null>(null);
  const [feeErr, setFeeErr] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [showRbfHelp, setShowRbfHelp] = useState(false);
  const [ackRisk, setAckRisk] = useState(false);
  const [riskAck, setRiskAck] = useState(false);
  const [typed, setTyped] = useState('');
  const addresses = useAppStore((s) => s.addresses);
  const history = useHistory();
  const contacts = useContacts();
  const [label, setLabel] = useState('');
  const [labelErr, setLabelErr] = useState<string | null>(null);

  useEffect(() => {
    setOptions(null);
    chainService.feeOptions(chainId).then(setOptions).catch(() => setOptions(null));
    setReview(false);
  }, [chainId]);

  const choice: FeeChoice | undefined =
    speed === 'custom' ? (Number(custom) > 0 ? { custom: Number(custom), rbf: isBtc && rbf } : undefined) : options ? { speed, rbf: isBtc && rbf } : undefined;

  const addr = to.trim();
  const validTo = !!addr && chainService.isValidAddress(chainId, addr);
  const validAmount = isValidAmount(amount, chain.decimals) && Number(amount) > 0;
  const over = validAmount && balance !== null && Number(amount) + Number(fee ?? 0) > Number(balance);
  const saved = contactsFor(contacts.items, chain);
  const contact = findContact(contacts.items, chain, addr);
  const { preview, error: previewErr } = usePreview(review && !sentHash, chainId, from, addr, amount, choice);
  // Address poisoning / first-time / self checks.
  const risk = validTo ? checkAddress(addr, Object.values(addresses), [...saved.map((c) => c.address), ...history.items.map((t) => t.counterparty)], chain.family === 'evm') : null;
  const riskMsg = risk ? riskText(risk) : null;
  useEffect(() => setAckRisk(false), [addr]);
  // Large send: more than half the balance must be confirmed by typing the amount.
  const large = validAmount && balance !== null && Number(balance) > 0 && Number(amount) > Number(balance) / 2;
  const txRisk = assessTxRisk({
    method: 'eth_sendTransaction', from, to: addr,
    chainId: chain.chainId, expectedChainId: chain.chainId, isTestnet: !!chain.testnet,
    knownAddresses: [...saved.map((c) => c.address), ...history.items.map((h) => h.counterparty ?? '')],
    ownAddresses: Object.values(addresses),
    largeShareOfBalance: large,
    simulation: preview?.problem && /revert/i.test(preview.problem) ? 'revert' : preview?.simulated ? 'ok' : 'unknown',
    simulationDetail: preview?.problem,
  });
  const typedOk = !large || typed.trim() === amount.trim();
  useEffect(() => setTyped(''), [amount, review]);

  useEffect(() => {
    setFee(null);
    setFeeErr(null);
    if (!from || !validTo || !validAmount || (speed === 'custom' && !choice)) return;
    let live = true;
    const t = setTimeout(() => {
      chainService.estimateFee(chainId, from, addr, amount, choice)
        .then((f) => live && setFee(String(f)))
        .catch((e) => live && setFeeErr(e?.shortMessage ?? e?.message ?? 'Fee estimate failed'));
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [addr, amount, chainId, from, speed, custom, rbf, validTo, validAmount, options]); // eslint-disable-line react-hooks/exhaustive-deps

  const onTo = (v: string) => {
    const p = parsePaymentUri(v);
    if (p) { setTo(p.address); if (p.amount) setAmount(p.amount); } else setTo(v);
  };
  const saveContact = async () => {
    setLabelErr(null);
    try { await contacts.save(chainId, addr, label); setLabel(''); } catch (e: any) { setLabelErr(e.message); }
  };
  const paste = async () => { try { onTo((await navigator.clipboard.readText()).trim()); } catch { /* permission denied */ } };

  const max = async () => {
    if (!from || balance === null) return;
    const bal = Number(balance);
    try {
      const probe = floor(bal / 10, chain.decimals) || '0.00001';
      const f = Number(await chainService.estimateFee(chainId, from, validTo ? addr : from, probe, choice));
      setAmount(floor(bal - f * (isBtc ? 1.5 : 1.05), chain.decimals));
    } catch {
      setAmount(floor(bal, chain.decimals));
    }
  };

  /* ---------- Sent ---------- */
  if (sentHash) {
    return (
      <Card className="mx-auto max-w-md space-y-4 py-8 text-center">
        <CheckCircle2 className="mx-auto h-16 w-16 text-success" />
        <p className="text-xs font-bold tracking-wider text-success uppercase">Sent successfully</p>
        <p className="num text-3xl font-bold">{amount} {chain.symbol}</p>
        {fiat(amount, price) && <p className="text-sm text-muted">≈ {fiat(amount, price)}</p>}
        <p className="text-sm text-muted">to {shortAddress(addr)}</p>
        <p className="break-all rounded-xl bg-surface p-2 font-mono text-xs text-muted">{sentHash}</p>
        {chain.txUrl && <a href={txLink(chain, sentHash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-primary">View on explorer <ExternalLink className="h-4 w-4" /></a>}
        <div className="flex gap-2 pt-2">
          <Button variant="secondary" className="flex-1" onClick={() => { reset(); setAmount(''); setTo(''); setReview(false); }}>Send another</Button>
          <Link href="/dashboard" className="flex flex-1 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-white">Done</Link>
        </div>
      </Card>
    );
  }

  /* ---------- Review ---------- */
  if (review) {
    const total = Number(amount) + Number(fee ?? 0);
    return (
      <div className="mx-auto max-w-md space-y-4">
        <button onClick={() => setReview(false)} disabled={busy} className="inline-flex items-center gap-1 text-sm text-muted hover:text-primary"><ArrowLeft className="h-4 w-4" /> Edit</button>
        <Card className="space-y-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <ChainIcon chain={chain} size={60} />
            <p className="num text-3xl font-bold">{amount} {chain.symbol}</p>
            {fiat(amount, price) && <p className="text-sm text-muted">≈ {fiat(amount, price)}</p>}
          </div>
          <div className="space-y-3 rounded-2xl bg-surface p-4 text-sm">
            <Line k="To" v={<>{contact && <span className="block font-semibold">{contact.label}</span>}<span className="font-mono text-xs break-all">{addr}</span></>} />
            <Line k="Network" v={chain.name} />
            {options && <Line k="Fee speed" v={speed === 'custom' ? `Custom · ${custom} ${options[0]?.unit}` : `${LABEL[speed]} · ${options.find((o) => o.speed === speed)?.eta ?? ''}`} />}
            <Line k="Network fee" v={fee ? `${trim8(fee)} ${chain.symbol}${fiat(fee, price) ? ` (≈ ${fiat(fee, price)})` : ''}` : '…'} />
            {isBtc && <Line k="Replace-By-Fee" v={rbf ? 'On' : 'Off'} />}
            <div className="border-t border-line pt-3"><Line k="Total" v={<span className="font-bold">{trim8(total)} {chain.symbol}</span>} /></div>
          </div>
          {preview ? (
            <div className="space-y-3 rounded-2xl border border-line p-4 text-sm">
              <Line k="Balance now" v={`${trim8(preview.before)} ${chain.symbol}`} />
              <Line k="Balance after" v={`${trim8(preview.after)} ${chain.symbol}`} />
              <Line k="Most that can leave" v={<span className="font-bold">{trim8(preview.maxSpend)} {chain.symbol}</span>} />
              <p className="text-xs text-muted">{preview.simulated ? 'Simulated on the network before signing.' : `Checked against your balance. ${chain.name} payments can't be simulated right now.`}</p>
            </div>
          ) : !previewErr && <p className="text-center text-sm text-muted">Checking the payment…</p>}
          {preview?.warnings.map((w) => (
            <p key={w} className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-warning"><AlertTriangle className="h-4 w-4 shrink-0" /> {w}</p>
          ))}
          <ErrorText>{preview?.problem ?? previewErr}</ErrorText>
          {large && (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-warning">
              <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-4 w-4" /> Large transfer: more than half of your {chain.symbol} balance.</p>
              <TxRiskPanel risk={txRisk} acknowledged={riskAck} onAcknowledged={setRiskAck} />
          <p>Type the amount <span className="font-mono font-bold">{amount}</span> to confirm.</p>
              <input value={typed} onChange={(e) => setTyped(e.target.value.replace(',', '.'))} inputMode="decimal" placeholder={amount}
                className="w-full rounded-lg border border-amber-200 bg-white px-3 py-2 font-mono text-sm text-ink outline-none focus:border-primary" />
            </div>
          )}
          <ErrorText>{status && !busy && status !== 'Cancelled' ? status : null}</ErrorText>
          <Button className="w-full py-3.5 text-base" loading={busy} disabled={!fee || !typedOk || !preview || !!preview.problem} onClick={() => send(addr, amount, choice)}>
            {busy ? status ?? 'Sending…' : 'Confirm & send'}
          </Button>
        </Card>
      </div>
    );
  }

  /* ---------- Form ---------- */
  return (
    <div className="mx-auto max-w-md space-y-5">
      <h1 className="text-2xl font-bold">Send {chain.symbol}</h1>

      <div className="flex justify-center py-2">
        <div className="relative">
          <div className="absolute inset-0 scale-150 rounded-full bg-primary/15 blur-2xl" />
          <ChainIcon chain={chain} size={84} className="relative shadow-lg" />
        </div>
      </div>

      {/* Recipient */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Recipient</h2>
          <button onClick={paste} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-tint px-3.5 py-1.5 text-sm font-semibold text-primary hover:border-primary">
            <ClipboardPaste className="h-4 w-4" /> Paste
          </button>
        </div>
        <input value={to} onChange={(e) => onTo(e.target.value)} spellCheck={false} placeholder={`${chain.name} address`}
          className={cx('w-full rounded-2xl border bg-white px-4 py-3.5 font-mono text-sm outline-none focus:ring-2 focus:ring-tint', addr && !validTo ? 'border-danger' : 'border-line focus:border-primary')} />
        {!addr && saved.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {saved.map((c) => (
              <button key={c.address} onClick={() => setTo(c.address)} title={c.address} className="rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-primary">
                {c.label} <span className="font-mono font-normal text-muted">{shortAddress(c.address)}</span>
              </button>
            ))}
          </div>
        )}
        {contact && <p className="flex items-center gap-1 text-xs font-semibold text-success"><Check className="h-3.5 w-3.5" /> {contact.label} (address book)</p>}
        {validTo && !contact && risk?.level !== 'danger' && (
          <div className="flex gap-2">
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder={`Save to address book as…`}
              className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2 text-sm outline-none focus:border-primary" />
            <Button variant="secondary" disabled={!label.trim()} onClick={saveContact}>Save</Button>
          </div>
        )}
        {labelErr && <p className="text-xs text-danger">{labelErr}</p>}
        {addr && !validTo && <p className="text-xs text-danger">Not a valid {chain.name} address</p>}
        {risk && riskMsg && (
          <div className={cx('flex gap-2 rounded-xl p-3 text-xs', risk.level === 'danger' ? 'border border-red-200 bg-red-50 text-danger' : risk.level === 'warn' ? 'bg-amber-50 text-warning' : 'bg-tint text-ink')}>
            {risk.level === 'danger' || risk.level === 'warn' ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <Info className="h-4 w-4 shrink-0 text-primary" />}
            <div className="space-y-2">
              <p>{riskMsg}</p>
              {risk.level === 'danger' && (
                <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={ackRisk} onChange={(e) => setAckRisk(e.target.checked)} /> I checked the full address with the recipient</label>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Amount */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Transfer Amount</h2>
          <span className="num text-sm text-muted">{fiat(amount || 0, price) || money(0)}</span>
        </div>
        <div className="space-y-3 rounded-2xl border border-line bg-white p-3">
          <div className="flex items-center gap-3">
            <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))}
              className="num min-w-0 flex-1 bg-transparent px-1 text-3xl font-bold outline-none" />
            <span className="h-8 w-px bg-line" />
            <button onClick={max} className="rounded-xl bg-primary px-4 py-2 text-sm font-extrabold text-white hover:bg-primary-dark">MAX</button>
          </div>
          <div className="flex items-center gap-3 rounded-xl bg-surface px-3 py-3 text-sm">
            <Wallet className="h-4 w-4 text-primary" />
            <span className="flex-1 font-semibold">Available</span>
            <span className="num font-semibold">{balance != null ? `${formatAmount(balance, 8)} ${chain.symbol}` : '…'}</span>
          </div>
        </div>
        {over && <p className="text-xs text-danger">Amount plus fee is more than your balance</p>}
      </section>

      {/* Fee */}
      <section className="space-y-2">
        <h2 className="font-bold">Fee</h2>
        {options ? (
          <>
            <div className="grid grid-cols-4 gap-2">
              {options.map((o) => (
                <FeeCard key={o.speed} on={speed === o.speed} title={LABEL[o.speed]} rate={`${o.rate < 1 ? o.rate.toFixed(2) : Math.round(o.rate)} ${o.unit}`} eta={o.eta} onClick={() => setSpeed(o.speed)} />
              ))}
              <FeeCard on={speed === 'custom'} title="Custom" onClick={() => setSpeed('custom')} />
            </div>
            {speed === 'custom' && (
              <input inputMode="decimal" autoFocus value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^0-9.]/g, ''))} placeholder={`Fee rate (${options[0]?.unit})`}
                className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-primary" />
            )}
            <p className="text-xs text-muted">{isBtc ? 'Data from Mempool.space' : 'Gas price from the network'}</p>
          </>
        ) : (
          <p className="rounded-xl bg-surface px-3 py-2.5 text-sm text-muted">Fixed network fee on {chain.name}.</p>
        )}
        {fee ? (
          <p className="text-sm">Network fee ~<span className="num font-semibold">{trim8(fee)} {chain.symbol}</span>{fiat(fee, price) && <span className="text-muted"> (≈ {fiat(fee, price)})</span>}</p>
        ) : feeErr ? <p className="text-xs text-danger">{feeErr}</p> : null}
      </section>

      {/* RBF (Bitcoin) */}
      {isBtc && (
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <h2 className="font-bold">RBF</h2>
            <button onClick={() => setShowRbfHelp((v) => !v)} title="What is RBF?" className="text-primary"><HelpCircle className="h-5 w-5" /></button>
            <div className="flex-1" />
            <button onClick={() => setRbf((v) => !v)} aria-pressed={rbf}
              className={cx('flex h-7 w-7 items-center justify-center rounded-md border-2 border-primary transition', rbf && 'bg-primary')}>
              {rbf && <Check className="h-4 w-4 text-white" />}
            </button>
          </div>
          {showRbfHelp && (
            <p className="rounded-xl bg-tint p-3 text-xs text-ink">
              Replace-By-Fee marks this transaction as replaceable. If it gets stuck because the fee was too low, it can be re-sent with a higher fee. Some recipients wait for 1 confirmation before trusting an RBF payment.
            </p>
          )}
        </section>
      )}

      {chain.testnet && <p className="text-xs text-warning">Testnet coins have no real value.</p>}

      <Button className="w-full py-3.5 text-base" disabled={!validTo || !validAmount || !fee || over || (risk?.level === 'danger' && !ackRisk)} onClick={() => setReview(true)}>Next</Button>
    </div>
  );
}

function FeeCard({ on, title, rate, eta, onClick }: { on: boolean; title: string; rate?: string; eta?: string; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className={cx('flex min-h-[88px] flex-col overflow-hidden rounded-2xl border text-center transition', on ? 'border-primary bg-primary text-white shadow-md' : 'border-line bg-white hover:border-primary')}>
      <span className="flex flex-1 flex-col items-center justify-center gap-1 px-1 py-2">
        <span className="text-sm font-bold">{title}</span>
        {rate && <span className={cx('text-xs', on ? 'text-white/85' : 'text-muted')}>{rate}</span>}
      </span>
      {eta && <span className={cx('border-t px-1 py-1 text-[10px]', on ? 'border-white/30 bg-white/10 text-white/90' : 'border-line bg-surface text-muted')}>{eta}</span>}
    </button>
  );
}

const Line = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3"><span className="text-muted">{k}</span><span className="num text-right">{v}</span></div>
);
