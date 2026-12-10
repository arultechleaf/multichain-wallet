'use client';
import { useState } from 'react';
import { cx } from './ui';

const COLORS: Record<string, string> = {
  ETH: '#627EEA', BTC: '#F7931A', SOL: '#9945FF', TRX: '#EF0027', BNB: '#F3BA2F', POL: '#8247E5', MATIC: '#8247E5',
  AVAX: '#E84142', USDT: '#26A17B', USDC: '#2775CA', tBTC: '#F7931A', WETH: '#627EEA',
};

/** Built-in logos (open-source cryptocurrency-icons set) for common coins; key = symbol. */
const ICON_FILE: Record<string, string> = {
  ETH: 'eth', WETH: 'eth', BTC: 'btc', WBTC: 'btc', SOL: 'sol', TRX: 'trx', BNB: 'bnb', WBNB: 'bnb',
  POL: 'matic', MATIC: 'matic', AVAX: 'avax', WAVAX: 'avax', USDT: 'usdt', USDC: 'usdc', DAI: 'dai',
  LINK: 'link', UNI: 'uni', DOGE: 'doge', SHIB: 'shib', XRP: 'xrp', ADA: 'ada',
  LTC: 'ltc', DOT: 'dot', TUSD: 'tusd', AAVE: 'aave',
};
const builtIn = (symbol: string) => {
  const f = ICON_FILE[symbol.replace(/^t(?=[A-Z])/, '').toUpperCase()];
  return f ? `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/${f}.svg` : undefined;
};

/** Token logo (given, else built-in for common coins), else a coloured letter badge. */
export function TokenIcon({ symbol, logo, size = 36, className }: { symbol: string; logo?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [logo, builtIn(symbol)].find((u) => u && !failed.includes(u));
  if (src) {
    const bad = () => setFailed((f) => [...f, src]);
    // eslint-disable-next-line @next/next/no-img-element
    return <img key={src} src={src} alt={symbol} width={size} height={size} onError={bad} className={cx('rounded-full bg-surface object-cover', className)} style={{ width: size, height: size }} />;
  }
  return (
    <span
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white', className)}
      style={{ width: size, height: size, background: COLORS[symbol] ?? '#6d4aff', fontSize: size * 0.36 }}
    >
      {symbol.replace(/^t/, '').slice(0, 3)}
    </span>
  );
}

/** Networks that share a coin (ETH on L2s) get their own network logo. */
const CHAIN_LOGO: Record<string, string> = {
  arbitrum: 'https://icons.llamao.fi/icons/chains/rsz_arbitrum.jpg',
  optimism: 'https://icons.llamao.fi/icons/chains/rsz_optimism.jpg',
  base: 'https://icons.llamao.fi/icons/chains/rsz_base.jpg',
};

export function ChainIcon({ chain, size = 24, className }: { chain: { id: string; symbol: string }; size?: number; className?: string }) {
  return <TokenIcon symbol={chain.symbol} logo={CHAIN_LOGO[chain.id]} size={size} className={className} />;
}