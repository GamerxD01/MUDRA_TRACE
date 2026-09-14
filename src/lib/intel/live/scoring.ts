/**
 * Defensible scoring: log-odds combination with cited weight sources.
 *
 * All signals map to a FATF (2020) red-flag category and declare whether their
 * likelihood ratio is measured, a published prior, or provisional. The combined
 * probability is obtained by summing log-likelihood ratios and applying the
 * logistic transform. Scores are exposed as integers 0–100 at the boundary only.
 */

export type WeightSource =
  | { kind: "measured"; n: number; precision: number; recall: number }
  | { kind: "published-prior"; citation: string; precision: number; recall: number }
  | { kind: "capped-placeholder"; note: string };

export type FatfCategory =
  | "technological-anonymity"
  | "transaction-patterns"
  | "transaction-size"
  | "sender-recipient-profile"
  | "source-of-funds"
  | "geographical-risk";

export interface Signal {
  id: string;
  reason: string;
  fatfCategory: FatfCategory;
  weightSource: WeightSource;
  /** Likelihood ratio computed from the weight source (higher = more indicative). */
  lr: number;
  triggered: boolean;
}

const BASE_ODDS = 0.15; // Prior odds that an arbitrary wallet under investigation is high-risk.

function laplace(p: number, n: number): number {
  // Smooth 0/1 rates so they never yield infinite LRs.
  const smoothed = (p * n + 1) / (n + 2);
  return Math.max(0.001, Math.min(0.999, smoothed));
}

function lrFromSource(w: WeightSource): number {
  if (w.kind === "capped-placeholder") {
    // Provisional signal: deliberately weak, clearly labelled.
    return 1.2;
  }
  const n = w.kind === "measured" ? w.n : 1000;
  const p = laplace(w.precision, n);
  const r = laplace(w.recall, n);
  // LR = sensitivity / (1 - specificity), approximated here by p / (1 - p)
  // because published papers report precision. Recall is recorded for calibration
  // and shown in the evidence panel.
  void r;
  return p / (1 - p);
}

export function weightSourceLabel(w: WeightSource): string {
  if (w.kind === "capped-placeholder") return "Provisional";
  if (w.kind === "measured") {
    const n = w.n;
    const p = (w.precision * 100).toFixed(1);
    const r = (w.recall * 100).toFixed(1);
    return `Measured (n=${n}, P=${p}%, R=${r}%)`;
  }
  const p = (w.precision * 100).toFixed(1);
  const r = (w.recall * 100).toFixed(1);
  return `Published prior (${w.citation}; P=${p}%, R=${r}%)`;
}

export function newSignal(
  id: string,
  reason: string,
  fatfCategory: FatfCategory,
  weightSource: WeightSource,
  triggered: boolean,
): Signal {
  return {
    id,
    reason,
    fatfCategory,
    weightSource,
    lr: lrFromSource(weightSource),
    triggered,
  };
}

export interface Scored {
  /** 0–100 */
  score: number;
  /** Log-odds before the logistic transform. */
  logOdds: number;
  /** Per-signal contribution to the log-odds sum. */
  contributions: { signal: Signal; logLr: number; points: number }[];
}

export function combine(signals: Signal[]): Scored {
  const logPrior = Math.log(BASE_ODDS / (1 - BASE_ODDS));
  let logOdds = logPrior;
  const contributions = [];
  for (const s of signals) {
    if (!s.triggered) continue;
    const logLr = Math.log(s.lr);
    logOdds += logLr;
    contributions.push({ signal: s, logLr, points: Math.round(logLr * 10) });
  }
  const probability = 1 / (1 + Math.exp(-logOdds));
  return {
    score: Math.max(0, Math.min(100, Math.round(probability * 100))),
    logOdds,
    contributions,
  };
}

/** True when most of the triggered evidence is provisional, not measured/published. */
export function mainlyProvisional(signals: Signal[]): boolean {
  const triggered = signals.filter((s) => s.triggered);
  if (!triggered.length) return true;
  const prov = triggered.filter((s) => s.weightSource.kind === "capped-placeholder").length;
  return prov / triggered.length > 0.5;
}

export function toIntegerProbability(p: number): number {
  return Math.max(0, Math.min(100, Math.round(p * 100)));
}

/** Map a FATF category to a short display label used in evidence disclosures. */
export function fatfLabel(c: FatfCategory): string {
  switch (c) {
    case "technological-anonymity":
      return "Technological / anonymity";
    case "transaction-patterns":
      return "Transaction patterns";
    case "transaction-size":
      return "Transaction size";
    case "sender-recipient-profile":
      return "Sender / recipient profile";
    case "source-of-funds":
      return "Source of funds";
    case "geographical-risk":
      return "Geographical risk";
  }
}
