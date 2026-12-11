export type Family = 'evm' | 'bitcoin' | 'solana' | 'tron';

export interface Chain {
  id: string;
  family: Family;
  name: string;
  symbol: string;
  decimals: number;
  /** CoinGecko id used for the USD price (testnets show the mainnet coin's price). */
  coingeckoId?: string;
  /** JSON-RPC URL (EVM, Solana) or REST API base (Bitcoin: mempool.space-style, Tron: TronGrid). */
  rpcUrl: string;
  /** Backup nodes run by other providers, tried in order when rpcUrl fails or rate-limits. */
  fallbackRpcUrls?: string[];
  /** Transaction link; `{hash}` is replaced. Empty when the chain has no explorer. */
  txUrl: string;
  /** Address page on the explorer; `{address}` is replaced. */
  addressUrl?: string;
  /** EVM chain id (EVM only). */
  chainId?: number;
  testnet?: boolean;
}

/**
 * Endpoints. Each can be overridden in frontend/.env (e.g. with an Alchemy / Infura / Helius URL + API key).
 * Expo only inlines EXPO_PUBLIC_* vars accessed statically, so each one is written out here.
 */
const URL = {
  ethereum: process.env.EXPO_PUBLIC_ETH_RPC_URL || 'https://ethereum-rpc.publicnode.com',
  polygon: process.env.EXPO_PUBLIC_POLYGON_RPC_URL || 'https://polygon-bor-rpc.publicnode.com',
  bnb: process.env.EXPO_PUBLIC_BSC_RPC_URL || 'https://bsc-rpc.publicnode.com',
  avalanche: process.env.EXPO_PUBLIC_AVAX_RPC_URL || 'https://avalanche-c-chain-rpc.publicnode.com',
  arbitrum: process.env.EXPO_PUBLIC_ARBITRUM_RPC_URL || 'https://arbitrum-one-rpc.publicnode.com',
  optimism: process.env.EXPO_PUBLIC_OPTIMISM_RPC_URL || 'https://optimism-rpc.publicnode.com',
  base: process.env.EXPO_PUBLIC_BASE_RPC_URL || 'https://base-rpc.publicnode.com',
  bitcoin: process.env.EXPO_PUBLIC_BTC_API_URL || 'https://mempool.space/api',
  solana: process.env.EXPO_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
  tron: process.env.EXPO_PUBLIC_TRON_API_URL || 'https://api.trongrid.io',
  sepolia: process.env.EXPO_PUBLIC_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
  amoy: process.env.EXPO_PUBLIC_AMOY_RPC_URL || 'https://polygon-amoy-bor-rpc.publicnode.com',
  bnbTestnet: process.env.EXPO_PUBLIC_BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com',
  fuji: process.env.EXPO_PUBLIC_FUJI_RPC_URL || 'https://avalanche-fuji-c-chain-rpc.publicnode.com',
  bitcoinTestnet: process.env.EXPO_PUBLIC_BTC_TESTNET_API_URL || 'https://mempool.space/testnet4/api',
  bitcoinTestnet3: process.env.EXPO_PUBLIC_BTC_TESTNET3_API_URL || 'https://mempool.space/testnet/api',
  solanaDevnet: process.env.EXPO_PUBLIC_SOLANA_DEVNET_RPC_URL || 'https://api.devnet.solana.com',
  tronNile: process.env.EXPO_PUBLIC_TRON_NILE_API_URL || 'https://nile.trongrid.io',
};

/** Backup nodes on other providers' domains (some mobile networks block a single provider). */
const FALLBACK: Record<string, string[]> = {
  ethereum: ['https://eth.drpc.org', 'https://1rpc.io/eth'],
  polygon: ['https://polygon.drpc.org', 'https://1rpc.io/matic', 'https://polygon.gateway.tenderly.co'],
  bnb: ['https://bsc-dataseed.bnbchain.org'],
  avalanche: ['https://api.avax.network/ext/bc/C/rpc', 'https://avalanche.drpc.org'],
  arbitrum: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum.drpc.org'],
  optimism: ['https://mainnet.optimism.io', 'https://optimism.drpc.org'],
  base: ['https://mainnet.base.org', 'https://base.drpc.org'],
  sepolia: ['https://sepolia.gateway.tenderly.co', 'https://1rpc.io/sepolia', 'https://eth-sepolia.api.onfinality.io/public'],
  amoy: ['https://polygon-amoy.drpc.org', 'https://polygon-amoy.gateway.tenderly.co', 'https://polygon-amoy.api.onfinality.io/public'],
  'bnb-testnet': ['https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://bsc-testnet.drpc.org', 'https://bsc-testnet.bnbchain.org'],
  bitcoin: ['https://blockstream.info/api'],
  'bitcoin-testnet': ['https://mempool.emzy.de/testnet4/api'],
  'bitcoin-testnet3': ['https://blockstream.info/testnet/api'],
  solana: ['https://solana-rpc.publicnode.com'],
  'solana-devnet': ['https://solana-devnet.api.onfinality.io/public'],
  tron: ['https://tron-rpc.publicnode.com', 'https://api.tronstack.io'],
  'tron-nile': ['https://api.nileex.io'],
  fuji: ['https://api.avax-test.network/ext/bc/C/rpc', 'https://avalanche-fuji.drpc.org'],
};

const evm = (id: string, chainId: number, name: string, symbol: string, coingeckoId: string | undefined, rpcUrl: string, explorer: string, testnet?: boolean): Chain => ({
  id, family: 'evm', chainId, name, symbol, decimals: 18, coingeckoId, rpcUrl, fallbackRpcUrls: FALLBACK[id], txUrl: explorer ? `${explorer}/tx/{hash}` : '', addressUrl: explorer ? `${explorer}/address/{address}` : '', testnet,
});

export const CHAINS: Chain[] = [
  evm('ethereum', 1, 'Ethereum', 'ETH', 'ethereum', URL.ethereum, 'https://etherscan.io'),
  { id: 'bitcoin', family: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', decimals: 8, coingeckoId: 'bitcoin', rpcUrl: URL.bitcoin, fallbackRpcUrls: FALLBACK.bitcoin, txUrl: 'https://mempool.space/tx/{hash}', addressUrl: 'https://mempool.space/address/{address}' },
  { id: 'solana', family: 'solana', name: 'Solana', symbol: 'SOL', decimals: 9, coingeckoId: 'solana', rpcUrl: URL.solana, fallbackRpcUrls: FALLBACK.solana, txUrl: 'https://solscan.io/tx/{hash}', addressUrl: 'https://solscan.io/account/{address}' },
  { id: 'tron', family: 'tron', name: 'Tron', symbol: 'TRX', decimals: 6, coingeckoId: 'tron', rpcUrl: URL.tron, fallbackRpcUrls: FALLBACK.tron, txUrl: 'https://tronscan.org/#/transaction/{hash}', addressUrl: 'https://tronscan.org/#/address/{address}' },
  evm('polygon', 137, 'Polygon', 'POL', 'polygon-ecosystem-token', URL.polygon, 'https://polygonscan.com'),
  evm('bnb', 56, 'BNB Smart Chain', 'BNB', 'binancecoin', URL.bnb, 'https://bscscan.com'),
  evm('avalanche', 43114, 'Avalanche', 'AVAX', 'avalanche-2', URL.avalanche, 'https://snowtrace.io'),
  evm('arbitrum', 42161, 'Arbitrum One', 'ETH', 'ethereum', URL.arbitrum, 'https://arbiscan.io'),
  evm('optimism', 10, 'Optimism', 'ETH', 'ethereum', URL.optimism, 'https://optimistic.etherscan.io'),
  evm('base', 8453, 'Base', 'ETH', 'ethereum', URL.base, 'https://basescan.org'),
  // Testnets (free test coins from faucets)
  evm('sepolia', 11155111, 'Ethereum Sepolia', 'ETH', 'ethereum', URL.sepolia, 'https://sepolia.etherscan.io', true),
  evm('amoy', 80002, 'Polygon Amoy', 'POL', 'polygon-ecosystem-token', URL.amoy, 'https://amoy.polygonscan.com', true),
  evm('bnb-testnet', 97, 'BNB Testnet', 'tBNB', 'binancecoin', URL.bnbTestnet, 'https://testnet.bscscan.com', true),
  evm('fuji', 43113, 'Avalanche Fuji', 'AVAX', 'avalanche-2', URL.fuji, 'https://testnet.snowtrace.io', true),
  { id: 'bitcoin-testnet', family: 'bitcoin', name: 'Bitcoin Testnet4', symbol: 'tBTC', decimals: 8, coingeckoId: 'bitcoin', rpcUrl: URL.bitcoinTestnet, fallbackRpcUrls: FALLBACK['bitcoin-testnet'], txUrl: 'https://mempool.space/testnet4/tx/{hash}', addressUrl: 'https://mempool.space/testnet4/address/{address}', testnet: true },
  // Many faucets still pay out on the older Testnet3; same tb1… address as Testnet4.
  { id: 'bitcoin-testnet3', family: 'bitcoin', name: 'Bitcoin Testnet3', symbol: 'tBTC', decimals: 8, coingeckoId: 'bitcoin', rpcUrl: URL.bitcoinTestnet3, fallbackRpcUrls: FALLBACK['bitcoin-testnet3'], txUrl: 'https://mempool.space/testnet/tx/{hash}', addressUrl: 'https://mempool.space/testnet/address/{address}', testnet: true },
  { id: 'solana-devnet', family: 'solana', name: 'Solana Devnet', symbol: 'SOL', decimals: 9, coingeckoId: 'solana', rpcUrl: URL.solanaDevnet, fallbackRpcUrls: FALLBACK['solana-devnet'], txUrl: 'https://solscan.io/tx/{hash}?cluster=devnet', addressUrl: 'https://solscan.io/account/{address}?cluster=devnet', testnet: true },
  { id: 'tron-nile', family: 'tron', name: 'Tron Nile', symbol: 'TRX', decimals: 6, coingeckoId: 'tron', rpcUrl: URL.tronNile, fallbackRpcUrls: FALLBACK['tron-nile'], txUrl: 'https://nile.tronscan.org/#/transaction/{hash}', addressUrl: 'https://nile.tronscan.org/#/address/{address}', testnet: true },
];

export const getChain = (id: string) => {
  const c = CHAINS.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown chain: ${id}`);
  return c;
};

export const txLink = (chain: Chain, hash: string) => (chain.txUrl ? chain.txUrl.replace('{hash}', hash) : '');
export const addressLink = (chain: Chain, address: string) => (chain.addressUrl ? chain.addressUrl.replace('{address}', address) : '');
