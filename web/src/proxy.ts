import { NextRequest, NextResponse } from 'next/server';

/**
 * Strict Content-Security-Policy with a fresh nonce per request: only Next.js's own scripts
 * (which get the nonce) can run. An injected <script> or a script from another site is blocked,
 * which is what keeps the encrypted vault in localStorage safe from XSS.
 * Plain http is allowed to localhost only, for a node the user runs on this computer.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';
  const apiOrigin = (() => { try { return new URL(api).origin; } catch { return ''; } })();

  const csp = `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''};
    style-src 'self' 'unsafe-inline';
    img-src 'self' data: blob: https://*.walletconnect.com https://*.reown.com;
    font-src 'self';
    connect-src 'self' https://*.li.quest https://*.onrender.com https://*.reown.com https://*.walletconnect.com https://*.walletconnect.org https://1rpc.io https://amoy.polygonscan.com https://api.avax-test.network https://api.avax.network https://api.binance.com https://api.coingecko.com https://api.devnet.solana.com https://api.etherscan.io https://api.mainnet-beta.solana.com https://api.nileex.io https://api.trongrid.io https://api.tronstack.io https://arb1.arbitrum.io https://arbiscan.io https://arbitrum-one-rpc.publicnode.com https://arbitrum.drpc.org https://avalanche-c-chain-rpc.publicnode.com https://avalanche-fuji-c-chain-rpc.publicnode.com https://avalanche-fuji.drpc.org https://avalanche.drpc.org https://base-rpc.publicnode.com https://base.drpc.org https://basescan.org https://blockstream.info https://bsc-dataseed.bnbchain.org https://bsc-rpc.publicnode.com https://bsc-testnet-rpc.publicnode.com https://bsc-testnet.bnbchain.org https://bsc-testnet.drpc.org https://bscscan.com https://cdn.jsdelivr.net https://chainagnostic.org https://cloud.google.com https://coinfaucet.eu https://core.app https://data-api.binance.vision https://data-seed-prebsc-1-s1.bnbchain.org https://eth-sepolia.api.onfinality.io https://eth-sepolia.blockscout.com https://eth.drpc.org https://ethereum-rpc.publicnode.com https://ethereum-sepolia-rpc.publicnode.com https://etherscan.io https://faucet.chainstack.com https://faucet.polygon.technology https://faucet.quicknode.com https://faucet.solana.com https://icons.llamao.fi https://li.quest https://mainnet.base.org https://mainnet.optimism.io https://mempool.emzy.de https://mempool.space https://multichain-wallet.onrender.com https://nile.trongrid.io https://nile.tronscan.org https://nileex.io https://node.example.com https://open.er-api.com https://optimism-rpc.publicnode.com https://optimism.drpc.org https://optimistic.etherscan.io https://polygon-amoy-bor-rpc.publicnode.com https://polygon-amoy.api.onfinality.io https://polygon-amoy.drpc.org https://polygon-amoy.gateway.tenderly.co https://polygon-bor-rpc.publicnode.com https://polygon.drpc.org https://polygon.gateway.tenderly.co https://polygonscan.com https://rpc.mevblocker.io https://sepolia.etherscan.io https://sepolia.gateway.tenderly.co https://snowtrace.io https://solana-devnet.api.onfinality.io https://solana-rpc.publicnode.com https://solscan.io https://testnet.bscscan.com https://testnet.snowtrace.io https://thirdweb.com https://tron-rpc.publicnode.com https://tronscan.org https://www.alchemy.com wss://*.reown.com wss://*.walletconnect.com wss://*.walletconnect.org;
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
    worker-src 'self' blob:;
  `.replace(/\s{2,}/g, ' ').trim();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icon.png|wallet.png).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
