/**
 * 95% Wilson score interval for a binomial proportion.
 * Implemented directly; the normal approximation is wrong at small n.
 */
export interface WilsonInterval {
  p: number;
  lower: number;
  upper: number;
  n: number;
  formatted: string;
}


export function wilsonInterval(k: number, n: number, z = 1.96): WilsonInterval {
  if (n === 0) {
    return { p: 0, lower: 0, upper: 0, n: 0, formatted: "NOT MEASURED" };
  }
  if (k > n) {
    throw new Error("Success count cannot exceed sample size");
  }
  const p = k / n;
  const zz = z * z;
  const denom = 1 + zz / n;
  const centre = (p + zz / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + zz / (4 * n * n))) / denom;
  const lower = Math.max(0, centre - half);
  const upper = Math.min(1, centre + half);
  return {
    p: Math.round(p * 1000) / 1000,
    lower: Math.round(lower * 1000) / 1000,
    upper: Math.round(upper * 1000) / 1000,
    n,
    formatted: `${(p * 100).toFixed(1)}% (${(lower * 100).toFixed(1)}–${(upper * 100).toFixed(1)}%)`,
  };
}


export function wilsonPercent(k: number, n: number, digits = 1): WilsonInterval {
  const w = wilsonInterval(k, n);
  const fmt = (v: number) =>
    `${(Math.round(v * 100 * 10 ** digits) / 10 ** digits).toFixed(digits)}%`;
  return {
    p: Math.round(w.p * 100 * 10 ** digits) / 10 ** digits,
    lower: Math.round(w.lower * 100 * 10 ** digits) / 10 ** digits,
    upper: Math.round(w.upper * 100 * 10 ** digits) / 10 ** digits,
    n: w.n,
    formatted: `${fmt(w.p)} (${fmt(w.lower)}–${fmt(w.upper)})`,
  };
}

