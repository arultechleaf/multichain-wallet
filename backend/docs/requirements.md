# Wallet requirements: status

Status of the RPC, cross-chain, security and operational requirements in this repository.
**Done** = in the web and mobile apps unless noted. **Partly** = the gap is stated. **Open** = not built.

## RPC and nodes

| Requirement | Status | Where / what is missing |
|---|---|---|
| Multi-provider failover | Done | Every chain has at least one backup on another provider. `src/chains/nodes.ts`; backend: `rpcFallback` in `configuration.ts` |
| Self-hosted nodes | Done | Settings > Network nodes. The user's node is used first, public nodes are the backup. Must be https (http only for localhost) |
| Sync status and latency | Done | Same screen: latency, latest block, blocks behind. A node about 1 minute behind (Bitcoin: 2 blocks) is used last |
| Trust confirmation for a third-party RPC | Partly | Asked once for every node the user adds, and the node must prove it serves the right network. There is no dApp connection yet, so no dApp can ask for one |

## Cross-chain standards

| Requirement | Status | Where / what is missing |
|---|---|---|
| CAIP-2 | Done | `src/chains/caip.ts`, for all supported chains. Also used to verify nodes and to key the address book |
| CAIP-25 | Open | Needs WalletConnect (below) |
| Isolated per-chain deployments | Done | Contracts are deployed per chain; there is no cross-chain messaging |

## Security

| Requirement | Status | Where / what is missing |
|---|---|---|
| Quarterly approval audits | Open | Swaps approve exact amounts only. There is no screen to list or revoke old approvals |
| Simulation, balance change, worst-case spend | Partly | Done for sending coins; a payment that would fail can't be signed. EVM and Solana run on a node; Bitcoin and Tron are checked against balance and fee. Swaps check the route's contract, amount and receiver, but are not simulated |
| Similar-address warnings | Done | Compares with own addresses, past transfers and the address book |
| Destination tag / memo checks | Not applicable | No supported chain requires one. Needed before adding XRP, Stellar, Cosmos or TON |
| Hardware wallets | Open | Needs Ledger / Trezor libraries and devices to test with |
| Multisig | Open | Needs a choice, e.g. Safe on EVM, native multisig on Bitcoin |
| MPC signing | Open | Needs a provider or library that supports ECDSA and Ed25519 |
| Institutional policy engine | Open | Must be enforced by MPC or multisig; a check inside the app alone can be bypassed |
| WalletConnect session hygiene | Open | Needs a Reown (WalletConnect) project id |

## Operations

| Requirement | Status | Where / what is missing |
|---|---|---|
| Notifications | Partly | Incoming payments and balance changes. No push message when a sent transaction confirms or fails |
| Idempotent broadcast | Done | `src/chains/broadcast.ts`, see below. `POST /transactions` returns the existing record on a retry |
| Address book with per-chain labels | Done | Settings > Address book, and on the Send screen. Stored on the device only |
| Portfolio indexing | Partly | Coins and tokens. No NFTs or staking positions |
| Swap and bridge, slippage, bridge risk | Done | Slippage choice on the Swap screen; cross-chain swaps name the bridge and its risks before signing |

## How sending avoids paying twice

1. A payment is signed once. Failover sends the same signed bytes to the next node.
2. Tapping twice joins the payment already in progress.
3. If a reply is lost, the wallet looks the transaction up by its hash.
4. If the result is still unknown, it says so and keeps the signed transaction. Retrying the same
   payment re-sends that transaction.

Limit: step 4 is kept in memory. After the app is closed or the page reloaded, check the explorer
before paying again. Token approvals and liquidity transactions do not use this path yet.
