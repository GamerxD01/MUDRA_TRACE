# Bulk wallet intake

Yes — that is the natural next piece. Right now an officer traces one wallet at a time through the New Investigation dialog. A seizure list, an FIR annexure or an exchange response usually arrives with dozens of addresses at once, so TRACE-X should be able to swallow the whole list and work through it.

## What the officer gets

A new **Bulk Intake** screen where they can:

- Paste a list of wallet addresses (one per line, or comma separated) or drop in a CSV / TXT file exported from a spreadsheet.
- See each address parsed into a row with its detected network (Bitcoin, Ethereum, Tron, Polygon, Solana), plus rows flagged as invalid or duplicate before anything runs.
- Set the shared case details once — case reference, FIR number, crime type, priority, officer — instead of retyping them per wallet.
- Press **Run batch** and watch a live progress board: queued, tracing, done, failed, with a running count and elapsed time. Several wallets are traced at the same time, and the batch keeps going if one wallet fails.
- Stop the batch mid-run, and retry only the failed rows afterwards.
- Read a results table when it finishes: per wallet, transfers indexed, total value, top exchange/VASP reached, attribution confidence, risk band, and a link straight into the case it created.
- Export the batch summary as CSV for the file.

Every traced wallet becomes a normal case in the shared database, so the command center, graph, attribution, alerts and reports pick them up exactly as they do today. Nothing about single-wallet tracing changes.

## Also included

- **Batch summary strip** at the top: how many wallets reached a known exchange, how many are still unhosted, total value traced across the batch — the numbers an officer needs to decide which wallets deserve a SAHYOG disclosure request first.
- **Select-and-request**: tick several finished wallets and raise one grouped VASP disclosure request covering them, rather than one at a time.

## Technical notes

- New route `src/routes/bulk.tsx` plus a `BulkIntake` component; nav entry under Investigate in `AppShell`.
- Parsing/dedupe reuses `isValidAddress` / `detectChain` from `src/lib/intel/live/types.ts`; file reading is client-side (`File.text()`), no upload storage.
- A small client-side queue runs `lookupWallet` (server fn) with a concurrency cap of 3 and per-wallet error capture, so provider rate limits are respected. Each success goes through `buildLiveCase` then `addLiveCase`, which already batches transaction inserts 500 rows at a time into `case_transactions`.
- Case IDs derive from the shared reference with a `-01`, `-02` suffix per wallet so the batch stays identifiable.
- Batch state lives in component state during the run; durable results are the cases themselves, already in the shared database.
- Grouped VASP request reuses `createRequest` in `src/lib/intel/store.ts` with a multi-wallet payload.

## Limits worth stating up front

- Throughput is bounded by the free provider tiers (Etherscan/TronGrid rate limits), so a 50-wallet batch takes minutes, not seconds — the progress board makes that visible rather than hiding it.
- The queue runs in the officer's browser tab; closing the tab stops the run. Completed wallets are already saved, and remaining ones can be re-run. A server-side job runner would remove that limit and can be added later if you want it.
