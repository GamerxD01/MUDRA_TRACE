import type { Chain } from "../types";

export type LiveChain =
  | "Ethereum"
  | "BNB Chain"
  | "Polygon"
  | "Tron"
  | "Bitcoin"
  | "Solana";

export const LIVE_CHAINS: LiveChain[] = [
  "Ethereum",
  "BNB Chain",
  "Polygon",
  "Tron",
  "Bitcoin",
  "Solana",
];

export function isLiveChain(c: Chain | string): c is LiveChain {
  return (LIVE_CHAINS as string[]).includes(c);
}

const BTC_ADDRESS = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;

export interface LiveTransfer {
  hash: string;
  /** unix seconds */
  ts: number;
  from: string;
  to: string;
  /** decimal amount in `asset` units */
  value: number;
  asset: string;
  block: number;
  kind: "native" | "internal" | "token";
}

export interface LiveWalletPayload {
  address: string;
  chain: LiveChain;
  asset: string;
  /** native balance in decimal units */
  balance: number;
  /** USD price of the native asset at fetch time (best effort) */
  nativePriceUsd: number;
  transfers: LiveTransfer[];
  /** true when the provider capped the returned history */
  truncated: boolean;
  fetchedAt: string;
  explorer: string;
}

/** Primary wallet plus one level of expanded counterparties (hop 2). */
export interface LiveTrace {
  primary: LiveWalletPayload;
  hops: { address: string; payload: LiveWalletPayload }[];
  warnings: string[];
}

export interface LiveLookupError {
  error: string;
}

export type LiveLookupResult = LiveTrace | LiveLookupError;

export function isLookupError(r: LiveLookupResult): r is LiveLookupError {
  return "error" in r;
}

const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function detectChain(address: string): LiveChain | null {
  const a = address.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(a)) return "Ethereum";
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return "Tron";
  if (BTC_ADDRESS.test(a)) return "Bitcoin";
  if (SOL_ADDRESS.test(a)) return "Solana";
  return null;
}

export function isValidAddress(address: string, chain: LiveChain): boolean {
  const a = address.trim();
  if (chain === "Tron") return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
  if (chain === "Bitcoin") return BTC_ADDRESS.test(a);
  if (chain === "Solana") return SOL_ADDRESS.test(a) && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
  return /^0x[a-fA-F0-9]{40}$/.test(a);
}
