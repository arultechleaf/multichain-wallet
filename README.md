# ProofChain Wallet

Non-custodial multichain wallet (Ethereum, Polygon, BNB, Avalanche, Hyperledger Besu) with on-chain document proofs.

```
proofchain-wallet/
├── frontend/   Mobile app: React Native + Expo Router
└── backend/    API: NestJS + TypeORM
    ├── src/          API source code (modules, common, config, blockchain)
    ├── database/     data source, migrations, seeds
    ├── contracts/    Solidity smart contracts (Hardhat)
    ├── wallet-core/  Rust cryptography library
    └── docs/         architecture, security, API, networks
```

Frontend and backend are independent projects, each with its own `node_modules`.

## Backend

```bash
cd backend
npm install
cp .env.example .env    # then edit
npm run start:dev       # API on http://localhost:3000
```

Contracts and Rust core:

```bash
cd backend/contracts && npm install && npm test
cd backend/wallet-core && cargo test
```

## Frontend

```bash
cd frontend
npm install
npm start               # Expo; scan the QR code with Expo Go
```

See [backend/docs](backend/docs) for details, and [requirements.md](backend/docs/requirements.md) for what is and is not built yet.
