import type {
  Alert,
  Attribution,
  Chain,
  Entity,
  EntityType,
  FeedEvent,
  GraphNode,
  Transaction,
} from "./types";
import type { BuiltLiveCase } from "./live/build";
import { riskBand } from "./format";
import type { Investigation } from "./types";
import { canDraftRequest, verdictLabel } from "./verdict";
import {
  getAlertCrossChain,
  getAlertMixer,
  getDraftingFloor,
  getLargeTransferThreshold,
} from "./drafting-floor";

/** Whether the case's governed verdict clears the officer's drafting floor —
 *  the same test requests.tsx uses before a SAHYOG request can be drafted. */
export function isCaseDraftable(inv: Investigation, floor = getDraftingFloor()): boolean {
  return canDraftRequest(
    {
      type: inv.verdictType,
      confidenceCap: inv.confidence ?? 0,
      gate: null,
      reason: inv.verdictReason,
      label: verdictLabel(inv.verdictType),
    },
    floor,
  );
}

const isMixerTypology = (t: { id: string; name: string }) =>
  /mixer|tumbler|coinjoin/i.test(`${t.id} ${t.name}`);
const isCrossChainTypology = (t: { id: string; name: string }) =>
  /bridge|chain[- ]?hop|cross[- ]?chain/i.test(`${t.id} ${t.name}`);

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

export function deriveEntities(cases: BuiltLiveCase[]): (Entity & { kycKnown: boolean })[] {
  const map = new Map<
    string,
    Entity & { kycKnown: boolean; _addrs: Set<string>; _hot: Set<string>; _dep: Set<string> }
  >();

  // Same real-world entity can arrive under different casing depending on
  // which source named it (a transaction's resolved label, a vaspCandidate's
  // entityName, a graph node's label) — "Kraken" vs "KRAKEN", "Bullish.com"
  // vs "BULLISH.COM". Without a name-based index, each spelling gets its own
  // map entry and the same exchange shows up twice (or three times) in the
  // list. This index is kept live across all three passes below (and updated
  // the moment an entity is created), unlike a one-time snapshot, so it also
  // catches a later case introducing a differently-cased spelling of a name
  // an earlier case already added.
  const nameIndex = new Map<string, string>(); // lowercased name -> entityId used in `map`

  for (const c of cases) {
    for (const t of c.transactions) {
      // Use the identity already resolved onto the transaction at build
      // time (curated registry + Bitcoin cluster fallback + PublicAML live
      // tags — see resolveKnown() in build.ts), rather than re-resolving
      // here with the bare curated-registry lookupKnown(). The two used to
      // disagree: the graph and transaction list could show a PublicAML-
      // attributed VASP (e.g. Coinbase, Rarible, a PublicAML "deposit → hub
      // ..." tag) while this page, seeing only the curated static set,
      // found nothing and reported "No entities observed yet" even though
      // dozens of entities were actually attributed in the trace.
      if (!t.entityId) continue;
      const nameLower = t.entity.toLowerCase();
      const entityId = nameIndex.get(nameLower) ?? t.entityId;
      const addr = t.counterparty.toLowerCase();
      let e = map.get(entityId);
      if (!e) {
        nameIndex.set(nameLower, entityId);
        e = {
          id: entityId,
          name: t.entity,
          type: t.entityType ?? "Unknown",
          chains: [],
          jurisdiction: "—",
          addresses: 0,
          hotWallets: 0,
          depositWallets: 0,
          coldWallets: 0,
          incomingUsd: 0,
          outgoingUsd: 0,
          risk: t.risk,
          firstSeen: t.timestamp,
          lastSeen: t.timestamp,
          // Entity.kyc can't be null; "NONE" here is a placeholder when the
          // registry has no KYC data — kycKnown lets the UI show "Unknown".
          kyc: t.entityKyc ?? "NONE",
          kycKnown: t.entityKyc != null,
          notes: "Observed in live traces run on this workstation.",
          _addrs: new Set<string>(),
          _hot: new Set<string>(),
          _dep: new Set<string>(),
        };
        map.set(entityId, e);
      }
      if (t.entityKyc != null && !e.kycKnown) {
        e.kyc = t.entityKyc;
        e.kycKnown = true;
      }
      e._addrs.add(addr);
      if (t.entityRole === "hot") e._hot.add(addr);
      if (t.entityRole === "deposit") e._dep.add(addr);
      if (!e.chains.includes(t.chain)) e.chains.push(t.chain);
      if (t.direction === "OUT") e.incomingUsd += t.usd;
      else e.outgoingUsd += t.usd;
      if (t.timestamp < e.firstSeen) e.firstSeen = t.timestamp;
      if (t.timestamp > e.lastSeen) e.lastSeen = t.timestamp;
      e.risk = Math.max(e.risk, t.risk);
    }
  }

  // `c.transactions` above is only the subject wallet's own direct (1-hop)
  // transfers, so a VASP found deeper in the trace — a hop-3 or hop-5
  // counterparty in `vaspCandidates` — never touches it and would be
  // invisible here even though the Attribution tab, "Nearest VASP", and the
  // Fund Flow graph all show it as a resolved entity. Fold those candidates
  // in as minimal entity records (keyed by name, matching how the
  // Attribution tab looks entities up) so every name shown elsewhere also
  // resolves to a real Entity Intelligence profile instead of a dead link.
  // The curated registry only ever tags an address `type: "VASP"` or
  // `type: "Bridge"` — every `role: "bridge"` entry is also `type: "Bridge"`,
  // never VASP — so hardcoding "VASP" below mistyped every bridge-role
  // candidate that only reached Entity Intelligence through vaspCandidates
  // (Across Protocol showed up under the VASP filter, not Bridge). Mixer and
  // DeFi roles get the same role-aware treatment for the same reason, even
  // though the current registry has no such candidates yet.
  const CANDIDATE_ROLE_TYPE: Partial<Record<string, EntityType>> = {
    bridge: "Bridge",
    mixer: "Mixer",
    defi: "DeFi",
    swap: "DeFi",
  };
  for (const c of cases) {
    const inv = c.investigation;
    for (const cand of inv.vaspCandidates) {
      const nameLower = cand.entityName.toLowerCase();
      const entityId = nameIndex.get(nameLower) ?? `vasp:${nameLower.replace(/[^a-z0-9]/g, "")}`;
      // Only the last transfer against this candidate's address is tracked
      // upstream (Counterparty.lastTs in build.ts), so it's used as a stand-in
      // for both first- and last-seen — an approximation, not an exact
      // activity window.
      const candTs = cand.lastSeenTs ? new Date(cand.lastSeenTs * 1000).toISOString() : undefined;
      let e = map.get(entityId);
      if (!e) {
        nameIndex.set(nameLower, entityId);
        e = {
          id: entityId,
          name: cand.entityName,
          type: (cand.role && CANDIDATE_ROLE_TYPE[cand.role]) || "VASP",
          chains: [],
          jurisdiction: "—",
          addresses: 0,
          hotWallets: 0,
          depositWallets: 0,
          coldWallets: 0,
          incomingUsd: 0,
          outgoingUsd: 0,
          risk: 0,
          firstSeen: candTs ?? inv.opened,
          lastSeen: candTs ?? inv.updated,
          kyc: "NONE",
          kycKnown: false,
          notes: "Discovered via multi-hop attribution; figures are drawn from that trace evidence, not from a direct transaction with the subject wallet.",
          _addrs: new Set<string>(),
          _hot: new Set<string>(),
          _dep: new Set<string>(),
        };
        map.set(entityId, e);
      }
      const addr = cand.depositAddress?.toLowerCase();
      if (addr) {
        e._addrs.add(addr);
        if (cand.role === "hot") e._hot.add(addr);
        if (cand.role === "deposit") e._dep.add(addr);
      }
      if (!e.chains.includes(inv.chain)) e.chains.push(inv.chain);
      if (cand.direction === "outbound") e.incomingUsd += cand.usd ?? 0;
      else if (cand.direction === "inbound") e.outgoingUsd += cand.usd ?? 0;
      if (candTs) {
        if (candTs < e.firstSeen) e.firstSeen = candTs;
        if (candTs > e.lastSeen) e.lastSeen = candTs;
      }
    }
  }

  // Even the vaspCandidates pass above only folds in VASP-type attributions.
  // A bridge, DeFi protocol, mixer or OTC desk discovered deeper in the trace
  // walk (not among the subject's own top-12 direct counterparties, and never
  // promoted into the VASP-only vaspCandidates list) still gets drawn onto the
  // Fund Flow graph with its resolved kind — so it's real, attributed intel,
  // just invisible here. Fold in every non-wallet-role node from every case's
  // graph (built from the FULL multi-hop trace walk, not a capped sample) so
  // Entity Intelligence actually lists everything found, at any hop depth.
  const GRAPH_KIND_TYPE: Partial<Record<GraphNode["kind"], EntityType>> = {
    vasp: "VASP",
    mixer: "Mixer",
    bridge: "Bridge",
    defi: "DeFi",
    swap: "DeFi",
    otc: "OTC",
    sanctioned: "Sanctioned",
  };
  for (const c of cases) {
    const inv = c.investigation;
    const graph = inv.graph;
    if (!graph) continue;
    for (const node of graph.nodes) {
      const entityType = GRAPH_KIND_TYPE[node.kind];
      if (!entityType) continue; // suspect/unknown/intermediary/deposit/hot are wallet roles, not entities
      const nameLower = node.label.toLowerCase();
      const entityId =
        nameIndex.get(nameLower) ?? `graph:${entityType.toLowerCase()}:${nameLower.replace(/[^a-z0-9]/g, "")}`;

      // Sum the edges actually touching this node for real activity figures —
      // edges landing on it are value flowing into the entity, edges leaving
      // it are value flowing onward (the same "received / sent" framing used
      // above, applied at this node's position in the flow rather than only
      // relative to the subject wallet, since a deep node's counterpart may
      // itself be another intermediary, not the subject).
      const touching = graph.edges.filter((edge) => edge.from === node.id || edge.to === node.id);
      const inUsd = touching.filter((edge) => edge.to === node.id).reduce((s, edge) => s + edge.usd, 0);
      const outUsd = touching.filter((edge) => edge.from === node.id).reduce((s, edge) => s + edge.usd, 0);
      const timestamps = touching.map((edge) => edge.timestamp).sort();
      const firstTs = timestamps[0] ?? inv.opened;
      const lastTs = timestamps[timestamps.length - 1] ?? inv.updated;

      let e = map.get(entityId);
      if (!e) {
        nameIndex.set(nameLower, entityId);
        e = {
          id: entityId,
          name: node.label,
          type: entityType,
          chains: [],
          jurisdiction: "—",
          addresses: 0,
          hotWallets: 0,
          depositWallets: 0,
          coldWallets: 0,
          incomingUsd: 0,
          outgoingUsd: 0,
          risk: node.risk,
          firstSeen: firstTs,
          lastSeen: lastTs,
          kyc: "NONE",
          kycKnown: false,
          notes: "Discovered at a deeper hop in the trace's fund-flow graph, not in a direct transfer with the subject wallet.",
          _addrs: new Set<string>(),
          _hot: new Set<string>(),
          _dep: new Set<string>(),
        };
        map.set(entityId, e);
      }
      if (node.address) e._addrs.add(node.address.toLowerCase());
      if (!e.chains.includes(node.chain)) e.chains.push(node.chain);
      e.incomingUsd += inUsd;
      e.outgoingUsd += outUsd;
      e.risk = Math.max(e.risk, node.risk);
      if (firstTs < e.firstSeen) e.firstSeen = firstTs;
      if (lastTs > e.lastSeen) e.lastSeen = lastTs;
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
      } satisfies Entity & { kycKnown: boolean };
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
  // Officer-configured alert settings (Settings page).
  const alertMixer = getAlertMixer();
  const alertCrossChain = getAlertCrossChain();
  const largeThreshold = getLargeTransferThreshold();
  const floor = getDraftingFloor();
  for (const c of cases) {
    const inv = c.investigation;
    for (const t of inv.typologies) {
      if (!alertMixer && isMixerTypology(t)) continue;
      if (!alertCrossChain && isCrossChainTypology(t)) continue;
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
    // "High-risk wallet" alert fires exactly when the score would already
    // show HIGH or CRITICAL on the wallet's own risk badge — previously this
    // used an independent 75/90 cutoff that lined up with neither the
    // backend's own band() nor the (now-fixed) on-screen RiskChip/RiskGauge
    // thresholds, so a wallet could show e.g. HIGH on its badge while never
    // triggering this alert at all, or vice versa.
    const invBand = riskBand(inv.risk);
    if (invBand === "HIGH" || invBand === "CRITICAL") {
      out.push({
        id: `${inv.id}-risk`,
        severity: invBand,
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
    if (biggest && biggest.usd >= largeThreshold) {
      out.push({
        id: `${inv.id}-large`,
        severity: biggest.usd >= largeThreshold * 5 ? "HIGH" : "MEDIUM",
        title: "Large single transfer",
        detail: `${biggest.amount} ${biggest.asset} (~$${biggest.usd.toLocaleString()}) ${biggest.direction === "OUT" ? "to" : "from"} ${biggest.counterpartyLabel}.`,
        caseId: inv.id,
        time: biggest.timestamp,
        ack: false,
      });
    }
    // Only when the verdict actually clears the drafting floor — otherwise
    // the alert implied a request could be sent when the Requests page
    // would refuse to draft one.
    if (inv.vasp && isCaseDraftable(inv, floor)) {
      const conf = inv.confidence ?? 0;
      out.push({
        id: `${inv.id}-vasp`,
        // Same band cutoffs as every risk chip, not an ad-hoc 90/70/50.
        severity: riskBand(conf),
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
  // Newest cases first, so the capped feed shows current activity instead of
  // whichever 3–4 cases happened to load first.
  const ordered = [...cases].sort((a, b) => (a.fetchedAt < b.fetchedAt ? 1 : -1));
  for (const c of ordered) {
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
      detail: `${c.wallet.txCount} transfers for ${c.wallet.address.slice(0, 12)}… on ${c.wallet.chain}`,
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
    // Aligned to the same HIGH/CRITICAL band as the alert above and every
    // on-screen RiskChip, instead of an independent 75 cutoff.
    const walletBand = riskBand(c.wallet.riskScore);
    if (walletBand === "HIGH" || walletBand === "CRITICAL") highRisk += 1;
    for (const a of c.investigation.attributions) vasps.add(a.entityName);
    // n.sub is a truncated display string, which double-counted wallets
    // already added by full address; legacy nodes without address are skipped.
    for (const n of c.investigation.graph.nodes) if (n.address) wallets.add(n.address.toLowerCase());
  }
  // Full per-case totals stored at trace time — the loaded transaction list
  // is only a sample of each case's ledger, so summing it undercounted.
  traced = cases.reduce((s, c) => s + (c.investigation.amountUsd ?? 0), 0);
  const transfers = cases.reduce((s, c) => s + (c.wallet.txCount ?? 0), 0);
  void txs;
  const active = cases.filter((c) => c.investigation.status !== "CLOSED");

  const crossChain = cases.reduce((s, c) => s + c.investigation.crossChain.length, 0);

  return [
    { label: "Active Cases", value: String(active.length), delta: `${chains.size} networks` },
    { label: "Wallets Analysed", value: String(wallets.size), delta: "traced on-chain" },
    // "VASPs Identified" counts unique primary-attributed VASPs (one per
    // case, from `investigation.attributions[0]`) — a narrower population
    // than Entity Intelligence's VASP count, which includes every VASP
    // candidate ever observed in a trace, not just the top attribution per
    // case. Same word, two different counts, so the label and delta here
    // spell out which one this is rather than leaving the two to silently
    // disagree with no on-screen explanation.
    {
      label: "Primary VASPs Attributed",
      value: String(vasps.size),
      delta: "top exchange per case — see Entity Intelligence for all candidates",
    },
    { label: "High Risk Wallets", value: String(highRisk), delta: "HIGH band or above" },
    { label: "Value Traced", value: compact(traced), delta: `${transfers.toLocaleString()} transfers` },
    { label: "Cross-Chain Events", value: String(crossChain), delta: "bridge / swap hops" },
    { label: "Pending Requests", value: String(pendingRequests), delta: "sent, awaiting exchange response" },
  ];
}

