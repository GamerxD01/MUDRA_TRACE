/**
 * Stablecoin pricing by CONTRACT, not by symbol.
 *
 * A token's symbol is self-declared: anyone can deploy a token called "USDT".
 * Address-poisoning and spam campaigns do exactly that, and pricing those at
 * $1 inflated traced value, large-transfer alerts, structuring/peel-chain
 * checks and trace priority. A transfer is priced at face value only when its
 * token contract is the canonical issuer contract for that chain. Transfers
 * with no recorded contract (native-chain records, older saved payloads) fall
 * back to the symbol check so existing cases keep their values.
 */

export const STABLE_SYMBOLS = new Set(["USDT", "USDC", "DAI", "BUSD", "TUSD", "FDUSD", "USDD", "PYUSD"]);

/** Canonical stablecoin contracts (lower-cased for EVM; Tron base58 as-is). */
const CANONICAL: ReadonlySet<string> = new Set([
  // Ethereum
  "0xdac17f958d2ee523a2206206994597c13d831ec7", // USDT
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", // USDC
  "0x6b175474e89094c44da98b954eedeac495271d0f", // DAI
  "0x4fabb145d64652a948d72533023f6e7a623c7c53", // BUSD
  "0x0000000000085d4780b73119b644ae5ecd22b376", // TUSD
  "0xc5f0f7b66764f6ec8c8dff7ba683102295e16409", // FDUSD
  "0x6c3ea9036406852006290770bedfcaba0e23a0e8", // PYUSD
  // BNB Chain
  "0x55d398326f99059ff775485246999027b3197955", // USDT
  "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", // USDC
  "0xe9e7cea3dedca5984780bafc599bd69add087d56", // BUSD
  "0x1af3f329e8be154074d8769d1ffa4ee058b1dbc3", // DAI
  "0x40af3827f39d0eacbf4a168f8d4ee67c121d11c9", // TUSD
  "0xd17479997f34dd9156deef8f95a52d81d265be9c", // USDD
  // Polygon
  "0xc2132d05d31c914a87c6611c10748aeb04b58e8f", // USDT
  "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", // USDC
  "0x2791bca1f2de4661ed88a30c99a7a9449aa84174", // USDC.e
  "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063", // DAI
  // Tron
  "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", // USDT
  "TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8", // USDC
  "TPYmHEhy5n8TCEfYGqW2rPxsghSfzghPDn", // USDD
  "TUpMhErZL2fhh4sVNULAbNKLokS4GjC1F4", // TUSD
  // Solana (mints)
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);

function canonical(contract: string): boolean {
  return CANONICAL.has(contract) || CANONICAL.has(contract.toLowerCase());
}

/** True when this transfer is a genuine stablecoin that can be priced at $1. */
export function isPricedStable(asset: string, contract?: string | null): boolean {
  if (!STABLE_SYMBOLS.has(asset.toUpperCase())) return false;
  if (!contract) return true;
  return canonical(contract);
}

/** Symbol for a canonical Solana stablecoin mint, if any. */
export function solanaStableSymbol(mint: string): string | null {
  if (mint === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v") return "USDC";
  if (mint === "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB") return "USDT";
  return null;
}
