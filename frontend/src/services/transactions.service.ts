import { api } from './api';

export interface TxRecord {
  id: string;
  chainId: string;
  hash: string;
  from: string;
  to: string;
  value: string;
  status: 'pending' | 'confirmed' | 'failed' | 'not_found';
  createdAt: string;
}

export const transactionsService = {
  list: () => api<TxRecord[]>('/transactions'),
  record: (tx: Pick<TxRecord, 'chainId' | 'hash' | 'from' | 'to' | 'value'>) => api<TxRecord>('/transactions', { body: tx }),
  /** On-chain history via the backend (its explorer API keys stay server-side). */
  history: (chainId: string, address: string) =>
    api<{ hash: string; direction: 'in' | 'out'; amount: string; counterparty: string; timestamp: number; status: 'confirmed' | 'failed' }[]>(
      `/history/${encodeURIComponent(chainId)}/${encodeURIComponent(address)}`,
    ),
  refresh: (id: string) => api<TxRecord>(`/transactions/${id}/refresh`, { method: 'POST' }),
};
