# Make every address copyable, everywhere

## The problem

Copy buttons were added screen by screen, so some address rows have one and
some don't — and where a wallet was only ever stored in its shortened form,
there is nothing full to copy. That is why rows like `0x4fdff3…9e2c` sit next to
rows that copy fine.

## The fix

One shared address resolver, used by every screen

A single lookup is built once from everything the app holds: the wallets on each
case, every traced transaction, exchange candidates, attributed deposit
addresses, graph wallets and tracked wallets. Any screen showing a shortened
wallet can ask this lookup for the complete address.

One shared address display

A single address element replaces the mixed bag of plain text and copy buttons.
It always shows a copy button. If the full address is known, it copies the full
address and links to the block explorer. If only the shortened form was ever
saved (older cases), it still copies what is shown and its tooltip says the
value is partial and re-running the trace restores the full address — so nothing
is ever silently uncopyable.

Screens swept

- Case page: traced-wallet tables, destinations, candidate lists, traced path.
- Wallet page: header address, traced path, candidate table, transactions.
- Fund flow graph inspector (already resolving; moves onto the shared lookup).
- Transactions, Attribution, Entities, Cross-chain destinations, Alerts.
- Report preview (primary wallet, deposit address), request drafts.
- Search palette results and Copilot answers.

Nothing changes in scoring, tracing, verdicts, PDF layout or data collection —
this is presentation only.

## Technical notes

- New `src/lib/intel/address-book.ts`: `graphShort(a)` (the 8…4 form used by
  graph nodes) plus `useAddressBook()` — a memoised `Map<shortKey, full>` built
  from `useAllTransactions()`, all cases' `primaryWallet`, `vaspCandidates`,
  `attributions`, `graph.nodes[].address`, and tracked wallets; and
  `resolveAddress(book, value)` returning `{ full, partial }`.
- New `AddressCell` in `src/components/intel/primitives.tsx` wrapping
  `CopyableAddress`: takes a raw or shortened value, resolves it via the book,
  passes `href={addressUrl(chain, full)}` only when resolved, and renders the
  partial variant (copy enabled, explorer link omitted, tooltip note) otherwise.
- Replace direct `CopyableAddress`/`<Mono>{…}` address usages in
  `src/routes/investigations/$caseId.tsx` (drop the local `addressBook`),
  `wallet.tsx` (including the header copy button), `transactions.tsx`,
  `attribution.tsx`, `entities.tsx`, `cross-chain.tsx`, `alerts.tsx`,
  `reports.tsx`, `requests.tsx`, `index.tsx`, `investigations/index.tsx`,
  `components/intel/FlowGraph.tsx`, `WalletTracking.tsx`, `CommandPalette.tsx`,
  `Copilot.tsx`.
- Copilot/report prose keeps the shortened text inline but renders the address
  through `AddressCell` so it can be copied.
- Verify with `npx tsgo --noEmit`, the build log, and a browser pass over
  `/graph`, `/wallet`, a case page and `/reports`.
