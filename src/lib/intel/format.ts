import type { RiskBand } from "./types";

export function riskBand(score: number): RiskBand {
  if (score >= 90) return "CRITICAL";
  if (score >= 70) return "HIGH";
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
