# Remove shared cases, keep bulk intake, add wallet tracking

## What changes for you

- No shared workspace. Nothing goes to a server, and no other person's cases ever appear.
- One clean start: the existing sample/shared caseload is wiped once, so you begin empty from this build.
- After that your cases stick around across reloads, saved privately in this browser. You decide what stays.
- Every case gets a delete option, plus a "clear all cases" action, so you keep only what you want.
- The "shared case DB" status chip and its reload button disappear from the top bar.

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
- The case's transaction list, totals and risk update with the new movement.
- A tracking list shows every watched wallet, last checked time, and lets you stop tracking.
- Tracking runs while the tab is open; it resumes automatically for tracked wallets when you come back.

## Technical notes

- `src/lib/intel/store.ts` drops the Cloud `./db` imports and shared sync state, and persists to browser local storage instead: cases, notes, requests, acks, tracked wallets. A one-time storage version bump clears the old shared data so this build starts empty.
- Add `deleteCase`, `clearAllCases` to the store; wire delete buttons into the case list and case detail, with a confirm step.
- Delete `src/lib/intel/db.ts` and replace its consumers with in-memory aggregates over the loaded cases: `src/routes/index.tsx` (workspace stats), `src/routes/transactions.tsx` (filter/sort/page/export), `src/routes/reports.tsx` (PDF source).
- `src/components/layout/AppShell.tsx` — remove the sync chip, refresh button and shared wording.
- Tracking: a small client-side poller calls the existing `lookupWallet` server function per tracked wallet on an interval with bounded concurrency, diffs transaction hashes against the stored case, and merges only new transfers. Interval is conservative so free provider limits hold.
- The Cloud tables stop being written or read; they can be dropped later if you want the backend gone entirely.
- Live tracing via Etherscan / TronGrid / mempool.space / Solana RPC is unchanged.

## Trade-off

Cases live in this browser, so they don't follow you to another device, and clearing browser data clears them. Reports and CSV exports remain the way to keep a permanent record.
