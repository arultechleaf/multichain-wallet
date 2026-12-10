import { HardhatUserConfig } from 'hardhat/config';
import '@nomicfoundation/hardhat-toolbox';

// Read backend/.env (DEPLOYER_PRIVATE_KEY, RPC URLs) when it exists.
try { process.loadEnvFile('../.env'); } catch { /* no .env: use the shell's variables */ }

const accounts = process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [];

const config: HardhatUserConfig = {
  solidity: '0.8.24',
  networks: {
    besu: { url: process.env.BESU_RPC_URL ?? 'http://127.0.0.1:8545', chainId: 1337 },
    // BNB Smart Chain TESTNET only (test BNB, no real money).
    bscTestnet: { url: process.env.BSC_TESTNET_RPC_URL || process.env.BNB_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com', chainId: 97, accounts },
  },
};
export default config;
