# Fresh start, case control, bulk intake, wallet tracking

## What changes for you

- All existing cases, notes, requests and alerts are wiped once, so you begin empty from this build.
- Your cases keep saving to the database, so they survive a reload or a different device — the "shared workspace / other officers" framing and the sync chip in the top bar go away. It's simply your caseload.
- Every case gets a delete option, plus a "clear all cases" action, so you keep only what you want.

## Bulk intake presentation

Keep the current paste/upload, validation, run/stop/retry, per-wallet table and CSV export. Add a clearer read-out once a batch finishes:

- Batch overview: wallets traced, transfers indexed, total value, how many reached an exchange vs stayed unhosted, highest risk, time taken.
- Breakdown by chain and by nearest exchange/VASP, so you see where the money concentrates.
- Results sortable by value, transfers or risk, riskiest first by default.
- Grouped disclosure drafts stay, driven by the wallets you tick.

## New: live wallet tracking

Inside a case, a "Track wallet" toggle on the primary wallet and on any counterparty:

- While the app is open, tracked wallets are re-checked on a timer (default every 60 seconds, and on demand).
- New incoming or outgoing movement raises a notification and a highlighted entry in a "Live activity" panel on the case, showing direction, amount, USD value, counterparty and time.
- The case's transactions, totals and risk update with the new movement, and the new transfers are saved to the case.
- A tracking list shows every watched wallet, last checked time, and lets you stop tracking. Tracking state is saved with the case, so it resumes when you reopen the app.

## Technical notes

- One-time cleanup migration: delete all rows from `case_transactions`, `case_notes`, `vasp_requests`, `alert_acks`, `cases`. Schema stays; only data is cleared.
- Add a `tracked` boolean (default false) plus `last_checked` timestamp to a small `tracked_wallets` table keyed by case id and address, with the same open access as the other tables.
- `src/lib/intel/store.ts` keeps its database persistence but drops the shared framing: rename/retire `refreshCases` messaging, remove the sync chip in `src/components/layout/AppShell.tsx`, keep a quiet background reload.
- Add `deleteCase` (already present in `db.ts`) wiring plus `clearAllCases`; add delete buttons with a confirm step to the case list and case detail.
- Bulk results panel work lives in `src/components/intel/BulkIntake.tsx`: aggregation by chain and VASP, sortable table, batch overview tiles.
- Tracking: a client-side poller calls the existing `lookupWallet` server function per tracked wallet on an interval with bounded concurrency, diffs transaction hashes against the stored case, inserts only new transfers via the existing batched writer, and pushes a toast plus a live-activity entry.
- Live tracing via Etherscan / TronGrid / mempool.space / Solana RPC is unchanged.

## Trade-off

Tracking only runs while the app is open in a tab; there is no server-side scheduler, so movements are picked up the next time you have the app open. Free provider rate limits keep the polling interval conservative.
