import type {
  Attribution,
  CaseGraph,
  Chain,
  CrossChainHop,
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
import { usd as fmtUsd, riskBand as band } from "../format";
import { computeVerdict, type VerdictType } from "../verdict";
import { getDraftingFloor, getLargeTransferThreshold } from "../drafting-floor";
import { canonicalNearestVasp } from "../nearest";
import { isServableEntity } from "../custodial";
import { isPricedStable } from "../stablecoins";
import type { LiveTrace, LiveTransfer, LiveWalletPayload } from "./types";
import {
  combine,
  fatfLabel,
  mainlyProvisional,
  newSignal,
  type Signal,
  weightSourceLabel,
} from "./scoring";

function usdOf(t: LiveTransfer, p: LiveWalletPayload): number {
  if (t.asset === p.asset) return t.value * p.nativePriceUsd;
  // Priced by canonical contract, not symbol — a spam token named "USDT"
  // is worth nothing (see stablecoins.ts).
  if (isPricedStable(t.asset, t.contract)) return t.value;
  return 0;
}

// True when usdOf() can actually price this transfer (native asset or a
// recognised stablecoin). A transfer in some other ERC-20/TRC-20/SPL token
// silently prices at $0 above — that's a "we don't know", not "this
// transfer moved zero value". Threshold-sensitive typology checks (e.g.
// structuring's "<$10k", peel-chain's "4x the sibling") must not treat an
// unpriced transfer as if it were genuinely small, or a large unpriced
// token movement gets miscounted as evidence of sub-threshold structuring.
function hasKnownPrice(t: LiveTransfer, p: LiveWalletPayload): boolean {
  return t.asset === p.asset || isPricedStable(t.asset, t.contract);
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
    // New non-custodial roles must not fall through to "vasp". There is no
    // dedicated "illicit" graph kind yet; "intermediary" (high-risk colour)
    // avoids both the VASP and the SANCTIONED badge.
    case "illicit":
      return "intermediary";
    case "unknown":
      return "unknown";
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
  // Direct tag, then for Bitcoin the common-input-ownership cluster fallback,
  // then any PublicAML-sourced entity tag for this address (self or
  // counterparty) collected while fetching this wallet's live data.
  return (
    lookupKnown(other, p.chain) ??
    lookupKnownWithCluster(other, p.chain as Chain, p.clusters) ??
    p.entityTags?.[other.toLowerCase()]
  );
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
        // Unattributed counterparty: no evidence of risk → 0 (was an
        // arbitrary 52 that made every unknown wallet look mid-risk).
        risk: known?.risk ?? 0,
        clusterId: p.clusters?.[lookupAddr.toLowerCase()] ?? undefined,
      } satisfies Counterparty);
    if (outbound) c.outUsd += usd;
    else c.inUsd += usd;
    c.usd += usd;
    c.txCount += 1;
    // Only accumulate `amount` for transfers in the SAME asset as already
    // tracked (fixed to the first transfer seen for this counterparty) —
    // previously this summed raw `value` across whatever assets a
    // counterparty was seen with (e.g. 2.5 ETH + 40000 of some token both
    // added into one number), then labeled the sum with whichever asset the
    // last transfer happened to be, producing a meaningless amount/unit
    // pairing on the graph edge. `usd`/`inUsd`/`outUsd` above already
    // correctly total value across assets, so only the raw-amount display
    // field needs this guard.
    if (c.txCount === 1) c.asset = t.asset;
    if (t.asset === c.asset) c.amount += t.value;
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

const PUBLICAML_SOURCE: Signal["weightSource"] = {
  kind: "published-prior",
  citation: "Live AML risk score for the subject wallet",
  precision: 0.8,
  recall: 0.7,
};

/** Chains where PublicAML's own `aml_score` is used as the risk score of
 *  record outright, rather than as one signal folded into this app's own
 *  `combine()` pipeline — Polygon and Solana have no PublicAML coverage and
 *  keep the original combine()-based scoring unconditionally. */
const PUBLICAML_PRIMARY_CHAINS = new Set(["Bitcoin", "Ethereum", "BNB Chain", "Tron"]);

function usesPublicAmlScore(p: LiveWalletPayload): boolean {
  return PUBLICAML_PRIMARY_CHAINS.has(p.chain) && typeof p.amlScore === "number";
}

/** Score floors applied when the CURATED registry (OFAC SDN / known mixers)
 *  independently flags a counterparty — see hardRegistryHits() below for why
 *  these can't just be left out on PublicAML-scored chains. */
const SANCTIONED_SCORE_FLOOR = 90;
const MIXER_SCORE_FLOOR = 70;

/** Same floor policy as SANCTIONED_SCORE_FLOOR / MIXER_SCORE_FLOOR above,
 *  but for a detected typology's own severity label. Every behavioural
 *  signal (rapid movement, layering, structuring, unattributed
 *  counterparties…) is intentionally weighted as a weak "capped-placeholder"
 *  in combine() — see BEHAVIOURAL_SOURCE's note — so several of them firing
 *  together previously still left the overall score reading LOW even when
 *  detectTypologies() had independently labelled one of them HIGH severity
 *  (e.g. "Layering" with 11+ outbound counterparties). That contradiction —
 *  a HIGH-severity badge next to a LOW risk score — is confusing and looks
 *  like a bug to anyone reviewing a case, so the overall score (and the
 *  categories that typology maps to) are floored to match the severity
 *  band it was already given, the same way a sanctioned/mixer hit floors
 *  the score regardless of what the log-odds math alone would produce.
 *  Matches riskBand()'s own HIGH/CRITICAL thresholds (format.ts) so the
 *  floored score and the resulting band are consistent by construction. */
const HIGH_TYPOLOGY_SCORE_FLOOR = 65;
const CRITICAL_TYPOLOGY_SCORE_FLOOR = 85;

/** Per additional INDEPENDENT HIGH-severity floor-eligible typology beyond
 *  the first, how many more points the floor climbs — so a wallet with one
 *  weak Layering flag and a wallet with five HIGH patterns (Rapid, Layering,
 *  Peel Chain, Chain Hopping…) plus real sanctioned/blacklisted-cluster
 *  exposure don't both land on the identical flat 65. Capped at
 *  HIGH_TYPOLOGY_STACK_CAP, just under the CRITICAL band threshold (85, see
 *  riskBand() in format.ts), so stacking HIGH signals alone — none of them
 *  individually CRITICAL — can never read as a CRITICAL score. */
const HIGH_TYPOLOGY_STACK_BONUS = 4;
const HIGH_TYPOLOGY_STACK_CAP = 84;

/** Typology ids whose severity floors the score. "cashout" (Exchange
 *  Cash-Out) is deliberately EXCLUDED even though detectTypologies() marks
 *  it HIGH severity: it's HIGH because it hands investigators a lawful
 *  disclosure route, not because the underlying behaviour is itself risky
 *  — a wallet transacting directly with a regulated exchange is normal and
 *  must not floor its own risk score up just for being attributable.
 *  "peel" (Peel Chain) and "chainhop" (Chain Hopping) are both genuine
 *  laundering patterns detectTypologies() can mark HIGH, same as mixer/
 *  bridge/layering — omitting them left a case with both flagged HIGH no
 *  better off than one with neither, instead of stacking like every other
 *  HIGH pattern here now does (see HIGH_TYPOLOGY_STACK_BONUS). */
const RISK_FLOOR_TYPOLOGY_IDS = new Set([
  "mixer",
  "bridge",
  "rapid",
  "layering",
  "structuring",
  "velocity",
  "dormancy",
  "peel",
  "chainhop",
  "deep-trace",
]);

/** Categories a floor-eligible typology id's own severity should also raise,
 *  mirroring signalCategories()' mapping for the matching signal ids so the
 *  "Risk Categories" panel doesn't contradict the now-floored overall score. */
function typologyFloorCategories(id: string): string[] {
  switch (id) {
    case "mixer":
      return ["Laundering Risk", "Entity Risk"];
    case "bridge":
      return ["Cross-Chain Risk", "Laundering Risk"];
    case "rapid":
    case "layering":
      return ["Behavioural Risk", "Laundering Risk"];
    case "structuring":
      return ["Behavioural Risk", "Transaction Risk"];
    case "velocity":
      return ["Behavioural Risk"];
    case "dormancy":
      return ["Transaction Risk"];
    case "peel":
      return ["Behavioural Risk", "Laundering Risk"];
    case "chainhop":
      // Mirrors signalCategories()'s own "chainhop" mapping (same file).
      return ["Cross-Chain Risk", "Laundering Risk"];
    case "deep-trace":
      return ["Behavioural Risk", "Laundering Risk"];
    default:
      return [];
  }
}

/** Sanctioned-entity and mixer contact, from the CURATED registry only
 *  (OFAC SDN list / known mixer addresses) — independent of chain and
 *  independent of whatever PublicAML's own dataset does or doesn't flag.
 *
 * Why this can't be left to PublicAML alone: on the chains where PublicAML
 * IS the score of record (usesPublicAmlScore()), its own score used to be
 * treated as the WHOLE risk picture, with detectTypologies()'s sanctioned/
 * mixer checks (and everything else) discarded outright. That's fine when
 * PublicAML's own cluster graph happens to also cover the flagged address —
 * but when it doesn't, a wallet that genuinely touched an OFAC-sanctioned
 * or known-mixer address could show a falsely low score (e.g. "5/100, LOW")
 * with zero mention of the hit anywhere, because nothing else was checking.
 * A sanctions-list or mixer-registry match is a hard, authoritative fact —
 * not a soft heuristic like structuring or velocity — so it's always
 * checked and always shown, regardless of which chain or scoring path is
 * active for this wallet.
 */
function hardRegistryHits(cps: Counterparty[]): {
  sanctioned: Counterparty[];
  illicit: Counterparty[];
  mixer: Counterparty | undefined;
} {
  // Only REAL sanctions designations get the OFAC wording and the 90 floor.
  // Previously any threat label (scam, fraud, darknet, ransomware) was lumped
  // in here and reported as an OFAC SDN hit, which is factually wrong.
  const sanctioned = cps.filter((c) => isRealSanction(c.known));
  // Scam / fraud / darknet / ransomware labels: a high-risk counterparty
  // signal with its own accurate wording, no sanctions claim and no floor.
  const illicit = cps.filter((c) => !isRealSanction(c.known) && isIllicitThreat(c.known));
  const mixer = cps.find((c) => c.known?.role === "mixer");
  return { sanctioned, illicit, mixer };
}

/** A genuine sanctions designation (OFAC SDN / terror-financing), not just any threat label. */
function isRealSanction(k: KnownAddress | undefined): boolean {
  if (!k) return false;
  const t = threatOf(k);
  return t === "sanctioned" || t === "terror" || k.type === "Sanctioned";
}

/** Threat-labelled (scam/fraud/darknet/ransomware) but not sanctioned and not a mixer. */
function isIllicitThreat(k: KnownAddress | undefined): boolean {
  const t = threatOf(k);
  return !!t && t !== "mixer" && t !== "sanctioned" && t !== "terror";
}

/** Accurate wording for a non-sanctions threat label. */
function illicitLabelText(c: Counterparty): string {
  return `Exposure to an address labelled ${c.known?.type ?? "illicit"} by ${c.known?.source ?? "a public label dataset"}`;
}

/** Builds the typology list directly from PublicAML's own `aml_score`
 *  decomposition for chains where PublicAML is the score of record — this
 *  replaces the heuristic detectTypologies() output for those chains rather
 *  than adding to it, so what's shown as evidence is PublicAML's own
 *  reasoning, not a re-derivation of it. The one exception is
 *  hardRegistryHits() below: a sanctioned/mixer match from the curated
 *  registry is always added on top, since it's a hard fact PublicAML's own
 *  dataset might simply not have coverage for. */
function publicAmlTypologies(p: LiveWalletPayload, cps: Counterparty[]): Typology[] {
  const out: Typology[] = [];
  const score = Math.round(p.amlScore ?? 0);
  const b = p.amlScoreBreakdown;

  out.push({
    id: "publicaml-score",
    name: "AML Risk Score",
    confidence: score,
    severity: band(score),
    evidence: `Live attribution dataset rates this wallet ${score}/100${p.amlCategoryName ? ` — ${p.amlCategoryName}` : ""}`,
    detail:
      "This wallet's risk score is taken directly from the live attribution dataset for this chain, not recomputed from this app's own counterparty signals.",
    evidenceBasis: [
      {
        signalId: "publicaml-score",
        reason: `Live AML score ${score}/100`,
        fatfCategory: fatfLabel("source-of-funds"),
        source: weightSourceLabel(PUBLICAML_SOURCE),
        points: score,
      },
    ],
  });

  for (const s of b?.propagatedSources ?? []) {
    if (!s.category && !s.source) continue;
    const sub = Math.round(s.score ?? 0);
    out.push({
      id: `publicaml-exposure-${s.category ?? "source"}-${s.source ?? "unknown"}`,
      name: `Cluster Exposure — ${s.category ?? "Unclassified"}`,
      confidence: sub,
      severity: band(sub),
      evidence: `${s.source ?? "Unknown source"}${s.hops !== undefined ? ` at ${s.hops} hop(s)` : ""}`,
      detail: `Propagated exposure to a ${s.category ?? "flagged"} entity via the live attribution dataset's cluster graph.`,
      evidenceBasis: [
        {
          signalId: "publicaml-propagated",
          reason: `${s.source ?? "Flagged entity"} (${s.category ?? "uncategorized"})`,
          fatfCategory: fatfLabel("source-of-funds"),
          source: weightSourceLabel(PUBLICAML_SOURCE),
          points: sub,
        },
      ],
    });
  }

  // Curated-registry sanctioned/mixer hits — always checked, never left to
  // PublicAML's own coverage alone. See hardRegistryHits() doc comment.
  const { sanctioned, illicit, mixer } = hardRegistryHits(cps);
  if (sanctioned.length) {
    out.push({
      id: "curated-sanctioned",
      // Only real sanctions reach this branch now (see hardRegistryHits).
      name: `Sanctioned Entity Exposure`,
      confidence: SANCTIONED_SCORE_FLOOR,
      severity: "CRITICAL",
      evidence: `Direct transfers with ${sanctioned.map((c) => c.known?.name).slice(0, 3).join(", ")}`,
      detail: `This wallet transacted directly with an address on a sanctions list (${[
        ...new Set(sanctioned.map((c) => c.known?.source ?? "sanctions dataset")),
      ]
        .slice(0, 3)
        .join("; ")}), independent of the live attribution dataset's own coverage.`,
      evidenceBasis: [
        {
          signalId: "curated-sanctioned",
          reason: `Sanctioned contact: ${sanctioned[0]!.known!.name}`,
          fatfCategory: fatfLabel("source-of-funds"),
          source: weightSourceLabel(SANCTIONED_SOURCE),
          points: SANCTIONED_SCORE_FLOOR,
        },
      ],
    });
  }
  // Scam / fraud / darknet / ransomware labels: reported with their own
  // wording and source, as a high-risk counterparty — never as OFAC, and no
  // score floor (the counterparty's own risk drives the local score).
  if (illicit.length) {
    const top = Math.max(...illicit.map((c) => c.risk));
    out.push({
      id: "illicit-exposure",
      name: "Illicit-Labelled Counterparty Exposure",
      confidence: top,
      severity: band(top),
      evidence: illicit
        .slice(0, 3)
        .map((c) => `${illicitLabelText(c)} (${c.known?.name})`)
        .join("; "),
      detail:
        "This wallet transacted directly with an address a public label source classifies as scam/fraud, darknet or ransomware. This is a label-based counterparty-risk signal, not a sanctions designation.",
      evidenceBasis: [
        {
          signalId: "illicit-exposure",
          reason: illicitLabelText(illicit[0]!),
          fatfCategory: fatfLabel("sender-recipient-profile"),
          source: weightSourceLabel(COUNTERPARTY_SOURCE),
          points: top,
        },
      ],
    });
  }
  if (mixer) {
    out.push({
      id: "curated-mixer",
      name: "Mixer Interaction",
      confidence: MIXER_SCORE_FLOOR,
      severity: "CRITICAL",
      evidence: `Transfer(s) with ${mixer.known?.name}`,
      detail:
        "Value moved to or from a known anonymity/mixing service, independent of the live attribution dataset's own coverage.",
      evidenceBasis: [
        {
          signalId: "curated-mixer",
          reason: `Mixer / anonymising service contact: ${mixer.known?.name}`,
          fatfCategory: fatfLabel("technological-anonymity"),
          source: weightSourceLabel(MIXER_SOURCE),
          points: MIXER_SCORE_FLOOR,
        },
      ],
    });
  }

  return out;
}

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

  // Note: for Bitcoin/Ethereum/BNB Chain/Tron with a PublicAML score
  // available, this whole function is bypassed in favor of
  // publicAmlTypologies() — see usesPublicAmlScore() at the call site.

  const bridges = cps.filter((c) => c.known?.role === "bridge");
  if (bridges.length) {
    // Distinct bridge SERVICES touched, not just repeat transfers through the
    // same one — routing through several different bridges is more
    // deliberately evasive than many hops through one, so it earns a higher
    // severity the way rapid/layering already scale by count below.
    const distinctBridges = new Set(bridges.map((b) => b.known?.name ?? b.address));
    const bridgeNames = [...new Set(bridges.map((b) => b.known?.name).filter(Boolean))];
    out.push(
      makeTypology(
        "bridge",
        "Bridge Obfuscation",
        distinctBridges.size >= 2 ? "HIGH" : "MEDIUM",
        `${bridges.reduce((s, b) => s + b.txCount, 0)} transfers via ${
          bridgeNames.length > 1 ? `${distinctBridges.size} distinct bridges (${bridgeNames.join(", ")})` : bridges[0]!.known?.name
        }`,
        distinctBridges.size >= 2
          ? "Funds entered multiple distinct cross-chain bridge contracts; the destination chain is not resolved here. Spreading transfers across several bridge services is a stronger evasion signal than repeated use of one."
          : "Funds entered a cross-chain bridge contract; the destination chain is not resolved here.",
        [
          newSignal(
            "bridge",
            distinctBridges.size >= 2
              ? `Cross-chain bridge exposure across ${distinctBridges.size} distinct bridges`
              : "Cross-chain bridge exposure",
            "transaction-patterns",
            BRIDGE_SOURCE,
            true,
          ),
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

  // Structuring: repeated similar-sized transfers under $10k. Restricted to
  // priced transfers only — an unpriced token transfer silently reads as
  // usdOf()===0 and must not be excluded-as-if-small nor counted at all,
  // since we genuinely don't know its value.
  const small = outgoing.filter((t) => hasKnownPrice(t, p) && usdOf(t, p) > 0 && usdOf(t, p) < 10_000);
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

  // Only servable custodial exchanges count — a bridge/contract/threat label
  // that a source mis-roled as "hot" must not produce a cash-out typology or
  // imply a lawful disclosure route.
  const vasps = cps.filter((c) => isServableEntity(c.known));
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
    // type "Sanctioned" with a non-sanctioned role still counts as a sanction.
    const t = threatOf(c.known) ?? (c.known?.type === "Sanctioned" ? "sanctioned" : null);
    if (!t || t === "mixer") continue;
    const list = threats.get(t) ?? [];
    list.push(c);
    threats.set(t, list);
  }
  for (const [cat, list] of threats) {
    const value = list.reduce((s, c) => s + c.usd, 0);
    // Only real sanctions designations are described as OFAC SDN hits;
    // scam/fraud/darknet/ransomware labels are described by their actual
    // label and source, and scored as a counterparty-risk heuristic.
    const isSanction = cat === "sanctioned" || cat === "terror";
    out.push(
      makeTypology(
        `threat-${cat}`,
        THREAT_LABEL[cat],
        isSanction ? "CRITICAL" : "HIGH",
        `Direct transfers with ${list
          .map((c) => c.known!.name)
          .slice(0, 3)
          .join(", ")} totalling ${fmtUsd(value)}`,
        isSanction
          ? `The subject wallet transacted directly with an address on a sanctions list (${list[0]!.known?.source ?? "sanctions dataset"}).`
          : `${illicitLabelText(list[0]!)}. This is a label-based counterparty-risk signal, not a sanctions designation.`,
        [
          isSanction
            ? newSignal(`threat-${cat}`, `${THREAT_LABEL[cat]} contact`, "source-of-funds", SANCTIONED_SOURCE, true)
            : newSignal(`threat-${cat}`, illicitLabelText(list[0]!), "sender-recipient-profile", COUNTERPARTY_SOURCE, true),
        ],
      ),
    );
  }

  // Peel chain: repeated outbound pairs where a large remainder returns to a fresh wallet
  let peel = 0;
  for (const o of outgoing) {
    if (!hasKnownPrice(o, p)) continue;
    const u = usdOf(o, p);
    if (u <= 0) continue;
    const sibling = outgoing.find(
      (x) => x !== o && hasKnownPrice(x, p) && Math.abs(x.ts - o.ts) <= 600 && usdOf(x, p) > u * 4,
    );
    // resolveKnown (not lookupKnown) so this also checks the Bitcoin cluster
    // fallback and PublicAML's own entity tags, not just the static curated
    // registry — otherwise a "fresh wallet" that's actually attributed via
    // clustering/PublicAML gets wrongly counted toward the peel-chain signal.
    if (sibling && !resolveKnown(sibling.to, p)) peel += 1;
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

/** Hop distance at which a trace that still hasn't reached any attributable
 *  endpoint is itself treated as evasive — distinct from the per-typology
 *  severity scaling above (rapid/layering/bridge), none of which can see
 *  this: detectTypologies() only ever receives the subject wallet's own
 *  direct counterparties (`cps`), never the full multi-hop `trace` tree, so
 *  hop-depth has to be detected separately, in buildLiveCase() where the
 *  full trace (with each node's real depth) is in scope. */
const DEEP_TRACE_HOP_THRESHOLD = 6;

/** Funds that took an unusually large number of hops before the trace ran
 *  out (hit the subject's own counterparty list or the configured cutoff)
 *  without ever reaching a servable VASP endpoint. This is a NEW signal —
 *  no prior typology here captures hop-depth itself, only counts of
 *  specific entity types (mixers, bridges) at the subject's own first hop.
 *  Wired into both `typologies` and `localTypologies` in buildLiveCase() so
 *  it participates in the same HIGH-severity floor-stacking every other
 *  typology in RISK_FLOOR_TYPOLOGY_IDS does.
 *
 *  This is the categorical badge — a hard threshold, deliberately binary so
 *  it reads as a clear HIGH-severity finding once crossed. It does NOT by
 *  itself make depth contribute smoothly below that threshold; see
 *  hopDepthSignal() below for the continuous version that feeds the overall
 *  score directly, one hop at a time, independent of this badge. */
function detectDeepTraceTypology(maxDepth: number): Typology | undefined {
  if (maxDepth < DEEP_TRACE_HOP_THRESHOLD) return undefined;

  const signals = [
    newSignal(
      "deep-trace",
      `Trace reached ${maxDepth} hops from the subject wallet`,
      "transaction-patterns",
      NETWORK_SOURCE,
      true,
    ),
  ];
  const scored = combine(signals);
  return {
    id: "deep-trace",
    name: "Deep Multi-Hop Trace",
    confidence: scored.score,
    severity: "HIGH",
    evidence: `Funds were traced ${maxDepth} hops from the subject wallet`,
    detail:
      "The fund-flow trace extends an unusual number of hops without reaching any attributable VASP endpoint, consistent with deliberate layering intended to frustrate tracing. Depth alone doesn't identify a specific technique — it reflects how far the traced value travelled before the trail went cold.",
    evidenceBasis: scored.contributions.map((c) => ({
      signalId: c.signal.id,
      reason: c.signal.reason,
      fatfCategory: fatfLabel(c.signal.fatfCategory),
      source: weightSourceLabel(c.signal.weightSource),
      points: c.points,
    })),
  };
}

/** Baseline hop distance at which reaching a counterparty is unremarkable —
 *  a direct deposit (hop 1) or a single intermediary (hop 2) is how most
 *  wallets interact with anything, attributable or not. Hops beyond this
 *  baseline continuously add to the overall risk score via hopDepthSignal()
 *  below, separately from — and well below — DEEP_TRACE_HOP_THRESHOLD's own
 *  all-or-nothing HIGH-severity badge. This is what lets a moderately deep
 *  trace (say 4 hops) nudge the score up a little even before it's deep
 *  enough to earn the dedicated typology. */
const HOP_DEPTH_BASELINE = 2;

/** Multiplicative likelihood-ratio bump credited PER hop beyond the
 *  baseline. Like BEHAVIOURAL_SOURCE/NETWORK_SOURCE elsewhere, this is a
 *  provisional, unmeasured heuristic — deliberately weak (1.2 is the same
 *  flat "capped-placeholder" lr every other unmeasured signal in this file
 *  gets) so it takes several extra hops to move the score meaningfully, and
 *  it compounds multiplicatively the same way combine() already sums
 *  log-odds across several distinct triggered signals — one hop further is
 *  structurally the same kind of "one more independent piece of evidence"
 *  as one more distinct bridge or one more rapid-forwarding pair. */
const HOP_DEPTH_LR_PER_HOP = 1.2;

/** Hard cap on how many extra hops are credited, so a pathological trace
 *  (hundreds of discovered nodes) can't compound this one signal's lr into
 *  a meaningless number — scores are clamped downstream regardless, but the
 *  evidence-basis points shown for this one line should stay legible. */
const HOP_DEPTH_MAX_CREDITED_EXTRA_HOPS = 24;

/** Continuous hop-depth contribution to the overall score: unlike the
 *  "deep-trace" typology above (a one-time HIGH badge past a hard
 *  threshold), this is a single signal whose own strength scales with how
 *  far past HOP_DEPTH_BASELINE the trace actually reached, so a 4-hop trace
 *  reads as modestly riskier than a 2-hop one, a 6-hop trace more again, and
 *  so on — "more hops, more added" — rather than jumping only once a fixed
 *  line is crossed. Built as a plain Signal (not via newSignal()) because
 *  its likelihood ratio has to be a function of depth, which newSignal()'s
 *  fixed per-WeightSource lr can't express. */
function hopDepthSignal(maxDepth: number): Signal | undefined {
  const extraHops = Math.min(HOP_DEPTH_MAX_CREDITED_EXTRA_HOPS, Math.max(0, maxDepth - HOP_DEPTH_BASELINE));
  if (extraHops <= 0) return undefined;
  return {
    id: "hop-depth",
    reason: `Trace reached ${maxDepth} hops from the subject wallet (${extraHops} beyond the ${HOP_DEPTH_BASELINE}-hop baseline)`,
    fatfCategory: "transaction-patterns",
    weightSource: NETWORK_SOURCE,
    lr: HOP_DEPTH_LR_PER_HOP ** extraHops,
    triggered: true,
  };
}

/* ------------------------------------------------------------------ */
/* Risk                                                                  */
/* ------------------------------------------------------------------ */

/** Neutral placeholder for a category PublicAML's breakdown has no signal
 *  for — never fabricated from this app's own heuristics once PublicAML is
 *  the score of record, per the deliberate architecture split below. */
const PUBLICAML_CATEGORY_UNASSESSED = 0;

function scoreRiskFromPublicAml(p: LiveWalletPayload, cps: Counterparty[]) {
  let score = Math.max(0, Math.min(100, Math.round(p.amlScore ?? 0)));
  const b = p.amlScoreBreakdown;

  const factors: RiskFactor[] = [
    {
      points: score,
      reason: `Live AML score: ${score}/100${p.amlCategoryName ? ` (${p.amlCategoryName})` : ""}`,
      category: "Entity Risk",
      source: weightSourceLabel(PUBLICAML_SOURCE),
      fatfCategory: fatfLabel("source-of-funds"),
    },
  ];

  // Curated-registry sanctioned/mixer hits floor the score, on top of
  // whatever the live AML score said — see hardRegistryHits() doc comment
  // for why this can't be left to PublicAML's own coverage alone. A floor
  // rather than a blended recombination: predictable, and consistent with
  // the CRITICAL severity these same two things already get everywhere
  // else in the app (detectTypologies(), for the chains PublicAML doesn't
  // cover) instead of inventing a new number to defend.
  const { sanctioned, mixer } = hardRegistryHits(cps);
  if (sanctioned.length) {
    factors.push({
      points: SANCTIONED_SCORE_FLOOR,
      reason: `Sanctioned contact: ${sanctioned[0]!.known!.name}`,
      category: "Entity Risk",
      source: weightSourceLabel(SANCTIONED_SOURCE),
      fatfCategory: fatfLabel("source-of-funds"),
    });
    score = Math.max(score, SANCTIONED_SCORE_FLOOR);
  } else if (mixer) {
    factors.push({
      points: MIXER_SCORE_FLOOR,
      reason: `Mixer / anonymising service contact: ${mixer.known?.name}`,
      category: "Laundering Risk",
      source: weightSourceLabel(MIXER_SOURCE),
      fatfCategory: fatfLabel("technological-anonymity"),
    });
    score = Math.max(score, MIXER_SCORE_FLOOR);
  }
  if (b?.directExposure !== undefined) {
    factors.push({
      points: Math.round(b.directExposure),
      reason: `Direct exposure: ${Math.round(b.directExposure)}/100`,
      category: "Entity Risk",
      source: weightSourceLabel(PUBLICAML_SOURCE),
      fatfCategory: fatfLabel("source-of-funds"),
    });
  }
  if (b?.indirectExposure !== undefined) {
    factors.push({
      points: Math.round(b.indirectExposure),
      reason: `Indirect (propagated) exposure: ${Math.round(b.indirectExposure)}/100`,
      category: "Counterparty Risk",
      source: weightSourceLabel(PUBLICAML_SOURCE),
      fatfCategory: fatfLabel("source-of-funds"),
    });
  }
  for (const s of b?.propagatedSources ?? []) {
    if (s.score === undefined) continue;
    const cat = (s.category ?? "").toLowerCase();
    const isCrossChain = cat.includes("bridge") || cat.includes("swap") || cat.includes("cross");
    factors.push({
      points: Math.round(s.score),
      reason: `${s.source ?? "Flagged entity"} (${s.category ?? "uncategorized"})${s.hops !== undefined ? ` — ${s.hops} hop(s)` : ""}`,
      category: isCrossChain ? "Cross-Chain Risk" : "Laundering Risk",
      source: weightSourceLabel(PUBLICAML_SOURCE),
      fatfCategory: fatfLabel(isCrossChain ? "transaction-patterns" : "technological-anonymity"),
    });
  }

  const catScore = (name: string) => {
    const relevant = factors.filter((f) => f.category === name);
    return relevant.length ? Math.max(...relevant.map((f) => f.points)) : PUBLICAML_CATEGORY_UNASSESSED;
  };

  return {
    score,
    band: band(score),
    categories: [
      { name: "Transaction Risk", score: PUBLICAML_CATEGORY_UNASSESSED },
      { name: "Entity Risk", score: catScore("Entity Risk") },
      { name: "Behavioural Risk", score: PUBLICAML_CATEGORY_UNASSESSED },
      { name: "Network Risk", score: PUBLICAML_CATEGORY_UNASSESSED },
      { name: "Counterparty Risk", score: catScore("Counterparty Risk") },
      { name: "Laundering Risk", score: catScore("Laundering Risk") },
      { name: "Cross-Chain Risk", score: catScore("Cross-Chain Risk") },
    ],
    factors: factors.sort((a, b2) => b2.points - a.points),
  };
}

function scoreRisk(
  p: LiveWalletPayload,
  cps: Counterparty[],
  typologies: Typology[],
  localTypologies: Typology[] = typologies,
  maxTraceDepth = 0,
) {
  if (!usesPublicAmlScore(p)) return scoreRiskLocal(p, cps, typologies, maxTraceDepth);
  // PublicAML's score is the score of record, but on its own it leaves
  // transaction/behavioural/network risk unassessed (shown as 0) and ignores
  // patterns this app detects locally (layering, peel chains, rapid
  // movement, structuring…). Blend: overall = the higher of the two, each
  // category = the higher of the two, and every contributing factor listed.
  // `localTypologies` is caller-supplied — the SAME de-duplicated local
  // typology list already shown in the UI — rather than an independent
  // detectTypologies() re-run here, so the score floor below can never
  // disagree with which typology badges are actually on screen.
  // Hop-depth (below) flows into `local` the same way regardless of whether
  // PublicAML or the local pipeline is the score of record for this chain:
  // it's folded into `local.score`, which then competes in the max() blend
  // just like every other local signal already does.
  const aml = scoreRiskFromPublicAml(p, cps);
  const local = scoreRiskLocal(p, cps, localTypologies, maxTraceDepth);
  const score = Math.max(aml.score, local.score);
  const categories = aml.categories.map((c) => ({
    name: c.name,
    score: Math.max(c.score, local.categories.find((l) => l.name === c.name)?.score ?? 0),
  }));
  const seen = new Set(aml.factors.map((f) => f.reason));
  const factors = [
    ...aml.factors,
    ...local.factors.filter((f) => !seen.has(f.reason) && !/no adverse indicators/i.test(f.reason)),
  ].sort((a, b) => b.points - a.points);
  return { score, band: band(score), categories, factors };
}

function scoreRiskLocal(p: LiveWalletPayload, cps: Counterparty[], typologies: Typology[], maxTraceDepth = 0) {

  const signals: Signal[] = [];

  // Continuous hop-depth contribution — see hopDepthSignal()'s doc comment.
  // Pushed first so it sorts with everything else by points below rather
  // than always leading or trailing the factors list.
  const hopDepth = hopDepthSignal(maxTraceDepth);
  if (hopDepth) signals.push(hopDepth);

  // Real sanctions get the OFAC-cited signal; scam/fraud/darknet/ransomware
  // labels get a separate counterparty-risk signal with accurate wording.
  const { sanctioned, illicit } = hardRegistryHits(cps);
  if (sanctioned.length) {
    signals.push(
      newSignal(
        "sanctioned",
        `Sanctioned entity exposure (${sanctioned[0]!.known!.name})`,
        "source-of-funds",
        SANCTIONED_SOURCE,
        true,
      ),
    );
  }
  if (illicit.length) {
    signals.push(
      newSignal(
        "illicit",
        `${illicitLabelText(illicit[0]!)} (${illicit[0]!.known!.name})`,
        "sender-recipient-profile",
        COUNTERPARTY_SOURCE,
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

  // Note: PublicAML's aml_score is not folded in here as a signal — for the
  // chains it covers, scoreRiskFromPublicAml() above returns before this
  // point runs at all, using PublicAML's score directly instead.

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
  // Threshold is user-configurable (Settings) instead of a hard-coded $100k.
  if (largest > getLargeTransferThreshold()) {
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

  // No placeholder "No adverse indicators detected" signal: it was a
  // triggered provisional signal that inflated the score and appeared as a
  // risk factor on clean wallets.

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

  // No adverse signal at all → 0 (the combine() prior alone is not evidence).
  // The old Math.max(6, …) floor is removed for the same reason.
  let score = signals.some((s) => s.triggered) ? Math.min(99, scored.score) : 0;

  // A typology whose own severity is HIGH/CRITICAL floors the overall score
  // (and the categories it maps to) the same way a sanctioned/mixer hit
  // does elsewhere in this file — see HIGH_TYPOLOGY_SCORE_FLOOR's doc
  // comment for why the log-odds math alone can't be left to contradict a
  // severity label this app already showed the investigator.
  let floorCategories: string[] = [];
  let floorReason: string | null = null;
  const floorEligible = typologies.filter((t) => RISK_FLOOR_TYPOLOGY_IDS.has(t.id));
  const criticalHits = floorEligible.filter((t) => t.severity === "CRITICAL");
  const highHits = floorEligible.filter((t) => t.severity === "HIGH");
  if (criticalHits.length) {
    // Unlike the HIGH branch below, CRITICAL hits don't stack further — one
    // is already the most severe label this app issues.
    const floor = CRITICAL_TYPOLOGY_SCORE_FLOOR;
    if (floor > score) {
      score = floor;
      floorCategories = [...new Set(criticalHits.flatMap((t) => typologyFloorCategories(t.id)))];
      floorReason =
        criticalHits.length === 1
          ? `${criticalHits[0]!.name} (CRITICAL severity pattern) — score floored to match`
          : `${criticalHits.length} CRITICAL severity patterns (${criticalHits.map((t) => t.name).join(", ")}) — score floored to match`;
    }
  } else if (highHits.length) {
    const floor = Math.min(
      HIGH_TYPOLOGY_STACK_CAP,
      HIGH_TYPOLOGY_SCORE_FLOOR + (highHits.length - 1) * HIGH_TYPOLOGY_STACK_BONUS,
    );
    if (floor > score) {
      score = floor;
      floorCategories = [...new Set(highHits.flatMap((t) => typologyFloorCategories(t.id)))];
      floorReason =
        highHits.length === 1
          ? `${highHits[0]!.name} (HIGH severity pattern) — score floored to match`
          : `${highHits.length} HIGH severity patterns (${highHits.map((t) => t.name).join(", ")}) — score floored to match`;
    }
  }
  if (floorReason) {
    factors.unshift({
      points: score,
      reason: floorReason,
      category: floorCategories[0] ?? "Behavioural Risk",
      source: "Severity floor (same policy this app applies to sanctioned/mixer hits)",
      fatfCategory: fatfLabel("transaction-patterns"),
    });
  }

  // Category scores use the same log-odds treatment as the overall score: each
  // category is scored from the evidence signals assigned to it, starting from
  // the shared prior. No category carries an unexplained fixed floor, and a
  // counterparty simply being known (e.g. a KYC'd exchange) is not evidence of
  // risk on its own — only its own adverse profile is. The exception is a
  // category a severity floor above just raised the overall score for, which
  // is floored to the same value so the categories panel doesn't contradict it.
  // A category with no mapped signal scores 0, not the combine() prior (15).
  const cat = (name: string) => {
    const mapped = signals.filter((s) => s.triggered && signalCategories(s).includes(name));
    const base = mapped.length ? combine(mapped).score : 0;
    return { name, score: floorCategories.includes(name) ? Math.max(base, score) : base };
  };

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
    case "illicit":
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
    case "hop-depth":
      return ["Network Risk", "Laundering Risk"];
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
  // `localTypologies` is the exact set of locally-detected patterns (rapid,
  // layering, structuring…) that survive de-dup against PublicAML's own
  // typologies and actually appear in `typologies` below — captured here so
  // scoreRisk() can score against THIS list instead of independently
  // re-running detectTypologies() itself. Two separately-computed "local
  // typologies" lists could drift apart if this de-dup filter ever changes
  // (a typology badge shown on screen no longer matching why the score was
  // floored for it) — the exact contradiction shape already fixed once for
  // graph-node identity, so there's only one computation of this list now.
  let localTypologies: Typology[];
  let typologies: Typology[];
  if (usesPublicAmlScore(p)) {
    // PublicAML's exposure typologies plus this app's own behavioural
    // detectors (layering, peel chain, rapid movement…), de-duplicated.
    const aml = publicAmlTypologies(p, cps);
    const names = new Set(aml.map((t) => t.name.toLowerCase()));
    const ids = new Set(aml.map((t) => t.id));
    const local = detectTypologies(p, cps).filter(
      (t) =>
        !names.has(t.name.toLowerCase()) &&
        !ids.has(t.id) &&
        !(t.id === "mixer" && ids.has("curated-mixer")) &&
        // illicit-exposure already covers the non-sanctions threat labels.
        !(ids.has("illicit-exposure") && /^threat-(fraud|darknet|ransomware)$/.test(t.id)),
    );
    localTypologies = local;
    typologies = [...aml, ...local];
  } else {
    localTypologies = detectTypologies(p, cps);
    typologies = localTypologies;
  }
  // Hop-depth is invisible to detectTypologies() (it only ever sees the
  // subject's own direct counterparties), so it's detected here against the
  // full `trace` and appended to both lists the same way everything above
  // already flows into scoreRisk() — appended rather than folded into the
  // branches above so it applies identically whether or not PublicAML is
  // the score of record for this chain.
  const maxTraceDepth = trace.nodes.reduce((m, n) => Math.max(m, n.depth), 0);
  const deepTrace = detectDeepTraceTypology(maxTraceDepth);
  if (deepTrace) {
    typologies = [...typologies, deepTrace];
    localTypologies = [...localTypologies, deepTrace];
  }
  const riskProfile = scoreRisk(p, cps, typologies, localTypologies, maxTraceDepth);

  /* ---- transactions ---- */
  const transactions: Transaction[] = p.transfers.map((t, i) => {
    const outbound = t.from.toLowerCase() === me;
    const other = outbound ? t.to : t.from;
    const known = resolveKnown(other, p);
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
      risk: known?.risk ?? 0, // unattributed = 0, not an arbitrary 52
      entity: known?.name ?? "Unattributed Cluster",
      vasp: isServableEntity(known) ? known!.name : null,
      // Carry the full resolved identity (curated registry, Bitcoin cluster
      // fallback, or PublicAML live tag — whichever resolveKnown() found)
      // so Entity Intelligence can build entity profiles straight from
      // these transactions rather than re-resolving with a narrower lookup.
      entityId: known?.entityId ?? null,
      entityType: known?.type ?? null,
      entityKyc: known?.kyc ?? null,
      entityRole: known?.role ?? null,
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
    address: p.address,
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
      address: c.address,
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
  // Every address already drawn as its own graph node, hop-1 included —
  // declared here (rather than only once deeper trace nodes are processed)
  // so ensureVaspLeafNode below can also dedupe against hop-1 nodes.
  const seenGraph = new Set<string>([me, ...hop1.map((c) => c.address.toLowerCase())]);

  // Gives a VASP/service candidate its own terminal node + edge on the
  // rendered graph, or returns its existing node id if it's already drawn
  // (e.g. it's one of the top-12 hop-1 counterparties). Without this, a
  // candidate discovered only through vaspCandidates (a hop-1 exchange
  // ranked 13th+ by value, or any exchange found as a counterparty of a
  // deeper trace node) could win "Nearest VASP" and drive the whole
  // attribution narrative while never appearing on the Fund Flow graph or
  // the Entities tab — both of which read straight off `nodes` — which
  // looked like the graph had simply missed the investigation's own
  // headline finding. Only SERVICE_ROLES-filtered counterparties ever reach
  // this, so it adds at most a handful of extra leaf nodes per trace, never
  // a full counterparty dump.
  function ensureVaspLeafNode(
    address: string,
    known: KnownAddress,
    hops: number,
    parentNodeId: string | null,
    edge: { amount: number; asset: string; usd: number; txCount: number; lastTs: number },
  ): string {
    const key = address.toLowerCase();
    const existing = nodeForAddr.get(key) ?? idFor.get(key);
    if (existing) return existing;
    seenGraph.add(key);
    const leafId = `n${hops}_${nextNodeId++}`;
    idFor.set(key, leafId);
    nodeForAddr.set(key, leafId);
    const sameDepthLeafCount = nodes.filter((gn) => gn.x === 80 + hops * 320).length;
    nodes.push({
      id: leafId,
      label: known.name.toUpperCase(),
      sub: short(address),
      address,
      kind: kindOf(known),
      chain,
      risk: known.risk,
      x: 80 + hops * 320,
      y: 80 + sameDepthLeafCount * 90,
    });
    if (parentNodeId) {
      edges.push({
        id: `e_${leafId}`,
        from: parentNodeId,
        to: leafId,
        amount: Number(edge.amount.toFixed(4)),
        asset: edge.asset,
        usd: Math.round(edge.usd),
        txCount: edge.txCount,
        timestamp: iso(edge.lastTs),
        risk: known.risk,
      });
    }
    return leafId;
  }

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
  let vaspTxCount = 0;
  // Graph-placement context per candidate address (node id / parent-via /
  // known / usd / direct-deposit flag), recorded as each candidate is
  // discovered. After ranking, the WINNING candidate is picked by the single
  // canonical rule in canonicalNearestVasp (nearest.ts) — the same rule that
  // drives wallet.vaspProximityHops — and this map is what lets the graph
  // path/attribution/verdict be rebuilt from that same winner, instead of a
  // second, separately-tracked "nearest hop, then highest USD" rule that
  // could (and did) pick a different candidate than canonicalNearestVasp.
  const candidateGraphInfo = new Map<
    string,
    {
      nodeId: string | null;
      via: string | null;
      known: KnownAddress;
      usd: number;
      direct: Attribution["directDeposit"];
      // Real transfer count and OUTBOUND USD on the edge into this candidate,
      // so the attribution evidence uses observed figures (previously
      // edgeTxCount defaulted to 1 and share used in+out USD).
      txCount: number;
      outUsd: number;
    }
  >();
  const subjectOutTotal = cps.reduce((s, c) => s + c.outUsd, 0);
  const totalOut = subjectOutTotal || 1;

  function candidateFrom(counterparty: Counterparty, hops: number, via?: string, shareOverride?: number): VaspCandidate {
    const known = counterparty.known!;
    // `totalOut` sums only OUTBOUND value across the subject's counterparties
    // (it's "traced outbound funds" per the field's own doc comment), so the
    // numerator here must be outbound-only too — using the combined
    // in+out `counterparty.usd` let a candidate that also sent money BACK to
    // the subject inflate its "share" past what was actually traced
    // outbound, sometimes past 100% before the clamp.
    const share =
      shareOverride !== undefined
        ? Math.max(0, Math.min(100, Math.round(shareOverride)))
        : subjectOutTotal > 0
          ? Math.min(100, Math.round((counterparty.outUsd / subjectOutTotal) * 100))
          : 0;
    const sourceConfidence = known.confidence === "high" ? 2 : known.confidence === "medium" ? 1 : 0;
    const outbound = counterparty.outUsd > 0;
    const directionBonus = outbound ? 1 : 0;
    const evidenceQuality = sourceConfidence + directionBonus + (counterparty.txCount > 1 ? 1 : 0);
    // Servable only when this is a NAMED custodial exchange — never a
    // contract, bridge, swap protocol or a descriptive pattern label such as
    // "deposit → hub 0x…", none of which can be addressed a lawful request.
    const custodial = isServableEntity(known);
    return {
      entityName: known.name,
      depositAddress: counterparty.address,
      hops,
      share,
      evidenceQuality,
      confidence: 0,
      claim: hops === 1 && known.role === "deposit" && outbound ? "attributed_deposit" : "interacts_with",
      direction: outbound ? "outbound" : "inbound",
      role: known.role,
      servable: outbound && custodial,
      usd: counterparty.usd,
      txCount: counterparty.txCount,
      lastSeenTs: counterparty.lastTs,
      maxHops: hops,
    };
  }

  /**
   * Candidate confidence (0–100). Earlier this combined log-odds signals whose
   * "servable" prior alone pushed every exchange to ~96%, so after the
   * multi-hop cap every case read exactly 75%. It now depends on what actually
   * distinguishes candidates:
   *   - evidence quality: label strength + outbound direction + repeat transfers
   *   - distance: each extra hop lowers confidence (funds could have diverged)
   *   - value share: how much of the traced outflow reached this exchange
   *   - servability: an inbound-only / non-custodial contact is context only
   */
  function candidateConfidence(c: VaspCandidate): number {
    const base = 55 + 8 * Math.max(0, Math.min(4, c.evidenceQuality)); // 55 … 87
    const hopFactor = Math.max(0.6, 1 - 0.08 * Math.max(0, c.hops - 1)); // 1.00, 0.92, 0.84 … 0.60
    const shareFactor = 0.85 + 0.15 * (Math.min(100, Math.max(0, c.share)) / 100); // 0.85 … 1.00
    const servableFactor = c.servable ? 1 : 0.45;
    return Math.max(5, Math.min(97, Math.round(base * hopFactor * shareFactor * servableFactor)));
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
      // `hops` deliberately keeps the SHALLOWEST sighting (nearest VASP wants
      // the earliest reach), but `maxHops` tracks the DEEPEST sighting across
      // every branch that found this same address, for lastExchange() — see
      // the field's doc comment in types.ts for why these must stay distinct.
      existing.maxHops = Math.max(existing.maxHops ?? existing.hops, c.maxHops ?? c.hops);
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


  // Direct VASP contacts from the primary wallet. Searches the FULL
  // counterparty list, not just `hop1` (the top 12 by value used for the
  // rendered graph) — a genuine hop-1 custodial deposit ranked 13th+ by
  // USD is still real attribution evidence. It gets its own graph leaf via
  // ensureVaspLeafNode below even when it falls outside `hop1`, so the
  // fund-flow path and Entities tab always agree with whatever candidate
  // actually wins "Nearest VASP".
  const directVasp = cps
    .filter((c) => c.outUsd > 0 && (c.known?.role === "hot" || c.known?.role === "deposit"))
    .sort((a, b) => {
      const confidence = (x: Counterparty) => (x.known?.confidence === "high" ? 2 : 1);
      return confidence(b) - confidence(a) || b.outUsd - a.outUsd || b.txCount - a.txCount;
    })[0];
  if (directVasp) {
    const leafId = ensureVaspLeafNode(directVasp.address, directVasp.known!, 1, "n0", {
      amount: directVasp.amount,
      asset: directVasp.asset,
      usd: directVasp.usd,
      txCount: directVasp.txCount,
      lastTs: directVasp.lastTs,
    });
    candidateGraphInfo.set(directVasp.address.toLowerCase(), {
      nodeId: leafId,
      via: null,
      known: directVasp.known!,
      usd: directVasp.usd,
      direct: "YES",
      txCount: directVasp.txCount,
      outUsd: directVasp.outUsd,
    });
    vaspCandidates.push(candidateFrom(directVasp, 1));
  }

  // Context-only contacts at hop 1: known services the subject touched that
  // cannot ground a request — inbound-only exchange contacts, bridges, swap
  // routers and OTC desks. Same reasoning as directVasp above: scans the
  // full counterparty list, not just the graph's top-12 `hop1`.
  const already = new Set(vaspCandidates.map((c) => c.depositAddress.toLowerCase()));
  for (const c of cps) {
    if (!c.known || !SERVICE_ROLES.includes(c.known.role)) continue;
    if (already.has(c.address.toLowerCase())) continue;
    already.add(c.address.toLowerCase());
    const leafId = ensureVaspLeafNode(c.address, c.known, 1, "n0", {
      amount: c.amount,
      asset: c.asset,
      usd: c.usd,
      txCount: c.txCount,
      lastTs: c.lastTs,
    });
    candidateGraphInfo.set(c.address.toLowerCase(), {
      nodeId: leafId,
      via: null,
      known: c.known,
      usd: c.usd,
      direct: c.outUsd > 0 ? "POSSIBLE" : "NO",
      txCount: c.txCount,
      outUsd: c.outUsd,
    });
    vaspCandidates.push(candidateFrom(c, 1));
  }

  // Deeper trace nodes: create graph nodes at their real depth, wire edges to
  // parent, and collect VASP candidates. (seenGraph itself is declared
  // earlier, alongside ensureVaspLeafNode.)

  // Share of the SUBJECT's traced outflow that followed each branch. For a
  // candidate found deeper in the trace, its share is the fraction that
  // reached its parent node times the fraction that node forwarded to it —
  // previously the intermediary's own outflow was divided by the subject's
  // total, which produced unrelated shares (and 100% when the subject had no
  // priced outflow).
  const traceByAddr = new Map(trace.nodes.map((tn) => [tn.address.toLowerCase(), tn]));
  const subjectOut = cps.reduce((sum, c) => sum + c.outUsd, 0);
  const outflowUsd = (pl: LiveWalletPayload) => {
    const a = pl.address.toLowerCase();
    return pl.transfers.filter((t) => t.from?.toLowerCase() === a).reduce((sum, t) => sum + usdOf(t, pl), 0);
  };
  const flowUsd = (pl: LiveWalletPayload, to: string) => {
    const a = pl.address.toLowerCase();
    const b = to.toLowerCase();
    return pl.transfers
      .filter((t) => t.from?.toLowerCase() === a && t.to?.toLowerCase() === b)
      .reduce((sum, t) => sum + usdOf(t, pl), 0);
  };
  const branchMemo = new Map<string, number>();
  const branchFraction = (tn: LiveTrace["nodes"][number], guard = 0): number => {
    const key = tn.address.toLowerCase();
    const cached = branchMemo.get(key);
    if (cached !== undefined) return cached;
    let f = 0;
    const parent = tn.parent ? traceByAddr.get(tn.parent.toLowerCase()) : undefined;
    if (!parent || tn.depth <= 1) {
      f = subjectOut > 0 ? flowUsd(p, tn.address) / subjectOut : 0;
    } else if (guard < 25) {
      const po = outflowUsd(parent.payload);
      f = po > 0 ? branchFraction(parent, guard + 1) * (flowUsd(parent.payload, tn.address) / po) : 0;
    }
    f = Math.max(0, Math.min(1, f));
    branchMemo.set(key, f);
    return f;
  };
  for (const n of trace.nodes) {
    const addr = n.address.toLowerCase();
    // A node already drawn at hop 1 (the subject's own counterparties) still
    // has to contribute ITS downstream counterparties as candidates —
    // previously it was skipped outright, so almost every hop-2 exchange was
    // silently dropped. Only the graph node / edge / self-candidate creation
    // is skipped for it.
    const alreadyOnGraph = seenGraph.has(addr);
    seenGraph.add(addr);

    const parentId = n.parent ? nodeForAddr.get(n.parent.toLowerCase()) ?? idFor.get(n.parent.toLowerCase()) : undefined;
    const nodeId = alreadyOnGraph ? (idFor.get(addr) ?? `n${n.depth}_${nextNodeId++}`) : `n${n.depth}_${nextNodeId++}`;
    if (!alreadyOnGraph) {
      idFor.set(addr, nodeId);
      nodeForAddr.set(addr, nodeId);
    }

    // This node's OWN identity — not one of its downstream counterparties'.
    // fetchWallet(n.address) already self-enriched this address via
    // PublicAML (or the curated registry), so n.payload.entityTags carries
    // n's own tag when PublicAML recognizes it directly (e.g. a mixer or
    // exchange contract reached mid-trace, not just the subject's direct
    // counterparties).
    const selfKnown = resolveKnown(n.address, n.payload);
    const payloadCps = aggregate(n.payload);
    // An address can be drawn on the graph BEFORE its own identity is known
    // — e.g. seen first as a plain counterparty of some other node (via
    // `aggregate()`, which only sees entityTags merged in by that point),
    // then reached later in the walk as its own trace node, where
    // `resolveKnown(n.address, n.payload)` above can additionally see this
    // wallet's OWN self-enrichment / the curated registry and successfully
    // resolve it. When that happens the existing graph node is still stuck
    // with its earlier "UNATTRIBUTED"/unknown label — the Fund Flow graph
    // and Entities tab (which reads straight off graph node `kind`) then
    // disagree with "Nearest VASP", which can win off this same address via
    // vaspCandidates below. Upgrade the existing node in place so both
    // agree, rather than only labeling nodes on their first appearance.
    if (alreadyOnGraph && selfKnown) {
      const existingId = nodeForAddr.get(addr) ?? idFor.get(addr);
      const existing = existingId ? nodes.find((gn) => gn.id === existingId) : undefined;
      if (existing && existing.kind === "unknown") {
        existing.label = selfKnown.name.toUpperCase();
        existing.kind = kindOf(selfKnown);
        existing.risk = selfKnown.risk;
        // The edge(s) already drawn into/out of this node captured its risk
        // at creation time (still 0/UNATTRIBUTED then) — without this they'd
        // keep showing a stale risk that visibly disagrees with the node's
        // own just-upgraded value in the Fund Flow graph.
        for (const e of edges) {
          if (e.to === existing.id || e.from === existing.id) e.risk = Math.max(e.risk, selfKnown.risk);
        }
      }
    }
    if (!alreadyOnGraph) {
    const label = selfKnown ? selfKnown.name.toUpperCase() : "UNATTRIBUTED";
    const kind = selfKnown ? kindOf(selfKnown) : "unknown";
    const risk = selfKnown ? selfKnown.risk : 0; // unattributed = 0, not 52

    // Place by discovered depth: x = 80 + depth * 320. y staggers by insertion.
    const sameDepthCount = [...nodes.values()].filter((gn) => gn.x === 80 + n.depth * 320).length;
    nodes.push({
      id: nodeId,
      label,
      sub: short(n.address),
      address: n.address,
      kind,
      chain,
      risk,
      x: 80 + n.depth * 320,
      y: 80 + sameDepthCount * 90,
    });

    if (parentId) {
      // The real transfers parent -> this node, read from this node's own
      // history (every inbound transfer from the parent is in it). Earlier
      // code hard-coded 0 amount / $0 / 0 tx for every edge past hop 1.
      const parentLower = n.parent?.toLowerCase();
      const edgeTx = parentLower
        ? n.payload.transfers.filter(
            (t) => t.from?.toLowerCase() === parentLower && t.to?.toLowerCase() === addr,
          )
        : [];
      // Dominant asset by USD (fall back to count) so the label reads e.g. "12,400 USDT".
      const byAsset = new Map<string, { amount: number; usd: number; n: number }>();
      for (const t of edgeTx) {
        const a = byAsset.get(t.asset) ?? { amount: 0, usd: 0, n: 0 };
        a.amount += t.value;
        a.usd += usdOf(t, n.payload);
        a.n += 1;
        byAsset.set(t.asset, a);
      }
      const main = [...byAsset.entries()].sort((a, b) => b[1].usd - a[1].usd || b[1].n - a[1].n)[0];
      const edgeUsd = edgeTx.reduce((sum, t) => sum + usdOf(t, n.payload), 0);
      const lastTs = edgeTx.reduce((m, t) => Math.max(m, t.ts), 0);
      edges.push({
        id: `e_${nodeId}`,
        from: parentId,
        to: nodeId,
        amount: main ? Math.round(main[1].amount * 1e6) / 1e6 : 0,
        asset: main ? main[0] : n.payload.asset,
        usd: Math.round(edgeUsd),
        txCount: edgeTx.length,
        timestamp: iso(lastTs || n.payload.transfers[0]?.ts || Math.floor(Date.now() / 1000)),
        risk,
      });
    }
    }

    // If this node's OWN identity (selfKnown, above) resolves to a servable
    // VASP contact — not just one of ITS downstream counterparties, handled
    // in the payloadCps loop below — register it as a candidate too.
    // Without this, a node the trace reaches and correctly labels on the
    // graph (e.g. a mixer/exchange contract hit mid-trace via PublicAML
    // self-enrichment) never surfaces as "nearest VASP" anywhere else in the
    // case, which reads as a contradiction between the graph and the rest
    // of the UI. Runs regardless of alreadyOnGraph (the node-creation gate
    // above) — see the "upgrade the existing node in place" comment earlier
    // in this loop iteration: a duplicate registration here for an address
    // already validly discovered elsewhere is harmless, since
    // dedupeCandidates() below merges same-address candidates by keeping
    // the MINIMUM hop count, so this can only add a missing candidate, never
    // regress a better one already found.
    if (selfKnown && SERVICE_ROLES.includes(selfKnown.role)) {
      const candidateNodeId = alreadyOnGraph ? (nodeForAddr.get(addr) ?? idFor.get(addr) ?? nodeId) : nodeId;
      const parentLower = n.parent?.toLowerCase();
      let selfTransfers = parentLower
        ? n.payload.transfers.filter((t) => t.to?.toLowerCase() === addr && t.from?.toLowerCase() === parentLower)
        : [];
      if (selfTransfers.length === 0) {
        selfTransfers = n.payload.transfers.filter((t) => t.to?.toLowerCase() === addr);
      }
      const selfUsd = selfTransfers.reduce((s, t) => s + usdOf(t, n.payload), 0);
      const syntheticCp: Counterparty = {
        address: n.address,
        known: selfKnown,
        label: selfKnown.name,
        inUsd: 0,
        outUsd: selfUsd,
        usd: selfUsd,
        txCount: selfTransfers.length || 1,
        lastTs: selfTransfers[selfTransfers.length - 1]?.ts ?? 0,
        asset: n.payload.asset,
        amount: 0,
        risk: selfKnown.risk,
      };
      const hops = n.depth;
      if (!candidateGraphInfo.has(addr)) {
        candidateGraphInfo.set(addr, {
          nodeId: candidateNodeId,
          via: parentId ?? null,
          known: selfKnown,
          usd: selfUsd,
          direct: n.depth === 1 ? "YES" : "POSSIBLE",
          txCount: selfTransfers.length, // real count, not the synthetic "|| 1"
          outUsd: selfUsd,
        });
      }
      vaspCandidates.push(candidateFrom(syntheticCp, hops, n.parent, branchFraction(n) * 100));
    }

    for (const c of payloadCps) {
      if (!c.known || !SERVICE_ROLES.includes(c.known.role)) continue;
      // `c` is a counterparty OF trace node n, which sits n.depth hops from
      // the subject — so c itself is one hop further out.
      const hops = n.depth + 1;
      const nodeOut = outflowUsd(n.payload);
      const cand = candidateFrom(
        c,
        hops,
        n.parent,
        nodeOut > 0 ? branchFraction(n) * (c.outUsd / nodeOut) * 100 : 0,
      );
      vaspCandidates.push(cand);
      const key = c.address.toLowerCase();
      const leafId = ensureVaspLeafNode(c.address, c.known, hops, nodeId, {
        amount: c.amount,
        asset: c.asset,
        usd: c.usd,
        txCount: c.txCount,
        lastTs: c.lastTs,
      });
      if (!candidateGraphInfo.has(key)) {
        candidateGraphInfo.set(key, {
          // Point at the candidate's own new leaf node (not the node that
          // discovered it) so a winning candidate's graph path/"OPEN ENTITY
          // INTELLIGENCE" link actually lands on the VASP itself.
          nodeId: leafId,
          via: nodeId,
          known: c.known,
          usd: c.usd,
          // Never a direct deposit: at least one intermediary wallet sits
          // between the subject and this counterparty.
          direct: "POSSIBLE",
          txCount: c.txCount,
          outUsd: c.outUsd,
        });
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
  // reads this same definition — the graph path, the attribution narrative,
  // the investigation record and wallet.vaspProximityHops are ALL derived
  // from this single winner below, rather than each tracking its own
  // "nearest" independently (which previously let the graph/attribution path
  // and wallet.vaspProximityHops disagree on which candidate — and therefore
  // which hop count — was actually nearest).
  // Only a servable custodial exchange can be the respondent VASP. A bridge /
  // DEX / inbound-only contact (the fallback winner of canonicalNearestVasp
  // when nothing servable exists) stays in the candidates list as context but
  // no longer becomes "Primary respondent VASP" with status ATTRIBUTED.
  const nearestAny = canonicalNearestVasp(rankedCandidates);
  const nearest = nearestAny?.servable ? nearestAny : null;
  if (nearest) {
    const info = candidateGraphInfo.get(nearest.depositAddress.toLowerCase());
    vaspNodeId = info?.nodeId ?? null;
    vaspVia = info?.via ?? null;
    vaspName = nearest.entityName;
    vaspKnown = info?.known ?? null;
    vaspAddress = nearest.depositAddress;
    vaspHops = nearest.hops;
    vaspDirect = info?.direct ?? "NO";
    // Outbound USD only — `usd` is in+out and inflated the value share.
    vaspUsd = info?.outUsd ?? 0;
    vaspTxCount = info?.txCount ?? 0;
  } else {
    vaspNodeId = null;
    vaspVia = null;
    vaspName = null;
    vaspKnown = null;
    vaspAddress = "";
    vaspHops = 0;
    vaspDirect = "NO";
    vaspUsd = 0;
    vaspTxCount = 0;
  }

  const vaspPath = vaspNodeId ? (vaspVia ? ["n0", vaspVia, vaspNodeId] : ["n0", vaspNodeId]) : ["n0"];

  const graph: CaseGraph = { nodes, edges, vaspPath };

  /* ---- attribution (log-odds, no fixed point weights) ---- */
  const attributions: Attribution[] = [];
  if (vaspName) {
    const share = Math.min(100, Math.round((vaspUsd / totalOut) * 100));
    const sourceConfidence = vaspKnown?.confidence ?? "medium";
    // Real transfer count on the nearest candidate's edge (was a subject-only
    // lookup defaulting to 1 for any multi-hop candidate).
    const edgeTxCount = vaspTxCount;
    // Direction evidence only when value actually flowed TOWARD the service.
    const movesToward = nearest?.direction === "outbound";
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
        movesToward
          ? `Live chain data shows value moving toward the attributed ${vaspKnown?.role === "deposit" ? "deposit wallet" : "service wallet"}.`
          : "Only inbound flow from this service was observed; no value moving toward it.",
        "transaction-patterns",
        { kind: "published-prior", citation: "Direct chain observation", precision: 0.95, recall: 0.95 },
        movesToward, // only triggers for an outbound (toward-the-service) candidate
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
    const provisionalCapped = mainlyProvisional(evidenceSignals)
      ? // Cap just below the configured drafting floor (was a hard-coded 55).
        Math.min(rawConfidence, getDraftingFloor() - 1)
      : rawConfidence;
    // The evidence combine above saturates near 100 for any labelled
    // exchange; bound it by the nearest candidate's own confidence (which
    // reflects hops, value share and evidence quality) so different routes
    // read differently instead of all showing the same capped figure.
    const confidence = nearest ? Math.min(provisionalCapped, nearest.confidence) : provisionalCapped;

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
      // Keep digits so e.g. "Binance 14" and "Binance 8" stay distinct ids.
      entityId: vaspName.toLowerCase().replace(/[^a-z0-9]/g, ""),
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
  // Most-recent-first, then reversed to read chronologically (oldest of the
  // shown window at the top). Providers don't guarantee raw `transfers`
  // order is chronological (firstSeen/lastActive above explicitly re-sort
  // by `ts` for the same reason) — a naive `.slice(0, 10)` on the raw array
  // could show a wallet's oldest activity instead of its most recent.
  const timeline: TimelineEvent[] = [...p.transfers]
    .sort((a, b) => b.ts - a.ts)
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
    totalReceivedUsd: Math.round(cps.reduce((sum, c) => sum + c.inUsd, 0)),
    totalSentUsd: Math.round(cps.reduce((sum, c) => sum + c.outUsd, 0)),
    balance: Number(p.balance.toFixed(6)),
    asset: p.asset,
    txCount: p.transfers.length,
    counterparties: cps.length,
    riskScore: riskProfile.score,
    vaspProximityHops: nearest?.hops ?? null,
    attributionConfidence: attributions[0]?.confidence ?? null,
    entityId: "live",
    dataSource: p.source,
    ...(p.balanceUnavailable ? { balanceUnavailable: true } : {}),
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

  // `verdict.confidenceCap` is the *actionable* confidence — it's what
  // gates whether a SAHYOG request can be drafted (canDraftRequest), and it
  // can be well below the raw log-odds confidence (e.g. capped to 75% for
  // an indirect multi-hop route, or to 0 for a non-custodial endpoint).
  // Every number actually shown to an investigator/prosecutor (the wallet
  // card, the investigation record, and the PDF report's "Confidence"
  // field and executive summary) must reflect that same cap — otherwise a
  // report can state "92% attribution confidence" for a route the system's
  // own verdict logic treats as capped at 75%, which is a real inflated
  // figure in a document meant for legal use.
  if (attributions[0]) {
    attributions[0].confidence = Math.min(attributions[0].confidence, verdict.confidenceCap);
  }
  wallet.attributionConfidence = attributions[0]?.confidence ?? null;

  /* ---- cross-chain hops ---- */
  // Previously always `[]`. Built from OUTBOUND transfers into bridge / swap
  // counterparties of the subject and of every trace node. The destination
  // chain isn't resolved by this build, so `to` says so explicitly.
  const crossChain: CrossChainHop[] = [];
  const seenHop = new Set<string>();
  for (const pl of [p, ...trace.nodes.map((n) => n.payload)]) {
    const self = pl.address.toLowerCase();
    const byBridge = new Map<
      string,
      { known: KnownAddress; address: string; lastTs: number; usd: number; assets: Map<string, { amount: number; usd: number }> }
    >();
    for (const t of pl.transfers) {
      if (t.from?.toLowerCase() !== self || !t.to) continue; // outbound only
      const toAddr = t.to.toLowerCase().startsWith("cluster:") ? t.to.slice(8) : t.to;
      const known = resolveKnown(toAddr, pl);
      if (!known || (known.role !== "bridge" && known.role !== "swap")) continue;
      const key = `${self}|${toAddr.toLowerCase()}`;
      if (seenHop.has(key)) continue;
      const b = byBridge.get(key) ?? { known, address: toAddr, lastTs: 0, usd: 0, assets: new Map() };
      const u = usdOf(t, pl);
      b.usd += u;
      b.lastTs = Math.max(b.lastTs, t.ts);
      const a = b.assets.get(t.asset) ?? { amount: 0, usd: 0 };
      a.amount += t.value;
      a.usd += u;
      b.assets.set(t.asset, a);
      byBridge.set(key, b);
    }
    for (const [key, b] of byBridge) {
      seenHop.add(key);
      const main = [...b.assets.entries()].sort((x, y) => y[1].usd - x[1].usd || y[1].amount - x[1].amount)[0];
      crossChain.push({
        // ISO timestamp: every consumer formats it via utc()/clock().
        time: iso(b.lastTs),
        from: chain,
        // CrossChainHop.to is typed as Chain, but the destination chain is not
        // resolved here; say so rather than inventing a chain name.
        to: `Other chain (via ${b.known.name})` as string as Chain,
        bridge: b.known.name,
        asset: main ? main[0] : pl.asset,
        amount: main ? Math.round(main[1].amount * 1e6) / 1e6 : 0,
        usd: Math.round(b.usd),
        destination: b.address,
        risk: b.known.risk,
      });
    }
  }
  crossChain.sort((a, b) => a.time.localeCompare(b.time));

  const noEndpointReason =
    trace.depthCapped && trace.addressCapped
      ? "Trace stopped at both the configured hop limit and the total-address limit; unexplored branches remain. Raise either limit in Settings to look further."
      : trace.depthCapped
        ? "Trace reached its configured hop limit with unexplored branches remaining. Raise the trace depth in Settings to look further."
        : trace.addressCapped
          ? "Trace reached its configured total-address limit before locating a servable endpoint. Raise the address limit in Settings to look further."
          : "Traced path ends in unattributed wallets or non-custodial services.";

  // Same underlying condition noEndpointReason already explains for the
  // "no VASP found" case, but this applies regardless of verdict type —
  // even a case that DID find a VASP, or that scored LOW risk, may simply
  // not have looked far enough to know whether a riskier contact exists
  // beyond the cutoff. Previously this was silent for any wallet that
  // wasn't NO_SERVABLE_ENDPOINT: a capped trace showing LOW/MEDIUM risk
  // looked identical to a genuinely fully-explored clean wallet.
  const traceIncompleteReason = trace.depthCapped && trace.addressCapped
    ? "Trace stopped at both the configured hop limit and the total-address limit with unexplored branches remaining — this wallet's risk score, typologies and counterparty list reflect only what was actually visited."
    : trace.depthCapped
      ? "Trace reached its configured hop limit with unexplored branches remaining — this wallet's risk score, typologies and counterparty list reflect only what was actually visited within that limit."
      : trace.addressCapped
        ? "Trace reached its configured total-address limit before finishing — this wallet's risk score, typologies and counterparty list reflect only what was actually visited within that limit."
        : undefined;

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
    summary: `Live ${p.chain} lookup of ${p.address}. ${p.transfers.length} transfers retrieved, ${cps.length} counterparties identified${vaspName ? `, nearest exchange ${vaspName} at ${vaspHops} hop(s)` : noVaspClause}. Balances and transfers are real chain data; risk score, typologies and attribution confidence are estimated by Mudra Trace rules. Verdict: ${verdict.label}.`,
    notes: o.note
      ? [{ id: "n1", author: o.investigator, time: p.fetchedAt, body: o.note }]
      : [],
    typologies,
    riskProfile,
    crossChain,
    timeline,
    graph,
    attributions,
    vaspCandidates: rankedCandidates.slice(0, 50),
    verdictType: verdict.type,
    verdictReason: verdict.type === "NO_SERVABLE_ENDPOINT" ? noEndpointReason : verdict.reason,
    dataSource: p.source,
    ...(p.balanceUnavailable ? { balanceUnavailable: true } : {}),
    // Narrow on traceIncompleteReason itself (not the separate traceIncomplete
    // boolean) so TS can see this branch's reason is always a real string —
    // satisfies exactOptionalPropertyTypes without an unsound assertion.
    ...(traceIncompleteReason ? { traceIncomplete: true, traceIncompleteReason } : {}),
  };

  // Surface a transparency warning when non-native, non-stablecoin token
  // transfers exist: usdOf() prices those at $0 (no arbitrary-token price
  // oracle is wired up), so USD totals, the structuring signal and the
  // peel-chain signal all exclude them rather than mis-treat them — but
  // that means reported USD volume can undercount true movement.
  // The provider fell back to a hard-coded native price: say so, since every
  // USD figure for the native asset is approximate.
  if (p.priceIsFallback) {
    trace.warnings.push(`USD values use a fallback price for ${p.asset} (live price unavailable)`);
  }

  const unpricedCount = p.transfers.filter((t) => !hasKnownPrice(t, p) && t.value > 0).length;
  if (unpricedCount > 0) {
    trace.warnings.push(
      `${unpricedCount} transfer${unpricedCount === 1 ? "" : "s"} in a non-native, non-stablecoin token could not be priced in USD and are excluded from USD totals and threshold-based typology checks (structuring, peel-chain).`,
    );
  }

  if (trace.warnings.length) investigation.dataWarnings = [...new Set(trace.warnings)];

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
