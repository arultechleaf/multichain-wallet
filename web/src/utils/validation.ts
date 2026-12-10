/** Positive decimal with at most `decimals` fraction digits (more would be rounded away when converting to base units). */
export const isValidAmount = (v: string, decimals = 18) => {
  const s = v.trim();
  const m = /^(\d*)\.?(\d*)$/.exec(s);
  return !!m && s !== '.' && s !== '' && m[2].length <= decimals && Number(s) > 0;
};
export const normalizePhrase = (p: string) => p.trim().toLowerCase().replace(/\s+/g, ' ');
