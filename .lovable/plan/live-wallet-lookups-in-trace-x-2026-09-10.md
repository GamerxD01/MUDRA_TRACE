# Live wallet lookups in TRACE-X

Right now every screen reads from built-in demo data. This adds a real mode: paste a real wallet address and TRACE-X pulls its actual balance, transactions, counterparties and token transfers from the live chain, then runs the same risk, flow-graph and attribution views on top of the real numbers.

## What you'll be able to do

- Paste a real Ethereum, BNB Chain or Polygon address and see its true balance, full transaction history, token transfers and first/last activity.
- Paste a real Tron address and see the same for Tron.
- Watch the tracing pipeline run against real data instead of a scripted animation.
- View the fund-flow graph built from the wallet's genuine counterparties, hop by hop.
- See exchange/VASP attribution matched against a built-in list of known exchange deposit addresses, with the evidence shown.
- Switch any time between **Demo mode** (the existing five showcase cases, untouched) and **Live mode**, with a clear badge on screen so it's never ambiguous which one you're looking at.

## What stays simulated even in live mode

Public chain data gives transactions and balances, not intelligence labels. So these remain estimated and will be labelled as such:

- Risk scores and laundering typologies — computed by our own rules from real transaction patterns (mixer-address hits, rapid hops, structuring, high-velocity bursts), not from a commercial risk database.
- Entity names beyond the known-address list we ship (major exchanges, Tornado Cash, well-known bridges).
- Sanctions/darknet flags.

Bitcoin and Solana aren't covered by either key, so they stay demo-only until you add a source for them.

## Technical approach

- Store `ETHERSCAN_API_KEY` and `TRONGRID_API_KEY` as project secrets; all calls happen server-side so the keys never reach the browser.
- Etherscan V2 multichain endpoint (`api.etherscan.io/v2/api` with `chainid`) covers Ethereum (1), BNB Chain (56) and Polygon (137) on one key. TronGrid REST covers Tron.
- New server functions in `src/lib/intel/chain.functions.ts`: `lookupWallet` (balance, tx count, first/last seen), `fetchTransactions` (normal + internal + ERC-20/TRC-20, normalised to the existing `Transaction` type), `buildGraph` (counterparty aggregation to depth 2–3, mapped to `GraphNode`/`GraphEdge`).
- Server-only adapters in `src/lib/intel/providers/*.server.ts` implementing the existing `BlockchainIntelligenceProvider` contract, one per provider, with rate-limit backoff and error fallbacks.
- A curated `known-addresses.ts` (exchange hot/deposit wallets, mixers, bridges) drives attribution and entity labelling; scoring reuses the current attribution evidence structure.
- Risk scoring moves into `src/lib/intel/risk.ts` so demo and live cases score through the same rules.
- A `mode` flag in the existing store switches every page between fixture data and live results; live results are cached in memory per address so navigating between pages doesn't re-hit the API.
- New Investigation dialog gains real pipeline stages tied to actual request progress, plus clear error states for invalid addresses, rate limits and unsupported chains.

## Steps

1. Save the two API keys as secrets.
2. Build the provider adapters and normalisers.
3. Add the server functions and in-memory cache.
4. Add the mode switch and live/demo badge to the shell and store.
5. Wire wallet, transactions, graph, attribution, risk, cross-chain and entities to read from whichever mode is active.
6. Rework the New Investigation pipeline to drive real lookups.
7. Verify end-to-end with a real high-traffic address on each supported chain.
