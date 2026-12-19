import { webVault } from './web-vault';

/** Web build: settings (nodes, address book, multisig list) go in the encrypted vault too. */
export const kv = {
  async get(key: string): Promise<string | null> {
    try { return await webVault.get(`kv.${key}`); } catch { return null; }
  },
  set: (key: string, value: string) => webVault.set(`kv.${key}`, value),
};
