/**
 * Measurement registry for every heuristic that feeds attribution, risk or
 * typology conclusions. A heuristic is `measured` only once the analyst review
 * queue has produced at least one reviewed row for it; until then it is
 * considered unmeasured and its conclusions are capped below the drafting floor.
 */
import { wilsonPercent } from "./wilson";

export interface Heuristic {
  id: string;
  name: string;
  version: string;
  measured: boolean;
  /** Correct predictions from analyst review. */
  correct: number;
  /** Incorrect predictions from analyst review. */
  incorrect: number;
  /** Total reviewed = correct + incorrect. */
  reviewed: number;
  /** Precision only meaningful when measured === true; otherwise undefined. */
  precision?: number;
  /** 95% Wilson interval for precision. */
  interval?: string;
  /** Which reliability bin this heuristic belongs to. */
  reliabilityBin: "very low" | "low" | "medium" | "high";
  description: string;
}

export const HEURISTICS: Heuristic[] = [
  {
    id: "deposit-sweep",
    name: "Deposit-sweep attribution",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "high",
    description:
      "Attributes a wallet to a VASP when a meaningful share of outbound value reaches a publicly tagged exchange deposit/hot wallet.",
  },
  {
    id: "mixer-interaction",
    name: "Mixer interaction",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "medium",
    description: "Detects value moving to or from a known mixer/tumbler address.",
  },
  {
    id: "bridge-obfuscation",
    name: "Bridge obfuscation",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "medium",
    description: "Detects transfers entering a cross-chain bridge contract.",
  },
  {
    id: "swap-router",
    name: "Cross-chain swap router",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "low",
    description:
      "Detects value passing through non-custodial cross-chain swap routers (THORChain, LI.FI, Socket/Bungee).",
  },
  {
    id: "rapid-movement",
    name: "Rapid movement",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "low",
    description: "Inflow followed by outflow within 15 minutes.",
  },
  {
    id: "layering",
    name: "Layering",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "low",
    description: "Outbound value fragmented across many distinct counterparties.",
  },
  {
    id: "structuring",
    name: "Structuring",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "low",
    description: "Repeated similar-sized transfers below a threshold.",
  },
  {
    id: "high-velocity",
    name: "High velocity",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "low",
    description: "Burst activity concentrated in a single day.",
  },
  {
    id: "peel-chain",
    name: "Peel chain",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "low",
    description: "Repeated small payouts paired with a large remainder to a fresh wallet.",
  },
  {
    id: "threat-ecosystem",
    name: "Threat ecosystem exposure",
    version: "1.0",
    measured: false,
    correct: 0,
    incorrect: 0,
    reviewed: 0,
    reliabilityBin: "medium",
    description: "Direct transaction with an OFAC-sanctioned or threat-listed address.",
  },
];

function recompute(h: Heuristic): Heuristic {
  const reviewed = h.correct + h.incorrect;
  const measured = reviewed > 0;
  const precision = measured ? h.correct / reviewed : 0;
  const base = {
    ...h,
    reviewed,
    measured,
    precision,
  };
  if (!measured) return base;
  return {
    ...base,
    interval: wilsonPercent(h.correct, reviewed).formatted,
  };
}


/** Record one or more analyst reviews for a heuristic. */
export function updateHeuristicMeasurements(
  heuristics: Heuristic[],
  id: string,
  correct: boolean,
  count = 1,
): Heuristic[] {
  return heuristics.map((h) =>
    h.id === id
      ? recompute({
          ...h,
          correct: h.correct + (correct ? count : 0),
          incorrect: h.incorrect + (correct ? 0 : count),
        })
      : h,
  );
}

export function measuredCount(heuristics: Heuristic[]): number {
  return heuristics.filter((h) => h.measured).length;
}
