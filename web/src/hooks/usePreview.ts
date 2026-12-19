'use client';
import { useEffect, useState } from 'react';
import { type SendPreview, previewSend } from '../chains/preview';
import type { FeeChoice } from '../chains/types';
import { getChain } from '../constants/chains';

/** Balance change of a payment while `on` (the review step); null while loading. */
export function usePreview(on: boolean, chainId: string, from: string | null | undefined, to: string, amount: string, fee?: FeeChoice) {
  const [preview, setPreview] = useState<SendPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const feeKey = JSON.stringify(fee);
  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!on || !from) return;
    let live = true;
    previewSend(getChain(chainId), from, to, amount, fee)
      .then((p) => live && setPreview(p))
      .catch((e) => live && setError(e?.shortMessage ?? e?.message ?? 'Could not check this payment'));
    return () => { live = false; };
  }, [on, chainId, from, to, amount, feeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return { preview, error };
}
