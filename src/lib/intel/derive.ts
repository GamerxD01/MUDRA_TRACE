import type {
  Alert,
  Attribution,
  Chain,
  Entity,
  FeedEvent,
  Transaction,
} from "./types";
import type { BuiltLiveCase } from "./live/build";
import { lookupKnown } from "./known-addresses";

/**
 * Everything on the dashboards is derived from the live traces the officer has
 * actually run — there is no seeded/demo population anywhere in this module.
 */

function clock(ts: string) {
  return new Date(ts).toISOString().slice(11, 19);
}

export function allTransactions(cases: BuiltLiveCase[]): Transaction[] {
  return cases
    .flatMap((c) => c.transactions)
    .sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp));
}

/* ---------------- entities ---------------- */

export function deriveEntities(cases: BuiltLiveCase[]): Entity[] {
  const map = new Map<
    string,
    Entity & { _addrs: Set<string>; _hot: Set<string>; _dep: Set<string> }
  >();

  for (const c of cases) {
    for (const t of c.transactions) {
      const known = lookupKnown(t.counterparty, t.chain);
      if (!known) continue;
      let e = map.get(known.entityId);
      if (!e) {
        e = {
          id: known.entityId,
          name: known.name,
          type: known.type,
          chains: [],
          jurisdiction: "—",
          addresses: 0,
          hotWallets: 0,
          depositWallets: 0,
          coldWallets: 0,
          incomingUsd: 0,
          outgoingUsd: 0,
          risk: known.risk,
          firstSeen: t.timestamp,
          lastSeen: t.timestamp,
          kyc: known.kyc,
          notes: "Observed in live traces run on this workstation.",
          _addrs: new Set<string>(),
          _hot: new Set<string>(),
          _dep: new Set<string>(),
        };
        map.set(known.entityId, e);
      }
      e._addrs.add(t.counterparty.toLowerCase());
      if (known.role === "hot") e._hot.add(t.counterparty.toLowerCase());
      if (known.role === "deposit") e._dep.add(t.counterparty.toLowerCase());
      if (!e.chains.includes(t.chain)) e.chains.push(t.chain);
      if (t.direction === "OUT") e.incomingUsd += t.usd;
      else e.outgoingUsd += t.usd;
      if (t.timestamp < e.firstSeen) e.firstSeen = t.timestamp;
      if (t.timestamp > e.lastSeen) e.lastSeen = t.timestamp;
      e.risk = Math.max(e.risk, known.risk);
    }
  }

  return [...map.values()]
    .map((e) => {
      const { _addrs, _hot, _dep, ...rest } = e;
      return {
        ...rest,
        addresses: _addrs.size,
        hotWallets: _hot.size,
        depositWallets: _dep.size,
      } satisfies Entity;
    })
    .sort((a, b) => b.incomingUsd + b.outgoingUsd - (a.incomingUsd + a.outgoingUsd));
}

/* ---------------- attribution ---------------- */

export function deriveAttributions(cases: BuiltLiveCase[]): Attribution[] {
  return cases
    .flatMap((c) => c.investigation.attributions)
    .sort((a, b) => b.confidence - a.confidence);
}

/* ---------------- alerts ---------------- */

export function deriveAlerts(cases: BuiltLiveCase[]): Alert[] {
  const out: Alert[] = [];
  for (const c of cases) {
    const inv = c.investigation;
    for (const t of inv.typologies) {
      out.push({
        id: `${inv.id}-${t.id}`,
        severity: t.severity,
        title: t.name,
        detail: `${t.evidence} — ${t.detail}`,
        caseId: inv.id,
        time: inv.updated,
        ack: false,
      });
    }
    if (inv.risk >= 75) {
      out.push({
        id: `${inv.id}-risk`,
        severity: inv.risk >= 90 ? "CRITICAL" : "HIGH",
        title: "High-risk wallet",
        detail: `${inv.primaryWallet.slice(0, 12)}… scored ${inv.risk}/100 on ${inv.chain}.`,
        caseId: inv.id,
        time: inv.updated,
        ack: false,
      });
    }
    const biggest = c.transactions.reduce<Transaction | null>(
      (m, t) => (!m || t.usd > m.usd ? t : m),
      null,
    );
    if (biggest && biggest.usd >= 50_000) {
      out.push({
        id: `${inv.id}-large`,
        severity: biggest.usd >= 500_000 ? "HIGH" : "MEDIUM",
        title: "Large single transfer",
        detail: `${biggest.amount} ${biggest.asset} (~$${biggest.usd.toLocaleString()}) ${biggest.direction === "OUT" ? "to" : "from"} ${biggest.counterpartyLabel}.`,
        caseId: inv.id,
        time: biggest.timestamp,
        ack: false,
      });
    }
    if (inv.vasp && inv.verdictType === "VASP_DEPOSIT") {
      const conf = inv.confidence ?? 0;
      out.push({
        id: `${inv.id}-vasp`,
        severity: conf >= 90 ? "CRITICAL" : conf >= 70 ? "HIGH" : conf >= 50 ? "MEDIUM" : "LOW",
        title: "Primary respondent VASP identified",
        detail: `${inv.vasp} reachable from the subject wallet — estimated confidence ${inv.confidence}%.`,
        caseId: inv.id,
        time: inv.updated,
        ack: false,
      });
    }

  }
  const severityRank: Record<Alert["severity"], number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
  };
  return out.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      +new Date(b.time) - +new Date(a.time),
  );
}

/* ---------------- activity feed ---------------- */

export function deriveFeed(cases: BuiltLiveCase[]): FeedEvent[] {
  const out: FeedEvent[] = [];
  for (const c of cases) {
    for (const ev of c.investigation.timeline) {
      out.push({
        time: ev.time,
        title: ev.title,
        detail: ev.detail,
        caseId: c.investigation.id,
        tone: ev.kind === "detection" || ev.kind === "alert" ? "risk" : ev.kind === "flow" ? "info" : "success",
        ...(c.investigation.confidence !== null && ev.kind === "system"
          ? { confidence: c.investigation.confidence }
          : {}),
      });
    }
    out.push({
      time: clock(c.fetchedAt),
      title: "Live chain data retrieved",
      detail: `${c.transactions.length} transfers for ${c.wallet.address.slice(0, 12)}… on ${c.wallet.chain}`,
      caseId: c.investigation.id,
      tone: "success",
    });
  }
  return out.slice(0, 40);
}

/* ---------------- command centre stats ---------------- */

export interface Stat {
  label: string;
  value: string;
  delta: string;
}

const compact = (n: number) =>
  n >= 1e9
    ? `$${(n / 1e9).toFixed(2)}B`
    : n >= 1e6
      ? `$${(n / 1e6).toFixed(2)}M`
      : n >= 1e3
        ? `$${(n / 1e3).toFixed(1)}K`
        : `$${Math.round(n)}`;

export function deriveStats(cases: BuiltLiveCase[], pendingRequests: number): Stat[] {
  const txs = allTransactions(cases);
  const wallets = new Set<string>();
  const vasps = new Set<string>();
  const chains = new Set<Chain>();
  let traced = 0;
  let highRisk = 0;

  for (const c of cases) {
    wallets.add(c.wallet.address.toLowerCase());
    chains.add(c.wallet.chain);
    if (c.wallet.riskScore >= 75) highRisk += 1;
    for (const a of c.investigation.attributions) vasps.add(a.entityName);
    for (const n of c.investigation.graph.nodes) wallets.add(n.sub);
  }
  for (const t of txs) traced += t.usd;

  const crossChain = cases.reduce((s, c) => s + c.investigation.crossChain.length, 0);

  return [
    { label: "Active Cases", value: String(cases.length), delta: `${chains.size} networks` },
    { label: "Wallets Analysed", value: String(wallets.size), delta: "traced on-chain" },
    { label: "VASPs Identified", value: String(vasps.size), delta: "candidate VASPs from known-address set" },
    { label: "High Risk Wallets", value: String(highRisk), delta: "score ≥ 75" },
    { label: "Value Traced", value: compact(traced), delta: `${txs.length} transfers` },
    { label: "Cross-Chain Events", value: String(crossChain), delta: "bridge / swap hops" },
    { label: "Pending Requests", value: String(pendingRequests), delta: "awaiting primary respondent" },
  ];
}

