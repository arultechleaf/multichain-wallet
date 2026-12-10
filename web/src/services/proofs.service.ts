import { keccak256, toUtf8Bytes } from 'ethers';
import { api } from './api';

export interface ProofRecord { id: string; hash: string; label: string | null; txHash: string | null; createdAt: string }

export const proofsService = {
  hashText: (text: string) => keccak256(toUtf8Bytes(text)),
  list: () => api<ProofRecord[]>('/proofs'),
  create: (body: { hash: string; label?: string; txHash?: string }) => api<ProofRecord>('/proofs', { body }),
  verify: (hash: string) => api<{ exists: boolean; submitter: string; timestamp: number }>(`/proofs/verify/${hash}`),
};
