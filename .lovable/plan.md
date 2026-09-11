# Expand VASP / custodian attribution list

The curated `known-addresses.ts` currently covers Binance, Coinbase, Kraken, OKX, Bybit, HTX, Gate.io, KuCoin, Gemini, Poloniex, Tornado Cash, generic cross-chain bridges, DEX routers, Tether USDT (TRC-20), and generic Binance/HTX on Tron.

This work adds more major centralized exchanges and stablecoin custodians whose hot / treasury addresses are publicly documented, so live traces can attribute flows to them and compute proximity risk.

## What will be added

- Additional **EVM mainnet** exchange hot/deposit wallets:
  - Crypto.com
  - Bitfinex
  - Bitstamp
  - MEXC
  - LBank
  - WhiteBIT
  - Upbit
  - Deribit
  - Bithumb
- Stablecoin / custodial treasury addresses:
  - Tether Treasury (Ethereum)
  - Circle USDC Treasury / Mint (Ethereum)
- Where reliable public addresses exist for the same entity on **Tron**, add them there too.
- Self-custodial wallets such as Trust Wallet, MetaMask, and Phantom do not publish fixed service addresses, so they cannot be attributed this way; they will be listed as an explanation in the UI copy instead.

## What will not change

- No schema migration is required; attribution is a runtime lookup in `src/lib/intel/known-addresses.ts`.
- The existing risk/KYC metadata shape (`risk`, `kyc`, `role`, `type`, `entityId`) stays the same.
- Demo/seeded data remains removed; all attribution still comes from the curated list applied to live chain data.

## Steps

1. Research and collect public attribution addresses from curated sources (exchange transparency reports, Etherscan entity tags, open attribution repositories such as `eth-labels` / `graphsense-tagpacks` / official exchange proof-of-reserves pages).
2. Validate each address format for Ethereum/Tron and de-duplicate against addresses already in `known-addresses.ts`.
3. Add the new address groups to `src/lib/intel/known-addresses.ts` with appropriate `name`, `entityId`, `type: "VASP" | "Custodial Wallet"`, `role: "hot" | "deposit"`, `risk`, and `kyc` values consistent with existing entries.
4. Update `lookupKnown` if any non-EVM case-normalization is needed for the new addresses.
5. Add a short comment block in `known-addresses.ts` listing sources and last-updated date.
6. Verify a live trace that touches one of the newly-added exchange deposit addresses shows the correct entity name, evidence, and risk in:
   - Wallet / case summary
   - Transactions table
   - Graph node labels
   - Entity Intelligence list
7. Run TypeScript check and a smoke Playwright run on the dashboard and a live trace result page.
8. Update any user-facing copy that claims the system cannot identify certain exchanges if it now can.

## Acceptance

- `known-addresses.ts` contains at least the new entities above with verified public addresses.
- A live trace that has a counterparty matching one of the new addresses displays the entity name and correct risk/KYC metadata.
- Build and browser smoke tests pass with no console errors.
