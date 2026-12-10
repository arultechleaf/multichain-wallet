import 'reflect-metadata';
import { join } from 'path';
import { DataSource, DataSourceOptions } from 'typeorm';
import { User } from '../src/modules/users/user.entity';
import { Wallet } from '../src/modules/wallets/wallet.entity';
import { Transaction } from '../src/modules/transactions/transaction.entity';
import { Proof } from '../src/modules/proofs/proof.entity';

const entities = [User, Wallet, Transaction, Proof];
const migrations = [join(__dirname, 'migrations', '*.{ts,js}')];
const synchronize = (process.env.DB_SYNC ?? 'true') === 'true';

/**
 * DB_TYPE=postgres + DATABASE_URL for production.
 * Default: a local SQLite file (database/proofchain.sqlite), no server needed.
 */
export const dataSourceOptions: DataSourceOptions =
  process.env.DB_TYPE === 'postgres'
    ? { type: 'postgres', url: process.env.DATABASE_URL, entities, migrations, synchronize }
    : { type: 'sqljs', location: join(process.cwd(), 'database', 'proofchain.sqlite'), autoSave: true, entities, migrations, synchronize };

/** Used by the TypeORM CLI: npm run migration:generate / migration:run */
export default new DataSource(dataSourceOptions);
