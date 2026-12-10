export interface ChainInfo { id: string; chainId: number; name: string; symbol: string; explorer: string }

export const CHAINS: ChainInfo[] = [
  { id: 'ethereum', chainId: 1, name: 'Ethereum', symbol: 'ETH', explorer: 'https://etherscan.io' },
  { id: 'polygon', chainId: 137, name: 'Polygon', symbol: 'POL', explorer: 'https://polygonscan.com' },
  { id: 'bnb', chainId: 56, name: 'BNB Smart Chain', symbol: 'BNB', explorer: 'https://bscscan.com' },
  { id: 'avalanche', chainId: 43114, name: 'Avalanche C-Chain', symbol: 'AVAX', explorer: 'https://snowtrace.io' },
  { id: 'arbitrum', chainId: 42161, name: 'Arbitrum One', symbol: 'ETH', explorer: 'https://arbiscan.io' },
  { id: 'optimism', chainId: 10, name: 'Optimism', symbol: 'ETH', explorer: 'https://optimistic.etherscan.io' },
  { id: 'base', chainId: 8453, name: 'Base', symbol: 'ETH', explorer: 'https://basescan.org' },
  { id: 'sepolia', chainId: 11155111, name: 'Ethereum Sepolia', symbol: 'ETH', explorer: 'https://sepolia.etherscan.io' },
  { id: 'amoy', chainId: 80002, name: 'Polygon Amoy', symbol: 'POL', explorer: 'https://amoy.polygonscan.com' },
  { id: 'bnb-testnet', chainId: 97, name: 'BNB Testnet', symbol: 'tBNB', explorer: 'https://testnet.bscscan.com' },
  { id: 'fuji', chainId: 43113, name: 'Avalanche Fuji', symbol: 'AVAX', explorer: 'https://testnet.snowtrace.io' },
  { id: 'besu', chainId: 1337, name: 'Hyperledger Besu', symbol: 'ETH', explorer: '' },
];
