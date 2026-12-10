/** Bitcoin address format. Each one is a separate address (and balance) from the same recovery phrase. */
export type BtcAddressType = 'legacy' | 'segwit' | 'native' | 'taproot';

export const BTC_TYPES: { id: BtcAddressType; label: string; purpose: number }[] = [
  { id: 'legacy', label: 'Legacy', purpose: 44 },
  { id: 'segwit', label: 'SegWit', purpose: 49 },
  { id: 'native', label: 'Native SegWit', purpose: 84 },
  { id: 'taproot', label: 'Taproot', purpose: 86 },
];

let current: BtcAddressType = 'native';

/** Active format, read by the Bitcoin adapter when deriving, sending and validating. */
export const getBtcType = () => current;
export const setBtcType = (t: BtcAddressType) => { current = t; };
export const btcTypeLabel = (t: BtcAddressType) => BTC_TYPES.find((x) => x.id === t)?.label ?? t;
