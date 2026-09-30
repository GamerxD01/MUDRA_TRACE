import type { RiskBand } from "./types";

// Single source of truth for score -> band thresholds. build.ts's scoring
// pipeline imports THIS function (as `band`) rather than defining its own —
// previously build.ts had an identical-looking but numerically different
// local band() (85/65/40) while every on-screen risk chip/gauge rendered
// through this file's then-90/70/40 thresholds, so the SAME score could
// legitimately show CRITICAL in the PDF report and HIGH on every dashboard
// badge (or HIGH in the report vs MEDIUM on screen, for a 65-69 score).
// Never redefine these thresholds anywhere else — import riskBand() instead.
export function riskBand(score: number): RiskBand {
  if (score >= 85) return "CRITICAL";
  if (score >= 65) return "HIGH";
  if (score >= 40) return "MEDIUM";
  return "LOW";
}

export function riskText(score: number) {
  const b = riskBand(score);
  return b === "CRITICAL"
    ? "text-critical"
    : b === "HIGH"
      ? "text-high"
      : b === "MEDIUM"
        ? "text-medium"
        : "text-low";
}

export function riskBg(score: number) {
  const b = riskBand(score);
  return b === "CRITICAL"
    ? "bg-critical/15 text-critical border-critical/40"
    : b === "HIGH"
      ? "bg-high/15 text-high border-high/40"
      : b === "MEDIUM"
        ? "bg-medium/15 text-medium border-medium/40"
        : "bg-low/15 text-low border-low/40";
}

export function severityBg(sev: string) {
  switch (sev) {
    case "CRITICAL":
      return "bg-critical/15 text-critical border-critical/40";
    case "HIGH":
      return "bg-high/15 text-high border-high/40";
    case "MEDIUM":
      return "bg-medium/15 text-medium border-medium/40";
    default:
      return "bg-low/15 text-low border-low/40";
  }
}

export function usd(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `$${(n / 1000).toFixed(1)}K`;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function amount(n: number, asset: string) {
  const v =
    n >= 1000
      ? n.toLocaleString("en-US", { maximumFractionDigits: 0 })
      : n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return `${v} ${asset}`;
}

export function utc(ts: string) {
  const d = new Date(ts);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)}Z`;
}

export function clock(ts: string) {
  return new Date(ts).toISOString().slice(11, 16);
}

export function dayLabel(ts: string) {
  return new Date(ts)
    .toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    })
    .toUpperCase();
}

export function statusTone(status: string) {
  switch (status) {
    case "FROZEN":
    case "REQUEST SENT":
      return "bg-info/15 text-info border-info/40";
    case "ATTRIBUTED":
      return "bg-low/15 text-low border-low/40";
    case "ANALYZING":
      return "bg-medium/15 text-medium border-medium/40";
    case "UNDER REVIEW":
      return "bg-vasp/15 text-vasp border-vasp/40";
    case "CLOSED":
      return "bg-muted text-muted-foreground border-border";
    default:
      return "bg-primary/15 text-primary border-primary/40";
  }
}

/** Evidence weights are log-odds points, not percentages. */
export function pts(weight: number) {
  const n = Math.round(weight * 10) / 10;
  return `${n >= 0 ? "+" : ""}${n} pts`;
}

/** Single description of every external source a case can draw on — used by
 *  the report's technical appendix and the PDF so the two never drift. */
export const DATA_SOURCES_TEXT =
  "On-chain data: Etherscan V2 multichain API (Ethereum, BNB Chain, Polygon), TronGrid (Tron), " +
  "mempool.space (Bitcoin) and Solana JSON-RPC. USD values use current Coinbase spot prices " +
  "(not the historical price at the time of each transfer); stablecoins are priced at $1 only " +
  "for their canonical issuer contracts. Entity labels and the per-wallet AML score come from " +
  "PublicAML (Bitcoin, Ethereum, BNB Chain, Tron) and the public crypto-wallet-address-labels " +
  "dataset (EVM chains); threat matches use OpenSanctions data — sanctions designations (OFAC SDN, " +
  "Japan MOF, France Trésor), terror-financing seizures (Israel MOD) and ransomware payment " +
  "addresses (Ransomwhere) — alongside a curated registry of exchange, mixer, bridge and " +
  "swap-router addresses. Cases, ledgers, notes and requests are persisted in Supabase storage. " +
  "Attribution confidence, risk scores (PublicAML AML score blended with local detectors), " +
  "typology detections and verdicts are Mudra Trace computations over that data.";
