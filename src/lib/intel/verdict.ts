import type { AddressRole } from "./known-addresses";
// Single source of truth for the drafting floor (was duplicated below).
import { getDraftingFloor } from "./drafting-floor";

export type VerdictType =
  | "VASP_DEPOSIT"
  | "ISSUER_REACHABLE"
  | "OFF_CHAIN_INTERNAL_TRANSFER"
  | "NO_SERVABLE_ENDPOINT"
  | "INSUFFICIENT_EVIDENCE";

export interface Verdict {
  type: VerdictType;
  confidenceCap: number;
  gate: string | null;
  reason: string;
  label: string;
}

const DRAFT_FLOOR = 60;

// Threat-labelled addresses are never a custodial VASP, even if a label
// source gave them an exchange-like role or type.
const THREAT_TYPES = new Set(["Scam", "Ransomware", "Darknet", "Sanctioned"]);
function isCustodialVasp(role?: AddressRole, type?: string): boolean {
  if (type && THREAT_TYPES.has(type)) return false;
  if (role === "illicit" || role === "sanctioned" || role === "unknown") return false;
  return role === "hot" || role === "deposit" || type === "VASP" || type === "Exchange";
}

// Stablecoin issuers (Tether, Circle/USDC, Paxos, etc.) aren't custodial
// VASPs — they don't hold customer deposit accounts to identify — but they
// CAN freeze/blacklist the specific token contract balance at an address
// via their own compliance process (e.g. Tether's blacklist function),
// which is a real, legally actionable route distinct from both a VASP
// disclosure/freeze request and a non-custodial dead end. `ISSUER_REACHABLE`
// was declared in the verdict-type union and had a display label, but no
// branch here ever produced it — any wallet reaching an issuer contract
// (curated with role "defi"/type "Custodial Wallet", the shape used for the
// Tether TRC-20 entry in known-addresses.ts) fell through to
// NO_SERVABLE_ENDPOINT as if it were a dead end.
// Issuer NAMES only. Ticker substrings ("usdt", "usdc", "busd") matched any
// exchange hot wallet labelled e.g. "Binance USDT Hot Wallet" and turned it
// into an issuer route. A hot/deposit (custodial exchange) role is never an
// issuer contract either.
const ISSUER_KEYWORDS = ["tether", "circle", "paxos", "first digital"];
function isIssuer(name: string | null, role?: AddressRole): boolean {
  if (!name) return false;
  if (role === "hot" || role === "deposit") return false;
  const n = name.toLowerCase();
  return ISSUER_KEYWORDS.some((k) => new RegExp(`\\b${k}\\b`).test(n));
}

/** Return the verdict that governs whether a SAHYOG request may be drafted.
 *  This is additive: it does not alter the underlying attribution score, but it
 *  caps the *actionable* confidence when critical evidence is missing or the
 *  responsible endpoint is not a reachable VASP. */
export function computeVerdict({
  primaryChain,
  vaspName,
  vaspAddress,
  vaspConfidence,
  depositClaim,
  directDeposit,
  hops,
  knownRole,
  knownType,
  depthExhausted,
}: {
  primaryChain: string;
  vaspName: string | null;
  vaspAddress: string;
  vaspConfidence: number;
  depositClaim: boolean;
  directDeposit: boolean;
  hops: number;
  knownRole?: AddressRole | undefined;
  knownType?: string | undefined;
  depthExhausted?: boolean;
}): Verdict {

  if (!vaspName) {
    return {
      type: "NO_SERVABLE_ENDPOINT",
      confidenceCap: 0,
      gate: depthExhausted
        ? `The trace reached its configured depth limit without finding a known exchange or serviceable endpoint.`
        : "No known VASP, issuer or serviceable endpoint was reached from the traced wallet.",
      reason: depthExhausted
        ? "All reachable branches within the configured trace depth end in unattributed wallets or non-custodial services."
        : "Traced path ends in unattributed wallets or non-custodial services.",
      label: verdictLabel("NO_SERVABLE_ENDPOINT"),
    };
  }

  // Chain-native assets on unsupported/planned chains cannot yet support a
  // request path through live providers.
  if (["Litecoin", "Avalanche"].includes(primaryChain)) {
    return {
      type: "NO_SERVABLE_ENDPOINT",
      confidenceCap: 0,
      gate: `${primaryChain} is a planned chain and has no live data provider wired yet.`,
      reason: "Live chain lookup must precede any disclosure request; this chain is not yet available.",
      label: verdictLabel("NO_SERVABLE_ENDPOINT"),
    };
  }

  // Non-custodial swap routers, DEX aggregators and DeFi contracts are not
  // reachable VASPs for a SAHYOG request — but a stablecoin issuer contract
  // is a different kind of non-custodial endpoint: no deposit account to
  // subpoena, but a real, narrower freeze route via the issuer's own
  // blacklist/compliance process. Checked before the generic non-custodial
  // rejection so it isn't swallowed by it.
  if (isIssuer(vaspName, knownRole)) {
    return {
      type: "ISSUER_REACHABLE",
      confidenceCap: Math.min(vaspConfidence, 70),
      gate: "No custodial deposit account exists at the issuer; only the token contract's own compliance/blacklist process applies.",
      reason: `The traced path reaches ${vaspName}'s token contract (${vaspAddress.slice(0, 12)}…) within ${hops} hop${hops > 1 ? "s" : ""}. A freeze route exists via the issuer's own blacklist process, separate from a VASP disclosure/freeze request.`,
      label: verdictLabel("ISSUER_REACHABLE"),
    };
  }

  if (!isCustodialVasp(knownRole, knownType)) {
    return {
      type: "NO_SERVABLE_ENDPOINT",
      confidenceCap: 0,
      gate: `${vaspName} is a non-custodial service (role=${knownRole ?? "unknown"}) and is not a servable VASP endpoint.`,
      reason: "Cross-chain swaps, DEX routers and smart contracts have no KYC/freeze counterpart.",
      label: verdictLabel("NO_SERVABLE_ENDPOINT"),
    };
  }

  // A first-hop deposit to a tagged custodial wallet is the strongest ground for
  // a VASP_DEPOSIT verdict. A direct hot-wallet interaction is also serviceable
  // but capped because the address may be a pooled hot wallet rather than a
  // customer deposit address.
  if (hops === 1 && directDeposit) {
    if (depositClaim) {
      return {
        type: "VASP_DEPOSIT",
        confidenceCap: 100,
        gate: null,
        reason: `A direct deposit to ${vaspName} (${vaspAddress.slice(0, 12)}…) was observed on live chain data.`,
        label: verdictLabel("VASP_DEPOSIT"),
      };
    }
    return {
      type: "VASP_DEPOSIT",
      confidenceCap: Math.min(vaspConfidence, 85),
      gate: "Direct interaction with a VASP wallet was observed; a deposit role is not explicitly tagged.",
      reason: `The subject wallet transfers directly to ${vaspName}, but the public tag does not mark the address as a deposit wallet.`,
      label: verdictLabel("VASP_DEPOSIT"),
    };
  }

  // Second-hop or indirect routes: we can identify a reachable VASP but the
  // evidentiary basis is weaker.
  const effectiveFloor = getDraftingFloor(DRAFT_FLOOR);
  if (vaspConfidence < effectiveFloor) {
    return {
      type: "INSUFFICIENT_EVIDENCE",
      confidenceCap: vaspConfidence,
      gate: `Attribution confidence (${vaspConfidence.toFixed(1)}%) is below the drafting floor (${effectiveFloor}%).`,
      reason: "More direct deposits, repeat transfers, or higher-value concentration would raise confidence.",
      label: verdictLabel("INSUFFICIENT_EVIDENCE"),
    };
  }

  return {
    type: "VASP_DEPOSIT",
    confidenceCap: Math.min(vaspConfidence, hops > 1 ? 75 : 95),
    gate: null,
    reason: `Live chain data reaches a reachable VASP (${vaspName}) within ${hops} hop${hops > 1 ? "s" : ""}.`,
    label: verdictLabel("VASP_DEPOSIT"),
  };
}

export function verdictLabel(v: VerdictType | undefined): string {
  switch (v) {
    case undefined:
      return "Not assessed";
    case "VASP_DEPOSIT":
      return "VASP deposit route identified";
    case "ISSUER_REACHABLE":
      return "Token issuer reachable";
    case "OFF_CHAIN_INTERNAL_TRANSFER":
      return "Internal / off-chain transfer";
    case "NO_SERVABLE_ENDPOINT":
      return "No servable endpoint";
    case "INSUFFICIENT_EVIDENCE":
      return "Insufficient evidence";
  }
}

export function canDraftRequest(v: Verdict, floor: number = DRAFT_FLOOR): boolean {
  return v.type === "VASP_DEPOSIT" && v.confidenceCap >= floor;
}
