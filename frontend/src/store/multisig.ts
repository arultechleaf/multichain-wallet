import { create } from 'zustand';
import { type Proposal, mergeProposals } from '../multisig/safe';
import { kv } from '../services/kv';

/** A Safe this device follows (created here or added by address). */
export interface SavedSafe {
  chain: string;
  address: string;
  name: string;
}

const KEY = 'pc.multisig';
const sameSafe = (a: { chain: string; address?: string; safe?: string }, chain: string, address: string) =>
  a.chain === chain && (a.address ?? a.safe)!.toLowerCase() === address.toLowerCase();

interface State {
  safes: SavedSafe[];
  proposals: Proposal[];
  load: () => Promise<void>;
  addSafe: (s: SavedSafe) => Promise<void>;
  removeSafe: (s: SavedSafe) => Promise<void>;
  /** Adds a proposal, or merges its signatures into the one already saved. */
  upsert: (p: Proposal) => Promise<Proposal>;
  removeProposal: (hash: string) => Promise<void>;
}

export const useMultisig = create<State>((set, get) => {
  const store = async (next: Partial<Pick<State, 'safes' | 'proposals'>>) => {
    const { safes, proposals } = { ...get(), ...next };
    await kv.set(KEY, JSON.stringify({ safes, proposals }));
    set({ safes, proposals });
  };
  return {
    safes: [],
    proposals: [],
    async load() {
      try {
        const o = JSON.parse((await kv.get(KEY)) ?? '{}');
        set({ safes: Array.isArray(o.safes) ? o.safes : [], proposals: Array.isArray(o.proposals) ? o.proposals : [] });
      } catch { /* unreadable: start empty */ }
    },
    async addSafe(s) {
      await store({ safes: [...get().safes.filter((x) => !sameSafe(x, s.chain, s.address)), s] });
    },
    async removeSafe(s) {
      await store({
        safes: get().safes.filter((x) => !sameSafe(x, s.chain, s.address)),
        proposals: get().proposals.filter((p) => !sameSafe(p, s.chain, s.address)),
      });
    },
    async upsert(p) {
      const old = get().proposals.find((x) => x.hash === p.hash);
      const next = old ? mergeProposals(old, p) : p;
      await store({ proposals: [...get().proposals.filter((x) => x.hash !== p.hash), next].sort((a, b) => a.tx.nonce - b.tx.nonce) });
      return next;
    },
    async removeProposal(hash) {
      await store({ proposals: get().proposals.filter((p) => p.hash !== hash) });
    },
  };
});

export const proposalsFor = (all: Proposal[], s: SavedSafe) => all.filter((p) => sameSafe(p, s.chain, s.address));
