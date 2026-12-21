import { Text, View } from 'react-native';
import type { Chain } from '../constants/chains';

/** Brand colour per coin (CoinGecko id); the badge shows the coin's symbol. */
const COLOR: Record<string, string> = {
  ethereum: '#627EEA',
  bitcoin: '#F7931A',
  binancecoin: '#F3BA2F',
  solana: '#9945FF',
  tron: '#EF0027',
  'polygon-ecosystem-token': '#8247E5',
  'avalanche-2': '#E84142',
};

const GLYPH: Record<string, string> = { ethereum: 'Ξ', bitcoin: '₿' };

/** Stablecoin badges (USDT green ₮, USDC blue $). */
const TOKEN: Record<string, { bg: string; label: string }> = { USDT: { bg: '#26A17B', label: '₮' }, USDC: { bg: '#2775CA', label: '$' } };

export function TokenBadge({ symbol, size = 32 }: { symbol: string; size?: number }) {
  const t = TOKEN[symbol] ?? { bg: '#6B6596', label: symbol.slice(0, 1) };
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.5 }}>{t.label}</Text>
    </View>
  );
}

export function CoinIcon({ chain, size = 40 }: { chain: Chain; size?: number }) {
  const bg = COLOR[chain.coingeckoId ?? ''] ?? '#6B6596';
  const label = GLYPH[chain.coingeckoId ?? ''] ?? chain.symbol.replace(/^t/, '').slice(0, 1);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.45 }}>{label}</Text>
    </View>
  );
}
