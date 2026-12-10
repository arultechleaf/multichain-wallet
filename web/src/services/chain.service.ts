import { Contract } from 'ethers';
import { adapterFor } from '../chains';
import type { FeeChoice, FeeOption } from '../chains/types';
import { evmProvider } from '../chains/evm';
import { getChain } from '../constants/chains';
import { PROOF_REGISTRY } from '../constants/config';
import { walletService } from './wallet.service';

/** Chain access for every supported network. Transactions are signed on-device. */
export const chainService = {
  balance(chainId: string, address: string) {
    const c = getChain(chainId);
    return adapterFor(c).balance(c, address);
  },

  isValidAddress(chainId: string, address: string) {
    const c = getChain(chainId);
    return adapterFor(c).isValidAddress(address.trim(), c);
  },

  estimateFee(chainId: string, from: string, to: string, amount: string, fee?: FeeChoice) {
    const c = getChain(chainId);
    return adapterFor(c).estimateFee(c, from, to, amount, fee);
  },

  /** Slow / avg / fast presets, or null when the chain's fee is fixed. */
  async feeOptions(chainId: string): Promise<FeeOption[] | null> {
    const c = getChain(chainId);
    const a = adapterFor(c);
    return a.feeOptions ? a.feeOptions(c) : null;
  },

  async send(chainId: string, to: string, amount: string, fee?: FeeChoice) {
    const c = getChain(chainId);
    return adapterFor(c).send(c, await walletService.getSeed(), to, amount, fee);
  },

  /** EVM private key (hex) for the export screen. Other chains derive keys differently. */
  async exportEvmPrivateKey() {
    return (await walletService.getSigner()).privateKey;
  },

  history(chainId: string, address: string) {
    const c = getChain(chainId);
    return adapterFor(c).history(c, address);
  },

  /** Calls ProofChainRegistry.anchor(hash); returns the tx hash. */
  async anchorProof(hash: string) {
    if (!PROOF_REGISTRY.address) throw new Error('Proof registry not configured');
    const signer = (await walletService.getSigner()).connect(await evmProvider(getChain(PROOF_REGISTRY.chainId)));
    const registry = new Contract(PROOF_REGISTRY.address, ['function anchor(bytes32 hash)'], signer);
    const tx = await registry.anchor(hash);
    return tx.hash as string;
  },
};
