# Expand VASP attribution coverage

## Goal
Expand the range of real VASPs Mudra Trace can identify from the requested public datasets, without changing or risking any working investigation feature.

## What will change
- Build a reproducible importer for `dawsbot/eth-labels`, `ImMike/crypto-wallet-address-labels`, and maintained Etherscan-family label dumps.
- Normalize accepted records to: `address`, `chain`, `entity_name`, `entity_type`, `source`, `confidence`, and `date_added`.
- Retain only valid addresses attributable to exchanges, custodians, OTC desks, or other lawful-disclosure VASPs; reject blank, generic unknown, malformed, unsupported, and unrelated labels.
- Normalize VASP categories into exchange, OTC, or other custodial service while preserving existing mixer, bridge, DEX, and sanctions intelligence unchanged.
- Mark official/explorer-verified labels as high confidence and community/aggregated labels as medium confidence.
- De-duplicate by normalized chain and address against the current registry and across all incoming sources.
- Keep the existing record when a duplicate agrees. If a new source gives a different or more specific type, write it to a conflict-review report rather than silently replacing it.
- Preserve dataset provenance and historical status. The Maru92 Bitcoin dataset will be marked historical (2010–2018). Because its repository exposes the 30.3M-address archive through an external 1 GB download rather than raw GitHub CSV/JSON, the importer will report it as unavailable under the requested raw-GitHub-only rule instead of pretending it was imported.
- Integrate only accepted VASP labels into Mudra Trace’s existing nearest-VASP lookup, keeping all current live tracing, risk, typology, and threat behavior unchanged.
- Generate machine-readable import outputs and a readable summary containing totals by chain, totals by entity type, conflicts requiring review, rejected-record counts, source counts, and newly discovered entities.

## Technical details
- Prefer compact generated groups/indexes rather than a flat object per row, to limit application size and lookup cost.
- Add explicit provenance/confidence/history types without changing existing risk, threat, or VASP-role behavior.
- Pin source repository revisions in the generated manifest so the import is repeatable.
- Validate supported address formats before import and use deterministic normalization for EVM casing and entity IDs.
- Run the importer from fresh downloads, verify generated counts and duplicate invariants, then run focused TypeScript and live-page checks.

## Deliverables
- Updated attribution dataset used by live investigations.
- Re-runnable import script and pinned source manifest.
- VASP-only import summary report and conflict-review file.
- Final chat summary with actual added VASP-address totals, chain/type breakdown, and newly discovered VASP entities.
