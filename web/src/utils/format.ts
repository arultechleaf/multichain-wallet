export const shortAddress = (a?: string | null) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : '-');

export const formatAmount = (value: string, max = 6) => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: max }) : value;
};

/** amount × USD price -> "$1,234.56" (or "<$0.01"); '' when either is unknown. */
export const formatUsd = (amount: string | number, price: number | null | undefined) => {
  const n = Number(amount);
  if (price == null || !Number.isFinite(n) || n <= 0) return '';
  const usd = n * price;
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const formatDate = (iso: string | number | Date) => new Date(iso).toLocaleString();
