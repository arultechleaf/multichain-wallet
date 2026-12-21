/**
 * Browser vault. Recovery phrases are encrypted with AES-GCM; the key comes from the user's
 * password via PBKDF2-SHA256 (600k rounds). Only ciphertext is stored (localStorage).
 * Decrypted phrases live in memory while unlocked and are dropped on lock or reload.
 */
const KEY = 'pc.vault';
const ROUNDS = 600_000;

export interface WalletMeta { id: string; name: string; address: string }

interface Stored {
  v: 1;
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

async function encrypt(password: string, phrases: Record<string, string>) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(phrases)));
  return { salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)) };
}

async function decrypt(password: string, s: Stored): Promise<Record<string, string>> {
  const key = await deriveKey(password, unb64(s.salt));
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) as BufferSource }, key, unb64(s.data) as BufferSource);
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    throw new Error('Wrong password');
  }
}

function read(): Stored | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as Stored) : null;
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
      phrases = await decrypt(pw, s);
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
  async verify(pw: string) {
    const s = read();
    if (!s) return false;
    try {
      await decrypt(pw, s);
      return true;
    } catch {
      return false;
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
      if (!pw || pw.length < 8) throw new Error('Password must be at least 8 characters');
      phrases = { [meta.id]: phrase };
      password = pw;
      write({ v: 1, wallets: [meta], active: meta.id, ...(await encrypt(pw, phrases)) });
      await saveSession();
      return;
    }
    if (!phrases || !password) throw new Error('Unlock first');
    phrases = { ...phrases, [meta.id]: phrase };
    write({ ...s, wallets: [...s.wallets, meta], active: meta.id, ...(await encrypt(password, phrases)) });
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
      localStorage.removeItem(KEY);
      vault.lock();
      return false;
    }
    phrases = rest;
    write({ ...s, wallets, active: wallets[0].id, ...(await encrypt(password, rest)) });
    await saveSession();
    return true;
  },

  async changePassword(oldPw: string, newPw: string) {
    const s = read();
    if (!s) throw new Error('No wallet');
    if (newPw.length < 8) throw new Error('Password must be at least 8 characters');
    const p = await decrypt(oldPw, s);
    write({ ...s, ...(await encrypt(newPw, p)) });
    phrases = p;
    password = newPw;
    await saveSession();
  },
};
