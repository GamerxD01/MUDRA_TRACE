import { createServerFn } from "@tanstack/react-start";
import {
  isValidAddress,
  type LiveChain,
  type LiveLookupResult,
  type LiveTrace,
  type LiveTraceNode,
  type LiveWalletPayload,
} from "./types";
import { LIVE_CHAINS } from "./types";
import { lookupKnown } from "../known-addresses";

interface LookupInput {
  address: string;
  chain: LiveChain;
  expand?: boolean;
  /** Maximum depth from the subject wallet. Default 6, capped at 20. */
  maxDepth?: number;
  /** Maximum total unique addresses visited. Default 30. */
  maxAddresses?: number;
}

const DEFAULT_MAX_DEPTH = 6;
const DEFAULT_MAX_ADDRESSES = 30;

export const lookupWallet = createServerFn({ method: "POST" })
  .inputValidator((input: LookupInput) => {
    const address = String(input?.address ?? "").trim();
    const chain = input?.chain;
    if (!LIVE_CHAINS.includes(chain)) throw new Error(`Unsupported network: ${String(chain)}`);
    if (!isValidAddress(address, chain)) throw new Error(`That is not a valid ${chain} address`);
    const maxDepth = Math.min(20, Math.max(2, Math.round(input?.maxDepth ?? DEFAULT_MAX_DEPTH)));
    const maxAddresses = Math.min(100, Math.max(5, Math.round(input?.maxAddresses ?? DEFAULT_MAX_ADDRESSES)));
    return { address, chain, expand: input.expand !== false, maxDepth, maxAddresses };
  })
  .handler(async ({ data }): Promise<LiveLookupResult> => {
    const { fetchWallet } = await import("./provider.server");
    try {
      const warnings: string[] = [];
      const root = data.address.toLowerCase();
      const primary = await fetchWallet(data.chain, data.address);
      const nodes: LiveTraceNode[] = [];
      const fetched = new Map<string, LiveWalletPayload>();
      fetched.set(root, primary);
      let visitedCount = 1;
      let depthCapped = false;

      if (data.expand && primary.transfers.length > 0) {
        // Iterative bounded frontier expansion. At each level, pick the highest-
        // value unattributed outbound counterparties and fetch them. Stop
        // following a branch once it reaches a known custodial VASP.
        const visited = new Set<string>([root]);
        let frontier: { address: string; depth: number; parent: string; priority: number }[] = [
          { address: root, depth: 0, parent: "", priority: 0 },
        ];

        while (frontier.length && visited.size < data.maxAddresses && visitedCount < data.maxAddresses) {
          const current = frontier.shift()!;

          const payload =
            current.address === root
              ? primary
              : fetched.get(current.address.toLowerCase()) ??
                (await fetchWallet(data.chain, current.address).catch((e) => {
                  warnings.push(`Could not expand ${current.address.slice(0, 10)}…: ${e instanceof Error ? e.message : "failed"}`);
                  return null;
                }));
          if (!payload) continue;
          fetched.set(current.address.toLowerCase(), payload);

          const parent = current.address === root ? undefined : current.parent;
          if (current.address !== root && typeof parent === "string") {
            nodes.push({
              address: current.address,
              payload,
              depth: current.depth,
              parent,
            });
          }

          const me = payload.address.toLowerCase();
          const totals = new Map<string, number>();
          for (const t of payload.transfers) {
            if (t.from.toLowerCase() !== me) continue;
            if (!t.to || t.to.toLowerCase() === me) continue;
            const addr = t.to.toLowerCase();
            // Stop expanding a branch when it reaches a known custodial VASP.
            const known = lookupKnown(addr, data.chain);
            if (known && (known.role === "hot" || known.role === "deposit")) continue;
            if (visited.has(addr)) continue;
            const u = t.asset === payload.asset ? t.value * payload.nativePriceUsd : t.value;
            totals.set(addr, (totals.get(addr) ?? 0) + u);
          }

          // At the hop ceiling we stop following this branch. Only record it as
          // depth-capped when there were genuinely unexplored onward transfers —
          // a dead-end wallet would have yielded nothing at any depth.
          if (current.depth >= data.maxDepth) {
            if (totals.size > 0) depthCapped = true;
            continue;
          }

          const nextDepth = current.depth + 1;
          const top = [...totals.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([addr, priority]) => ({ address: addr, depth: nextDepth, parent: current.address, priority }));

          for (const n of top) {
            if (visited.has(n.address)) continue;
            visited.add(n.address);
            visitedCount += 1;
            if (visitedCount > data.maxAddresses) {
              warnings.push(
                `Trace stopped at ${data.maxAddresses} visited addresses (${data.maxDepth} hop maximum).`,
              );
              break;
            }
            frontier.push(n);
          }
          // Prioritise deeper expansion by highest current value.
          frontier = frontier.sort((a, b) => b.priority - a.priority);
        }

        if (visitedCount >= data.maxAddresses && !warnings.some((w) => w.includes("Trace stopped"))) {
          warnings.push(`Trace reached the configured address cap (${data.maxAddresses}).`);
        }
        if (depthCapped && visitedCount < data.maxAddresses) {
          warnings.push(
            `Trace reached its configured depth limit (${data.maxDepth} hops) with unexplored branches remaining.`,
          );
        }
      }

      if (primary.transfers.length === 0) {
        warnings.push("No transfers returned for this address on the selected network.");
      }
      if (primary.truncated) {
        warnings.push("History capped at the most recent transfers by the data provider.");
      }

      const addressCapped = data.expand && visitedCount >= data.maxAddresses;
      return {
        primary,
        nodes,
        warnings,
        addressCapped,
        depthCapped,
        capped: addressCapped || depthCapped,
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Lookup failed" };
    }
  });
