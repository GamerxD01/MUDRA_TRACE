import { createServerFn } from "@tanstack/react-start";
import { isValidAddress, type LiveChain, type LiveLookupResult, type LiveTrace } from "./types";
import { LIVE_CHAINS } from "./types";
import { lookupKnown } from "../known-addresses";

interface LookupInput {
  address: string;
  chain: LiveChain;
  expand?: boolean;
}

export const lookupWallet = createServerFn({ method: "POST" })
  .inputValidator((input: LookupInput) => {
    const address = String(input?.address ?? "").trim();
    const chain = input?.chain;
    if (!LIVE_CHAINS.includes(chain)) throw new Error(`Unsupported network: ${String(chain)}`);
    if (!isValidAddress(address, chain)) throw new Error(`That is not a valid ${chain} address`);
    return { address, chain, expand: input.expand !== false };
  })
  .handler(async ({ data }): Promise<LiveLookupResult> => {
    const { fetchWallet } = await import("./provider.server");
    try {
      const primary = await fetchWallet(data.chain, data.address);
      const warnings: string[] = [];
      const hops: LiveTrace["hops"] = [];

      if (data.expand && primary.transfers.length > 0) {
        // Expand the highest-value unattributed outbound counterparties so the
        // trace can reach an exchange at hop 2.
        const me = primary.address.toLowerCase();
        const totals = new Map<string, number>();
        for (const t of primary.transfers) {
          if (t.from.toLowerCase() !== me) continue;
          if (!t.to || t.to.toLowerCase() === me) continue;
          if (lookupKnown(t.to, data.chain)) continue;
          const usd = t.asset === primary.asset ? t.value * primary.nativePriceUsd : t.value;
          totals.set(t.to, (totals.get(t.to) ?? 0) + usd);
        }
        const targets = [...totals.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([addr]) => addr);

        const results = await Promise.allSettled(
          targets.map((addr) => fetchWallet(data.chain, addr)),
        );
        results.forEach((r, i) => {
          const addr = targets[i]!;
          if (r.status === "fulfilled") hops.push({ address: addr, payload: r.value });
          else warnings.push(`Could not expand ${addr.slice(0, 10)}…`);
        });
      }

      if (primary.transfers.length === 0) {
        warnings.push("No transfers returned for this address on the selected network.");
      }
      if (primary.truncated) {
        warnings.push("History capped at the most recent transfers by the data provider.");
      }

      return { primary, hops, warnings };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Lookup failed" };
    }
  });
