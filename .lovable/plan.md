# Fix: copying an address in the fund-flow graph copies only a short code

## The problem

When you click a node in the fund flow graph and press copy, you get something
like `n3_8` instead of the real wallet address. `n3_8` is an internal label the
graph uses to join nodes and arrows together — it was never meant to be shown.
The panel is also showing a shortened form of the address with no way to get the
full one.

## The fix

Every wallet drawn in the graph will carry its full address alongside its
internal label. The inspector panel on the right will then show that full
address, copy the whole thing, and link to the correct explorer page.

For older cases saved before this change, the graph only kept a shortened
address, so there is nothing full to recover. Those nodes will show the
shortened address (not the internal code) and the copy button will be hidden
rather than copying something misleading. Re-running a trace produces full
addresses again.

## Technical notes

- `GraphNode` in `src/lib/intel/types.ts`: add optional `address?: string`.
- `src/lib/intel/live/build.ts`: set `address` on all three node creations
  (lines ~758, ~775, ~974) to the full lowercase address, keeping `sub` as the
  shortened display value.
- `src/components/intel/FlowGraph.tsx` (~line 400): use `selected.address` for
  the `CopyableAddress` value and for `addressUrl(selected.chain, ...)`. When
  `address` is absent, render the plain shortened `sub` text with no copy
  control and no explorer link.
- No changes to scoring, tracing, providers, verdicts, or PDF output.
