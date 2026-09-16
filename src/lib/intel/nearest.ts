import type { VaspCandidate } from "./types";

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
