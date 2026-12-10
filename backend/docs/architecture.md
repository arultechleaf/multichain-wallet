# Architecture

## frontend/ (Expo)

- `app/`: routes. `(auth)` = create / import / unlock, `(tabs)` = home / activity / proofs / settings, plus `send` and `receive`.
- `src/services/`: `api.ts` and `*.service.ts` call the backend; `wallet`, `chain`, `secure-storage`, `biometric` run on-device.
- `src/store/` (Zustand), `src/hooks/`, `src/components/`, `src/constants/`, `src/utils/`.

The recovery phrase stays in the device keychain. Transactions are signed on the phone and sent straight to the chain's RPC.

## backend/ (NestJS)

- `src/modules/`: `auth`, `users`, `wallets`, `transactions`, `proofs`, each with controller, service, entity and DTOs.
- `src/common/`: JWT guard, error filter, logging interceptor.
- `src/blockchain/`: RPC providers and the ProofChainRegistry ABI.
- `src/config/`: typed settings from `.env`.
- `database/`: TypeORM data source (SQLite file by default, PostgreSQL with `DB_TYPE=postgres`), migrations, seeds.
- `contracts/`: Solidity (WalletRegistry, TokenRegistry, ProofChainRegistry) with Hardhat.
- `wallet-core/`: Rust crypto (BIP39, BIP32, secp256k1, AES-GCM) for future native bindings.

The backend never receives private keys. Users sign in by signing a one-time nonce.

## Flow

1. App creates or imports a wallet locally.
2. App signs `/auth/nonce` message, gets a JWT from `/auth/verify`.
3. Sends: signed on-device, broadcast via RPC, then recorded with `POST /transactions`.
4. Proofs: text is hashed on-device, optionally anchored with `ProofChainRegistry.anchor`, then saved with `POST /proofs`.
