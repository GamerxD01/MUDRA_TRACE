# Add copyable addresses to fund-flow graph nodes

## What
Make every address shown in the FlowGraph copyable, reusing the existing `CopyableAddress` primitive. When an officer clicks a graph node, the inspector panel will show the full address with a copy button and an explorer link, just like other address rows in the app.

## Scope
- Only `src/components/intel/FlowGraph.tsx`.
- No changes to tracing, scoring, layout, routes, or data models.

## Implementation
1. Import `CopyableAddress` from `./primitives` and `addressUrl` from `@/lib/intel/explorer`.
2. In the node inspector (the `selected` block), replace the static `<Mono>{selected.sub}</Mono>` line with:
   - `<CopyableAddress value={selected.id} head={12} tail={10} href={addressUrl(selected.chain, selected.id)} label="Graph address" />`
3. Keep the node label (`selected.label`) as the title above it.
4. Guard against empty/missing `selected.id` (fallback to `—`).
5. Run `npx tsgo --noEmit` and a browser smoke test on `/attribution` and `/investigations/$caseId` to verify no blank screen.

## Out of scope
- Adding copy icons directly inside SVG nodes.
- Changing graph layout, zoom, pan, or trace behavior.
