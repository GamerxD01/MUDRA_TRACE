# Scoring and sanctions-data fixes

Five corrections in the intelligence layer. No changes to providers, chains, PDF layout, routes or design.

## 1. Case-insensitive sanctions lookup

In `src/lib/intel/known-addresses.ts`, the sanctioned layer stores keys exactly as
they appear in the generated file, while every lookup normalises to lowercase.
Any mixed-case sanctioned address is therefore unreachable. Store the key
lowercased so all sanctioned entries match.

## 2. Missing Tornado Cash and other well-known sanctioned addresses

Confirmed by search: the generated sanctions file contains no Tornado Cash
entries at all (the router and the fixed-denomination pool contracts are absent),
even though the mixer is the most widely cited OFAC crypto designation. The file
is auto-generated, so the fix belongs in the generator.

Work:
- Re-run the sanctions generator against the current OFAC SDN publication so
  newer designations are picked up.
- Add an explicit supplemental block in the generator for OFAC-designated smart
  contracts that the per-asset lists omit, covering the Tornado Cash router,
  proxy and the 0.1 / 1 / 10 / 100 ETH and stablecoin pool contracts, plus their
  designated relayer addresses, labelled with the designation date.
- Audit for similar gaps and add any found in the same block (e.g. sanctioned
  mixer and exchange contracts such as Blender/Sinbad successors, Garantex and
  DPRK-linked contract addresses that appear in the SDN remarks but not in the
  per-asset JSON lists).
- Regenerate `src/lib/intel/sanctioned-addresses.generated.ts` and record the new
  counts in the coverage report.

Every added address is emitted lowercased, with a provenance note naming the OFAC
designation, so nothing is hand-asserted without a source.

## 3. Remove hardcoded risk-category baselines

In `build.ts`, `cat()` adds a fixed floor per category (22/30/18/20/24/26/18/12),
and "Entity Risk" jumps to 30 whenever any counterparty is known — including
low-risk, fully KYC'd exchanges. Replace with the same log-odds treatment used
for the overall score: each category score is derived from the evidence signals
assigned to it, using the shared prior when a category has no signals, so a
category with no adverse evidence reads low instead of sitting on an invented
floor. Being known stops being a risk increase on its own; only the known
entity's own risk level can raise the category.

## 4. One canonical hop distance

`vaspProximityHops` already stores the canonical nearest-VASP hop count computed
in `build.ts`. Use it as the single source in both `src/routes/wallet.tsx` and the
case-overview summary card in `src/routes/investigations/$caseId.tsx`, removing
the local nearest-by-any-candidate reduce that can disagree with it. When it is
null, both screens say the exchange was not reached rather than falling back to
another number.

## 5. Alert severity and ordering

In `src/lib/intel/derive.ts`, `deriveAlerts()`:
- The VASP-deposit alert becomes severity-scaled by `inv.confidence`, using the
  same bands as the risk alert directly above it (>=90 CRITICAL, >=70 HIGH,
  >=50 MEDIUM, else LOW).
- The final sort becomes severity first (CRITICAL > HIGH > MEDIUM > LOW), then
  newest-first within each severity.

Nothing else in that file changes.

## Verification

Typecheck and build, then confirm in the running app that a Tornado Cash address
resolves as sanctioned, category scores no longer show fixed floors, hop counts
match between the wallet screen and the case overview, and a high-confidence VASP
alert sorts to the top of the alerts list.
