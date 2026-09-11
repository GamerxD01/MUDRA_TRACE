# PS26182 compliance + measurement pass

Additive only. Live providers, attribution scoring math, visual design, PDF layout, bulk intake and live tracking stay as they are.

## 1. Governed verdict + confidence gate
- Compute a `verdictType` per traced case: `VASP_DEPOSIT`, `ISSUER_REACHABLE`, `OFF_CHAIN_INTERNAL_TRANSFER`, `NO_SERVABLE_ENDPOINT`, `INSUFFICIENT_EVIDENCE` (in `live/build.ts`, alongside existing attribution — no change to the score itself).
- Render the two negative verdicts as proper on-screen states with an explanation, never as an error message.
- "Draft SAHYOG request" is disabled below a confidence floor, and the disabled state names the gate that failed and what would clear it.
- Any attribution resting on an unmeasured heuristic is capped below the floor in code, so it cannot authorise a request.
- The floor becomes a real, persisted setting on System Settings.

## 2. Formal nearest-VASP metric
- Write the ranking rule down: value-weighted share of traced funds reaching the candidate, then hop count, then evidence quality, then a stated tie-break.
- Show that rule beside every ranked candidate list.
- Separate "interacts with" from "attributed deposit address"; default to the weaker wording.

## 3. Facts vs inference in reports
- Restructure the case report (on screen and PDF) into two labelled blocks: FACTS (addresses, hashes, amounts, timestamps, block heights) and INFERENCE (heuristic name/version and its own confidence). Section order only — the PDF layout engine is untouched.

## 4. Chain registry
- Replace the hardcoded chain union in `live/types.ts` with a registry of `{ id, displayName, validator, status }`, moving the existing six chains across unchanged, plus Litecoin and Avalanche C-Chain marked "planned / not yet wired".
- Chain dropdowns and the provider health panel read from the registry.

## 5. Bridge vs cross-chain swap
- Add a `swap` role next to `bridge`, populated with publicly sourced cross-chain swap routers (THORChain, LI.FI, Socket/Bungee) under the same provenance standard.
- Show the distinction in graph nodes, attribution evidence and Entity Intelligence.

## 6. SAHYOG and integration honesty
- Keep the export-only fallback; every dispatch control states plainly that it prepares a packet rather than delivering it, unless a live endpoint is configured.
- Integrations page names the APIs actually used and states that graph analytics runs in-app on live-traced data.

## 7. Claims discipline sweep
- Sweep copy in empty states, new-investigation, reports, requests and wallet screens: "attributed" / "candidate VASP" / "primary respondent" instead of de-anonymised or confirmed; "prepared to satisfy applicable evidence provisions" instead of admissible; never imply a freeze happened.

## 8. Requirement traceability
- New `/compliance` route listing each PS26182 requirement with an honest status (Met / Partially met / Out of scope) and a link to the screen that demonstrates it. Scalability is Partially met; authentication is Out of scope; confidence scoring pulls its measurement status live from §9.

## 9. Measurement harness (`/measurement` + `src/lib/intel/measurement/`)
- **Recall:** deterministic seeded 70/30 split of the known exchange-wallet seed list; run deposit-sweep detection on the 70% only and count recovered held-out wallets. Report the point estimate, n, and a 95% Wilson interval implemented directly. Show seed, split ratio and run date; allow re-running with a new seed and show the spread.
- **Precision:** analyst review queue only. Flagged addresses are marked Confirmed / Rejected / Unknown with an evidence note and source URL, stored in the database. Precision and false-discovery rate come only from reviewed rows, with Wilson interval and n. Before any review exists it reads NOT MEASURED.
- **Reliability:** three low/medium/high confidence bins comparing predicted confidence against reviewed accuracy, with n per bin; bins under n=5 are hidden. Labelled "three-bin reliability estimate".
- **Gate wiring:** a table of every heuristic with a measured yes/no flag and its rate, plus the line "N of M heuristics measured; unmeasured heuristics are capped at X and cannot draft."
- No synthetic or placeholder measurement values anywhere; every rate carries n and an interval.

## Technical notes
- New table `attribution_reviews` (flagged address, chain, entity, predicted confidence, verdict, note, source URL, timestamp) with the same open access policy as existing tables.
- New files: `src/lib/intel/measurement/{wilson.ts,heuristics.ts,recall.ts}`, `src/lib/intel/verdict.ts`, `src/routes/compliance.tsx`, `src/routes/measurement.tsx`; sidebar entries added under an Assurance group.
- Verify: all six chains still trace, the gate blocks a low-confidence draft, bridge and swap render distinctly, both new routes render accurate states, build passes, no console errors.
