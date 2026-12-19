import { formatUnits, parseUnits } from 'ethers';
import { adapterFor } from '.';
import type { Chain } from '../constants/chains';
import type { FeeChoice } from './types';

/** What a payment will do to the balance, worked out before anything is signed. */
export interface SendPreview {
  /** Why it would fail; don't sign when set. */
  problem?: string;
  warnings: string[];
  before: string;
  /** Balance left if the fee reaches its maximum. */
  after: string;
  /** Most that can leave the wallet: amount + highest fee. */
  maxSpend: string;
  /** True when a node executed the payment; false when only the balance was checked. */
  simulated: boolean;
}

/** Decimal string -> base units; extra digits (float noise) are cut off. */
const units = (v: string, d: number) => {
  const [i, f = ''] = v.trim().split('.');
  return parseUnits(`${i || '0'}.${f.slice(0, d) || '0'}`, d);
};

export async function previewSend(chain: Chain, from: string, to: string, amount: string, fee?: FeeChoice): Promise<SendPreview> {
  const a = adapterFor(chain);
  const d = chain.decimals;
  const [before, maxFee, sim] = await Promise.all([
    a.balance(chain, from),
    a.estimateFee(chain, from, to, amount, fee),
    a.simulate ? a.simulate(chain, from, to, amount) : null,
  ]);
  const spend = units(amount, d) + units(maxFee, d);
  const left = units(before, d) - spend;
  return {
    problem: left < 0n ? `Not enough ${chain.symbol}: this can cost up to ${formatUnits(spend, d)} and you have ${before}` : sim?.problem,
    warnings: sim?.warnings ?? [],
    before,
    after: formatUnits(left < 0n ? 0n : left, d),
    maxSpend: formatUnits(spend, d),
    simulated: !!sim?.ran,
  };
}
