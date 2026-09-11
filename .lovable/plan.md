# Case navigation, destination wallets, copyable addresses

Three fixes, all presentation-level. No change to tracing logic, scoring, verdicts, providers or PDF layout.

## 1. Back to the case list

Add a "Back to investigations" link at the top of the case workspace (above the case title), so an open case can be left without using the browser back button. It returns to the Investigations list with filters intact.

## 2. Show where the funds landed

Add a "Where the funds landed" panel to the case Overview tab. It lists the end points of the traced path — the wallets in the case graph that received value and sent none onward — showing for each:

- the label the trace found (exchange name, service, or "Unknown wallet")
- the full address, copyable
- value received and hop distance from the subject wallet
- a link to open that address in the wallet screen and a link to the public block explorer

Nothing is claimed about these addresses beyond what the trace observed; known exchange endpoints keep the same context-only / servable wording used elsewhere.

## 3. Copy and reveal addresses everywhere

Introduce one shared address component and use it in place of every shortened address currently rendered. Behaviour:

- shows the shortened form as today
- a copy button beside it copies the full address (and shows a "Copied" confirmation)
- the full address appears on hover as a tooltip and is selectable

Applied across: case workspace (primary wallet, wallets tab, graph node list, transactions), investigations list, wallet screen, attribution, transactions, reports, command palette, copilot and wallet tracking. Transaction hashes get the same treatment.

## Technical notes

- New `CopyableAddress` in `src/components/intel/primitives.tsx`, built on `Mono` + `navigator.clipboard`, with a `sonner` toast fallback for browsers that block clipboard access; explorer links via existing `src/lib/intel/explorer.ts`.
- Terminal wallets derived in the component from `c.graph`: nodes with inbound edges and no outbound edges, ranked by inbound USD; falls back to the highest-value receiving node when the graph has cycles.
- Back link uses `<Link to="/investigations">` in `src/routes/investigations/$caseId.tsx`.
- Replaces bare `shortAddr(...)` call sites in the 10 files that currently use it.
