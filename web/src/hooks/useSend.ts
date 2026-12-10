'use client';
import { parseUnits } from 'ethers';
import { useState } from 'react';
import type { FeeChoice } from '../chains/types';
import { confirmWithPassword } from '../components/PasswordPrompt';
import { getChain } from '../constants/chains';
import { chainService } from '../services/chain.service';
import { transactionsService } from '../services/transactions.service';
import { useAppStore, useChainAddress } from '../store';
import { isValidAmount } from '../utils/validation';

export function useSend() {
  const chainId = useAppStore((s) => s.chainId);
  const from = useChainAddress();
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentHash, setSentHash] = useState<string | null>(null);

  const send = async (rawTo: string, amount: string, feeChoice?: FeeChoice) => {
    const to = rawTo.trim();
    const chain = getChain(chainId);
    if (!from) return setStatus('Wallet locked');
    if (!chainService.isValidAddress(chainId, to)) return setStatus(`Invalid ${chain.name} address`);
    if (!isValidAmount(amount, chain.decimals)) return setStatus(`Invalid amount (max ${chain.decimals} decimals)`);
    setBusy(true);
    try {
      setStatus('Estimating fee...');
      const fee = await chainService.estimateFee(chainId, from, to, amount, feeChoice);
      if (!(await confirmWithPassword(`Send ${amount} ${chain.symbol} to ${to} (fee ~${Number(fee).toFixed(6)} ${chain.symbol})`))) return setStatus('Cancelled');
      setStatus('Sending...');
      const tx = await chainService.send(chainId, to, amount, feeChoice);
      setStatus(null);
      setSentHash(tx.hash);
      if (chain.family === 'evm') {
        transactionsService.record({ chainId, hash: tx.hash, from: tx.from, to, value: parseUnits(amount, chain.decimals).toString() }).catch(() => {});
      }
    } catch (e: any) {
      setStatus(e.shortMessage ?? e.message);
    } finally {
      setBusy(false);
    }
  };

  return { chainId, status, busy, send, sentHash, reset: () => { setSentHash(null); setStatus(null); } };
}
