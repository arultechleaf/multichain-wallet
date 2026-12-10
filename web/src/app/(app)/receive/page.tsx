'use client';
import { ExternalLink } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { BTC_TYPES } from '../../../chains/btcType';
import { SOL_TYPES } from '../../../chains/solType';
import { Card, CopyButton, Input } from '../../../components/ui';
import { getChain } from '../../../constants/chains';
import { openSession } from '../../../hooks/useSession';
import { useAppStore, useChainAddress } from '../../../store';
import { usePrefs } from '../../../store/prefs';

export default function Receive() {
  const chainId = useAppStore((s) => s.chainId);
  const chain = getChain(chainId);
  const address = useChainAddress();
  const { btcAddressType, solAddressType, set } = usePrefs();
  const [amount, setAmount] = useState('');

  // BIP21-style request, like the mobile app's QR.
  const scheme = { evm: 'ethereum', bitcoin: 'bitcoin', solana: 'solana', tron: 'tron' }[chain.family];
  const uri = address ? (amount ? `${scheme}:${address}?amount=${amount}` : address) : '';

  const switchType = async (p: Parameters<typeof set>[0]) => { set(p); await openSession(); };

  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-bold">Receive {chain.symbol}</h1>
      <Card className="flex flex-col items-center gap-4 text-center">
        <p className="text-sm text-muted">Send only {chain.name} assets to this address.</p>
        {uri && <div className="rounded-2xl border border-line p-4"><QRCodeSVG value={uri} size={220} fgColor="#111111" /></div>}
        <div className="flex w-full items-center gap-2 rounded-xl bg-surface px-3 py-2">
          <span className="flex-1 break-all text-left font-mono text-sm">{address}</span>
          {address && <CopyButton text={address} />}
        </div>
        <div className="w-full text-left"><Input label="Request amount (optional)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        {chain.family === 'bitcoin' && (
          <label className="w-full text-left text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-muted">Address type</span>
            <select value={btcAddressType} onChange={(e) => switchType({ btcAddressType: e.target.value as any })} className="w-full rounded-xl border border-line px-3 py-2">
              {BTC_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
        )}
        {chain.family === 'solana' && (
          <label className="w-full text-left text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-muted">Account style</span>
            <select value={solAddressType} onChange={(e) => switchType({ solAddressType: e.target.value as any })} className="w-full rounded-xl border border-line px-3 py-2">
              {SOL_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
        )}
      </Card>
      {chain.testnet && address && <Faucets chainId={chain.id} symbol={chain.symbol} address={address} />}
    </div>
  );
}

/** Free test-coin faucets per testnet. Each one needs a captcha or sign-in in the browser. */
const FAUCETS: Record<string, { name: string; url: string; note?: string }[]> = {
  'bnb-testnet': [
    { name: 'QuickNode', url: 'https://faucet.quicknode.com/binance-smart-chain/bnb-testnet', note: 'No mainnet BNB needed' },
    { name: 'Chainstack', url: 'https://faucet.chainstack.com/bnb-testnet-faucet', note: 'Chainstack account' },
    { name: 'thirdweb', url: 'https://thirdweb.com/bsc-testnet' },  ],
  sepolia: [
    { name: 'Google Cloud', url: 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia', note: 'Google sign-in' },
    { name: 'Alchemy', url: 'https://www.alchemy.com/faucets/ethereum-sepolia' },
    { name: 'QuickNode', url: 'https://faucet.quicknode.com/ethereum/sepolia' },
  ],
  amoy: [
    { name: 'Polygon (official)', url: 'https://faucet.polygon.technology/' },
    { name: 'QuickNode', url: 'https://faucet.quicknode.com/polygon/amoy' },
  ],
  fuji: [
    { name: 'Avalanche (official)', url: 'https://core.app/tools/testnet-faucet/?subnet=c&token=c' },
    { name: 'QuickNode', url: 'https://faucet.quicknode.com/avalanche/fuji' },
  ],
  'bitcoin-testnet': [{ name: 'Testnet4 faucet', url: 'https://mempool.space/testnet4/faucet' }],
  'bitcoin-testnet3': [{ name: 'coinfaucet.eu', url: 'https://coinfaucet.eu/en/btc-testnet/' }],
  'solana-devnet': [{ name: 'Solana (official)', url: 'https://faucet.solana.com/' }],
  'tron-nile': [{ name: 'Nile faucet', url: 'https://nileex.io/join/getJoinPage' }],
};

function Faucets({ chainId, symbol, address }: { chainId: string; symbol: string; address: string }) {
  const list = FAUCETS[chainId];
  if (!list) return null;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">Get free test {symbol}</h2>
        <p className="text-xs text-muted">Copy your address, open a faucet, paste it and complete the captcha. Coins usually arrive within a minute.</p>
      </div>
      <div className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{address}</span>
        <CopyButton text={address} />
      </div>
      <div className="space-y-2">
        {list.map((f) => (
          <a key={f.url} href={f.url} target="_blank" rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 hover:border-primary hover:bg-tint/40">
            <span className="text-sm font-semibold">{f.name}</span>
            <span className="flex items-center gap-2 text-xs text-muted">{f.note}<ExternalLink className="h-3.5 w-3.5" /></span>
          </a>
        ))}
      </div>
    </Card>
  );
}
