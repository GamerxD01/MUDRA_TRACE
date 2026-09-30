import { createServerFn } from "@tanstack/react-start";
import type { LiveChain } from "./types";

export interface ChainHealth {
  /** A live chain, or the string "PublicAML" for the attribution dataset's
   *  own probed status (it is not itself a chain). */
  chain: LiveChain | "PublicAML";
  status: "CONNECTED" | "DEGRADED" | "OFFLINE";
  latency: number;
  provider: string;
  height: number;
  detail: string;
}

/** Pings every connected data provider and reports real latency and chain tip. */
export const chainHealth = createServerFn({ method: "POST" })
  .validator(() => undefined)
  .handler(async (): Promise<ChainHealth[]> => {
    const { probeChains } = await import("./health.server");
    return probeChains();
  });

export interface PublicAmlFreshness {
  reachable: boolean;
  /** ISO timestamp if the feed-stats endpoint reported one. */
  updatedAt: string | null;
  detail: string;
}

/** Dataset-freshness reading for the Settings screen: when PublicAML's own
 *  feed last refreshed, rather than a chain tip. */
export const publicAmlFreshness = createServerFn({ method: "POST" })
  .validator(() => undefined)
  .handler(async (): Promise<PublicAmlFreshness> => {
    const { fetchFeedStats } = await import("./publicaml.server");
    try {
      const stats = await fetchFeedStats();
      const updatedAt = typeof stats.updated_at === "string" ? stats.updated_at : null;
      return {
        reachable: true,
        updatedAt,
        detail: updatedAt ? `Dataset last updated ${updatedAt}` : "Reachable; no freshness timestamp reported",
      };
    } catch (e) {
      return {
        reachable: false,
        updatedAt: null,
        detail: e instanceof Error ? e.message : "PublicAML feed-stats unreachable",
      };
    }
  });
