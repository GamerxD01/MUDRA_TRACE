# Expand and refine VASP intelligence

## Goal
Increase Mudra Trace’s reliable Indian and international VASP coverage, then refine the existing investigation workflow against the full SAHYOG problem statement without breaking working features.

## VASP data expansion
- Internally prepare named exchanges, custodians, OTC desks, deposit wallets, and hot-wallet clusters from:
  - `dawsbot/eth-labels`
  - relevant files in `ImMike/crypto-wallet-address-labels`
  - maintained Etherscan-family label dumps, including `brianleect/etherscan-labels`
- Prioritize broad global coverage and every Indian VASP that the public datasets actually identify.
- Normalize records to: `address`, `chain`, `entity_name`, `entity_type`, `source`, `confidence`, and `date_added`.
- Accept only valid, meaningfully named addresses. Exclude blank, generic unknown, malformed, unsupported, and unrelated labels.
- This filtering applies only to records imported into the attribution library. Any valid suspect wallet entered by an investigator remains accepted and traced live even when it has no known label; it will be shown as unattributed until a real VASP path is found.
- Mark explorer/verified tags as high confidence and community/aggregated sources as medium confidence.
- De-duplicate by chain and normalized address against the current registry and all incoming sources.
- Preserve existing records. Conflicting or more-specific duplicate labels will be written to a review report, never silently overwritten.

## Attribution and investigation refinement
- Keep the current live providers and workflows intact while verifying automatic address analysis across Bitcoin, Ethereum, Tron, BNB Chain, Solana, and Polygon.
- Refine nearest-VASP ranking so direct deposits are prioritized, then shortest graph path, attribution confidence, and evidence quality.
- Preserve classification for exchange clusters, hot/deposit wallets, mixers, bridges, DeFi routers, OTC desks, cross-chain services, and sanctioned/threat actors.
- Verify that VASP tags and confidence are consistently shown in graph, attribution, transactions, reports, alerts, and SAHYOG request preparation.
- Refine lawful-disclosure/freezing routing so the selected VASP and supporting path evidence flow into existing SAHYOG outputs.
- Preserve existing fund-flow visualization, cross-chain mapping, risk scoring, laundering typologies, threat alerts, case analytics, wallet tracking, reports, and bulk analysis.

## Dataset safeguards
- No guessed or fabricated addresses.
- Source and confidence stay internal to support trustworthy attribution; investigators do not need to operate an importer or review data-maintenance screens.
- Maru92’s Bitcoin archive is external to GitHub and not available as raw GitHub CSV/JSON. Under the requested rule it will not be falsely imported. A trustworthy GitHub-hosted mirror may be used only for named exchange/custodian records, marked historical (2010–2018).
- Existing mixer, bridge, DEX, sanctions, threat, and risk intelligence remains unchanged unless a verified bug is found.

## Verification and outputs
- No new importer, conflict-review, or maintenance interface. Expanded VASP identification works automatically inside the existing investigation flow.
- Verify actual new-address coverage by chain and newly supported VASP entities internally, then summarize the result in chat.
- Focused checks of single-wallet analysis, nearest-VASP path evidence, bulk intake, graph, reports, alerts, and SAHYOG request preparation.
- Document provider limitations honestly; unavailable data will never be replaced by demo or fabricated results.
