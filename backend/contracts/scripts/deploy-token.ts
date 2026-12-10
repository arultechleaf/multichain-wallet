/**
 * Deploys SimpleToken (BEP-20) on BNB Smart Chain TESTNET (chain 97). The whole supply goes to the deployer.
 *
 *   npm run deploy:token
 *
 * Settings (backend/.env or the shell): DEPLOYER_PRIVATE_KEY (required),
 * TOKEN_NAME, TOKEN_SYMBOL, TOKEN_SUPPLY, TOKEN_DECIMALS.
 */
import { ethers, network } from 'hardhat';

const BNB_TESTNET = 97;

async function main() {
  if (network.config.chainId !== BNB_TESTNET) {
    throw new Error(`Refusing to deploy on "${network.name}": BNB Testnet only. Run: npm run deploy:token`);
  }
  const name = process.env.TOKEN_NAME || 'My Test Token';
  const symbol = process.env.TOKEN_SYMBOL || 'MTT';
  const decimals = Number(process.env.TOKEN_DECIMALS || 18);
  const supply = process.env.TOKEN_SUPPLY || '1000000';

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error('Set DEPLOYER_PRIVATE_KEY in backend/.env (the account that pays the fee and receives the supply)');

  const args = [name, symbol, decimals, ethers.parseUnits(supply, decimals)] as const;
  const factory = await ethers.getContractFactory('SimpleToken');
  const gas = await ethers.provider.estimateGas({ ...(await factory.getDeployTransaction(...args)), from: deployer.address });
  const fee = gas * ((await ethers.provider.getFeeData()).gasPrice ?? 0n);
  const balance = await ethers.provider.getBalance(deployer.address);

  console.log(`Network:  BNB Testnet (chain ${BNB_TESTNET})`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Balance:  ${ethers.formatEther(balance)} tBNB`);
  console.log(`Token:    ${supply} ${symbol} ("${name}"), ${decimals} decimals`);
  console.log(`Est. fee: ${ethers.formatEther(fee)} tBNB`);
  if (balance < fee) throw new Error('Not enough tBNB to pay the fee: get test BNB from a faucet first');

  const token = await factory.deploy(...args);
  console.log(`Deploying... tx ${token.deploymentTransaction()?.hash}`);
  await token.waitForDeployment();
  const address = await token.getAddress();
  console.log(`Token address: ${address}`);
  console.log(`BscScan: https://testnet.bscscan.com/token/${address}`);
}

main().catch((e) => {
  console.error(e.shortMessage ?? e.message ?? e);
  process.exitCode = 1;
});
