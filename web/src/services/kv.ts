/** Small public settings (custom nodes, address book), kept in this browser. Never secrets. */
export const kv = {
  async get(key: string): Promise<string | null> {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  async set(key: string, value: string): Promise<void> {
    localStorage.setItem(key, value);
  },
};
