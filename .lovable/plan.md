# PublicAML as the primary data source for Bitcoin, Ethereum, BNB Chain and Tron

All endpoints were checked live before planning. Confirmed working today:
address history, counterparties, entity lookup, cluster members, address
enrichment (risk score, cluster, counterparties), address flows, dataset
freshness, the risk-category reference list, and the service health/stats
pages. Two corrections found by checking: enrichment expects
`wallet_address` (not `address`), and swap-through needs a transaction
hash, not an address — so swap-through is dropped from scope.

## What changes for the investigator

- Traces on Bitcoin, Ethereum, BNB Chain and Tron are powered by PublicAML's
  own dataset: transaction history, who the wallet deals with, and which
  named entity or cluster owns an address.
- If PublicAML is slow or unavailable, the trace silently falls back to the
  current providers and still completes. It is never a hard dependency.
- Polygon is untouched and keeps working exactly as today.
- Solana shows a clearly-marked "Demo data" badge everywhere it appears
  (wallet page, case page, graph), because no live source covers it right now.
- The dashboard chain-health tile also reports PublicAML's own status.
- Settings shows when the PublicAML dataset was last updated.

## Build steps

1. **New client** `src/lib/intel/live/publicaml.server.ts`: typed wrappers for
   address-transactions, counterparties, entities, cluster-mappings, enrich,
   address-flows, feed-stats, risk-labels, health/stats. Shared POST helper
   with a 20s timeout, one retry, and chain mapping
   (Bitcoin→BTC, Ethereum→ETH, BNB Chain→BSC, Tron→TRON).

2. **History** in `provider.server.ts`: for those four chains, `fetchWallet`
   first tries PublicAML and maps `transactions[]` into the existing
   `LiveTransfer` shape (`tx_hash`, `timestamp`, `from_address`,
   `to_address`, `value`, `symbol` with a native fallback, `block_number`,
   `edge_type`→`native`/`token`/`internal`). Balance and native price keep
   their current sources. On any error or empty result it falls through to
   the existing Alchemy/Etherscan/TronGrid/mempool.space code, which stays
   in place. `LiveWalletPayload` gains `source: "publicaml" | "direct" | "demo"`.

3. **Attribution**: when a payload carries a cluster id, resolve it through
   entities + cluster-mappings and merge the label/category/sanction status
   into the existing known-address lookup path, so `candidateFrom()`,
   `candidateConfidence()` and `canonicalNearestVasp()` consume the same
   `VaspCandidate` shape as today. For Bitcoin this replaces the local
   co-spend clustering when PublicAML answers; Polygon keeps the local dataset.

4. **Counterparties**: feed `/v1/counterparties` summary and value split into
   the existing fan-in/fan-out, layering and cash-out checks in
   `detectTypologies()`; add a PublicAML risk signal from enrich's `aml_score`
   with its own `weightSource` (published prior, cited to PublicAML) and a
   FATF category chosen against the fetched risk-label list.

5. **Solana demo mode**: `fetchWallet("Solana", …)` returns a seeded synthetic
   payload with `source: "demo"` when the RPC fails; a red "Demo data" badge
   renders on the wallet page, case page and graph header. Note in
   `roadmap.md` that Solana needs a dedicated RPC provider.

6. **Health and freshness**: add PublicAML as a probed source in
   `health.server.ts` (health + stats) and show dataset freshness from
   feed-stats in Settings. Record the per-chain data source
   (PublicAML / direct / demo) in the case record so the PDF's provenance
   section carries it.

## Out of scope

No changes to scoring maths, verdict logic, PDF layout, bulk intake,
SAHYOG drafting, or the Polygon path. Swap-through is excluded (needs a
tx hash). Contribute-style endpoints are skipped.

## Verification

Live trace of `0x6f27ed8433b5d2063e389936a5c053e6f9946915` produces a full
case; forcing the PublicAML base URL to fail falls back to direct providers;
Polygon unchanged; Solana badge visible on every screen; health tile shows
PublicAML.
