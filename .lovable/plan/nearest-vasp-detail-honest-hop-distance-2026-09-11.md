# Nearest-VASP detail + honest hop distance

## Why "High 72" sits next to "Unattributed — below threshold"

Risk and attribution measure different things. Risk scores the wallet's own
behaviour (value moved, speed, counterparty spread, sanctioned contacts).
Attribution answers a separate question: did the traced path reach a *named*
exchange address we could serve a request on? On this case no such address was
reached, so there is no confidence figure at all — but the card still prints
"below threshold", which wrongly implies an exchange was found and scored low.

## Why every wallet shows "— HOPS"

Confirmed in the tracing code:

- A hop distance is only recorded when a counterparty is in the known-address
  list AND is tagged `hot` or `deposit` AND received value from the subject.
  Exchanges that only *sent* funds to the subject, and tagged addresses with
  other roles (bridge, swap, otc), are ignored entirely.
- Second-hop expansion only follows the three largest *unattributed* outbound
  counterparties, one level deep. Anything beyond that is invisible.
- When nothing qualifies, the value is empty and the card renders a literal
  "— HOPS", which reads like a bug rather than "no exchange reached".

## Changes

1. Nearest-VASP card (case detail + wallet overview)
   - When a candidate exchange exists: show its name, hop distance, value share
     and confidence, with "below drafting floor" only when it genuinely scored
     under the floor.
   - When none exists: say "No exchange reached in traced path" instead of
     "Unattributed — below threshold" and "— HOPS".

2. Truthful hop distance
   - Record the nearest known VASP even when the only contact is inbound, or
     when the role is bridge / swap / otc — labelled by direction and role so an
     inbound-only or non-custodial contact is clearly not a deposit route.
   - Keep the existing rule that only an outbound custodial deposit can support
     a drafted request; the extra candidates are context, not grounds.
   - Widen second-hop expansion from the top 3 outbound counterparties to the
     top 5, so more real routes are found within the same one-level depth.

3. Distance card copy
   - Show "1 hop — direct deposit", "2 hops — via 1 intermediary", or
     "Not reached within traced depth", instead of a bare dash and "HOPS".

## Technical notes

Files: `src/lib/intel/live/build.ts` (candidate collection, `vaspHops`,
`vaspProximityHops`), `src/lib/intel/live/chain.functions.ts` (expansion
breadth), `src/routes/wallet.tsx` and `src/routes/investigations/$caseId.tsx`
(card rendering and captions). No change to verdict rules, drafting floor,
scoring formulas, providers, PDF layout or visual design.

## Verification

Typecheck, production build, and a headless pass over a wallet that reaches an
exchange and one that does not, confirming each card reads correctly.
