import { Mnemonic, getBytes, randomBytes } from 'ethers';
import { adapterFor } from '../chains';
import { evmSigner } from '../chains/evm';
import { CHAINS } from '../constants/chains';
import { normalizePhrase } from '../utils/validation';
import { vault, WalletMeta } from './vault';

export type { WalletMeta };

const seedOf = (phrase: string) => getBytes(Mnemonic.fromPhrase(phrase).computeSeed());

const activeId = () => {
  const { wallets, active } = vault.meta();
  return wallets.find((w) => w.id === active)?.id ?? wallets[0]?.id ?? null;
};

/** Local key management. Recovery phrases never leave the browser. */
export const walletService = {
  generatePhrase: () => Mnemonic.fromEntropy(randomBytes(16)).phrase,
  isValidPhrase: (p: string) => Mnemonic.isValidMnemonic(normalizePhrase(p)),

  /** Adds a wallet (or re-selects it if already saved) and makes it active. `password` is needed for the first wallet. */
  async save(phrase: string, password?: string, name?: string) {
    const p = normalizePhrase(phrase);
    if (!Mnemonic.isValidMnemonic(p)) throw new Error('Invalid recovery phrase');
    const address = evmSigner(seedOf(p)).address;
    const list = vault.meta().wallets;
    const existing = list.find((w) => w.address === address);
    if (existing) {
      vault.setActive(existing.id);
      return existing;
    }
    const n = list.length + 1;
    const w: WalletMeta = { id: `w${Date.now().toString(36)}`, name: name?.trim() || (n === 1 ? 'My Wallet' : `Wallet ${n}`), address };
    await vault.add(w, p, password);
    return w;
  },

  list: () => vault.meta().wallets,
  activeId,
  setActive: (id: string) => vault.setActive(id),
  rename: (id: string, name: string) => vault.rename(id, name),
  hasWallet: () => vault.exists(),

  getPhrase() {
    const id = activeId();
    if (!id) throw new Error('No wallet in this browser');
    return vault.phrase(id);
  },

  /** BIP39 seed of the active wallet; derived on demand, never stored. */
  async getSeed() {
    return seedOf(walletService.getPhrase());
  },

  async getSigner() {
    return evmSigner(await walletService.getSeed());
  },

  async getAddresses() {
    const seed = await walletService.getSeed();
    const out: Record<string, string> = {};
    for (const c of CHAINS) out[c.id] = adapterFor(c).deriveAddress(seed, c);
    return out;
  },

  /** Removes the active wallet. Returns true if other wallets remain. */
  async wipe() {
    const id = activeId();
    return id ? vault.remove(id) : false;
  },
};
