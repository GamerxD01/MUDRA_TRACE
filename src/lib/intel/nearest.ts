import type { VaspCandidate } from "./types";
import { isDescriptiveLabel, isNonCustodialName } from "./custodial";

/**
 * Canonical "nearest VASP" definition, shared by the case builder and every
 * screen: a servable custodial route wins over a context-only contact, then the
 * fewest hops, then the higher scored confidence.
 */
export function canonicalNearestVasp(
  candidates: VaspCandidate[] | undefined,
): VaspCandidate | null {
  if (!candidates || !candidates.length) return null;
  return candidates.reduce((a, b) => {
    if (!!a.servable !== !!b.servable) return a.servable ? a : b;
    if (a.hops !== b.hops) return a.hops < b.hops ? a : b;
    return b.confidence > a.confidence ? b : a;
  });
}

/**
 * The furthest custodial exchange the traced money reached — the "last VASP".
 * The nearest VASP holds KYC for the account that first received the
 * suspect's funds (strongest disclosure target); the last one shows where the
 * money may sit now (useful for a freeze). Returns null when the trace reached
 * only one exchange, or the furthest one is the same exchange as the nearest.
 */
export function lastExchange(
  candidates: VaspCandidate[] | undefined,
  nearest?: { entityName: string; depositAddress: string } | null,
): VaspCandidate | null {
  const eligible = (candidates ?? []).filter(
    (v) =>
      v.servable &&
      v.direction !== "inbound" &&
      !isNonCustodialName(v.entityName) &&
      !isDescriptiveLabel(v.entityName),
  );
  if (!eligible.length) return null;
  const last = eligible.reduce((a, b) => (b.hops > a.hops || (b.hops === a.hops && b.share > a.share) ? b : a));
  const first = nearest ?? canonicalNearestVasp(eligible);
  if (!first) return last;
  // Hidden only when it is literally the same wallet as the nearest one; a
  // different wallet of the same exchange (e.g. two ChangeNOW addresses) is
  // still shown, since that is where the funds were last seen.
  if (last.depositAddress.toLowerCase() === first.depositAddress.toLowerCase()) return null;
  return last;
}
