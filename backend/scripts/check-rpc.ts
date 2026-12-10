/**
 * Checks that the BNB Testnet RPC answers and is really chain 97.
 *   npm run check:rpc
 * URL: BSC_TESTNET_RPC_URL or BNB_TESTNET_RPC_URL from backend/.env, else the free public node.
 */
import { JsonRpcProvider } from 'ethers';

try { process.loadEnvFile('.env'); } catch { /* no .env: use the shell's variables */ }

const EXPECTED_CHAIN_ID = 97n;

async function main() {
  const url = process.env.BSC_TESTNET_RPC_URL || process.env.BNB_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
  // Show only the host: the rest of an RPC URL often contains an API key.
  console.log('RPC:', new URL(url).host);

  const provider = new JsonRpcProvider(url, undefined, { staticNetwork: true });
  const [network, block] = await Promise.all([provider.getNetwork(), provider.getBlockNumber()]);

  console.log('Chain ID:', network.chainId.toString());
  console.log('Latest block:', block);
  if (network.chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(`Expected BNB Testnet (chain ${EXPECTED_CHAIN_ID}), got chain ${network.chainId}`);
  }
  console.log('OK: BNB Testnet RPC is working');
  provider.destroy();
}

main().catch((e) => {
  console.error('RPC check failed:', e.shortMessage ?? e.message ?? e);
  process.exitCode = 1;
});
