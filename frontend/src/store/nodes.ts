import { create } from 'zustand';
import { checkNode, normalizeNodeUrl, setCustomNodes } from '../chains/nodes';
import { getChain } from '../constants/chains';
import { kv } from '../services/kv';

const KEY = 'pc.nodes';

interface State {
  /** Chain id -> the user's own node, used before the public ones. */
  custom: Record<string, string>;
  load: () => Promise<void>;
  /**
   * Saves a node after checking it serves the right network. Call only after the user agreed to
   * NODE_TRUST_TEXT for this exact URL.
   */
  add: (chainId: string, url: string) => Promise<void>;
  remove: (chainId: string) => Promise<void>;
}

export const NODE_TRUST_TEXT =
  'This node will see your IP address and wallet addresses, and can show you wrong balances. It can never get your keys. Only continue if you run it or trust who does.';

export const useNodes = create<State>((set, get) => {
  const save = async (custom: Record<string, string>) => {
    await kv.set(KEY, JSON.stringify(custom));
    setCustomNodes(custom);
    set({ custom });
  };
  return {
    custom: {},
    async load() {
      try {
        const custom = JSON.parse((await kv.get(KEY)) ?? '{}');
        setCustomNodes(custom);
        set({ custom });
      } catch { /* unreadable: public nodes only */ }
    },
    async add(chainId, raw) {
      const url = normalizeNodeUrl(raw);
      const status = await checkNode(getChain(chainId), url);
      if (status.state !== 'ok') throw new Error(status.error ?? 'This node does not work');
      await save({ ...get().custom, [chainId]: url });
    },
    async remove(chainId) {
      const { [chainId]: _, ...rest } = get().custom;
      await save(rest);
    },
  };
});
