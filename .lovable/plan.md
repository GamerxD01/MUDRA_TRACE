# Remove shared cases, keep bulk intake

## What changes for you

- No shared workspace. Nothing is stored on a server, and no other person's cases ever appear.
- Every reload starts clean: the case list is empty until you trace a wallet or run a bulk batch in that session.
- The "shared case DB" status chip and its reload button disappear from the top bar.
- Bulk Wallet Intake stays exactly as it is, and gets a proper results presentation (see below).

## Bulk intake presentation

Keep the current paste/upload, validation, run/stop/retry, per-wallet table and CSV export. Add a clearer read-out of the batch once it finishes:

- Batch overview strip: wallets traced, transfers indexed, total value, how many reached an exchange vs stayed unhosted, highest risk seen, time taken.
- Breakdown by chain and by nearest exchange/VASP, so you can see at a glance where the money concentrates.
- Sortable results table (by value, transfers, risk) with the riskiest wallets on top by default.
- Grouped disclosure drafts stay, driven by the wallets you tick.

## Technical notes

- Turn `src/lib/intel/store.ts` into an in-memory session store: drop the `./db` imports, `hydrateLiveCases`, `refreshCases`, and the sync state. Cases, notes, requests and alert acks live in module state for the tab's lifetime only. The exported hooks (`useCases`, `useActiveCase`, `useAlerts`, `useSync` callers, etc.) keep working; `useSync` is removed and its consumers updated.
- Delete `src/lib/intel/db.ts` and replace its four consumers with in-memory equivalents computed from the loaded cases:
  - `src/routes/index.tsx` — `workspaceStats()` becomes a local aggregate over `useCases()`.
  - `src/routes/transactions.tsx` — `queryTransactions` / `caseStats` / `fetchAllTransactions` become client-side filter, sort and page over the active case's transactions (already fully in memory after a trace).
  - `src/routes/reports.tsx` — PDF uses the case's transactions directly.
- `src/components/layout/AppShell.tsx` — remove the sync chip, refresh button and shared wording.
- The Cloud tables (`cases`, `case_transactions`, `case_notes`, `vasp_requests`, `alert_acks`) stop being written or read. They can be dropped in a follow-up if you want the backend gone entirely.
- Live tracing via Etherscan / TronGrid / mempool.space / Solana RPC is unchanged.

## Trade-off

Because nothing persists, closing or reloading the tab loses the current caseload; re-run the trace or the batch to rebuild it. Reports and CSV exports remain the way to keep a record.
