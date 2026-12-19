/**
 * Browser vault (web build only). Everything the phone keeps in the Keychain/Keystore is stored here
 * encrypted with AES-GCM under a key derived from the user's password (PBKDF2-SHA256, 600k rounds).
 * The key lives only in memory: closing or reloading the tab locks the wallet.
 */
const PREFIX = 'pcv:';
const SALT = 'pcv.salt';
const CHECK = 'pcv.check';
const CHECK_TEXT = 'proofchain-vault-v1';
const ROUNDS = 600_000;

let key: CryptoKey | null = null;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function encrypt(k: CryptoKey, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text)));
  return `${b64(iv)}.${b64(ct)}`;
}

async function decrypt(k: CryptoKey, blob: string) {
  const [iv, ct] = blob.split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, k, unb64(ct) as BufferSource);
  return new TextDecoder().decode(pt);
}

export const webVault = {
  exists: () => !!localStorage.getItem(CHECK),
  unlocked: () => !!key,

  /** First visit: sets the password. */
  async create(password: string) {
    if (password.length < 10) throw new Error('Use at least 10 characters');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const k = await derive(password, salt);
    localStorage.setItem(SALT, b64(salt));
    localStorage.setItem(CHECK, await encrypt(k, CHECK_TEXT));
    key = k;
  },

  async unlock(password: string) {
    const salt = localStorage.getItem(SALT);
    const check = localStorage.getItem(CHECK);
    if (!salt || !check) throw new Error('No wallet in this browser');
    const k = await derive(password, unb64(salt));
    try {
      if ((await decrypt(k, check)) !== CHECK_TEXT) throw new Error();
    } catch {
      throw new Error('Wrong password');
    }
    key = k;
  },

  lock() { key = null; },

  /** Deletes the encrypted wallet from this browser (the recovery phrase is needed to restore it). */
  wipe() {
    key = null;
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) || k === SALT || k === CHECK) localStorage.removeItem(k);
  },

  async get(name: string) {
    if (!key) throw new Error('Wallet locked');
    const blob = localStorage.getItem(PREFIX + name);
    return blob == null ? null : decrypt(key, blob);
  },
  async set(name: string, value: string) {
    if (!key) throw new Error('Wallet locked');
    localStorage.setItem(PREFIX + name, await encrypt(key, value));
  },
  async remove(name: string) {
    localStorage.removeItem(PREFIX + name);
  },
};
