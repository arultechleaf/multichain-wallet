# Networks

| Chain | Chain ID | Type |
|---|---|---|
| Ethereum | 1 | EVM |
| Polygon | 137 | EVM |
| BNB Smart Chain | 56 | EVM |
| Avalanche C-Chain | 43114 | EVM |
| Hyperledger Besu | 1337 (local) | EVM |

Defined in `frontend/src/constants/chains.ts and backend/src/blockchain/chains.ts`.

## BNB Smart Chain: mainnet and testnet

| Feature | Mainnet | Testnet |
|---|---|---|
| Chain ID | 56 | 97 |
| Coin | BNB (real value) | tBNB (free, no value) |
| Money required | Yes | No, use a faucet |
| Transactions | On-chain, move real funds | On-chain, move test coins only |
| Development testing | Possible, but costs real BNB | Recommended |
| App chain id | `bnb` | `bnb-testnet` |
| Explorer | https://bscscan.com | https://testnet.bscscan.com |
