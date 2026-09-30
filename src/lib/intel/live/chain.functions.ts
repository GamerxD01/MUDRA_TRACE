import { createServerFn } from "@tanstack/react-start";
import { isPricedStable } from "../stablecoins";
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

// Fallback only — the live UI (NewInvestigation.tsx) always passes explicit
// maxDepth/maxAddresses from drafting-floor.ts's getMaxHops()/
// getMaxAddresses(), whose own defaults are the ones that actually matter
// day to day. Kept in sync with those (see drafting-floor.ts for why).
const DEFAULT_MAX_DEPTH = 6;

const DEFAULT_MAX_ADDRESSES = 30;

export const lookupWallet = createServerFn({ method: "POST" })
  .validator((input: LookupInput) => {
    const address = String(input?.address ?? "").trim();
    const chain = input?.chain;
    if (!LIVE_CHAINS.includes(chain)) throw new Error(`Unsupported network: ${String(chain)}`);
    if (!isValidAddress(address, chain)) throw new Error(`That is not a valid ${chain} address`);
    const maxDepth = Math.min(20, Math.max(2, Math.round(input?.maxDepth ?? DEFAULT_MAX_DEPTH)));
    const maxAddresses = Math.min(100, Math.max(5, Math.round(input?.maxAddresses ?? DEFAULT_MAX_ADDRESSES)));
    return { address, chain, expand: input.expand !== false, maxDepth, maxAddresses };
  })
  .handler(async ({ data }): Promise<LiveLookupResult> => {
    const { fetchWalletChainOnly, attributeAddressesBatchViaPublicAml } = await import("./provider.server");
    try {
      const warnings: string[] = [];
      // `root` (and every key in visited/fetched/totals) is lowercased ONLY
      // for de-duplication. The address itself keeps its original case
      // everywhere it is fetched or sent onward: Tron (base58) and legacy
      // Bitcoin (1…/3…) addresses are case-sensitive, so a lowercased copy
      // is a different, invalid address — TronGrid, mempool.space and
      // PublicAML all reject it.
      const root = data.address.toLowerCase();
      // Chain-only fetch during the walk below — PublicAML attribution for
      // every address the trace visits happens ONCE, in a single batched
      // call, after the walk finishes (see below). This decouples how deep
      // the walk goes from how many PublicAML calls it costs.
      let primary = await fetchWalletChainOnly(data.chain, data.address);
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
          { address: data.address, depth: 0, parent: "", priority: 0 },
        ];

        while (frontier.length && visited.size < data.maxAddresses && visitedCount < data.maxAddresses) {
          const current = frontier.shift()!;
          const isRoot = current.address.toLowerCase() === root;

          const payload =
            isRoot
              ? primary
              : fetched.get(current.address.toLowerCase()) ??
                (await fetchWalletChainOnly(data.chain, current.address).catch((e) => {
                  warnings.push(`Could not expand ${current.address.slice(0, 10)}…: ${e instanceof Error ? e.message : "failed"}`);
                  return null;
                }));
          if (!payload) continue;
          fetched.set(current.address.toLowerCase(), payload);

          const parent = isRoot ? undefined : current.parent;
          if (!isRoot && typeof parent === "string") {
            nodes.push({
              address: current.address,
              payload,
              depth: current.depth,
              parent,
            });
          }

          const me = payload.address.toLowerCase();

          // Stop expanding OUTWARD from this node once its OWN identity
          // resolves to a known custodial VASP/mixer — the branch has
          // reached a terminal endpoint. This node itself is still recorded
          // above (nodes.push) so it shows up in the graph; we just don't
          // chase its further counterparties. (Previously this checked each
          // *counterparty's* role and skipped adding it to `totals` at all,
          // which meant a wallet's own known-mixer/VASP hop never got queued
          // as a node and silently vanished from the trace instead of
          // appearing as the terminal node it actually is.)
          const ownKnown =
            isRoot ? undefined : lookupKnown(current.address, data.chain) ?? payload.entityTags?.[me];
          const isTerminalNode = Boolean(
            ownKnown && (ownKnown.role === "hot" || ownKnown.role === "deposit" || ownKnown.role === "mixer"),
          );

          // key (lowercase) -> summed value; `original` keeps the real-case address.
          const totals = new Map<string, number>();
          const original = new Map<string, string>();
          if (!isTerminalNode) {
            for (const t of payload.transfers) {
              if (t.from.toLowerCase() !== me) continue;
              if (!t.to || t.to.toLowerCase() === me) continue;
              const addr = t.to.toLowerCase();
              if (visited.has(addr)) continue;
              // Token units are not USD: price stablecoins at face value and
              // any other non-native token at 0 (no price oracle), instead of
              // treating e.g. 1,000,000 of a meme token as $1M.
              const u =
                t.asset === payload.asset
                  ? t.value * payload.nativePriceUsd
                  : isPricedStable(t.asset, t.contract)
                    ? t.value
                    : 0;
              totals.set(addr, (totals.get(addr) ?? 0) + u);
              if (!original.has(addr)) original.set(addr, t.to);
            }
          }

          // At the hop ceiling (or a terminal VASP/mixer node) we stop
          // following this branch. Only record it as depth-capped when there
          // were genuinely unexplored onward transfers — a dead-end wallet,
          // or a terminal node we deliberately stopped expanding, wouldn't
          // have populated `totals` at all.
          if (current.depth >= data.maxDepth || isTerminalNode) {
            if (totals.size > 0) depthCapped = true;
            continue;
          }

          const nextDepth = current.depth + 1;
          // Two reserved slot pools per level, not one value-sorted top-5.
          // PublicAML's own multi-hop graph (compare the "hop N" list a user
          // can pull from their site) routinely surfaces mixer/DEX/bridge
          // contacts reached only through a near-zero-value transfer — a
          // dust/"probe" transfer preceding a real deposit is itself a known
          // laundering pattern, not noise to be filtered out. A pure
          // highest-value selection means any such edge loses to literally
          // every real-money transfer at the same wallet and is dropped
          // forever, regardless of how much hop/address budget is available
          // — which is exactly why known entities from PublicAML's own graph
          // (e.g. a mixer several hops out) never appeared here at all.
          // HIGH_VALUE_SLOTS still follows the money first (that's real
          // signal too); LOW_VALUE_SLOTS is reserved for the lowest-value
          // remaining edges — including literal 0 — so a dust-value branch
          // gets a guaranteed chance to be explored instead of being
          // permanently out-competed.
          const HIGH_VALUE_SLOTS = 4;
          const LOW_VALUE_SLOTS = 3;
          const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
          const highValue = sorted.slice(0, HIGH_VALUE_SLOTS);
          const highValueAddrs = new Set(highValue.map(([addr]) => addr));
          const lowValue = sorted
            .filter(([addr]) => !highValueAddrs.has(addr))
            .sort((a, b) => a[1] - b[1])
            .slice(0, LOW_VALUE_SLOTS);
          const top = [...highValue, ...lowValue].map(([addr, priority]) => ({
            address: original.get(addr) ?? addr,
            depth: nextDepth,
            parent: current.address,
            priority,
          }));

          for (const n of top) {
            if (visited.has(n.address.toLowerCase())) continue;
            // Check the cap BEFORE adding to `visited`/`frontier`, not after.
            // Adding first and rejecting the push afterward (the previous
            // order) still let `visited.size` overshoot `maxAddresses` by
            // however many candidates got rejected in this batch, which
            // tripped the outer while loop's `visited.size < maxAddresses`
            // guard prematurely — silently abandoning candidates from
            // *earlier* in this same batch that WERE within the cap and had
            // already been pushed to `frontier`, but never got shifted off
            // and actually fetched into the trace result.
            if (visitedCount >= data.maxAddresses) {
              warnings.push(
                `Trace stopped at ${data.maxAddresses} visited addresses (${data.maxDepth} hop maximum).`,
              );
              break;
            }
            visited.add(n.address.toLowerCase());
            visitedCount += 1;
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

      // Now that the walk is done, attribute every address it visited (the
      // subject wallet plus every node) in one batched PublicAML call
      // instead of one call per node. amlScore/amlCategoryName/
      // amlScoreBreakdown only matter on `primary` — the risk-scoring
      // pipeline (usesPublicAmlScore/scoreRiskFromPublicAml in build.ts)
      // only ever reads those off the subject wallet's own payload — every
      // other node just needs its label for display in the graph/entity
      // pages.
      // Label every counterparty the case will DISPLAY, not only the wallets
      // the walk visited: the subject's own counterparties (inbound senders
      // and outbound recipients the walk didn't follow) and each visited
      // node's largest counterparties. Previously these always showed
      // "UNATTRIBUTED" and PublicAML-flagged mixer / sanction contacts among
      // them were missed by scoring. Batches are 100 addresses per call.
      const counterpartiesOf = (pl: LiveWalletPayload, limit: number): string[] => {
        const me = pl.address.toLowerCase();
        const vol = new Map<string, { addr: string; v: number }>();
        for (const t of pl.transfers) {
          const other = t.from.toLowerCase() === me ? t.to : t.from;
          if (!other || other.toLowerCase() === me) continue;
          const k = other.toLowerCase();
          const cur = vol.get(k) ?? { addr: other, v: 0 };
          cur.v += t.value;
          vol.set(k, cur);
        }
        return [...vol.values()].sort((a, b) => b.v - a.v).slice(0, limit).map((x) => x.addr);
      };
      const rawAddrs = [
        data.address,
        ...nodes.map((n) => n.address),
        ...counterpartiesOf(primary, 400),
        ...nodes.flatMap((n) => counterpartiesOf(n.payload, 25)),
      ].filter((a) => a && isValidAddress(a, data.chain));
      // Dedupe (preserving first-seen order: subject, then visited nodes,
      // then counterparties, which are already value-sorted within each
      // counterpartiesOf() call) and hard-cap the list before it ever
      // reaches PublicAML. A wallet with a lot of history — or just a
      // typical amount of dust/airdrop spam, which touches nearly every
      // address on-chain regardless of how "active" it looks — can easily
      // produce 300-1000+ distinct counterparties here. Each 100-address
      // chunk is its own PublicAML round trip, and every chunk goes through
      // a single shared, serialized queue (see publicaml.server.ts) with up
      // to 3 attempts and up to a 20s timeout each — so an uncapped list
      // turned one lookup into many minutes of sequential network calls,
      // which is exactly why this looked like an indefinite hang rather
      // than a slow response. Capping at MAX_ATTRIBUTION_ADDRESSES keeps
      // this to at most a couple of chunks.
      const MAX_ATTRIBUTION_ADDRESSES = 150;
      const seenAttr = new Set<string>();
      const allAddrs: string[] = [];
      for (const a of rawAddrs) {
        const k = a.toLowerCase();
        if (seenAttr.has(k)) continue;
        seenAttr.add(k);
        allAddrs.push(a);
        if (allAddrs.length >= MAX_ATTRIBUTION_ADDRESSES) break;
      }
      if (rawAddrs.length > allAddrs.length) {
        warnings.push(
          `Attribution limited to the ${MAX_ATTRIBUTION_ADDRESSES} highest-value addresses (${rawAddrs.length} were eligible); some counterparties may show as UNATTRIBUTED.`,
        );
      }
      // Never let PublicAML attribution block the whole lookup indefinitely.
      // Every individual fetchEnrich call already has its own timeout, but a
      // handful of chunks in the worst case (repeated 429s/5xx, each
      // retried with backoff) could still stack up past what a user will
      // wait for. Race the batched call against a hard ceiling so the trace
      // always returns — with real on-chain data and a warning instead of
      // labels — rather than hanging.
      const ATTRIBUTION_TIMEOUT_MS = 25_000;
      let attributionTimer: ReturnType<typeof setTimeout> | undefined;
      const attributed: Record<
        string,
        { known?: import("../known-addresses-types").KnownAddress; amlScore?: number; amlCategoryName?: string; amlScoreBreakdown?: LiveWalletPayload["amlScoreBreakdown"] }
      > = await Promise.race([
        attributeAddressesBatchViaPublicAml(data.chain, allAddrs),
        new Promise<never>((_, reject) => {
          attributionTimer = setTimeout(
            () => reject(new Error(`PublicAML attribution timed out after ${ATTRIBUTION_TIMEOUT_MS / 1000}s`)),
            ATTRIBUTION_TIMEOUT_MS,
          );
        }),
      ])
        .catch((e) => {
          warnings.push(`Batch attribution failed: ${e instanceof Error ? e.message : "unknown error"}`);
          return {};
        })
        .finally(() => clearTimeout(attributionTimer));
      // Build ONE shared address -> identity map covering every address the
      // batch call labeled. This has to be merged, in full, into EVERY
      // payload's entityTags below — not just each address's own entry into
      // its own payload. resolveKnown(other, payload) (build.ts) looks up
      // `payload.entityTags[other]` to identify a wallet's COUNTERPARTIES,
      // not its own address, so a payload that only carries its own tag can
      // never resolve any of its counterparties from this batch result.
      // That was the actual bug behind two symptoms that looked unrelated:
      // known mixers/VASPs reachable mid-trace showing as UNATTRIBUTED on
      // the graph (aggregate() couldn't resolve them as counterparties of
      // whichever node they were attached to), and risk silently dropping
      // back to a low score (hardRegistryHits()'s mixer/sanctioned floor
      // scans the subject's OWN counterparty list via the same resolveKnown
      // path, so a real mixer contact went undetected there too).
      const entityTagsMap: Record<string, import("../known-addresses-types").KnownAddress> = {};
      for (const [addr, a] of Object.entries(attributed)) {
        if (a.known) entityTagsMap[addr] = a.known;
      }

      const rootAttr = attributed[root];
      primary = {
        ...primary,
        entityTags: { ...primary.entityTags, ...entityTagsMap },
        ...(rootAttr?.known ? { source: "publicaml" as const } : {}),
        ...(rootAttr?.amlScore !== undefined ? { amlScore: rootAttr.amlScore } : {}),
        ...(rootAttr?.amlCategoryName !== undefined ? { amlCategoryName: rootAttr.amlCategoryName } : {}),
        ...(rootAttr?.amlScoreBreakdown !== undefined ? { amlScoreBreakdown: rootAttr.amlScoreBreakdown } : {}),
      };
      for (const n of nodes) {
        n.payload = { ...n.payload, entityTags: { ...n.payload.entityTags, ...entityTagsMap } };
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
