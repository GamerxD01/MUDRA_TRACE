# Expand VASP identification coverage

## Goal
Significantly widen the set of real exchanges, custodians, and OTC services Mudra Trace can identify, without changing any working tracing, risk, tracking, cases, or report behavior.

## What will change
- Build a reproducible VASP-only importer for:
  - `dawsbot/eth-labels`
  - the relevant exchange/custodian files in `ImMike/crypto-wallet-address-labels`
  - maintained Etherscan-family label dumps, including `brianleect/etherscan-labels`
- Normalize accepted records to: `address`, `chain`, `entity_name`, `entity_type`, `source`, `confidence`, and `date_added`.
- Import only named VASPs: centralized exchanges, custodial services, and OTC desks. Generic unknown labels, unlabeled addresses, contracts unrelated to VASP attribution, and malformed addresses will be excluded.
- Mark explorer/verified tags as high confidence and community/aggregated sources as medium confidence.
- De-duplicate by chain and normalized address against the current 7,197-address registry and all incoming sources.
- Preserve existing records. Any duplicate with a different or more specific attribution will go into a review report rather than being overwritten.
- Feed accepted additions through the existing address lookup so nearest-VASP attribution immediately benefits, while leaving its public API and existing classifications compatible.

## Dataset safeguards
- Every generated record will retain its source and import date; no guessed or fabricated addresses will be added.
- Source revisions will be pinned in a manifest so the result is reproducible.
- Maru92's 30.3M-address Bitcoin archive is not stored as raw GitHub CSV/JSON; its repository only links to an external 1 GB archive. Under the requested raw-GitHub-only rule, it will be documented as unavailable rather than falsely counted. If a trustworthy GitHub-hosted mirror exists, only its exchange records will be considered and marked historical (2010–2018).
- Existing mixer, bridge, DEX, sanctions, threat, and risk intelligence will remain unchanged.

## Outputs
- Updated VASP data used by current live investigations.
- Re-runnable import script and source manifest.
- Summary with new VASP addresses by chain and VASP type, source totals, rejected rows, and conflicts.
- List of newly discovered VASP entities not present in the existing entity registry.
- Focused type and browser checks to confirm current workflows still work.
