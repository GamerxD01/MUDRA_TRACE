const FLOOR_KEY = "mudra-attribution-floor";
const HOPS_KEY = "mudra-max-hops";
const ADDRESSES_KEY = "mudra-max-addresses";
const LARGE_TRANSFER_KEY = "mudra-large-transfer";
const ALERT_MIXER_KEY = "mudra-alert-mixer";
const ALERT_CROSS_CHAIN_KEY = "mudra-alert-cross-chain";
const AGENCY_PROFILE_KEY = "mudra-agency-profile";

/** Fired on window after every settings setter so views can re-render/re-derive. */
export const SETTINGS_CHANGED_EVENT = "mudra-settings-changed";

// All storage access is guarded: SSR has no window, and localStorage can
// throw (private mode, blocked site data). Any failure returns the default.
function readKey(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — setting just won't persist */
  }
  try {
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
}

export function getDraftingFloor(defaultValue = 60): number {
  const v = readKey(FLOOR_KEY);
  return v ? Math.min(95, Math.max(30, Number(v) || defaultValue)) : defaultValue;
}

// These were dropped to 4 hops / 15 addresses when every visited address
// still ran its own full PublicAML attribution pipeline (counterparties +
// enrich + cluster-expansion — up to 4 calls each), which could fire ~120
// calls for one trace and reliably exhausted the free tier's per-minute
// quota partway through. Two things changed since: (1) attribution is now
// one batched /v1/enrich pass over every node a trace visits, chunked at
// PublicAML's confirmed 100-address hard cap, so PublicAML load no longer
// scales with node count at all; (2) PublicAML confirmed directly that a
// keyed account handled 100-address batches and 200+ sequential calls with
// zero 429s — the old "free tier is the bottleneck" assumption no longer
// holds. 15 addresses turned out to be a real functional regression, not
// just a slower trace: a wallet with wide fan-out at hop 1 (e.g. 15-20
// direct counterparties, common for a laundering wallet deliberately
// splitting funds) can exhaust the entire address budget one or two hops
// in, before the walk ever reaches the mixer/DEX/CEX hops several levels
// downstream — so those addresses are never visited, never sent to
// PublicAML, and show up as "unattributed" even though PublicAML has a
// label for them, because the trace itself never got there. Restored to
// the pre-regression 6 hops / 30 addresses; still adjustable higher on the
// Settings page per-investigation.
export function getMaxHops(defaultValue = 6): number {
  const v = readKey(HOPS_KEY);
  return v ? Math.min(20, Math.max(2, Number(v) || defaultValue)) : defaultValue;
}

export function getMaxAddresses(defaultValue = 30): number {
  const v = readKey(ADDRESSES_KEY);
  return v ? Math.min(100, Math.max(5, Number(v) || defaultValue)) : defaultValue;
}

export function setDraftingFloor(value: number): void {
  writeKey(FLOOR_KEY, String(Math.min(95, Math.max(30, value))));
}

export function setMaxHops(value: number): void {
  writeKey(HOPS_KEY, String(Math.min(20, Math.max(2, value))));
}

export function setMaxAddresses(value: number): void {
  writeKey(ADDRESSES_KEY, String(Math.min(100, Math.max(5, value))));
}

/* ---- large-transfer alert threshold (USD) ---- */

const clampLarge = (n: number) => Math.min(500_000, Math.max(10_000, n));

export function getLargeTransferThreshold(): number {
  const v = readKey(LARGE_TRANSFER_KEY);
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) ? clampLarge(n) : 100_000;
}

export function setLargeTransferThreshold(n: number): void {
  writeKey(LARGE_TRANSFER_KEY, String(clampLarge(Number(n) || 100_000)));
}

/* ---- alert toggles (default on) ---- */

function readBool(key: string, def: boolean): boolean {
  const v = readKey(key);
  return v === null ? def : v === "true";
}

export function getAlertMixer(): boolean {
  return readBool(ALERT_MIXER_KEY, true);
}

export function setAlertMixer(b: boolean): void {
  writeKey(ALERT_MIXER_KEY, String(!!b));
}

export function getAlertCrossChain(): boolean {
  return readBool(ALERT_CROSS_CHAIN_KEY, true);
}

export function setAlertCrossChain(b: boolean): void {
  writeKey(ALERT_CROSS_CHAIN_KEY, String(!!b));
}

/* ---- agency profile (officer-configured letterhead identity) ---- */

export interface AgencyProfile {
  agency: string;
  jurisdiction: string;
  officer: string;
  rank: string;
}

const EMPTY_PROFILE: AgencyProfile = { agency: "", jurisdiction: "", officer: "", rank: "" };

export function getAgencyProfile(): AgencyProfile {
  const v = readKey(AGENCY_PROFILE_KEY);
  if (!v) return { ...EMPTY_PROFILE };
  try {
    const p = JSON.parse(v) as Partial<AgencyProfile>;
    const s = (x: unknown) => (typeof x === "string" ? x : "");
    return {
      agency: s(p.agency),
      jurisdiction: s(p.jurisdiction),
      officer: s(p.officer),
      rank: s(p.rank),
    };
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function setAgencyProfile(p: AgencyProfile): void {
  writeKey(
    AGENCY_PROFILE_KEY,
    JSON.stringify({
      agency: (p.agency ?? "").trim(),
      jurisdiction: (p.jurisdiction ?? "").trim(),
      officer: (p.officer ?? "").trim(),
      rank: (p.rank ?? "").trim(),
    }),
  );
}
