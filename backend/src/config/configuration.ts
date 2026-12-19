/** Typed app configuration, read once from environment variables. */
const isProd = process.env.NODE_ENV === 'production';

const jwtSecret = process.env.JWT_SECRET;
if (isProd && (!jwtSecret || jwtSecret.startsWith('change-me'))) {
  throw new Error('JWT_SECRET must be set to a long random value in production');
}

/** First env var that holds a real URL (skips empty values and "YOUR_…" placeholders). */
const env = (...names: string[]) => {
  for (const n of names) {
    const v = process.env[n]?.trim();
    if (v && !/YOUR_/i.test(v)) return v;
  }
  return undefined;
};

/** Chainstack Global Node URL from CHAINSTACK_API_KEY (one key, every network). */
const chainstack = (host: string, path = '') => {
  const key = env('CHAINSTACK_API_KEY');
  return key ? `https://${host}.core.chainstack.com/${key}${path}` : undefined;
};

export default () => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  jwt: {
    secret: jwtSecret || 'dev-only-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '24h',
  },
  database: {
    type: (process.env.DB_TYPE ?? 'sqljs') as 'sqljs' | 'postgres',
    url: process.env.DATABASE_URL,
    // Auto-altering tables can drop data: on by default only outside production.
    synchronize: (process.env.DB_SYNC ?? (isProd ? 'false' : 'true')) === 'true',
  },
  // Same defaults as the mobile app (frontend/src/constants/chains.ts).
  rpc: {
    ethereum: process.env.ETH_RPC_URL || 'https://ethereum-rpc.publicnode.com',
    polygon: process.env.POLYGON_RPC_URL || 'https://polygon-bor-rpc.publicnode.com',
    bnb: process.env.BSC_RPC_URL || 'https://bsc-rpc.publicnode.com',
    avalanche: process.env.AVAX_RPC_URL || 'https://avalanche-c-chain-rpc.publicnode.com',
    arbitrum: process.env.ARBITRUM_RPC_URL || 'https://arbitrum-one-rpc.publicnode.com',
    optimism: process.env.OPTIMISM_RPC_URL || 'https://optimism-rpc.publicnode.com',
    base: process.env.BASE_RPC_URL || 'https://base-rpc.publicnode.com',
    // Testnets also accept the Chainstack-style names (ETHEREUM_SEPOLIA_RPC_URL, ...).
    // Order: explicit URL > Chainstack (CHAINSTACK_API_KEY) > free public node.
    sepolia: env('SEPOLIA_RPC_URL', 'ETHEREUM_SEPOLIA_RPC_URL') || chainstack('ethereum-sepolia') || 'https://ethereum-sepolia-rpc.publicnode.com',
    amoy: env('AMOY_RPC_URL', 'POLYGON_AMOY_RPC_URL') || chainstack('polygon-amoy') || 'https://polygon-amoy-bor-rpc.publicnode.com',
    'bnb-testnet': env('BSC_TESTNET_RPC_URL', 'BNB_TESTNET_RPC_URL') || chainstack('bsc-testnet') || 'https://bsc-testnet-rpc.publicnode.com',
    fuji: env('FUJI_RPC_URL', 'AVALANCHE_FUJI_RPC_URL') || chainstack('avalanche-fuji', '/ext/bc/C/rpc') || 'https://avalanche-fuji-c-chain-rpc.publicnode.com',
    'arbitrum-sepolia': env('ARBITRUM_SEPOLIA_RPC_URL') || chainstack('arbitrum-sepolia') || 'https://arbitrum-sepolia-rpc.publicnode.com',
    'base-sepolia': env('BASE_SEPOLIA_RPC_URL') || chainstack('base-sepolia') || 'https://base-sepolia-rpc.publicnode.com',
    besu: process.env.BESU_RPC_URL || 'http://127.0.0.1:8545',
  },
  // Backups on other providers, tried in order when the URL above fails. Same list as the apps.
  rpcFallback: {
    ethereum: ['https://eth.drpc.org', 'https://1rpc.io/eth'],
    polygon: ['https://polygon.drpc.org', 'https://1rpc.io/matic', 'https://polygon.gateway.tenderly.co'],
    bnb: ['https://bsc-dataseed.bnbchain.org'],
    avalanche: ['https://api.avax.network/ext/bc/C/rpc', 'https://avalanche.drpc.org'],
    arbitrum: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum.drpc.org'],
    optimism: ['https://mainnet.optimism.io', 'https://optimism.drpc.org'],
    base: ['https://mainnet.base.org', 'https://base.drpc.org'],
    sepolia: ['https://sepolia.gateway.tenderly.co', 'https://1rpc.io/sepolia'],
    amoy: ['https://polygon-amoy.drpc.org', 'https://polygon-amoy.gateway.tenderly.co'],
    'bnb-testnet': ['https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://bsc-testnet.drpc.org'],
    fuji: ['https://api.avax-test.network/ext/bc/C/rpc', 'https://avalanche-fuji.drpc.org'],
  },
  apiKeys: {
    coinmarketcap: process.env.COINMARKETCAP_API_KEY ?? '',
    coingecko: process.env.COINGECKO_API_KEY ?? '',
    etherscan: process.env.ETHERSCAN_API_KEY ?? '',
    nodereal: process.env.NODEREAL_API_KEY ?? '',
    blockchainCom: process.env.BLOCKCHAIN_COM_API_KEY ?? '',
  },
  ai: {
    // Claude (primary, with tools). The SDK reads ANTHROPIC_API_KEY itself.
    claudeModel: process.env.CLAUDE_MODEL || 'claude-opus-5-5',
    // Groq (fallback, answers only).
    groqKey: process.env.GROQ_API_KEY ?? '',
    // Any Groq chat model id (see console.groq.com/docs/models).
    groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  },
  proofRegistry: {
    chain: process.env.PROOF_REGISTRY_CHAIN ?? 'besu',
    address: process.env.PROOF_REGISTRY_ADDRESS ?? '',
  },
});
