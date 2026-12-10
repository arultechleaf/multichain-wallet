'use client';
import Link from 'next/link';

export default function Welcome() {
  return (
    <div className="space-y-6 text-center">
      <div>
        <h1 className="text-2xl font-bold">One wallet for every chain</h1>
        <p className="mt-2 text-sm text-muted">Ethereum, Bitcoin, Solana, Tron, BNB, Polygon, Avalanche, Arbitrum, Optimism, Base and testnets. Send, receive, swap cross-chain and anchor proofs.</p>
      </div>
      <div className="space-y-2">
        <Link href="/create" className="block rounded-xl bg-primary py-3 text-sm font-semibold text-white hover:bg-primary-dark">Create a new wallet</Link>
        <Link href="/import" className="block rounded-xl bg-tint py-3 text-sm font-semibold text-primary">I already have a recovery phrase</Link>
      </div>
    </div>
  );
}
