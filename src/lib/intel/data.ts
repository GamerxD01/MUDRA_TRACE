import type { Chain } from "./types";

/**
 * Shared chain constants and formatting helpers.
 *
 * Mudra Trace holds no seeded case, wallet, transaction or entity data: every
 * record in the product is retrieved live from a public chain API when an
 * officer runs a trace.
 */

export const CHAINS: Chain[] = [
  "Bitcoin",
  "Ethereum",
  "Tron",
  "BNB Chain",
  "Solana",
  "Polygon",
  "Litecoin",
  "Avalanche",
];

export const CHAIN_ASSET: Record<Chain, string> = {
  Bitcoin: "BTC",
  Ethereum: "ETH",
  Tron: "TRX",
  "BNB Chain": "BNB",
  Solana: "SOL",
  Polygon: "POL",
  Litecoin: "LTC",
  Avalanche: "AVAX",
};


export function shortAddr(a: string, head = 6, tail = 4) {
  if (!a) return "—";
  if (a.length <= head + tail + 1) return a;
  return `${a.slice(0, head)}…${a.slice(-tail)}`;
}
