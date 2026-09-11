import type { Chain } from "./types";

const BASE: Record<Chain, string> = {
  Bitcoin: "https://mempool.space",
  Ethereum: "https://etherscan.io",
  Tron: "https://tronscan.org/#",
  "BNB Chain": "https://bscscan.com",
  Polygon: "https://polygonscan.com",
  Solana: "https://solscan.io",
  Litecoin: "https://litecoinspace.org",
  Avalanche: "https://snowtrace.io",
};


export function txUrl(chain: Chain, hash: string) {
  if (chain === "Bitcoin") return `${BASE.Bitcoin}/tx/${hash}`;
  if (chain === "Solana") return `${BASE.Solana}/tx/${hash}`;
  if (chain === "Tron") return `${BASE.Tron}/transaction/${hash}`;
  return `${BASE[chain]}/tx/${hash}`;
}

export function addressUrl(chain: Chain, address: string) {
  if (chain === "Solana") return `${BASE.Solana}/account/${address}`;
  return `${BASE[chain]}/address/${address}`;
}
