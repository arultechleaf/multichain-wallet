# ProofChain Wallet — Web (Next.js)

Browser version of the mobile app. It uses the same NestJS backend and the same chain code (`src/chains`, copied from `frontend/src/chains`).

## Run

```bash
cd backend && npm run start:dev      # API on http://localhost:3000/api
cd web
cp .env.example .env.local           # set NEXT_PUBLIC_API_URL if the backend is elsewhere
npm install
npm run dev                          # http://localhost:3002
```

## Security model

- The recovery phrase is encrypted in the browser with AES-GCM. The key comes from your password through PBKDF2-SHA256 with 600k iterations. Only the ciphertext is stored, in `localStorage` under `pc.vault`.
- Decrypted phrases stay in memory only. Reloading the page, pressing Lock, or 5 minutes without activity locks the wallet (a refresh does not; closing the tab does).
- Every send, swap, proof anchor and secret reveal asks for the password again.
- The backend receives only public addresses and a signed login nonce. The JWT is kept in memory.

## Pages

| Route | What |
|---|---|
| `/welcome` `/create` `/import` `/unlock` | Onboarding |
| `/dashboard` | Balance, price chart, tokens, recent activity |
| `/send` `/receive` | Transfers and QR (`/send?to=…&amount=…` is prefilled) |
| `/swap` | Same-chain and cross-chain swaps through LI.FI, plus Uniswap on Sepolia (`/swap?toChain=bitcoin&to=BTC&fromToken=ETH&amount=0.1`) |
| `/market` `/token/[id]` | Global top-token market list and coin detail |
| `/live-data` | Native mainnet coin prices and 1-year chart |
| `/activity` `/proofs` `/settings` `/assistant` | History, proofs, wallets and preferences, AI assistant |

When you change chain code in `frontend/src/chains`, copy it to `web/src/chains`.
