import { ethers } from 'hardhat';

async function main() {
  for (const name of ['WalletRegistry', 'TokenRegistry', 'ProofChainRegistry']) {
    const c = await ethers.deployContract(name);
    await c.waitForDeployment();
    console.log(`${name}: ${await c.getAddress()}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
