import { create } from 'zustand';
import { caip2 } from '../chains/caip';
import { adapterFor } from '../chains';
import { type Chain, getChain } from '../constants/chains';
import { kv } from '../services/kv';

/** A saved recipient. The label belongs to one chain: the same address elsewhere can be someone else's. */
export interface Contact {
  /** CAIP-2 chain id. */
  chain: string;
  address: string;
  label: string;
}

const KEY = 'pc.contacts';
const same = (chain: Chain, a: string, b: string) => (chain.family === 'evm' ? a.toLowerCase() === b.toLowerCase() : a === b);

interface State {
  items: Contact[];
  load: () => Promise<void>;
  /** Adds a contact, or renames it if the address is already saved for this chain. */
  save: (chainId: string, address: string, label: string) => Promise<void>;
  remove: (c: Contact) => Promise<void>;
}

export const useContacts = create<State>((set, get) => {
  const store = async (items: Contact[]) => {
    await kv.set(KEY, JSON.stringify(items));
    set({ items });
  };
  return {
    items: [],
    async load() {
      try {
        const items = JSON.parse((await kv.get(KEY)) ?? '[]');
        if (Array.isArray(items)) set({ items });
      } catch { /* unreadable: start empty */ }
    },
    async save(chainId, rawAddress, rawLabel) {
      const chain = getChain(chainId);
      const address = rawAddress.trim();
      const label = rawLabel.trim().slice(0, 40);
      if (!label) throw new Error('Enter a name');
      if (!adapterFor(chain).isValidAddress(address, chain)) throw new Error(`Not a valid ${chain.name} address`);
      const id = caip2(chain);
      const others = get().items.filter((c) => !(c.chain === id && same(chain, c.address, address)));
      await store([...others, { chain: id, address, label }].sort((a, b) => a.label.localeCompare(b.label)));
    },
    async remove(c) {
      await store(get().items.filter((x) => !(x.chain === c.chain && x.address === c.address)));
    },
  };
});

/** Contacts saved for one chain. */
export const contactsFor = (items: Contact[], chain: Chain) => items.filter((c) => c.chain === caip2(chain));
export const findContact = (items: Contact[], chain: Chain, address: string) =>
  contactsFor(items, chain).find((c) => same(chain, c.address, address.trim()));
