# Finish the missing pieces from the last change

I checked the code. Most of the last round did land: the "Where the funds landed" panel is on the case Overview, and copy buttons exist on addresses in cases, wallets, transactions, attribution, the dashboard and wallet tracking. Two things did not land, which is likely what you noticed.

## 1. The back link is missing

The "Back to investigations" link was never added to the case page (the icon for it was imported but never used). Add it above the case title so an open case can be left and another picked without the browser back button.

## 2. Addresses still not copyable in three places

- Search (command palette): wallet addresses and transaction hashes are still plain shortened text.
- Copilot answers: the deposit address is buried inside a sentence, so it cannot be copied in full.
- Report preview: the disclosure-request paragraph shows a shortened deposit address with no way to copy it.

For each, keep the wording and layout as-is and surface the full address with the same copy control used elsewhere. In Copilot and the report, the address moves to its own small evidence line under the sentence rather than being wedged into the prose.

## 3. Hop distance on the destination panel

The panel currently shows value received and transfer count but not how many hops each end wallet sits from the subject wallet, which the previous plan called for. Add that where the traced path gives it, and leave it out for wallets where it is unknown rather than guessing.

## If it still looks unchanged for you

If after this you still see the old screens, it is a stale cached page rather than the code — a hard refresh of the preview tab will pick it up. Tell me which screen looks wrong and I will check that one specifically.

## Technical notes

- `src/routes/investigations/$caseId.tsx`: add `<Link to="/investigations">` with the already-imported `ArrowLeft` above `PageHeader`; extend `destinations` with hop distance derived from the case graph (BFS from the subject node), rendered only when resolvable.
- `src/components/intel/CommandPalette.tsx`, `src/components/intel/Copilot.tsx`, `src/routes/reports.tsx`: replace remaining `shortAddr(...)` renders with `CopyableAddress`; in the palette, stop click propagation so copying does not select the command item.
- No changes to tracing logic, scoring, verdicts, providers or PDF layout.
