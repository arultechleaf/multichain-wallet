'use client';
import BackupPanel from '../../../components/BackupPanel';
import { PasskeySettings } from '../../../components/PasskeySettings';
import { ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BTC_TYPES } from '../../../chains/btcType';
import { SOL_TYPES } from '../../../chains/solType';
import { confirmWithPassword } from '../../../components/PasswordPrompt';
import { PasswordFields, passwordError } from '../../../components/PasswordFields';
import { Button, Card, CopyButton, ErrorText, Input, cx } from '../../../components/ui';
import { CURRENCIES } from '../../../hooks/useFx';
import { lockWallet, openSession } from '../../../hooks/useSession';
import { API_URL } from '../../../constants/config';
import { chainService } from '../../../services/chain.service';
import { vault } from '../../../services/vault';
import { walletService } from '../../../services/wallet.service';
import { useAppStore } from '../../../store';
import { initials, usePrefs } from '../../../store/prefs';
import { useWallets } from '../../../store/wallets';
import { shortAddress } from '../../../utils/format';

export default function Settings() {
  const router = useRouter();
  const prefs = usePrefs();
  const { wallets, activeId, rename, refresh } = useWallets();
  const token = useAppStore((s) => s.token);
  const active = wallets.find((w) => w.id === activeId);
  const [name, setName] = useState(active?.name ?? '');
  const [secret, setSecret] = useState<{ kind: string; value: string } | null>(null);
  const [pwOld, setPwOld] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  const switchTo = async (id: string) => {
    walletService.setActive(id);
    refresh();
    await openSession();
  };

  const reveal = async (kind: 'phrase' | 'key') => {
    if (!(await confirmWithPassword(kind === 'phrase' ? 'Show the recovery phrase of this wallet' : 'Show the EVM private key of this wallet'))) return;
    setSecret({ kind, value: kind === 'phrase' ? walletService.getPhrase() : await chainService.exportEvmPrivateKey() });
  };

  const remove = async () => {
    if (!(await confirmWithPassword(`Remove "${active?.name}" from this browser. Make sure you have its recovery phrase.`))) return;
    const more = await walletService.wipe();
    if (more) { refresh(); await openSession(); } else { lockWallet(); router.replace('/welcome'); }
  };

  const changePw = async () => {
    setPwMsg(null);
    try {
      await vault.changePassword(pwOld, pw);
      setPwOld(''); setPw(''); setPw2('');
      setPwMsg('Password changed');
    } catch (e: any) {
      setPwMsg(e.message);
    }
  };

  const reload = async (p: Parameters<typeof prefs.set>[0]) => { prefs.set(p); await openSession(); };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Settings</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="font-bold">Wallets</h2>
          {wallets.map((w) => (
            <button key={w.id} onClick={() => w.id !== activeId && switchTo(w.id)}
              className={cx('flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left', w.id === activeId ? 'border-primary bg-tint' : 'border-line hover:bg-surface')}>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-xs font-bold text-primary">{initials(w.name)}</span>
              <span className="flex-1"><span className="block text-sm font-semibold">{w.name}</span><span className="text-xs text-muted">{shortAddress(w.address)}</span></span>
              {w.id === activeId && <span className="text-xs font-semibold text-primary">Active</span>}
            </button>
          ))}
          <div className="flex gap-2">
            <Link href="/create" className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-tint py-2 text-sm font-semibold text-primary"><Plus className="h-4 w-4" /> New</Link>
            <Link href="/import" className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-tint py-2 text-sm font-semibold text-primary">Import</Link>
          </div>
          {active && (
            <div className="flex gap-2 pt-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Wallet name" />
              <Button variant="secondary" onClick={() => rename(active.id, name)} disabled={!name.trim()}>Rename</Button>
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="font-bold">Preferences</h2>
          <Field label="Currency">
            <div className="flex gap-2">{CURRENCIES.map((c) => <Chip key={c} on={prefs.currency === c} onClick={() => prefs.set({ currency: c })}>{c}</Chip>)}</div>
          </Field>
          <Field label="Bitcoin address type">
            <select value={prefs.btcAddressType} onChange={(e) => reload({ btcAddressType: e.target.value as any })} className="rounded-lg border border-line px-2 py-1.5 text-sm">
              {BTC_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Solana account style">
            <select value={prefs.solAddressType} onChange={(e) => reload({ solAddressType: e.target.value as any })} className="rounded-lg border border-line px-2 py-1.5 text-sm">
              {SOL_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Hide balances"><Toggle on={prefs.hideBalance} onClick={() => prefs.set({ hideBalance: !prefs.hideBalance })} /></Field>
          <Field label="Show testnets"><Toggle on={prefs.showTestnets} onClick={() => prefs.set({ showTestnets: !prefs.showTestnets })} /></Field>
          <Field label="Separate testnet address"><Toggle on={prefs.separateTestnet} onClick={() => void reload({ separateTestnet: !prefs.separateTestnet })} /></Field>
          <p className="-mt-1 text-xs text-muted">
            On: EVM testnets (Sepolia, BNB Testnet, Amoy, Fuji) use a different address from your mainnet one, so test and real coins never share an address.
            Coins already on your current testnet address stay there; turn this off to see them again.
          </p>
          <Link href="/settings/nodes" className="flex items-center justify-between text-sm font-medium">Network nodes <ChevronRight className="h-4 w-4 text-muted" /></Link>
          <Link href="/settings/contacts" className="flex items-center justify-between text-sm font-medium">Address book <ChevronRight className="h-4 w-4 text-muted" /></Link>
          <Link href="/market" className="flex items-center justify-between text-sm font-medium">Token Market <ChevronRight className="h-4 w-4 text-muted" /></Link>
          <p className="text-xs text-muted">Backend: {API_URL} · {token ? <span className="text-success">signed in</span> : <span className="text-warning">offline</span>}</p>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-bold">Security</h2><div className="mt-3 rounded-2xl border border-red-500/40 p-4"><p className="font-semibold">Token approvals</p><p className="mb-3 mt-1 text-xs leading-relaxed text-muted">See which apps can move your tokens on EVM networks and revoke unlimited or unknown approvals.</p><Link href="/approvals" className="inline-flex rounded-xl bg-red-500 px-4 py-2 text-sm font-semibold text-white">Review and revoke approvals</Link></div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => reveal('phrase')}>Show recovery phrase</Button>
            <Button variant="secondary" onClick={() => reveal('key')}>Export EVM private key</Button>
            <Button variant="secondary" onClick={lockWallet}>Lock now</Button>
          </div>
          {secret && (
            <div className="rounded-xl border border-[#f5c2c2] bg-red-50 p-3">
              <p className="mb-2 text-xs text-danger">Never share this. Anyone with it controls your funds.</p>
              <p className="break-all font-mono text-sm">{secret.value}</p>
              <div className="mt-2 flex gap-2"><CopyButton secret text={secret.value} /><Button variant="ghost" onClick={() => setSecret(null)}>Hide</Button></div>
            </div>
          )}
          <BackupPanel />
      <a href="/connect" className="block rounded-2xl border border-line bg-surface p-5 text-sm font-medium">WalletConnect — connect to a dApp →</a>
      <div className="space-y-3 border-t border-line pt-3">
            <p className="text-sm font-semibold">Change password</p>
            <Input type="password" placeholder="Current password" value={pwOld} onChange={(e) => setPwOld(e.target.value)} />
            <PasswordFields pw={pw} pw2={pw2} setPw={setPw} setPw2={setPw2} />
            {pwMsg && <p className={cx('text-sm', pwMsg === 'Password changed' ? 'text-success' : 'text-danger')}>{pwMsg}</p>}
            <Button onClick={changePw} disabled={!pwOld || !!passwordError(pw, pw2)}>Change password</Button>
          </div>
        </Card>

        <PasskeySettings />

        <Card className="space-y-3">
          <h2 className="font-bold text-danger">Danger zone</h2>
          <p className="text-sm text-muted">Removes the active wallet from this browser. Funds stay on-chain; you can import it again with the recovery phrase.</p>
          <ErrorText>{null}</ErrorText>
          <Button variant="danger" onClick={remove}>Remove this wallet</Button>
        </Card>
      </div>
    </div>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3 text-sm"><span className="font-medium">{label}</span>{children}</div>
);
const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button onClick={onClick} className={cx('rounded-full border px-3 py-1 text-xs font-semibold', on ? 'border-primary bg-tint text-primary' : 'border-line')}>{children}</button>
);
const Toggle = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
  <button onClick={onClick} className={cx('relative h-6 w-11 rounded-full transition', on ? 'bg-primary' : 'bg-line')}>
    <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', on ? 'left-[22px]' : 'left-0.5')} />
  </button>
);
