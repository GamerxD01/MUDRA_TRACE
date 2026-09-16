import type {
  Attribution,
  CaseGraph,
  Chain,
  GraphEdge,
  GraphNode,
  Investigation,
  RiskBand,
  RiskFactor,
  TimelineEvent,
  Transaction,
  Typology,
  VaspCandidate,
  Wallet,
} from "../types";
import {
  lookupKnown,
  lookupKnownWithCluster,
  threatOf,
  THREAT_LABEL,
  type KnownAddress,
  type ThreatCategory,
} from "../known-addresses";
import { usd as fmtUsd } from "../format";
import { computeVerdict, type VerdictType } from "../verdict";
import { canonicalNearestVasp } from "../nearest";
import type { LiveTrace, LiveTransfer, LiveWalletPayload } from "./types";
import {
  combine,
  fatfLabel,
  mainlyProvisional,
  newSignal,
  type Signal,
  weightSourceLabel,
} from "./scoring";

const STABLES = new Set(["USDT", "USDC", "DAI", "BUSD", "TUSD", "FDUSD", "USDD", "PYUSD"]);

function usdOf(t: LiveTransfer, p: LiveWalletPayload): number {
  if (t.asset === p.asset) return t.value * p.nativePriceUsd;
  if (STABLES.has(t.asset.toUpperCase())) return t.value;
  return 0;
}

function band(score: number): RiskBand {
  if (score >= 85) return "CRITICAL";
  if (score >= 65) return "HIGH";
  if (score >= 40) return "MEDIUM";
  return "LOW";
}

function iso(ts: number) {
  return new Date(ts * 1000).toISOString();
}

function short(a: string) {
  return a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a;
}

function kindOf(known: KnownAddress | undefined): GraphNode["kind"] {
  if (!known) return "unknown";
  if (known.type === "Sanctioned" || known.role === "sanctioned") return "sanctioned";
  switch (known.role) {
    case "mixer":
      return "mixer";
    case "bridge":
      return "bridge";
    case "swap":
      return "swap";
    case "defi":
      return "defi";
    case "otc":
      return "otc";
    case "deposit":
      return "deposit";
    default:
      return "vasp";
  }
}

interface Counterparty {
  address: string;
  known: KnownAddress | undefined;
  label: string;
  inUsd: number;
  outUsd: number;
  usd: number;
  txCount: number;
  lastTs: number;
  asset: string;
  amount: number;
  risk: number;
  clusterId?: string | undefined;
}

function resolveKnown(other: string, p: LiveWalletPayload): KnownAddress | undefined {
  // Direct tag or, for Bitcoin, common-input-ownership cluster fallback.
  return lookupKnown(other, p.chain) ?? lookupKnownWithCluster(other, p.chain as Chain, p.clusters);
}

function aggregate(p: LiveWalletPayload): Counterparty[] {
  const me = p.address.toLowerCase();
  const map = new Map<string, Counterparty>();
  for (const t of p.transfers) {
    const outbound = t.from.toLowerCase() === me;
    let otherRaw = outbound ? t.to : t.from;
    if (!otherRaw || otherRaw.toLowerCase() === me) continue;

    // Strip synthetic cluster marker added by the Bitcoin provider for display
    // resolution through lookupKnownWithCluster.
    const isClusterMarker = otherRaw.toLowerCase().startsWith("cluster:");
    const lookupAddr = isClusterMarker ? otherRaw.slice(8) : otherRaw;
    const known = resolveKnown(lookupAddr, p);
    const usd = usdOf(t, p);
    const key = otherRaw.toLowerCase();
    const c =
      map.get(key) ??
      ({
        address: otherRaw,
        known,
        label: known?.name ?? "UNATTRIBUTED WALLET",
        inUsd: 0,
        outUsd: 0,
        usd: 0,
        txCount: 0,
        lastTs: 0,
        asset: t.asset,
        amount: 0,
        risk: known?.risk ?? 52,
        clusterId: p.clusters?.[lookupAddr.toLowerCase()] ?? undefined,
      } satisfies Counterparty);
    if (outbound) c.outUsd += usd;
    else c.inUsd += usd;
    c.usd += usd;
    c.txCount += 1;
    c.amount += t.value;
    c.asset = t.asset;
    c.lastTs = Math.max(c.lastTs, t.ts);
    map.set(key, c);
  }
  return [...map.values()].sort((a, b) => b.usd - a.usd || b.txCount - a.txCount);
}

/* ------------------------------------------------------------------ */
/* Weight sources                                                        */
/* ------------------------------------------------------------------ */

const MIXER_SOURCE: Signal["weightSource"] = {
  kind: "published-prior",
  citation: "FATF 2020 red-flag indicator: use of mixing/anonymising services",
  precision: 0.9,
  recall: 0.85,
};

const BRIDGE_SOURCE: Signal["weightSource"] = {
  kind: "capped-placeholder",
  note: "Cross-chain movement is structurally suspicious but not independently measured in this build.",
};

const SANCTIONED_SOURCE: Signal["weightSource"] = {
  kind: "published-prior",
  citation: "OFAC SDN / sanctioned-entity dataset lookup",
  precision: 0.95,
  recall: 0.9,
};

const BEHAVIOURAL_SOURCE: Signal["weightSource"] = {
  kind: "capped-placeholder",
  note: "Behavioural pattern heuristic; awaiting reviewed-case measurement.",
};

const NETWORK_SOURCE: Signal["weightSource"] = {
  kind: "capped-placeholder",
  note: "Network-structure heuristic; awaiting reviewed-case measurement.",
};

const TRANSACTION_SOURCE: Signal["weightSource"] = {
  kind: "capped-placeholder",
  note: "Transaction-scale heuristic; awaiting reviewed-case measurement.",
};

const COUNTERPARTY_SOURCE: Signal["weightSource"] = {
  kind: "capped-placeholder",
  note: "Counterparty-risk heuristic; awaiting reviewed-case measurement.",
};

/* ------------------------------------------------------------------ */
/* Typologies                                                            */
/* ------------------------------------------------------------------ */

function detectTypologies(p: LiveWalletPayload, cps: Counterparty[]): Typology[] {
  const out: Typology[] = [];
  const me = p.address.toLowerCase();
  const outgoing = p.transfers.filter((t) => t.from.toLowerCase() === me);
  const incoming = p.transfers.filter((t) => t.to.toLowerCase() === me);

  const makeTypology = (
    id: string,
    name: string,
    severity: RiskBand,
    evidence: string,
    detail: string,
    signals: Signal[],
  ): Typology => {
    const scored = combine(signals);
    return {
      id,
      name,
      confidence: scored.score,
      severity,
      evidence,
      detail,
      evidenceBasis: scored.contributions.map((c) => ({
        signalId: c.signal.id,
        reason: c.signal.reason,
        fatfCategory: fatfLabel(c.signal.fatfCategory),
        source: weightSourceLabel(c.signal.weightSource),
        points: c.points,
      })),
    };
  };

  const mixers = cps.filter((c) => c.known?.role === "mixer");
  if (mixers.length) {
    out.push(
      makeTypology(
        "mixer",
        "Mixer Interaction",
        "CRITICAL",
        `${mixers.length} transfer group(s) with ${mixers.map((m) => m.known?.name).join(", ")}`,
        "Value moved to or from a known anonymity/mixing service on the live chain.",
        [
          newSignal("mixer", "Mixer / anonymising service contact", "technological-anonymity", MIXER_SOURCE, true),
        ],
      ),
    );
  }

  const bridges = cps.filter((c) => c.known?.role === "bridge");
  if (bridges.length) {
    out.push(
      makeTypology(
        "bridge",
        "Bridge Obfuscation",
        "MEDIUM",
        `${bridges.reduce((s, b) => s + b.txCount, 0)} transfers via ${bridges[0]!.known?.name}`,
        "Funds entered a cross-chain bridge contract; the destination chain is not resolved here.",
        [
          newSignal("bridge", "Cross-chain bridge exposure", "transaction-patterns", BRIDGE_SOURCE, true),
        ],
      ),
    );
  }

  // Rapid movement: outflow within 15 minutes of an inflow
  let rapid = 0;
  for (const i of incoming) {
    if (outgoing.some((o) => o.ts >= i.ts && o.ts - i.ts <= 900)) rapid += 1;
  }
  if (rapid >= 3) {
    out.push(
      makeTypology(
        "rapid",
        "Rapid Movement",
        rapid >= 8 ? "HIGH" : "MEDIUM",
        `${rapid} inflows forwarded within 15 minutes`,
        "Funds are not held; they are forwarded almost immediately after receipt.",
        [
          newSignal("rapid", `${rapid} rapid inflow-outflow pairs`, "transaction-patterns", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // Layering: value split across many distinct outbound counterparties
  const outCps = cps.filter((c) => c.outUsd > 0).length;
  if (outCps >= 4) {
    out.push(
      makeTypology(
        "layering",
        "Layering",
        outCps >= 10 ? "HIGH" : "MEDIUM",
        `${outCps} distinct outbound counterparties`,
        "Outgoing value is fragmented across multiple destinations, a classic layering pattern.",
        [
          newSignal("layering", `${outCps} outbound counterparties`, "transaction-patterns", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // Structuring: repeated similar-sized transfers under $10k
  const small = outgoing.filter((t) => usdOf(t, p) > 0 && usdOf(t, p) < 10_000);
  if (small.length >= 6) {
    out.push(
      makeTypology(
        "structuring",
        "Structuring",
        "MEDIUM",
        `${small.length} outbound transfers below $10,000`,
        "Value divided into repeated sub-threshold transfers rather than a single movement.",
        [
          newSignal("structuring", `${small.length} sub-threshold transfers`, "transaction-size", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // High velocity within a single day
  const byDay = new Map<string, number>();
  for (const t of p.transfers) {
    const d = iso(t.ts).slice(0, 10);
    byDay.set(d, (byDay.get(d) ?? 0) + 1);
  }
  const peak = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  if (peak && peak[1] >= 25) {
    out.push(
      makeTypology(
        "velocity",
        "High Velocity",
        "MEDIUM",
        `${peak[1]} transfers on ${peak[0]}`,
        "Burst activity concentrated in a single day, inconsistent with ordinary personal use.",
        [
          newSignal("velocity", `${peak[1]} transfers in one day`, "transaction-patterns", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // Dormancy reactivation
  const times = p.transfers.map((t) => t.ts).sort((a, b) => a - b);
  for (let i = 1; i < times.length; i++) {
    if (times[i]! - times[i - 1]! > 180 * 86400) {
      out.push(
        makeTypology(
          "dormancy",
          "Dormant Wallet Activation",
          "MEDIUM",
          `${Math.round((times[i]! - times[i - 1]!) / 86400)} day gap before renewed activity`,
          "The wallet sat idle for an extended period and then resumed moving value.",
          [
            newSignal("dormancy", "Long dormancy then reactivation", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
          ],
        ),
      );
      break;
    }
  }

  const vasps = cps.filter((c) => c.known?.role === "hot" || c.known?.role === "deposit");
  if (vasps.length) {
    out.push(
      makeTypology(
        "cashout",
        "Exchange Cash-Out",
        "HIGH",
        `Direct transfers with ${vasps.map((v) => v.known?.name).slice(0, 3).join(", ")}`,
        "The wallet transacts directly with a regulated exchange, giving a lawful disclosure route.",
        [
          newSignal("cashout", "Direct exchange contact", "sender-recipient-profile", COUNTERPARTY_SOURCE, true),
        ],
      ),
    );
  }

  // Threat-ecosystem exposure (OFAC SDN, ransomware, darknet, terror financing, fraud)
  const threats = new Map<ThreatCategory, Counterparty[]>();
  for (const c of cps) {
    const t = threatOf(c.known);
    if (!t || t === "mixer") continue;
    const list = threats.get(t) ?? [];
    list.push(c);
    threats.set(t, list);
  }
  for (const [cat, list] of threats) {
    const value = list.reduce((s, c) => s + c.usd, 0);
    out.push(
      makeTypology(
        `threat-${cat}`,
        THREAT_LABEL[cat],
        "CRITICAL",
        `Direct transfers with ${list
          .map((c) => c.known!.name)
          .slice(0, 3)
          .join(", ")} totalling ${fmtUsd(value)}`,
        "The subject wallet transacted directly with an address listed on the OFAC SDN publication for this ecosystem.",
        [
          newSignal(`threat-${cat}`, `${THREAT_LABEL[cat]} contact`, "source-of-funds", SANCTIONED_SOURCE, true),
        ],
      ),
    );
  }

  // Peel chain: repeated outbound pairs where a large remainder returns to a fresh wallet
  let peel = 0;
  for (const o of outgoing) {
    const u = usdOf(o, p);
    if (u <= 0) continue;
    const sibling = outgoing.find(
      (x) => x !== o && Math.abs(x.ts - o.ts) <= 600 && usdOf(x, p) > u * 4,
    );
    if (sibling && !lookupKnown(sibling.to, p.chain)) peel += 1;
  }
  if (peel >= 3) {
    out.push(
      makeTypology(
        "peel",
        "Peel Chain",
        "HIGH",
        `${peel} small payouts paired with a large remainder moved to a fresh wallet`,
        "Value is peeled off in small amounts while the bulk hops onward, a standard laundering chain.",
        [
          newSignal("peel", `${peel} peel-chain pairs`, "transaction-patterns", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // Fan-out / fan-in consolidation
  const inCps = cps.filter((c) => c.inUsd > 0).length;
  if (inCps >= 15 && outCps <= 3) {
    out.push(
      makeTypology(
        "fanin",
        "Fan-In Consolidation",
        "HIGH",
        `${inCps} funding wallets consolidating into ${outCps} destination(s)`,
        "Many sources pay into this wallet and the value leaves through very few routes — a collector wallet.",
        [
          newSignal("fanin", "Many inflows, few outflows", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }
  if (outCps >= 15 && inCps <= 3) {
    out.push(
      makeTypology(
        "fanout",
        "Fan-Out Distribution",
        "HIGH",
        `${outCps} destination wallets funded from ${inCps} source(s)`,
        "Value received from very few sources is dispersed widely, consistent with a distribution hop.",
        [
          newSignal("fanout", "Few inflows, many outflows", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // Round-amount transfers
  const round = outgoing.filter((t) => {
    const u = usdOf(t, p);
    return u >= 1000 && Math.abs(u % 1000) < 1;
  }).length;
  if (round >= 4) {
    out.push(
      makeTypology(
        "round",
        "Round-Amount Transfers",
        "LOW",
        `${round} outbound transfers at exact round values`,
        "Repeated round-number amounts suggest scripted movement rather than organic payments.",
        [
          newSignal("round", `${round} round-amount transfers`, "transaction-size", BEHAVIOURAL_SOURCE, true),
        ],
      ),
    );
  }

  // Chain hopping through no-KYC swap / DEX services
  const swaps = cps.filter((c) => c.known?.role === "defi" || c.known?.role === "mixer");
  if (swaps.length >= 2 && bridges.length) {
    out.push(
      makeTypology(
        "chainhop",
        "Chain Hopping",
        "HIGH",
        `Swap services (${swaps.length}) combined with bridge transfers`,
        "Assets are converted and moved across chains, breaking single-chain traceability.",
        [
          newSignal("chainhop", "Swap services combined with bridges", "transaction-patterns", BRIDGE_SOURCE, true),
        ],
      ),
    );
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Risk                                                                  */
/* ------------------------------------------------------------------ */

function scoreRisk(p: LiveWalletPayload, cps: Counterparty[], typologies: Typology[]) {
  const signals: Signal[] = [];

  const sanctioned = cps.filter((c) => {
    const t = threatOf(c.known);
    return !!t && t !== "mixer";
  });
  if (sanctioned.length) {
    signals.push(
      newSignal(
        "sanctioned",
        `Sanctioned / threat-ecosystem exposure (${sanctioned[0]!.known!.name})`,
        "source-of-funds",
        SANCTIONED_SOURCE,
        true,
      ),
    );
  }

  const mixer = cps.find((c) => c.known?.role === "mixer");
  if (mixer) {
    signals.push(
      newSignal(
        "mixer",
        `Mixer interaction (${mixer.known!.name})`,
        "technological-anonymity",
        MIXER_SOURCE,
        true,
      ),
    );
  }

  const bridge = cps.find((c) => c.known?.role === "bridge");
  if (bridge) {
    signals.push(
      newSignal("bridge", "Cross-chain bridge exposure", "transaction-patterns", BRIDGE_SOURCE, true),
    );
  }

  const unattributed = cps.filter((c) => !c.known).length;
  if (unattributed >= 5) {
    signals.push(
      newSignal(
        "unattributed",
        `${unattributed} unattributed counterparties`,
        "sender-recipient-profile",
        NETWORK_SOURCE,
        true,
      ),
    );
  }

  if (typologies.some((t) => t.id === "rapid")) {
    signals.push(
      newSignal("rapid", "Rapid forwarding of received funds", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
    );
  }
  if (typologies.some((t) => t.id === "structuring")) {
    signals.push(
      newSignal("structuring", "Structuring pattern", "transaction-size", BEHAVIOURAL_SOURCE, true),
    );
  }
  if (typologies.some((t) => t.id === "layering")) {
    signals.push(
      newSignal("layering", "Layering across multiple wallets", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
    );
  }
  if (typologies.some((t) => t.id === "velocity")) {
    signals.push(
      newSignal("velocity", "High transaction velocity", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
    );
  }

  const largest = cps[0]?.usd ?? 0;
  if (largest > 100_000) {
    signals.push(
      newSignal(
        "large",
        "High-value counterparty exposure",
        "transaction-size",
        TRANSACTION_SOURCE,
        true,
      ),
    );
  }

  const highRisk = cps.filter((c) => c.risk >= 75).length;
  if (highRisk) {
    signals.push(
      newSignal(
        "high-risk",
        `${highRisk} high-risk counterparties`,
        "sender-recipient-profile",
        COUNTERPARTY_SOURCE,
        true,
      ),
    );
  }

  if (!signals.length) {
    signals.push(
      newSignal("none", "No adverse indicators detected", "transaction-patterns", BEHAVIOURAL_SOURCE, true),
    );
  }

  const scored = combine(signals);
  const factors: RiskFactor[] = scored.contributions
    .sort((a, b) => b.points - a.points)
    .map((c) => ({
      points: c.points,
      reason: c.signal.reason,
      category: signalCategories(c.signal)[0] ?? categoryName(c.signal.fatfCategory),
      source: weightSourceLabel(c.signal.weightSource),
      fatfCategory: fatfLabel(c.signal.fatfCategory),
    }));

  const score = Math.max(6, Math.min(99, scored.score));

  // Category scores use the same log-odds treatment as the overall score: each
  // category is scored from the evidence signals assigned to it, starting from
  // the shared prior. No category carries an unexplained fixed floor, and a
  // counterparty simply being known (e.g. a KYC'd exchange) is not evidence of
  // risk on its own — only its own adverse profile is.
  const cat = (name: string) => ({
    name,
    score: combine(signals.filter((s) => signalCategories(s).includes(name))).score,
  });

  return {
    score,
    band: band(score),
    categories: [
      cat("Transaction Risk"),
      cat("Entity Risk"),
      cat("Behavioural Risk"),
      cat("Network Risk"),
      cat("Counterparty Risk"),
      cat("Laundering Risk"),
      cat("Cross-Chain Risk"),
    ],
    factors: factors.sort((a, b) => b.points - a.points),
  };
}

/**
 * Risk categories a signal contributes to. Derived from the signal itself, so
 * every category score is traceable to named evidence.
 */
function signalCategories(s: Signal): string[] {
  switch (s.id) {
    case "sanctioned":
      return ["Entity Risk", "Counterparty Risk"];
    case "high-risk":
      return ["Entity Risk", "Counterparty Risk"];
    case "mixer":
      return ["Laundering Risk", "Entity Risk"];
    case "bridge":
      return ["Cross-Chain Risk", "Laundering Risk"];
    case "chainhop":
      return ["Cross-Chain Risk", "Laundering Risk"];
    case "unattributed":
      return ["Network Risk", "Counterparty Risk"];
    case "rapid":
    case "layering":
      return ["Behavioural Risk", "Laundering Risk"];
    case "structuring":
      return ["Behavioural Risk", "Transaction Risk"];
    case "velocity":
      return ["Behavioural Risk"];
    case "large":
      return ["Transaction Risk"];
    case "none":
      return [];
    default:
      return [categoryName(s.fatfCategory)];
  }
}

function categoryName(c: string): string {
  switch (c) {
    case "transaction-patterns":
    case "transaction-size":
      return "Transaction Risk";
    case "sender-recipient-profile":
    case "counterparty-risk":
      return "Counterparty Risk";
    case "technological-anonymity":
      return "Laundering Risk";
    case "source-of-funds":
      return "Counterparty Risk";
    case "geographical-risk":
      return "Network Risk";
    default:
      return "Behavioural Risk";
  }
}

/* ------------------------------------------------------------------ */
/* Case builder                                                          */
/* ------------------------------------------------------------------ */

export interface BuiltLiveCase {
  investigation: Investigation;
  wallet: Wallet;
  transactions: Transaction[];
  warnings: string[];
  fetchedAt: string;
  explorer: string;
  truncated: boolean;
}

export interface BuildOptions {
  caseId: string;
  name: string;
  type: string;
  priority: "P1" | "P2" | "P3";
  fir: string;
  investigator: string;
  note?: string;
}

export function buildLiveCase(trace: LiveTrace, o: BuildOptions): BuiltLiveCase {
  const p = trace.primary;
  const chain = p.chain as Chain;
  const me = p.address.toLowerCase();
  const cps = aggregate(p);
  const typologies = detectTypologies(p, cps);
  const riskProfile = scoreRisk(p, cps, typologies);

  /* ---- transactions ---- */
  const transactions: Transaction[] = p.transfers.map((t, i) => {
    const outbound = t.from.toLowerCase() === me;
    const other = outbound ? t.to : t.from;
    const known = lookupKnown(other, chain);
    return {
      id: `${o.caseId}-tx-${i}`,
      hash: t.hash,
      caseId: o.caseId,
      timestamp: iso(t.ts),
      direction: outbound ? "OUT" : "IN",
      from: t.from,
      to: t.to,
      counterparty: other,
      counterpartyLabel: known ? known.name : `Unattributed ${short(other)}`,
      amount: Number(t.value.toFixed(6)),
      asset: t.asset,
      usd: Math.round(usdOf(t, p)),
      block: t.block,
      chain,
      risk: known?.risk ?? 52,
      entity: known?.name ?? "Unattributed Cluster",
      vasp: known && (known.role === "hot" || known.role === "deposit") ? known.name : null,
    };
  });

  /* ---- graph ---- */
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const idFor = new Map<string, string>();

  nodes.push({
    id: "n0",
    label: "SUBJECT WALLET",
    sub: short(p.address),
    kind: "suspect",
    chain,
    risk: riskProfile.score,
    x: 80,
    y: 300,
  });
  idFor.set(me, "n0");

  // All direct counterparties of the primary wallet, ordered by value.
  const hop1 = cps.slice(0, 12);
  hop1.forEach((c, i) => {
    const id = `n1_${i}`;
    idFor.set(c.address.toLowerCase(), id);
    nodes.push({
      id,
      label: c.known ? c.known.name.toUpperCase() : "UNATTRIBUTED",
      sub: short(c.address),
      kind: kindOf(c.known),
      chain,
      risk: c.risk,
      x: 400,
      y: 60 + i * 78,
    });
    edges.push({
      id: `e1_${i}`,
      from: c.outUsd >= c.inUsd ? "n0" : id,
      to: c.outUsd >= c.inUsd ? id : "n0",
      amount: Number(c.amount.toFixed(4)),
      asset: c.asset,
      usd: Math.round(c.usd),
      txCount: c.txCount,
      timestamp: iso(c.lastTs),
      risk: c.risk,
    });
  });

  // Deeper nodes from iterative trace, placed by actual discovered depth.
  const SERVICE_ROLES = ["hot", "deposit", "bridge", "swap", "otc"];
  let nextNodeId = 2;
  const nodeForAddr = new Map<string, string>();

  // Map trace nodes by depth for layout and candidate discovery.
  const traceNodesByDepth = new Map<number, LiveTrace["nodes"]>();
  for (const n of trace.nodes) {
    const list = traceNodesByDepth.get(n.depth) ?? [];
    list.push(n);
    traceNodesByDepth.set(n.depth, list);
  }

  const vaspCandidates: VaspCandidate[] = [];
  let vaspNodeId: string | null = null;
  let vaspVia: string | null = null;
  let vaspName: string | null = null;
  let vaspKnown: KnownAddress | null = null;
  let vaspAddress = "";
  let vaspHops = 0;
  let vaspDirect: Attribution["directDeposit"] = "NO";
  let vaspUsd = 0;
  const totalOut = cps.reduce((s, c) => s + c.outUsd, 0) || 1;

  function candidateFrom(counterparty: Counterparty, hops: number, via?: string): VaspCandidate {
    const known = counterparty.known!;
    const share = Math.min(100, Math.round((counterparty.usd / totalOut) * 100));
    const sourceConfidence = known.confidence === "high" ? 2 : known.confidence === "medium" ? 1 : 0;
    const outbound = counterparty.outUsd > 0;
    const directionBonus = outbound ? 1 : 0;
    const evidenceQuality = sourceConfidence + directionBonus + (counterparty.txCount > 1 ? 1 : 0);
    const custodial = known.role === "hot" || known.role === "deposit";
    return {
      entityName: known.name,
      depositAddress: counterparty.address,
      hops,
      share,
      evidenceQuality,
      confidence: 0,
      claim: hops === 1 && known.role === "deposit" ? "attributed_deposit" : "interacts_with",
      direction: outbound ? "outbound" : "inbound",
      role: known.role,
      servable: outbound && custodial,
    };
  }

  function candidateConfidence(c: VaspCandidate): number {
    const signals: Signal[] = [];
    signals.push(
      newSignal(
        "vasp-proximity",
        `${c.hops} hop${c.hops > 1 ? "s" : ""} from subject`,
        "sender-recipient-profile",
        { kind: "capped-placeholder", note: "Proximity heuristic; measured calibration pending." },
        true,
      ),
    );
    if (c.evidenceQuality >= 2) {
      signals.push(
        newSignal(
          "vasp-evidence",
          "Strong evidence quality (source + direction + repeats)",
          "sender-recipient-profile",
          { kind: "capped-placeholder", note: "Evidence-quality heuristic; measured calibration pending." },
          true,
        ),
      );
    }
    if (c.share > 0) {
      // Continuous value-share signal: the likelihood ratio grows with the share
      // of traced value reaching this candidate, with no threshold cliff. Kept
      // within provisional strength because the weight is not yet calibrated.
      const shareSignal = newSignal(
        "vasp-share",
        `${c.share}% value concentration`,
        "transaction-size",
        { kind: "capped-placeholder", note: "Value-concentration heuristic (continuous); measured calibration pending." },
        true,
      );
      shareSignal.lr = 1 + 0.6 * (Math.min(100, c.share) / 100);
      signals.push(shareSignal);
    }
    if (c.servable) {
      signals.push(
        newSignal(
          "vasp-servable",
          "Outbound custodial deposit route",
          "sender-recipient-profile",
          { kind: "published-prior", citation: "Direct deposit to a custodial VASP", precision: 0.92, recall: 0.88 },
          true,
        ),
      );
    }
    return combine(signals).score;
  }

  /** Merge duplicate discoveries of the same address (found via several branches). */
  function dedupeCandidates(list: VaspCandidate[]): VaspCandidate[] {
    const byAddress = new Map<string, VaspCandidate>();
    for (const c of list) {
      const key = c.depositAddress.toLowerCase();
      const existing = byAddress.get(key);
      if (!existing) {
        byAddress.set(key, { ...c });
        continue;
      }
      existing.share = Math.min(100, existing.share + c.share);
      existing.hops = Math.min(existing.hops, c.hops);
      existing.evidenceQuality = Math.max(existing.evidenceQuality, c.evidenceQuality);
      existing.servable = Boolean(existing.servable || c.servable);
      if (c.claim === "attributed_deposit") existing.claim = "attributed_deposit";
      if (c.direction === "outbound") existing.direction = "outbound";
    }
    return [...byAddress.values()];
  }

  /** Single canonical ordering: the scored probability, then proximity. */
  function rankCandidates(list: VaspCandidate[]): VaspCandidate[] {
    return list.sort((a, b) => b.confidence - a.confidence || a.hops - b.hops);
  }


  // Direct VASP contacts from the primary wallet.
  const directVasp = hop1
    .filter((c) => c.outUsd > 0 && (c.known?.role === "hot" || c.known?.role === "deposit"))
    .sort((a, b) => {
      const confidence = (x: Counterparty) => (x.known?.confidence === "high" ? 2 : 1);
      return confidence(b) - confidence(a) || b.outUsd - a.outUsd || b.txCount - a.txCount;
    })[0];
  if (directVasp) {
    vaspNodeId = idFor.get(directVasp.address.toLowerCase()) ?? null;
    vaspName = directVasp.known!.name;
    vaspKnown = directVasp.known ?? null;
    vaspAddress = directVasp.address;
    vaspHops = 1;
    vaspDirect = "YES";
    vaspUsd = directVasp.usd;
    vaspCandidates.push(candidateFrom(directVasp, 1));
  }

  // Context-only contacts at hop 1: known services the subject touched that
  // cannot ground a request — inbound-only exchange contacts, bridges, swap
  // routers and OTC desks.
  const already = new Set(vaspCandidates.map((c) => c.depositAddress.toLowerCase()));
  for (const c of hop1) {
    if (!c.known || !SERVICE_ROLES.includes(c.known.role)) continue;
    if (already.has(c.address.toLowerCase())) continue;
    already.add(c.address.toLowerCase());
    vaspCandidates.push(candidateFrom(c, 1));
  }

  // Deeper trace nodes: create graph nodes at their real depth, wire edges to
  // parent, and collect VASP candidates.
  const seenGraph = new Set<string>([me, ...hop1.map((c) => c.address.toLowerCase())]);
  for (const n of trace.nodes) {
    const addr = n.address.toLowerCase();
    if (seenGraph.has(addr)) {
      // Use this node to potentially improve candidate confidence / hops if it
      // represents a deeper route to an already-seen service.
      continue;
    }
    seenGraph.add(addr);

    const parentId = n.parent ? nodeForAddr.get(n.parent.toLowerCase()) ?? idFor.get(n.parent.toLowerCase()) : undefined;
    const nodeId = `n${n.depth}_${nextNodeId++}`;
    idFor.set(addr, nodeId);
    nodeForAddr.set(addr, nodeId);

    const payloadCps = aggregate(n.payload);
    const known = payloadCps.find((c) => c.known && SERVICE_ROLES.includes(c.known.role));
    const label = known ? known.known!.name.toUpperCase() : "UNATTRIBUTED";
    const kind = known ? kindOf(known.known) : "unknown";
    const risk = known ? known.risk : 52;

    // Place by discovered depth: x = 80 + depth * 320. y staggers by insertion.
    const sameDepthCount = [...nodes.values()].filter((gn) => gn.x === 80 + n.depth * 320).length;
    nodes.push({
      id: nodeId,
      label,
      sub: short(n.address),
      kind,
      chain,
      risk,
      x: 80 + n.depth * 320,
      y: 80 + sameDepthCount * 90,
    });

    if (parentId) {
      edges.push({
        id: `e_${nodeId}`,
        from: parentId,
        to: nodeId,
        amount: 0,
        asset: p.asset,
        usd: 0,
        txCount: 0,
        timestamp: iso(n.payload.transfers[0]?.ts ?? Math.floor(Date.now() / 1000)),
        risk,
      });
    }

    for (const c of payloadCps) {
      if (!c.known || !SERVICE_ROLES.includes(c.known.role)) continue;
      const hops = n.depth;
      const cand = candidateFrom(c, hops, n.parent);
      vaspCandidates.push(cand);

      const custodial = c.known.role === "hot" || c.known.role === "deposit";
      if (custodial && c.outUsd > 0 && (!vaspNodeId || vaspHops > hops || (vaspHops === hops && c.usd > vaspUsd))) {
        vaspNodeId = nodeId;
        vaspVia = parentId ?? null;
        vaspName = c.known.name;
        vaspKnown = c.known;
        vaspAddress = c.address;
        vaspHops = hops;
        vaspDirect = n.depth === 1 ? "YES" : "POSSIBLE";
        vaspUsd = c.usd;
      }
    }
  }

  const mergedCandidates = dedupeCandidates(vaspCandidates);
  for (const c of mergedCandidates) {
    c.confidence = candidateConfidence(c);
  }
  const rankedCandidates = rankCandidates(mergedCandidates);

  // Canonical "nearest VASP": a servable custodial route wins over context-only
  // contacts; then fewest hops; then the higher scored confidence. Every screen
  // reads this same definition.
  const nearest = canonicalNearestVasp(rankedCandidates);

  // Keep the attribution's hop count consistent with the canonical candidate list.
  if (vaspAddress) {
    const attributed = rankedCandidates.find(
      (c) => c.depositAddress.toLowerCase() === vaspAddress.toLowerCase(),
    );
    if (attributed) vaspHops = attributed.hops;
  }


  const vaspPath = vaspNodeId ? (vaspVia ? ["n0", vaspVia, vaspNodeId] : ["n0", vaspNodeId]) : ["n0"];

  const graph: CaseGraph = { nodes, edges, vaspPath };

  /* ---- attribution (log-odds, no fixed point weights) ---- */
  const attributions: Attribution[] = [];
  if (vaspName) {
    const share = Math.min(100, Math.round((vaspUsd / totalOut) * 100));
    const sourceConfidence = vaspKnown?.confidence ?? "medium";
    const edgeTxCount = cps.find((c) => c.address.toLowerCase() === vaspAddress.toLowerCase())?.txCount ?? 1;
    const evidenceSignals: Signal[] = [
      newSignal(
        "public-entity-match",
        `${vaspAddress} is tagged to ${vaspName} by ${vaspKnown?.source ?? "a public address dataset"}.`,
        "sender-recipient-profile",
        {
          kind: "published-prior",
          citation: "Public address label dataset",
          precision: sourceConfidence === "high" ? 0.92 : sourceConfidence === "medium" ? 0.78 : 0.6,
          recall: sourceConfidence === "high" ? 0.88 : 0.75,
        },
        true,
      ),
      newSignal(
        "observed-deposit-direction",
        `Live chain data shows value moving toward the attributed ${vaspKnown?.role === "deposit" ? "deposit wallet" : "service wallet"}.`,
        "transaction-patterns",
        { kind: "published-prior", citation: "Direct chain observation", precision: 0.95, recall: 0.95 },
        true,
      ),
      newSignal(
        "value-concentration",
        `${share}% of traced outbound value reaches this destination.`,
        "transaction-size",
        share >= 20
          ? { kind: "capped-placeholder", note: "Value-concentration heuristic; measured calibration pending." }
          : { kind: "capped-placeholder", note: "Low value share; measured calibration pending." },
        share >= 20,
      ),
      newSignal(
        "direct-deposit",
        vaspDirect === "YES"
          ? "The subject wallet transfers directly to the exchange address."
          : "Reached through an intermediary wallet, not a direct deposit.",
        "sender-recipient-profile",
        vaspDirect === "YES"
          ? { kind: "published-prior", citation: "Direct deposit to a custodial VASP", precision: 0.92, recall: 0.88 }
          : { kind: "capped-placeholder", note: "Indirect route; measured calibration pending." },
        vaspDirect === "YES",
      ),
      newSignal(
        "repeat-transfer",
        `${edgeTxCount} transfer(s) observed on the direct edge.`,
        "transaction-patterns",
        edgeTxCount > 1
          ? { kind: "published-prior", citation: "Repeat transfers strengthen association", precision: 0.8, recall: 0.7 }
          : { kind: "capped-placeholder", note: "Single transfer; repeat-transfer calibration pending." },
        edgeTxCount > 1,
      ),
      newSignal(
        "proximity",
        `${vaspHops} hop${vaspHops > 1 ? "s" : ""} from subject.`,
        "sender-recipient-profile",
        {
          kind: "capped-placeholder",
          note: `Proximity heuristic (${vaspHops} hop${vaspHops > 1 ? "s" : ""}); measured calibration pending.`,
        },
        true,
      ),
    ];
    const scoredAttribution = combine(evidenceSignals);
    const rawConfidence = scoredAttribution.score;
    const claim = vaspDirect === "YES" && vaspKnown?.role === "deposit" ? "attributed_deposit" : "interacts_with";

    // If the evidence is mainly provisional, cap the actionable confidence below a defensible drafting floor.
    const confidence = mainlyProvisional(evidenceSignals) ? Math.min(rawConfidence, 55) : rawConfidence;

    const evidence = scoredAttribution.contributions
      .filter((c) => c.signal.triggered)
      .map((c) => ({
        label: c.signal.reason,
        weight: c.points,
        matched: true,
        detail: c.signal.reason,
        source: weightSourceLabel(c.signal.weightSource),
        fatfCategory: fatfLabel(c.signal.fatfCategory),
      }));

    attributions.push({
      caseId: o.caseId,
      entityId: vaspName.toLowerCase().replace(/[^a-z]/g, ""),
      entityName: vaspName,
      confidence,
      hops: vaspHops,
      directDeposit: vaspDirect,
      claim,
      depositAddress: vaspAddress,
      evidence,
      narrative: `Live ${p.chain} data shows the subject wallet interacts with a publicly tagged ${vaspName} ${vaspHops} hop${vaspHops > 1 ? "s" : ""} downstream, carrying roughly ${share}% of traced outbound value. The ${sourceConfidence}-confidence label comes from ${vaspKnown?.source ?? "a public address dataset"}; the score combines per-signal log-likelihood ratios and a logistic transform. Where ${claim === "attributed_deposit" ? "a direct deposit role is tagged" : "only an interaction path is established"}, the draftable claim is "${claim === "attributed_deposit" ? "attributed deposit address" : "interacts with"}".`,
    });
  }

  /* ---- timeline ---- */
  const timeline: TimelineEvent[] = p.transfers
    .slice(0, 10)
    .reverse()
    .map((t) => {
      const outbound = t.from.toLowerCase() === me;
      let other = outbound ? t.to : t.from;
      const known = resolveKnown(other, p);
      const d = new Date(t.ts * 1000);
      return {
        date: d.toUTCString().slice(5, 16).toUpperCase(),
        time: d.toISOString().slice(11, 16),
        title: `${outbound ? "Sent" : "Received"} ${t.value.toFixed(4)} ${t.asset}`,
        detail: `${outbound ? "To" : "From"} ${known ? known.name : short(other)}`,
        kind: known?.role === "mixer" ? "alert" : known ? "detection" : "flow",
      } satisfies TimelineEvent;
    });
  if (vaspName) {
    timeline.push({
      date: new Date().toUTCString().slice(5, 16).toUpperCase(),
      time: new Date().toISOString().slice(11, 16),
      title: "VASP attribution generated",
      detail: `${vaspName} at ${vaspHops} hop(s) from live chain data`,
      kind: "system",
    });
  }

  /* ---- wallet ---- */
  const nativeIn = p.transfers
    .filter((t) => t.to.toLowerCase() === me && t.asset === p.asset)
    .reduce((s, t) => s + t.value, 0);
  const nativeOut = p.transfers
    .filter((t) => t.from.toLowerCase() === me && t.asset === p.asset)
    .reduce((s, t) => s + t.value, 0);
  const times = p.transfers.map((t) => t.ts).sort((a, b) => a - b);

  const wallet: Wallet = {
    address: p.address,
    chain,
    label: resolveKnown(p.address, p)?.name.toUpperCase() ?? "LIVE SUBJECT WALLET",
    type: "Suspect",
    firstSeen: times.length ? iso(times[0]!) : p.fetchedAt,
    lastActive: times.length ? iso(times[times.length - 1]!) : p.fetchedAt,
    totalReceived: Number(nativeIn.toFixed(6)),
    totalSent: Number(nativeOut.toFixed(6)),
    balance: Number(p.balance.toFixed(6)),
    asset: p.asset,
    txCount: p.transfers.length,
    counterparties: cps.length,
    riskScore: riskProfile.score,
    vaspProximityHops: nearest?.hops ?? null,
    attributionConfidence: attributions[0]?.confidence ?? null,
    entityId: "live",
  };

  const amountUsd = Math.round(transactions.reduce((s, t) => s + t.usd, 0));

  const verdict = computeVerdict({
    primaryChain: chain,
    vaspName,
    vaspAddress,
    vaspConfidence: attributions[0]?.confidence ?? 0,
    depositClaim: attributions[0]?.claim === "attributed_deposit",
    directDeposit: vaspDirect === "YES",
    hops: vaspHops,
    knownRole: vaspKnown?.role,
    knownType: vaspKnown?.type,
    depthExhausted: trace.depthCapped,
  });

  const noEndpointReason =
    trace.depthCapped && trace.addressCapped
      ? "Trace stopped at both the configured hop limit and the total-address limit; unexplored branches remain. Raise either limit in Settings to look further."
      : trace.depthCapped
        ? "Trace reached its configured hop limit with unexplored branches remaining. Raise the trace depth in Settings to look further."
        : trace.addressCapped
          ? "Trace reached its configured total-address limit before locating a servable endpoint. Raise the address limit in Settings to look further."
          : "Traced path ends in unattributed wallets or non-custodial services.";

  const noVaspClause =
    trace.depthCapped && trace.addressCapped
      ? ", no exchange reached within the configured hop and address limits"
      : trace.depthCapped
        ? ", no exchange reached within the configured trace depth"
        : trace.addressCapped
          ? ", no exchange reached within the configured address limit"
          : ", no exchange reached in the traced path";

  const investigation: Investigation = {
    id: o.caseId,
    name: o.name,
    type: o.type,
    primaryWallet: p.address,
    chain,
    risk: riskProfile.score,
    vasp: vaspName,
    confidence: attributions[0]?.confidence ?? null,
    status: vaspName ? "ATTRIBUTED" : "ANALYZING",
    investigator: o.investigator,
    updated: p.fetchedAt,
    opened: p.fetchedAt,
    priority: o.priority,
    fir: o.fir,
    amountUsd,
    summary: `Live ${p.chain} lookup of ${p.address}. ${p.transfers.length} transfers retrieved, ${cps.length} counterparties identified${vaspName ? `, nearest exchange ${vaspName} at ${vaspHops} hop(s)` : trace.capped ? ", no exchange reached within the configured trace depth" : ", no exchange reached in the traced path"}. Balances and transfers are real chain data; risk score, typologies and attribution confidence are estimated by Mudra Trace rules. Verdict: ${verdict.label}.`,
    notes: o.note
      ? [{ id: "n1", author: o.investigator, time: p.fetchedAt, body: o.note }]
      : [],
    typologies,
    riskProfile,
    crossChain: [],
    timeline,
    graph,
    attributions,
    vaspCandidates: rankedCandidates.slice(0, 10),
    verdictType: verdict.type,
    verdictReason: verdict.type === "NO_SERVABLE_ENDPOINT" ? noEndpointReason : verdict.reason,
  };

  return {
    investigation,
    wallet,
    transactions,
    warnings: trace.warnings,
    fetchedAt: p.fetchedAt,
    explorer: p.explorer,
    truncated: p.truncated,
  };
}
