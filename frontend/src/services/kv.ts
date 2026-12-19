import * as SecureStore from 'expo-secure-store';

/**
 * Small public settings (custom nodes, address book), kept on the device. SecureStore items should
 * stay under 2 KB, so the value is split into parts; `key` holds the number of parts.
 */
const PART = 1800;

export const kv = {
  async get(key: string): Promise<string | null> {
    try {
      const n = Number(await SecureStore.getItemAsync(key));
      if (!n) return null;
      const parts = await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(`${key}.${i}`)));
      return decodeURIComponent(parts.join(''));
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    const ascii = encodeURIComponent(value); // 1 character = 1 byte, so parts have a known size
    const n = Math.ceil(ascii.length / PART);
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${key}.${i}`, ascii.slice(i * PART, (i + 1) * PART));
    await SecureStore.setItemAsync(key, String(n));
  },
};
