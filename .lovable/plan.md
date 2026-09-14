# Deeper tracing and defensible scoring

Closes the two real gaps in the master spec: the trace stops too early, and the
risk / confidence numbers are hand-picked constants. Live data providers, the
chain list, the SAHYOG export flow, PDF layout, bulk intake and the visual
design are untouched.

## 1. Trace further than two hops

Today a trace looks at the suspect wallet and one round of onward wallets, then
stops. An exchange sitting three or four wallets down the chain is invisible —
exactly the hard case the problem statement describes.

- Replace the single expansion with repeated expansion of the highest-value
  unattributed wallets at each level, until a depth limit or a total-wallet
  limit is reached.
- Stop following a branch as soon as it reaches a known exchange — that is the
  endpoint we were looking for.
- Adjustable in Settings: trace depth (2–20, default 6) and total wallets
  examined (default 30), with a plain note that deeper traces take longer.
- Every discovered wallet records its real distance from the suspect, so cards
  can honestly say "3 hops" instead of being stuck at 1 or 2.
- The flow graph lays wallets out by their real distance instead of three fixed
  columns.
- When the limit is hit before any exchange is found, the case says the trace
  reached its configured depth limit — clearly different from a wallet that
  genuinely has no exchange route.

## 2. Bitcoin co-spend clustering

When one Bitcoin transaction spends from several addresses, those addresses
belong to the same owner (Meiklejohn et al., 2013). Record those groupings
during a Bitcoin trace, and when an address has no label of its own, check
whether anything else in its group does. This identifies exchange-owned
addresses that carry no label individually.

## 3. Replace guessed numbers with a cited method

Three places currently add up hand-picked points: the wallet risk score, the
VASP candidate confidence, and the confidence on all twelve laundering
typologies. All three move to the same approach:

- Each signal declares which FATF (2020) red-flag category it belongs to and
  where its weight comes from: measured from reviewed cases, a published prior,
  or provisional (a small, clearly-labelled placeholder).
- Signals combine by log-odds and a logistic conversion instead of
  add-and-clamp, so accumulating evidence behaves sensibly.
- Each score keeps the per-signal contribution so the evidence panel can show
  what moved it.
- No trained Bitcoin model is included. That signal stays provisional and the
  scoring note says so plainly.
- Confidence stays capped when a verdict rests mainly on provisional signals,
  even if the raw number clears the drafting floor.

Externally nothing changes shape: risk stays 0–100, the seven risk category
names stay identical, typology and candidate confidence stay whole numbers,
and every existing screen keeps reading the same fields.

## 4. Where it shows up

- An expandable "Evidence basis" on every risk score, typology and VASP
  candidate card, listing the contributing signals with their FATF category and
  whether the weight is measured, published or provisional.
- A "How scoring works" note under Settings citing FATF (2020), Meiklejohn et
  al. (2013) and Weber et al. (2019) by name.
- "Confirm this attribution" review action on the case page itself — no separate
  measurement screen anywhere.
- Copy sweep: "identifies known and behaviourally-consistent risk", never
  "detects fraud" or any wording implying certainty.

## 5. Open data access

Recorded, not changed. `roadmap.md` gains an entry noting that the case,
transaction, request and tracked-wallet tables are currently readable and
writable by anyone holding the public key, and that this should be scoped to
signed-in reviewers before real case data is stored. No new table is added by
this pass.

## Technical notes

- `live/chain.functions.ts`: iterative bounded frontier expansion; `LiveTrace`
  nodes carry a `depth`; caps passed through from settings.
- `live/build.ts`: new `scoring.ts` module (`logOdds`, `combine`, signal
  registry with `fatfCategory` + `weightSource`); `scoreRisk`,
  `candidateConfidence` and all of `detectTypologies` consume it; graph x from
  `80 + depth * 320`.
- `provider.server.ts`: capture multi-input Bitcoin transactions into a
  union-find cluster; `known-addresses.ts` `lookupKnown` gains a cluster
  fallback.
- `verdict.ts`: `INSUFFICIENT_EVIDENCE` with a depth-exhausted reason; cap on
  provisional-dominated verdicts.
- Verify: field-name grep identical before/after, Copilot's "Laundering Risk"
  lookup still resolves, all five live chains trace, build clean, no console
  errors.
