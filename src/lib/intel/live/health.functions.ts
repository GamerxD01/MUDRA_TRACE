import { createServerFn } from "@tanstack/react-start";
import type { LiveChain } from "./types";

export interface ChainHealth {
  chain: LiveChain;
  status: "CONNECTED" | "DEGRADED" | "OFFLINE";
  latency: number;
  provider: string;
  height: number;
  detail: string;
}

/** Pings every connected data provider and reports real latency and chain tip. */
export const chainHealth = createServerFn({ method: "GET" }).handler(
  async (): Promise<ChainHealth[]> => {
    const { probeChains } = await import("./health.server");
    return probeChains();
  },
);
