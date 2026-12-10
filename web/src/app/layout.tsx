import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import './globals.css';

export const metadata: Metadata = {
  title: 'ProofChain Wallet',
  description: 'Non-custodial multichain wallet: Ethereum, Bitcoin, Solana, Tron and more.',
};

export const viewport: Viewport = { themeColor: '#6d4aff', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render per request so every page gets the CSP nonce from src/proxy.ts.
  await connection();
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
