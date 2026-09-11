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
  threatOf,
  THREAT_LABEL,
  type KnownAddress,
  type ThreatCategory,
} from "../known-addresses";
import { usd as fmtUsd } from "../format";
import { computeVerdict, type VerdictType } from "../verdict";
import type { LiveTrace, LiveTransfer, LiveWalletPayload } from "./types";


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
}

function aggregate(p: LiveWalletPayload): Counterparty[] {
  const me = p.address.toLowerCase();
  const map = new Map<string, Counterparty>();
  for (const t of p.transfers) {
    const outbound = t.from.toLowerCase() === me;
    const other = outbound ? t.to : t.from;
    if (!other || other.toLowerCase() === me) continue;
    const known = lookupKnown(other, p.chain);
    const usd = usdOf(t, p);
    const key = other.toLowerCase();
    const c =
      map.get(key) ??
      ({
        address: other,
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
/* Typologies                                                          */
/* ------------------------------------------------------------------ */

function detectTypologies(p: LiveWalletPayload, cps: Counterparty[]): Typology[] {
  const out: Typology[] = [];
  const me = p.address.toLowerCase();
  const outgoing = p.transfers.filter((t) => t.from.toLowerCase() === me);
  const incoming = p.transfers.filter((t) => t.to.toLowerCase() === me);

  const mixers = cps.filter((c) => c.known?.role === "mixer");
  if (mixers.length) {
    out.push({
      id: "mixer",
      name: "Mixer Interaction",
      confidence: 96,
      severity: "CRITICAL",
      evidence: `${mixers.length} transfer group(s) with ${mixers.map((m) => m.known?.name).join(", ")}`,
      detail: "Value moved to or from a known anonymity/mixing service on the live chain.",
    });
  }

  const bridges = cps.filter((c) => c.known?.role === "bridge");
  if (bridges.length) {
    out.push({
      id: "bridge",
      name: "Bridge Obfuscation",
      confidence: 74,
      severity: "MEDIUM",
      evidence: `${bridges.reduce((s, b) => s + b.txCount, 0)} transfers via ${bridges[0]!.known?.name}`,
      detail: "Funds entered a cross-chain bridge contract; the destination chain is not resolved here.",
    });
  }

  // Rapid movement: outflow within 15 minutes of an inflow
  let rapid = 0;
  for (const i of incoming) {
    if (outgoing.some((o) => o.ts >= i.ts && o.ts - i.ts <= 900)) rapid += 1;
  }
  if (rapid >= 3) {
    out.push({
      id: "rapid",
      name: "Rapid Movement",
      confidence: Math.min(95, 55 + rapid * 3),
      severity: rapid >= 8 ? "HIGH" : "MEDIUM",
      evidence: `${rapid} inflows forwarded within 15 minutes`,
      detail: "Funds are not held; they are forwarded almost immediately after receipt.",
    });
  }

  // Layering: value split across many distinct outbound counterparties
  const outCps = cps.filter((c) => c.outUsd > 0).length;
  if (outCps >= 4) {
    out.push({
      id: "layering",
      name: "Layering",
      confidence: Math.min(94, 50 + outCps * 4),
      severity: outCps >= 10 ? "HIGH" : "MEDIUM",
      evidence: `${outCps} distinct outbound counterparties`,
      detail: "Outgoing value is fragmented across multiple destinations, a classic layering pattern.",
    });
  }

  // Structuring: repeated similar-sized transfers under $10k
  const small = outgoing.filter((t) => usdOf(t, p) > 0 && usdOf(t, p) < 10_000);
  if (small.length >= 6) {
    out.push({
      id: "structuring",
      name: "Structuring",
      confidence: Math.min(88, 45 + small.length * 2),
      severity: "MEDIUM",
      evidence: `${small.length} outbound transfers below $10,000`,
      detail: "Value divided into repeated sub-threshold transfers rather than a single movement.",
    });
  }

  // High velocity within a single day
  const byDay = new Map<string, number>();
  for (const t of p.transfers) {
    const d = iso(t.ts).slice(0, 10);
    byDay.set(d, (byDay.get(d) ?? 0) + 1);
  }
  const peak = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
  if (peak && peak[1] >= 25) {
    out.push({
      id: "velocity",
      name: "High Velocity",
      confidence: 80,
      severity: "MEDIUM",
      evidence: `${peak[1]} transfers on ${peak[0]}`,
      detail: "Burst activity concentrated in a single day, inconsistent with ordinary personal use.",
    });
  }

  // Dormancy reactivation
  const times = p.transfers.map((t) => t.ts).sort((a, b) => a - b);
  for (let i = 1; i < times.length; i++) {
    if (times[i]! - times[i - 1]! > 180 * 86400) {
      out.push({
        id: "dormancy",
        name: "Dormant Wallet Activation",
        confidence: 71,
        severity: "MEDIUM",
        evidence: `${Math.round((times[i]! - times[i - 1]!) / 86400)} day gap before renewed activity`,
        detail: "The wallet sat idle for an extended period and then resumed moving value.",
      });
      break;
    }
  }

  const vasps = cps.filter((c) => c.known?.role === "hot" || c.known?.role === "deposit");
  if (vasps.length) {
    out.push({
      id: "cashout",
      name: "Exchange Cash-Out",
      confidence: 90,
      severity: "HIGH",
      evidence: `Direct transfers with ${vasps.map((v) => v.known?.name).slice(0, 3).join(", ")}`,
      detail: "The wallet transacts directly with a regulated exchange, giving a lawful disclosure route.",
    });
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
    const usd = list.reduce((s, c) => s + c.usd, 0);
    out.push({
      id: `threat-${cat}`,
      name: THREAT_LABEL[cat],
      confidence: 99,
      severity: "CRITICAL",
      evidence: `Direct transfers with ${list
        .map((c) => c.known!.name)
        .slice(0, 3)
        .join(", ")} totalling ${fmtUsd(usd)}`,
      detail:
        "The subject wallet transacted directly with an address listed on the OFAC SDN publication for this ecosystem.",
    });
  }

  // Peel chain: repeated outbound pairs where a large remainder returns to a fresh wallet
  let peel = 0;
  for (const o of outgoing) {
    const usd = usdOf(o, p);
    if (usd <= 0) continue;
    const sibling = outgoing.find(
      (x) => x !== o && Math.abs(x.ts - o.ts) <= 600 && usdOf(x, p) > usd * 4,
    );
    if (sibling && !lookupKnown(sibling.to, p.chain)) peel += 1;
  }
  if (peel >= 3) {
    out.push({
      id: "peel",
      name: "Peel Chain",
      confidence: Math.min(92, 55 + peel * 4),
      severity: "HIGH",
      evidence: `${peel} small payouts paired with a large remainder moved to a fresh wallet`,
      detail: "Value is peeled off in small amounts while the bulk hops onward, a standard laundering chain.",
    });
  }

  // Fan-out / fan-in consolidation
  const inCps = cps.filter((c) => c.inUsd > 0).length;
  if (inCps >= 15 && outCps <= 3) {
    out.push({
      id: "fanin",
      name: "Fan-In Consolidation",
      confidence: Math.min(93, 55 + inCps),
      severity: "HIGH",
      evidence: `${inCps} funding wallets consolidating into ${outCps} destination(s)`,
      detail: "Many sources pay into this wallet and the value leaves through very few routes — a collector wallet.",
    });
  }
  if (outCps >= 15 && inCps <= 3) {
    out.push({
      id: "fanout",
      name: "Fan-Out Distribution",
      confidence: Math.min(93, 55 + outCps),
      severity: "HIGH",
      evidence: `${outCps} destination wallets funded from ${inCps} source(s)`,
      detail: "Value received from very few sources is dispersed widely, consistent with a distribution hop.",
    });
  }

  // Round-amount transfers
  const round = outgoing.filter((t) => {
    const u = usdOf(t, p);
    return u >= 1000 && Math.abs(u % 1000) < 1;
  }).length;
  if (round >= 4) {
    out.push({
      id: "round",
      name: "Round-Amount Transfers",
      confidence: 72,
      severity: "LOW",
      evidence: `${round} outbound transfers at exact round values`,
      detail: "Repeated round-number amounts suggest scripted movement rather than organic payments.",
    });
  }

  // Chain hopping through no-KYC swap / DEX services
  const swaps = cps.filter((c) => c.known?.role === "defi" || c.known?.role === "mixer");
  if (swaps.length >= 2 && bridges.length) {
    out.push({
      id: "chainhop",
      name: "Chain Hopping",
      confidence: 84,
      severity: "HIGH",
      evidence: `Swap services (${swaps.length}) combined with bridge transfers`,
      detail: "Assets are converted and moved across chains, breaking single-chain traceability.",
    });
  }

  return out;
}


/* ------------------------------------------------------------------ */
/* Risk                                                                */
/* ------------------------------------------------------------------ */

function scoreRisk(p: LiveWalletPayload, cps: Counterparty[], typologies: Typology[]) {
  const factors: RiskFactor[] = [];
  const push = (points: number, reason: string, category: string) =>
    factors.push({ points, reason, category });

  const sanctioned = cps.filter((c) => {
    const t = threatOf(c.known);
    return !!t && t !== "mixer";
  });
  if (sanctioned.length)
    push(
      Math.min(45, 30 + sanctioned.length * 5),
      `Sanctioned / threat-ecosystem exposure (${sanctioned[0]!.known!.name})`,
      "Counterparty Risk",
    );
  const mixer = cps.find((c) => c.known?.role === "mixer");
  if (mixer) push(30, `Mixer interaction (${mixer.known!.name})`, "Laundering Risk");
  const bridge = cps.find((c) => c.known?.role === "bridge");
  if (bridge) push(12, "Cross-chain bridge exposure", "Cross-Chain Risk");
  const unattributed = cps.filter((c) => !c.known).length;
  if (unattributed >= 5) push(Math.min(14, 4 + unattributed), "Unattributed counterparties", "Network Risk");
  if (typologies.some((t) => t.id === "rapid")) push(10, "Rapid forwarding of received funds", "Behavioural Risk");
  if (typologies.some((t) => t.id === "structuring")) push(10, "Structuring pattern", "Behavioural Risk");
  if (typologies.some((t) => t.id === "layering")) push(12, "Layering across multiple wallets", "Laundering Risk");
  if (typologies.some((t) => t.id === "velocity")) push(6, "High transaction velocity", "Transaction Risk");
  const largest = cps[0]?.usd ?? 0;
  if (largest > 100_000) push(8, "High-value counterparty exposure", "Transaction Risk");
  const highRisk = cps.filter((c) => c.risk >= 75).length;
  if (highRisk) push(Math.min(14, highRisk * 5), "High-risk counterparties", "Counterparty Risk");
  if (!factors.length) push(4, "No adverse indicators detected", "Transaction Risk");

  const score = Math.max(6, Math.min(99, factors.reduce((s, f) => s + f.points, 0) + 12));
  const cat = (name: string, base: number) => ({
    name,
    score: Math.max(
      5,
      Math.min(
        99,
        Math.round(base + factors.filter((f) => f.category === name).reduce((s, f) => s + f.points, 0)),
      ),
    ),
  });

  return {
    score,
    band: band(score),
    categories: [
      cat("Transaction Risk", 22),
      cat("Entity Risk", cps.some((c) => c.known) ? 30 : 18),
      cat("Behavioural Risk", 20),
      cat("Network Risk", 24),
      cat("Counterparty Risk", 26),
      cat("Laundering Risk", 18),
      cat("Cross-Chain Risk", 12),
    ],
    factors: factors.sort((a, b) => b.points - a.points),
  };
}

/* ------------------------------------------------------------------ */
/* Case builder                                                        */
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

  const hop1 = cps.slice(0, 9);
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

  // hop 2 — only known destinations discovered by expanding counterparties
  let vaspNodeId: string | null = null;
  let vaspVia: string | null = null;
  let vaspName: string | null = null;
  let vaspKnown: KnownAddress | null = null;
  let vaspAddress = "";
  let vaspHops = 0;
  let vaspDirect: Attribution["directDeposit"] = "NO";
  let vaspUsd = 0;

  // Only outbound value can establish a deposit route. An exchange that sent
  // funds to the subject is useful context, but is not a receiving VASP.
  const totalOut = cps.reduce((s, c) => s + c.outUsd, 0) || 1;
  const vaspCandidates: VaspCandidate[] = [];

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

  function scoreCandidate(c: VaspCandidate) {
    // Nearest-VASP ranking: a servable (outbound, custodial) contact always
    // outranks context-only ones, then shorter hops, evidence quality and share.
    return (c.servable ? 10000 : 0) - c.hops * 1000 + c.evidenceQuality * 100 + c.share;
  }

  function candidateConfidence(c: VaspCandidate, rank: number): number {
    const base = 95 - rank * 15;
    const evidence = c.evidenceQuality * 10;
    const value = Math.min(20, c.share * 0.25);
    const proximity = Math.max(0, 20 - (c.hops - 1) * 15);
    return Math.min(100, Math.max(5, Math.round(base + evidence + value + proximity)));
  }


  const directVasp = hop1
    .filter((c) => c.outUsd > 0 && (c.known?.role === "hot" || c.known?.role === "deposit"))
    .sort((a, b) => {
      const confidence = (x: Counterparty) => x.known?.confidence === "high" ? 2 : 1;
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

  const SERVICE_ROLES = ["hot", "deposit", "bridge", "swap", "otc"];

  let h2 = 0;
  for (const hop of trace.hops) {
    const parentId = idFor.get(hop.address.toLowerCase());
    if (!parentId) continue;
    const hopCps = aggregate(hop.payload)
      .filter((c) => c.outUsd > 0 && c.known && SERVICE_ROLES.includes(c.known.role))
      .sort((a, b) => {
        const custodial = (x: Counterparty) =>
          x.known?.role === "hot" || x.known?.role === "deposit" ? 1 : 0;
        const confidence = (x: Counterparty) => x.known?.confidence === "high" ? 2 : 1;
        return (
          custodial(b) - custodial(a) ||
          confidence(b) - confidence(a) ||
          b.outUsd - a.outUsd ||
          b.txCount - a.txCount
        );
      });
    for (const c of hopCps.slice(0, 2)) {
      const id = `n2_${h2++}`;
      nodes.push({
        id,
        label: c.known!.name.toUpperCase(),
        sub: short(c.address),
        kind: "vasp",
        chain,
        risk: c.risk,
        x: 740,
        y: 100 + (h2 - 1) * 110,
      });
      edges.push({
        id: `e2_${h2}`,
        from: parentId,
        to: id,
        amount: Number(c.amount.toFixed(4)),
        asset: c.asset,
        usd: Math.round(c.usd),
        txCount: c.txCount,
        timestamp: iso(c.lastTs),
        risk: c.risk,
      });
      vaspCandidates.push(candidateFrom(c, 2, parentId));
      const custodial = c.known!.role === "hot" || c.known!.role === "deposit";
      if (custodial && (!vaspNodeId || (vaspHops > 1 && c.usd > vaspUsd))) {
        if (!directVasp) {
          vaspNodeId = id;
          vaspVia = parentId;
          vaspName = c.known!.name;
          vaspKnown = c.known ?? null;
          vaspAddress = c.address;
          vaspHops = 2;
          vaspDirect = "POSSIBLE";
          vaspUsd = c.usd;
        }
      }
    }
  }

  // Context-only contacts at hop 1: known services the subject touched that
  // cannot ground a request — inbound-only exchange contacts, bridges, swap
  // routers and OTC desks. They are recorded so the analyst can see how close
  // the wallet sits to a service, never as grounds for a drafted request.
  const already = new Set(vaspCandidates.map((c) => c.depositAddress.toLowerCase()));
  for (const c of hop1) {
    if (!c.known || !SERVICE_ROLES.includes(c.known.role)) continue;
    if (already.has(c.address.toLowerCase())) continue;
    already.add(c.address.toLowerCase());
    vaspCandidates.push(candidateFrom(c, 1));
  }

  vaspCandidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
  for (const [i, c] of vaspCandidates.entries()) {
    c.confidence = candidateConfidence(c, i);
  }

  const nearest = vaspCandidates.length
    ? vaspCandidates.reduce((a, b) => (b.hops < a.hops ? b : a))
    : null;




  const vaspPath = vaspNodeId
    ? vaspVia
      ? ["n0", vaspVia, vaspNodeId]
      : ["n0", vaspNodeId]
    : ["n0"];

  const graph: CaseGraph = { nodes, edges, vaspPath };

  /* ---- attribution ---- */
  const attributions: Attribution[] = [];
  if (vaspName) {
    const totalOut = cps.reduce((s, c) => s + c.outUsd, 0) || 1;
    const share = Math.min(100, Math.round((vaspUsd / totalOut) * 100));
    const sourceConfidence = vaspKnown?.confidence ?? "medium";
    const evidence = [
      {
        label: "Public Entity Match",
        weight: 25,
        matched: true,
        detail: `${vaspAddress} is tagged to ${vaspName} by ${vaspKnown?.source ?? "a public address dataset"}.`,
      },
      {
        label: "Source Reliability",
        weight: 20,
        matched: sourceConfidence === "high",
        detail: `${sourceConfidence === "high" ? "Verified or curated public tag" : "Community-sourced public tag"}; source confidence is ${sourceConfidence}.`,
      },
      {
        label: "Observed Deposit Direction",
        weight: 20,
        matched: true,
        detail: `Live chain data shows value moving toward the attributed ${vaspKnown?.role === "deposit" ? "deposit wallet" : "service wallet"}.`,
      },
      {
        label: "Value Concentration",
        weight: 10,
        matched: share >= 20,
        detail: `${share}% of traced outbound value reaches this destination.`,
      },
      {
        label: "Direct Deposit",
        weight: 15,
        matched: vaspDirect === "YES",
        detail:
          vaspDirect === "YES"
            ? "The subject wallet transfers directly to the exchange address."
            : "Reached through an intermediary wallet, not a direct deposit.",
      },
      {
        label: "Repeat Transfer Evidence",
        weight: 10,
        matched: (cps.find((c) => c.address.toLowerCase() === vaspAddress.toLowerCase())?.txCount ?? 0) > 1,
        detail: `${cps.find((c) => c.address.toLowerCase() === vaspAddress.toLowerCase())?.txCount ?? 1} transfer(s) observed on the direct edge.`,
      },
    ];
    const confidence = Number(
      evidence.reduce((s, e) => s + (e.matched ? e.weight : 0), 0).toFixed(1),
    );
    const claim = vaspDirect === "YES" && vaspKnown?.role === "deposit" ? "attributed_deposit" : "interacts_with";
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
      narrative: `Live ${p.chain} data shows the subject wallet interacts with a publicly tagged ${vaspName} ${vaspHops} hop${vaspHops > 1 ? "s" : ""} downstream, carrying roughly ${share}% of traced outbound value. The ${sourceConfidence}-confidence label comes from ${vaspKnown?.source ?? "a public address dataset"}; the score measures direction, proximity, value concentration and repeat transfers. Where ${claim === "attributed_deposit" ? "a direct deposit role is tagged" : "only an interaction path is established"}, the draftable claim is "${claim === "attributed_deposit" ? "attributed deposit address" : "interacts with"}".`,
    });
  }


  /* ---- timeline ---- */
  const timeline: TimelineEvent[] = p.transfers
    .slice(0, 10)
    .reverse()
    .map((t) => {
      const outbound = t.from.toLowerCase() === me;
      const other = outbound ? t.to : t.from;
      const known = lookupKnown(other, chain);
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
    label: lookupKnown(p.address, chain)?.name.toUpperCase() ?? "LIVE SUBJECT WALLET",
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
    vaspProximityHops: vaspName ? vaspHops : (nearest?.hops ?? null),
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
  });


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
    summary: `Live ${p.chain} lookup of ${p.address}. ${p.transfers.length} transfers retrieved, ${cps.length} counterparties identified${vaspName ? `, nearest exchange ${vaspName} at ${vaspHops} hop(s)` : ", no exchange reached within the traced depth"}. Balances and transfers are real chain data; risk score, typologies and attribution confidence are estimated by Mudra Trace rules. Verdict: ${verdict.label}.`,
    notes: o.note
      ? [{ id: "n1", author: o.investigator, time: p.fetchedAt, body: o.note }]
      : [],
    typologies,
    riskProfile,
    crossChain: [],
    timeline,
    graph,
    attributions,
    vaspCandidates: vaspCandidates
      .slice()
      .sort((a, b) => scoreCandidate(b) - scoreCandidate(a))
      .slice(0, 10),
    verdictType: verdict.type,
    verdictReason: verdict.reason,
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
