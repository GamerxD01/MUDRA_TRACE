# Fix crashes on saved cases (reports and other screens)

## What is wrong

Cases saved before the recent compliance pass are stored without the newly added fields
(claim label, candidate VASP list, verdict type and reason). When a screen reads those
missing fields directly it throws and the page goes blank.

Confirmed: the reports screen crashes at `top.claim.replace(...)` (runtime error log,
`/reports`), and the same field is read unguarded in the PDF export. The wallet screen was
already patched with fallbacks, which shows the pattern but not the cure — the same class of
gap can appear on any screen reading an older case.

## Approach

Fix it once at the source instead of patching every screen: normalise every case as it is
loaded from the database, so all screens receive complete objects. Then add defensive reads
in the few places that still assume the new fields, as a second layer.

## Changes

1. Case normaliser (`src/lib/intel/db.ts`)
   - After reading a stored case payload, fill in defaults for any missing field:
     `vaspCandidates: []`, `verdictType: "INSUFFICIENT_EVIDENCE"`, a plain `verdictReason`
     explaining the case predates verdict scoring, `attributions: []` when absent, and
     `claim: "attributed_deposit"` on any attribution or candidate that lacks it.
   - Also guard the collections older payloads may not carry: `crossChain`, `typologies`,
     `graph.nodes` / `graph.edges`, `riskProfile.categories`.
   - Applies to both the list load and any single-case read, so hydration and refresh both
     benefit.

2. Defensive reads on the screens
   - `src/routes/reports.tsx`: guard `top.claim`, verdict text, and the arrays used in the
     facts/inference sections.
   - `src/lib/intel/report-pdf.ts`: same guards so PDF export cannot throw.
   - `src/routes/requests.tsx`: guard `verdictType` / `verdictReason` before labelling and
     before the drafting gate decides.
   - `src/lib/intel/derive.ts`: verdict comparison already safe; confirm no other unguarded read.
   - `src/lib/intel/verdict.ts`: `verdictLabel` returns a neutral label for an unknown or
     missing verdict instead of undefined.

3. Verification
   - Typecheck and production build.
   - Headless pass over `/reports`, `/requests`, `/wallet`, `/attribution`, `/cross-chain`,
     `/risk`, `/graph`, `/transactions`, `/investigations` and `/measurement` with an older
     saved case active, checking each renders and the console is clean.
   - Trigger a PDF export to confirm it completes.

## Out of scope

No change to attribution scoring, verdict rules, providers, visual design, PDF layout, or
authentication. No new routes.
