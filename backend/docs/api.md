# Backend API

Base URL: `http://<host>:3000/api`. Routes marked 🔒 need `Authorization: Bearer <accessToken>`.
Errors always look like `{ statusCode, message, path, timestamp }`.

## Auth (sign in with wallet)

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/auth/nonce` | `{ address }` | `{ nonce, message }` |
| POST | `/auth/verify` | `{ address, signature }` (signature of `message`) | `{ accessToken, user }` |

## Users

| Method | Path | Body |
|---|---|---|
| GET 🔒 | `/users/me` | |
| PATCH 🔒 | `/users/me` | `{ displayName? }` |

## Wallets (public addresses only)

| Method | Path | Body |
|---|---|---|
| GET 🔒 | `/wallets` | |
| POST 🔒 | `/wallets` | `{ address, chainId, label? }` |
| GET 🔒 | `/wallets/:id/balance` | |
| DELETE 🔒 | `/wallets/:id` | |

## Transactions

| Method | Path | Body |
|---|---|---|
| GET 🔒 | `/transactions` | |
| POST 🔒 | `/transactions` | `{ chainId, hash, from, to, value }` (value in wei) |
| POST 🔒 | `/transactions/:id/refresh` | re-checks status on-chain |

## Proofs

| Method | Path | Body |
|---|---|---|
| GET 🔒 | `/proofs` | |
| POST 🔒 | `/proofs` | `{ hash, label?, txHash? }` |
| GET 🔒 | `/proofs/:id` | |
| GET | `/proofs/verify/:hash` | public on-chain check (needs `PROOF_REGISTRY_ADDRESS`) |

## Other

| Method | Path | |
|---|---|---|
| GET | `/` | status (no `/api` prefix) |
| GET | `/chains` | supported networks |
