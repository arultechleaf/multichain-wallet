import { webVault } from './web-vault';

/** Web build: same API as secure-storage.ts, backed by the password-encrypted browser vault. */
export const secureStorage = {
  set: (key: string, value: string) => webVault.set(key, value),
  get: (key: string) => webVault.get(key),
  remove: (key: string) => webVault.remove(key),
};
