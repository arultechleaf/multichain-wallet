import { Mnemonic, getBytes, randomBytes } from 'ethers';
import { adapterFor } from '../chains';
import { evmSigner } from '../chains/evm';
import { STORAGE_KEYS } from '../constants/config';
import { CHAINS } from '../constants/chains';
import { normalizePhrase } from '../utils/validation';
import { secureStorage } from './secure-storage';

const seedOf = (phrase: string) => getBytes(Mnemonic.fromPhrase(phrase).computeSeed());

export interface WalletMeta { id: string; name: string; address: string }

/** Several wallets: a list of {id, name, address} plus one recovery phrase per wallet, all in secure storage. */
const LIST = 'pc.wallets';
const ACTIVE = 'pc.activeWallet';
const phraseKey = (id: string) => `pc.mnemonic.${id}`;

async function readList(): Promise<WalletMeta[]> {
  const raw = await secureStorage.get(LIST);
  if (raw) return JSON.parse(raw);
  // One-time move from the single-wallet layout.
  const old = await secureStorage.get(STORAGE_KEYS.mnemonic);
  if (!old) return [];
  const prefs = JSON.parse((await secureStorage.get('pc.prefs')) ?? '{}');
  const w: WalletMeta = { id: 'w1', name: prefs.walletName || 'My Wallet', address: evmSigner(seedOf(old)).address };
  await secureStorage.set(phraseKey(w.id), old);
  await writeList([w]);
  await secureStorage.set(ACTIVE, w.id);
  await secureStorage.remove(STORAGE_KEYS.mnemonic);
  return [w];
}
const writeList = (l: WalletMeta[]) => secureStorage.set(LIST, JSON.stringify(l));

async function activeId(): Promise<string | null> {
  const list = await readList();
  const id = await secureStorage.get(ACTIVE);
  return list.find((w) => w.id === id)?.id ?? list[0]?.id ?? null;
}

/** Local key management. Recovery phrases never leave the device. */
export const walletService = {
  generatePhrase: () => Mnemonic.fromEntropy(randomBytes(16)).phrase,

  isValidPhrase: (p: string) => Mnemonic.isValidMnemonic(normalizePhrase(p)),

  /** Adds a wallet (or re-selects it if this phrase is already saved) and makes it active. */
  async save(phrase: string, name?: string) {
    const p = normalizePhrase(phrase);
    if (!Mnemonic.isValidMnemonic(p)) throw new Error('Invalid recovery phrase');
    const address = evmSigner(seedOf(p)).address;
    const list = await readList();
    const existing = list.find((w) => w.address === address);
    if (existing) {
      await secureStorage.set(ACTIVE, existing.id);
      return existing;
    }
    const n = list.length + 1;
    const w: WalletMeta = { id: `w${Date.now().toString(36)}`, name: name?.trim() || (n === 1 ? 'My Wallet' : `Wallet ${n}`), address };
    await secureStorage.set(phraseKey(w.id), p);
    await writeList([...list, w]);
    await secureStorage.set(ACTIVE, w.id);
    return w;
  },

  list: readList,
  activeId,

  async setActive(id: string) {
    if (!(await readList()).some((w) => w.id === id)) throw new Error('Unknown wallet');
    await secureStorage.set(ACTIVE, id);
  },

  async rename(id: string, name: string) {
    const list = await readList();
    await writeList(list.map((w) => (w.id === id ? { ...w, name: name.trim().slice(0, 24) || w.name } : w)));
  },

  async hasWallet() {
    return (await readList()).length > 0;
  },

  /** Recovery phrase of the active wallet. */
  async getPhrase() {
    const id = await activeId();
    return id ? secureStorage.get(phraseKey(id)) : null;
  },

  /** BIP39 seed of the active wallet; derived on demand, never stored. */
  async getSeed() {
    const p = await walletService.getPhrase();
    if (!p) throw new Error('No wallet on this device');
    return seedOf(p);
  },

  /** EVM signer (used for backend sign-in and the proof registry). */
  async getSigner() {
    return evmSigner(await walletService.getSeed());
  },

  /** Receive address for every supported chain, keyed by chain id. */
  async getAddresses() {
    const seed = await walletService.getSeed();
    const out: Record<string, string> = {};
    for (const c of CHAINS) out[c.id] = adapterFor(c).deriveAddress(seed, c);
    return out;
  },

  /** Removes the active wallet. Returns true if other wallets remain (the first becomes active). */
  async wipe() {
    const id = await activeId();
    const rest = (await readList()).filter((w) => w.id !== id);
    if (id) await secureStorage.remove(phraseKey(id));
    await writeList(rest);
    await secureStorage.remove(STORAGE_KEYS.token);
    if (rest.length) {
      await secureStorage.set(ACTIVE, rest[0].id);
      return true;
    }
    await secureStorage.remove(ACTIVE);
    return false;
  },
};
