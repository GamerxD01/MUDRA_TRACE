/**
 * Held-out seed split for deposit-sweep recall.
 *
 * Deterministically shuffles the seed list with a seeded PRNG, takes the first
 * 70% as the seed set and the remaining 30% as held-out. The detector is then
 * restricted to the seed set and asked to recover held-out addresses. Because
 * the registry is a static address list, the detector expands a seed address to
 * its entity: a held-out address is "recovered" when the same entity appears in
 * the seed set (the realistic deposit-sweep scenario is that once one exchange
 * wallet is known, other wallets of the same exchange become attributable).
 */
import { KNOWN_ADDRESSES, isVaspRole } from "../known-addresses";
import type { Chain } from "../types";
import { wilsonPercent } from "./wilson";

export interface SeedAddress {
  address: string;
  chain: Chain;
  entity: string;
  entityId: string;
}

export interface SeedSplitResult {
  seed: number;
  ratio: number;
  total: number;
  seedCount: number;
  heldOutCount: number;
  recovered: number;
  recall: ReturnType<typeof wilsonPercent>;
  date: string;
}

/** Seeded PRNG (Mulberry32). */
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Build the seed list from every known exchange/hot/deposit VASP address in the registry. */
export function buildSeedListFromRegistry(): SeedAddress[] {
  const out: SeedAddress[] = [];
  const seen = new Set<string>();
  for (const [address, meta] of Object.entries(KNOWN_ADDRESSES)) {
    if (!isVaspRole(meta.role)) continue;
    const key = `${meta.chain ?? "unknown"}:${address.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      address,
      chain: meta.chain ?? "Ethereum",
      entity: meta.name,
      entityId: meta.entityId,
    });
  }
  return out;
}

/** Detect whether a held-out address is recoverable from the seed set alone.
 *  Recovery means the address's entity is represented in the seed set. */
function isRecoveredFromSeed(
  addr: SeedAddress,
  seedEntityIds: Set<string>,
): boolean {
  return seedEntityIds.has(addr.entityId);
}

export function runSeedSplit(seed = 26182): SeedSplitResult {
  const all = buildSeedListFromRegistry();
  const rng = mulberry32(seed);
  const shuffled = shuffle(all, rng);
  const ratio = 0.7;
  const splitAt = Math.floor(shuffled.length * ratio);
  const seedList = shuffled.slice(0, splitAt);
  const heldOut = shuffled.slice(splitAt);

  const seedEntityIds = new Set(seedList.map((s) => s.entityId));

  let recovered = 0;
  for (const h of heldOut) {
    if (isRecoveredFromSeed(h, seedEntityIds)) recovered++;
  }

  return {
    seed,
    ratio,
    total: all.length,
    seedCount: seedList.length,
    heldOutCount: heldOut.length,
    recovered,
    recall: wilsonPercent(recovered, heldOut.length),
    date: new Date().toISOString().slice(0, 10),
  };
}
