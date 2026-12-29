import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
/**
 * Browser vault. Recovery phrases are encrypted with AES-GCM; the key comes from the user's
 * password via PBKDF2-SHA256 (600k rounds). Only ciphertext is stored (localStorage).
 * Decrypted phrases live in memory while unlocked and are dropped on lock or reload.
 */
const KEY = 'pc.vault';
const ROUNDS = 600_000;

export interface WalletMeta { id: string; name: string; address: string }

interface Stored {
  v: 1 | 2; kem?: 'ML-KEM-768'; kemCipherText?: string;
  wallets: WalletMeta[];
  active: string | null;
  salt: string;
  iv: string;
  data: string;
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: ROUNDS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const enc = new TextEncoder(); const dec = new TextDecoder();
const PQC_INFO = 'proofchain-vault-v2-ml-kem-768';
/**
 * v2 hybrid PQC key: PBKDF2-SHA256(password, salt, 600k) -> 96 bytes split
 * into 32-byte password material + 64-byte seed for deterministic
 * ML-KEM-768 (FIPS 203) keygen. Encapsulation shared secret is combined
 * with password material via HKDF-SHA256 into the AES-256-GCM key.
 * No ML-KEM secret key is stored; decryption re-derives it from the
 * password and decapsulates the stored 1088-byte kemCipherText.
 * Honest scope: security remains bounded by password strength + PBKDF2;
 * defense-in-depth/crypto-agility, not quantum-proofing a weak password.
 * Chain signing unchanged (supported chains do not verify ML-KEM).
 */
async function hybridKey(password: string, salt: Uint8Array, kemCipherText?: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations: ROUNDS, hash: 'SHA-256' }, base, 96 * 8));
  const keys = ml_kem768.keygen(bits.slice(32, 96));
  const encap = kemCipherText ? null : ml_kem768.encapsulate(keys.publicKey);
  const cipherText = kemCipherText ?? encap!.cipherText;
  const shared = kemCipherText ? ml_kem768.decapsulate(kemCipherText, keys.secretKey) : encap!.sharedSecret;
  const ikm = new Uint8Array(64); ikm.set(bits.slice(0, 32)); ikm.set(shared, 32);
  const hkdf = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode(PQC_INFO) }, hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  bits.fill(0); ikm.fill(0); shared.fill(0); keys.secretKey.fill(0);
  return { key, cipherText };
}
async function encrypt(password: string, phrases: Record<string, string>) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const { key, cipherText } = await hybridKey(password, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(PQC_INFO) }, key, enc.encode(JSON.stringify(phrases)));
  return { kem: 'ML-KEM-768' as const, kemCipherText: b64(cipherText), salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) };
}
async function decrypt(password: string, s: Stored): Promise<Record<string, string>> {
  try {
    let plain: ArrayBuffer;
    if (s.v === 2 || s.kemCipherText) {
      if (s.kem !== 'ML-KEM-768' || !s.kemCipherText) throw new Error('bad');
      const ct = unb64(s.kemCipherText);
      if (ct.length !== 1088) throw new Error('bad');
      const { key } = await hybridKey(password, unb64(s.salt), ct);
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv), additionalData: enc.encode(PQC_INFO) }, key, unb64(s.data));
    } else {
      const key = await deriveKey(password, unb64(s.salt));
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, key, unb64(s.data));
    }
    const phrases = JSON.parse(dec.decode(plain));
    if (!phrases || typeof phrases !== 'object' || Array.isArray(phrases)) throw new Error('bad');
    return phrases;
  } catch { throw new Error('Wrong password'); }
}
function read(): Stored | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(KEY);
  if (!raw || raw.length > 1048576) return null;
  try { const v = JSON.parse(raw) as Stored; return v && Array.isArray(v.wallets) && typeof v.salt === 'string' && typeof v.iv === 'string' && typeof v.data === 'string' ? v : null; } catch { return null; }
}
const write = (s: Stored) => localStorage.setItem(KEY, JSON.stringify(s));

/** Failed unlock attempts (slows down password guessing in this browser). */
const FAILS_KEY = 'pc.unlockFails';
const FREE_TRIES = 5;
const readFails = (): { count: number; until: number } => {
  try { return JSON.parse(localStorage.getItem(FAILS_KEY) ?? '') ?? { count: 0, until: 0 }; } catch { return { count: 0, until: 0 }; }
};
const writeFails = (f: { count: number; until: number }) => localStorage.setItem(FAILS_KEY, JSON.stringify(f));
const fmtWait = (s: number) => (s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`);

/** In-memory state while unlocked. */
let phrases: Record<string, string> | null = null;
/* Wallet-set/password changes invalidate a passkey enrollment (its wrapped
   copy would be stale). Password unlock always remains available. */
function clearPasskeyEnrollment() { try { localStorage.removeItem('pc.passkey.v1'); } catch { /* ignore */ } }
let password: string | null = null;

/**
 * Unlocked session that survives a page refresh, but not closing the tab or 5 minutes idle.
 * The phrases are encrypted with a random AES key that is created non-extractable (script can use it
 * but never read it) and kept in IndexedDB; the ciphertext and the last-activity time live in
 * sessionStorage, which the browser clears when the tab closes. Lock deletes both.
 */
export const IDLE_LOCK_MS = 5 * 60_000;
const SESSION = 'pc.session';
const ACTIVE_AT = 'pc.activeAt';
const DB = 'pc-session';

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode);
      const req = run(tx.objectStore('keys'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => open.result.close();
    };
  });
}

async function saveSession() {
  if (!phrases || !password) return;
  try {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ phrases, password })));
    await idb('readwrite', (s) => s.put(key, 'k'));
    sessionStorage.setItem(SESSION, JSON.stringify({ iv: b64(iv), data: b64(new Uint8Array(ct)) }));
    touchSession();
  } catch { /* private mode or storage blocked: refresh will ask for the password */ }
}

function clearSession() {
  try {
    sessionStorage.removeItem(SESSION);
    sessionStorage.removeItem(ACTIVE_AT);
    void idb('readwrite', (s) => s.delete('k')).catch(() => {});
  } catch { /* nothing stored */ }
}

/** Records activity, so the 5-minute idle lock also counts across refreshes. */
export function touchSession() {
  try { sessionStorage.setItem(ACTIVE_AT, String(Date.now())); } catch { /* ignore */ }
}

const LOCK_KEY='pc.lock';
function lockState(){try{return JSON.parse(localStorage.getItem(LOCK_KEY)||'{}')}catch{return{}}}
function lockRemainingMs(){const s=lockState();return Math.max(0,(s.until||0)-Date.now())}
function recordFailure(){try{const s=lockState();const n=(s.n||0)+1;const wait=n<5?0:Math.min(300000,1000*2**(n-5));localStorage.setItem(LOCK_KEY,JSON.stringify({n,until:Date.now()+wait}))}catch{}}
function recordSuccess(){try{localStorage.removeItem(LOCK_KEY)}catch{}}
export const vault = {
  exists: () => !!read(),
  isUnlocked: () => phrases !== null,
  meta: () => {
    const s = read();
    return { wallets: s?.wallets ?? [], active: s?.active ?? null };
  },

  /** Seconds until another unlock attempt is allowed (0 = now). */
  lockoutLeft() {
    const { until } = readFails();
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  },

  async unlock(pw: string) {
    const s = read();
    if (!s) throw new Error('No wallet in this browser');
    const wait = vault.lockoutLeft();
    if (wait) throw new Error(`Too many wrong passwords. Try again in ${fmtWait(wait)}.`);
    try {
      phrases = await decrypt(pw, s!); if (s.v !== 2) { try { write({ ...s, v: 2, ...(await encrypt(pw, phrases)) }); } catch { /* keep legacy */ } }
    } catch (e) {
      // After 5 wrong tries: wait 30 s, doubling each further miss, up to 15 min.
      const f = readFails();
      const count = f.count + 1;
      const delay = count >= FREE_TRIES ? Math.min(30_000 * 2 ** (count - FREE_TRIES), 15 * 60_000) : 0;
      writeFails({ count, until: Date.now() + delay });
      const left = FREE_TRIES - count;
      throw new Error(delay ? `Wrong password. Locked for ${fmtWait(Math.ceil(delay / 1000))}.` : `Wrong password. ${left} ${left === 1 ? 'try' : 'tries'} left before a wait.`);
    }
    localStorage.removeItem(FAILS_KEY);
    password = pw;
    await saveSession();
  },

  /** Re-checks the password (used before every send / swap). */
  async verify(pw: string) { const wait = lockRemainingMs(); if (wait > 0) throw new Error('Too many attempts. Try again in ' + Math.ceil(wait/1000) + 's.');
    const s = read();
    if (!s) { recordFailure(); return false; }
    try {
      await decrypt(pw, s!);
      recordSuccess(); return true;
    } catch {
      recordFailure(); return false;
    }
  },

  lock() {
    phrases = null;
    password = null;
    clearSession();
  },

  /** After a refresh: restores the unlocked session if this tab has one and it was active < 5 min ago. */
  async resume(): Promise<boolean> {
    if (phrases) return true;
    try {
      const raw = sessionStorage.getItem(SESSION);
      const at = Number(sessionStorage.getItem(ACTIVE_AT));
      if (!raw || !read()) return false;
      if (!at || Date.now() - at > IDLE_LOCK_MS) { clearSession(); return false; }
      const key = await idb<CryptoKey | undefined>('readonly', (s) => s.get('k'));
      if (!key) { clearSession(); return false; }
      const { iv, data } = JSON.parse(raw);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(data) as BufferSource);
      const s = JSON.parse(new TextDecoder().decode(pt));
      phrases = s.phrases;
      password = s.password;
      touchSession();
      return true;
    } catch {
      clearSession();
      return false;
    }
  },

  /** Adds a wallet. First call creates the vault with `pw`; later calls need the vault unlocked. */
  async add(meta: WalletMeta, phrase: string, pw?: string) {
    const s = read();
    if (!s) {
      if (!pw || pw.length < 12) throw new Error('Password must be at least 12 characters');
      phrases = { [meta.id]: phrase };
      password = pw;
      clearPasskeyEnrollment(); write({ v: 2, wallets: [meta], active: meta.id, ...(await encrypt(pw, phrases)) });
      await saveSession();
      return;
    }
    if (!phrases || !password) throw new Error('Unlock first');
    phrases = { ...phrases, [meta.id]: phrase };
    clearPasskeyEnrollment(); write({ ...s, wallets: [...s.wallets, meta], active: meta.id, ...(await encrypt(password, phrases)) });
    await saveSession();
  },

  setActive(id: string) {
    const s = read();
    if (s && s.wallets.some((w) => w.id === id)) write({ ...s, active: id });
  },

  rename(id: string, name: string) {
    const s = read();
    if (s) write({ ...s, wallets: s.wallets.map((w) => (w.id === id ? { ...w, name: name.trim().slice(0, 24) || w.name } : w)) });
  },

  phrase(id: string) {
    if (!phrases) throw new Error('Wallet locked');
    const p = phrases[id];
    if (!p) throw new Error('Unknown wallet');
    return p;
  },

  /** Removes one wallet; removes the whole vault when it was the last. Returns true if wallets remain. */
  async remove(id: string) {
    const s = read();
    if (!s || !phrases || !password) throw new Error('Unlock first');
    const { [id]: _gone, ...rest } = phrases;
    const wallets = s.wallets.filter((w) => w.id !== id);
    if (!wallets.length) {
      clearPasskeyEnrollment(); localStorage.removeItem(KEY);
      vault.lock();
      return false;
    }
    phrases = rest;
    clearPasskeyEnrollment(); write({ ...s, wallets, active: wallets[0].id, ...(await encrypt(password, rest)) });
    await saveSession();
    return true;
  },

  /* Passkey enrollment: only after password re-authentication. Returns a copy
     of the phrases for wrapping under the WebAuthn PRF key; the password
     itself is never stored by the passkey feature. */
  async phrasesForPasskey(pw: string): Promise<Record<string, string>> {
    const s = read();
    if (!s) throw new Error('No wallet on this device');
    return { ...(await decrypt(pw, s)) };
  },
  /* Passkey unlock: phrases from the PRF-wrapped copy must match the stored
     wallet set exactly, otherwise the enrollment is stale (wallet added,
     removed or restored) and the user falls back to password. The wallet
     password is not known in this session. */
  async unlockWithPhrases(candidate: Record<string, string>): Promise<void> {
    const s = read();
    if (!s) throw new Error('No wallet on this device');
    const ids = s.wallets.map((w) => w.id).sort();
    const got = Object.keys(candidate).sort();
    const valid = ids.length === got.length && ids.every((id, i) => id === got[i])
      && Object.values(candidate).every((p) => [12, 15, 18, 21, 24].includes(p.trim().split(/\s+/).length));
    if (!valid) { clearPasskeyEnrollment(); throw new Error('This passkey no longer matches this wallet and was removed from this device. Unlock with your password.'); }
    phrases = { ...candidate };
    password = null;
    await saveSession();
  },
  async changePassword(oldPw: string, newPw: string) {
    const s = read();
    if (!s) throw new Error('No wallet');
    if (newPw.length < 12) throw new Error('Password must be at least 12 characters');
    const p = await decrypt(oldPw, s);
    clearPasskeyEnrollment(); write({ ...s, ...(await encrypt(newPw, p)) });
    phrases = p;
    password = newPw;
    await saveSession();
  },
};

/** Stored vault format: 2 = ML-KEM-768 hybrid, 1 = legacy, null = none. */
export function vaultVersion(): 1 | 2 | null { const s = read(); return s ? (s.v === 2 || s.kemCipherText ? 2 : 1) : null; }

/** Encrypted vault backup (still password-encrypted; safe to store as a file). */
export async function exportVaultBackup(password: string): Promise<string> { if (!(await vault.verify(password))) throw new Error('Wrong password');
  const s = read();
  if (!s) throw new Error('No wallet on this device');
  return JSON.stringify({ format: 'proofchain-vault-backup', version: 1, exportedAt: new Date().toISOString(), vault: s }, null, 2);
}
/** Verify password against a backup, then replace the local vault. Returns wallet count. */
export async function importVaultBackup(json: string, password: string): Promise<number> {
  if (json.length > 1048576) throw new Error('Backup file too large');
  let parsed: { format?: string; vault?: Stored };
  try { parsed = JSON.parse(json); } catch { throw new Error('Invalid backup file'); }
  const s = parsed?.format === 'proofchain-vault-backup' ? parsed.vault : (parsed as unknown as Stored);
  if (!s || (s.v !== 1 && s.v !== 2) || !Array.isArray(s.wallets) || typeof s.salt !== 'string' || typeof s.iv !== 'string' || typeof s.data !== 'string') throw new Error('Invalid backup file');
  await decrypt(password, s);
  clearPasskeyEnrollment(); write(s);
  return s.wallets.length;
}
