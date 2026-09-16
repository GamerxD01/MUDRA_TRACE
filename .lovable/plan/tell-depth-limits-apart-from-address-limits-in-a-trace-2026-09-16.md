# Tell depth limits apart from address limits in a trace

Today, when a trace stops because it ran out of hops, the case reads as if no exchange exists at all. Only the "too many addresses" limit is recorded; the hop limit is dropped silently. The investigator can't tell whether the trace found nothing or simply didn't look far enough.

## What changes

- A trace now records two separate reasons for stopping: the hop (depth) limit and the address-count limit.
- A branch that stops at the hop limit only counts as "stopped short" if that wallet actually had onward transfers left to follow. A genuine dead-end wallet is not flagged.
- Each reason gets its own message: hop limit, address limit, or both — never one vague "trace was limited" line.
- The case summary and the verdict wording say which limit was hit, so the investigator knows which setting to raise to dig further.

## Technical notes

`src/lib/intel/live/chain.functions.ts`
- Add `depthCapped` (init `false`). At the `current.depth >= data.maxDepth` early-continue, first check the node's payload for outbound transfers to non-self addresses that aren't already visited/known-VASP; if any exist, set `depthCapped = true`.
- Rename the returned address flag to `addressCapped`, keep `capped` as `addressCapped || depthCapped` for existing consumers, and return `depthCapped` alongside.
- Add a distinct warning when `depthCapped && !addressCapped`: "Trace reached its configured depth limit (N hops) with unexplored branches remaining."

`src/lib/intel/live/types.ts` (`LiveTrace` / `LiveLookupResult`)
- Add `depthCapped: boolean` and `addressCapped: boolean`; leave `capped` in place as the combined signal.

`src/lib/intel/live/build.ts`
- `depthExhausted: trace.depthCapped` (line ~1205) instead of `trace.capped`.
- `noEndpointReason` (~1208) and the summary string (~1228) branch on the two flags separately: depth only, address only, or both.

No changes to providers, address validation, the chain registry, PDF layout, scoring, or UI components.

## Verification

- Trace with a low `maxDepth` on a wallet with a long chain: depth-specific message appears, not "no exchange reached".
- Trace a wide fan-out wallet that hits the address cap first: address-cap wording unchanged.
- Trace a genuine dead-end wallet: reports "no servable endpoint", not depth-capped.
- `npx tsgo --noEmit` and `bun run build` clean; no console errors.
