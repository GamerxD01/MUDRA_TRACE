# Make the "Unattributed" caption honest

## Why the two numbers disagree

Risk (72) and attribution are measured from different things:

- Risk scores the wallet's own behaviour: value moved, rapid flows, counterparty
  spread, sanctioned or high-risk contacts.
- Attribution answers a separate question: did the traced path reach a known
  exchange or service address we can name and serve a request on?

In this case the trace never reached a tagged exchange within the traced depth, so
there is no candidate VASP and no confidence number at all. The case screen then
prints "below threshold", which wrongly suggests a VASP was found but scored too
low. A dangerous wallet with no known exchange in its path is entirely normal.

## Change

On the case detail screen (`src/routes/investigations/$caseId.tsx`, the "Attributed
VASP" card), distinguish the two states instead of always saying "below threshold":

- A named VASP with a score -> "NN% confidence" (unchanged).
- No VASP reached -> "no exchange reached in traced path".
- A VASP found but scored under the drafting floor -> "NN% — below drafting floor".

Nothing else changes: no scoring, verdict, provider, layout or wording changes
elsewhere.

## Optional follow-up

If you want, the same card can also show the nearest candidate exchange and its hop
distance when one exists but is under the floor, so the analyst sees why it was not
promoted. Say the word and I will include it.
