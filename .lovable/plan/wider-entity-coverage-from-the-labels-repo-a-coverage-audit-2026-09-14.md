# Wider entity coverage from the labels repo + a coverage audit

Two things, in this order: first measure what the label set actually contains today, then widen it to cover entity types the tracer currently drops.

## What the audit already shows

Counted directly from the generated label file:

- 120,748 addresses, 120 groups, 58 named entities
- By chain: Solana 94,547 · Ethereum 26,030 · Bitcoin 139 · BNB Chain 32
- By source: ImMike labels repo 94,765 (22 entities) · Etherscan-family dump 25,983 (51 entities)
- By role: deposit 113,632 · hot 7,116 — only two roles exist today
- Indian VASPs actually present: CoinDCX and CoinSwitch only

Two findings worth acting on:

1. **Everything that is not a known exchange is thrown away.** The builder keeps a record only when its label matches the hand-written exchange list, and stamps every kept record as either "hot" or "deposit". Bridges, payment processors, OTC desks and custodians in the multi-chain dump never make it through, even though the tracer already understands those roles.
2. **The label file is 5.6 MB of source**, dominated by Solana. That is part of why screens feel heavy, and it matters more once we add entity types.

## What to change

### 1. Publish the audit as a build report

Make the builder write a short, dated coverage report next to the generated file (counts by chain, by source, by role, by entity type, entity list, conflicts rejected, and an explicit Indian-VASP section). Print the same summary on the console. This makes coverage claims checkable instead of asserted — which is what the evidence discipline in the rest of the app already requires.

### 2. Widen entity types from the multi-chain and Ethereum dumps

Add a second recognition table alongside the exchange list, covering:

- **Payment processors / on-ramps** — BitPay, MoonPay, Transak, Banxa, CoinPayments and similar (role: hot, KYC strong)
- **Bridges** — Wormhole, Multichain, Polygon Bridge, Arbitrum/Optimism gateways, Stargate (role: bridge)
- **OTC desks / market makers** — Cumberland, Wintermute, GSR, B2C2, Genesis (role: otc)
- **Custodians** — BitGo, Anchorage, Copper, Fireblocks, Ceffu (role: hot)

Each entry is entity metadata written by hand (display name, risk, KYC posture, role) — addresses still come only from the pinned datasets, never inferred. Records whose label does not match a known entity keep being dropped, exactly as now. Mixer and sanctioned records stay owned by the OFAC layer; nothing from this repo is allowed to claim a sanctions designation.

Keep everything else untouched: attribution maths, drafting floor, verdict rules, providers, PDF layout, routes, design.

### 3. Keep the file from growing unchecked

Adding entity types without a cap would push the label file past 6 MB. Alongside the new types, apply a per-entity address cap on the bulk Solana deposit-wallet rows (keep all distinct entities; cap the long tails), so total size holds roughly flat while the number of *identifiable entities* goes up — which is the coverage that actually matters for a preservation request.

## Technical notes

- `scripts/generate-known-addresses.py`: add an `ENTITY` table keyed the same way as `VASP` but carrying an explicit role and `EntityType` (`Bridge`, `OTC`, `VASP`, `Custodial Wallet`); `entity_key` falls back to it; `add()` takes role/type from the matched table instead of forcing hot/deposit.
- `KnownAddress.type` already accepts the wider `EntityType` union and `AddressRole` already has `bridge`, `otc`, `swap`, `defi` — no type changes needed in `src/lib/intel/known-addresses-types.ts`.
- `src/lib/intel/live/build.ts` already branches on `bridge` and `otc` roles for typologies and candidate ranking, so new records slot into existing behaviour; verify the candidate ranking still prefers custodial VASPs over bridges.
- Report written to `scripts/known-addresses-report.md`, regenerated with the dataset.
- Verify after regeneration: typecheck, production build, and open a traced case to confirm attribution output is unchanged for existing cases.
