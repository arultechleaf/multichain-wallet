import 'reflect-metadata';
import dataSource from '../data-source';
import { User } from '../../src/modules/users/user.entity';
import { Wallet } from '../../src/modules/wallets/wallet.entity';

/** Adds a demo user (Hardhat account #0) with one watched wallet. */
async function seed() {
  await dataSource.initialize();
  const address = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
  const users = dataSource.getRepository(User);
  const user = (await users.findOne({ where: { address } })) ?? (await users.save(users.create({ address, nonce: null, displayName: 'Demo' })));
  const wallets = dataSource.getRepository(Wallet);
  if (!(await wallets.findOne({ where: { userId: user.id, address, chainId: 'besu' } }))) {
    await wallets.save(wallets.create({ userId: user.id, address, chainId: 'besu', label: 'Demo wallet' }));
  }
  console.log('Seeded demo user', user.id);
  await dataSource.destroy();
}
seed().catch((e) => { console.error(e); process.exit(1); });
