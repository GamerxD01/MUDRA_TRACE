import type { Chain } from "../types";

export type LiveChain =
  | "Ethereum"
  | "BNB Chain"
  | "Polygon"
  | "Tron"
  | "Bitcoin"
  | "Solana";

export interface ChainRegistryEntry {
  id: LiveChain | string;
  displayName: string;
  addressValidator: (address: string) => boolean;
  providerFn: () => Promise<unknown>;
  status: "live" | "planned";
}

const BTC_ADDRESS = /^(bc1[a-zA-HJ-NP-Z0-9]{25,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TRON_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;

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

/** Stable registry used by dropdowns and the health panel. Existing chains are live;
 *  planned entries are shown as not yet wired. */
export const CHAIN_REGISTRY: ChainRegistryEntry[] = [
  {
    id: "Ethereum",
    displayName: "Ethereum",
    addressValidator: (a) => EVM_ADDRESS.test(a.trim()),
    providerFn: async () => {
      const { fetchWallet } = await import("./provider.server");
      return fetchWallet("Ethereum", "0x0000000000000000000000000000000000000000");
    },
    status: "live",
  },
  {
    id: "BNB Chain",
    displayName: "BNB Chain",
    addressValidator: (a) => EVM_ADDRESS.test(a.trim()),
    providerFn: async () => {
      const { fetchWallet } = await import("./provider.server");
      return fetchWallet("BNB Chain", "0x0000000000000000000000000000000000000000");
    },
    status: "live",
  },
  {
    id: "Polygon",
    displayName: "Polygon",
    addressValidator: (a) => EVM_ADDRESS.test(a.trim()),
    providerFn: async () => {
      const { fetchWallet } = await import("./provider.server");
      return fetchWallet("Polygon", "0x0000000000000000000000000000000000000000");
    },
    status: "live",
  },
  {
    id: "Tron",
    displayName: "Tron",
    addressValidator: (a) => TRON_ADDRESS.test(a.trim()),
    providerFn: async () => {
      const { fetchWallet } = await import("./provider.server");
      return fetchWallet("Tron", "TNTD2P8H5KPMxVLY4q6MxTHa46pWAHSTJP");
    },
    status: "live",
  },
  {
    id: "Bitcoin",
    displayName: "Bitcoin",
    addressValidator: (a) => BTC_ADDRESS.test(a.trim()),
    providerFn: async () => {
      const { fetchWallet } = await import("./provider.server");
      return fetchWallet("Bitcoin", "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh");
    },
    status: "live",
  },
  {
    id: "Solana",
    displayName: "Solana",
    addressValidator: (a) => SOL_ADDRESS.test(a.trim()) && !TRON_ADDRESS.test(a.trim()),
    providerFn: async () => {
      const { fetchWallet } = await import("./provider.server");
      return fetchWallet("Solana", "11111111111111111111111111111111");
    },
    status: "live",
  },
  {
    id: "Litecoin",
    displayName: "Litecoin",
    addressValidator: () => false,
    providerFn: async () => undefined,
    status: "planned",
  },
  {
    id: "Avalanche",
    displayName: "Avalanche C-Chain",
    addressValidator: () => false,
    providerFn: async () => undefined,
    status: "planned",
  },
];

export function chainDisplayName(id: string) {
  return CHAIN_REGISTRY.find((c) => c.id === id)?.displayName ?? id;
}

export function isChainLive(id: string) {
  return CHAIN_REGISTRY.find((c) => c.id === id)?.status === "live";
}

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
  /** Bitcoin-only: address -> cluster id from common-input-ownership grouping. */
  clusters?: Record<string, string>;
}

/** Iterative bounded trace result. The primary wallet is at depth 0; every
 *  discovered counterparty carries its actual hop distance from the subject. */
export interface LiveTraceNode {
  address: string;
  payload: LiveWalletPayload;
  depth: number;
  parent?: string;
}

export interface LiveTrace {
  primary: LiveWalletPayload;
  nodes: LiveTraceNode[];
  warnings: string[];
  /** True when the trace stopped because it hit the configured hop or address cap. */
  capped: boolean;
  /** True when at least one branch was dropped at the configured hop limit while
   *  it still had unexplored onward transfers. */
  depthCapped: boolean;
  /** True when the trace stopped because the total-address cap was reached. */
  addressCapped: boolean;
}

export interface LiveLookupError {
  error: string;
}

export type LiveLookupResult = LiveTrace | LiveLookupError;

export function isLookupError(r: LiveLookupResult): r is LiveLookupError {
  return "error" in r;
}

export function detectChain(address: string): LiveChain | null {
  const a = address.trim();
  if (EVM_ADDRESS.test(a)) return "Ethereum";
  if (TRON_ADDRESS.test(a)) return "Tron";
  if (BTC_ADDRESS.test(a)) return "Bitcoin";
  if (SOL_ADDRESS.test(a) && !TRON_ADDRESS.test(a)) return "Solana";
  return null;
}

export function isValidAddress(address: string, chain: LiveChain): boolean {
  const a = address.trim();
  if (chain === "Tron") return TRON_ADDRESS.test(a);
  if (chain === "Bitcoin") return BTC_ADDRESS.test(a);
  if (chain === "Solana") return SOL_ADDRESS.test(a) && !TRON_ADDRESS.test(a);
  return EVM_ADDRESS.test(a);
}
