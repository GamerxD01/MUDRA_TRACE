# Speed-up pass: why it feels slow, and what to fix

## What I checked

Your database is tiny right now: 1 saved case, 250 transfers, 0 requests. So the
slowness is not the amount of data — it comes from three things:

1. **Everything is recalculated on every screen update.** Alerts, entities,
   attributions, statistics and the feed are recomputed from scratch on every
   render, including inside the left sidebar, which is present on every page.
   Any small change (a toast, a tracker tick, a status change) re-runs all of it
   for the whole app.
2. **Heavy pieces load up front.** The PDF engine, the charting library and the
   fund-flow graph are pulled in with the pages that mention them instead of
   only when actually used, so the first paint of those pages waits on them.
3. **Every page waits for the full caseload before showing anything.** On load,
   the app fetches cases, ledgers, notes, requests, acknowledgements and tracked
   wallets, and screens stay blank until all of it lands. Running a new trace is
   also genuinely slow because it queries the public chain providers for the
   wallet plus five onward counterparties — that part can't be made instant, but
   it can show honest progress instead of appearing frozen.

## What I will change

### 1. Stop recomputing derived data
- Cache each derived view (alerts, entities, attributions, feed, stats, all
  transactions) against the store's version counter, so a re-render reuses the
  last result unless the caseload actually changed.
- Give the sidebar a cheap subscription (open-alert count and case count only)
  instead of full alert derivation on every page.

### 2. Load heavy parts only when needed
- Load the PDF engine on demand when the user presses Export, not with the
  Reports page.
- Lazy-load the fund-flow graph and chart-based panels so pages paint first and
  the visual fills in a moment later, with a placeholder of the same height so
  nothing jumps.

### 3. Make loading feel immediate
- Show skeleton rows/cards while the caseload is loading instead of an empty
  screen, on the command centre, investigations, wallet, transactions, reports
  and requests.
- Load the caseload list first and pull per-case ledger samples right after, so
  the case list appears without waiting on transfers.
- Add link prefetching on hover for sidebar navigation so page switches are
  instant.

### 4. Calm the background tracker
- Keep the 60-second check, but skip it while the tab is hidden and resume on
  focus.
- When a tracked wallet moves, update the case in place instead of re-saving the
  entire ledger (delete-and-reinsert of every row) on each detection.

### 5. Show progress on a new trace
- While a trace runs, show staged progress ("querying chain", "expanding
  counterparties", "scoring") so the wait is visible rather than a frozen
  button.

## Out of scope
No change to tracing logic, risk scoring, verdict rules, drafting floor,
attribution maths, data providers, PDF layout, visual design, routes or
authentication. This is purely performance and loading feedback.

## Technical notes
- Memoise `derive*` in `src/lib/intel/derive.ts` behind a version-keyed cache in
  `src/lib/intel/store.ts`; add narrow selector hooks (`useOpenAlertCount`,
  `useCaseCount`) for `AppShell`.
- `React.lazy` + `Suspense` for `FlowGraph` in `/graph`, `/reports`,
  `/investigations/$caseId`; dynamic `import("jspdf")` inside
  `src/lib/intel/report-pdf.ts` export path.
- Split `hydrateLiveCases` into a cases-first pass, then ledger samples; keep
  `loadCases`'s per-case sample query but emit after the case list resolves.
- Add `document.visibilityState` gating to the poll timer in `store.ts`.
- Add `preload="intent"` to sidebar `Link`s.
