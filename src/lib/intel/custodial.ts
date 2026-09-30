import type { KnownAddress } from "./known-addresses-types";

/**
 * Decides whether an attributed address is a custodial exchange that can
 * actually be served a lawful disclosure / freeze request (it holds KYC for the
 * account that received the funds) — as opposed to a smart contract, proxy,
 * bridge, DEX, cross-chain swap protocol or mixer, none of which has an
 * account holder to identify.
 *
 * Label sources (PublicAML, public label datasets) sometimes return names
 * without a usable category, and earlier code defaulted every unrecognised
 * label to a custodial "hot wallet" — which let contract names such as
 * "ERC1967Proxy" or protocols such as "Mayan Finance" become the "nearest
 * VASP". These helpers make that decision from the name as well.
 */

/** Words that mark a name as non-custodial infrastructure rather than an exchange. */
const NON_CUSTODIAL_NAME =
  /\b(proxy|erc-?1967|eip-?1967|erc-?20|erc-?721|erc-?1155|token|contract|router|multicall|multisig|gnosis|safe proxy|vault|pool|staking|farm|lending|protocol|finance|dao|bridge|portal|wormhole|layerzero|stargate|across|synapse|celer|multichain|hop protocol|orbiter|mayan|allbridge|debridge|relay|swap|dex|aggregator|uniswap|sushi|curve|balancer|pancake|kyber|1inch|paraswap|0x protocol|cow protocol|li\.?fi|socket|bungee|thorchain|rango|squid|mixer|tornado|railgun|wasabi|samourai|coinjoin|null address|burn)\b/i;

/** Known custodial exchanges / VASPs (global + Indian). */
const CUSTODIAL_NAME =
  /\b(binance|coinbase|kraken|okx|okex|huobi|htx|bitfinex|bitstamp|kucoin|gate\.?io|bybit|bitget|mexc|poloniex|hitbtc|bittrex|gemini|crypto\.com|upbit|bithumb|korbit|coinone|bitflyer|coincheck|bitbank|luno|bitso|bitpanda|bitvavo|lbank|bitmart|whitebit|probit|coinex|ascendex|bingx|phemex|deribit|bitmex|paxful|localbitcoins|wazirx|coindcx|zebpay|coinswitch|bitbns|mudrex|giottus|unocoin|buyucoin|exchange|cex)\b/i;

/** Categories that positively say "custodial exchange". */
const CUSTODIAL_CATEGORY = /\b(cex|centrali[sz]ed exchange|custod|vasp|exchange)\b/i;

/** Contract-style fragments that appear glued into names ("ERC1967Proxy",
 *  "UniswapV3Router", "GnosisSafeProxy"), where word boundaries don't apply. */
const CONTRACT_FRAGMENT = /proxy|erc-?\d{2,4}|eip-?\d{3,4}|router|multisig|multicall/i;

export function isNonCustodialName(name: string | null | undefined): boolean {
  const n = name ?? "";
  return NON_CUSTODIAL_NAME.test(n) || CONTRACT_FRAGMENT.test(n);
}

export function isCustodialName(name: string | null | undefined): boolean {
  return CUSTODIAL_NAME.test(name ?? "") && !isNonCustodialName(name);
}

export function isCustodialCategory(category: string | null | undefined): boolean {
  const c = category ?? "";
  return CUSTODIAL_CATEGORY.test(c) && !/decentrali[sz]ed|\bdex\b/i.test(c);
}

/**
 * A label that describes a behaviour pattern rather than naming an entity —
 * e.g. "deposit → hub 0x9222a187…" or "Unattributed 0x8d60…". Such a label
 * cannot be the addressee of a lawful request.
 */
export function isDescriptiveLabel(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  if (!n) return true;
  return (
    /0x[0-9a-f]{6,}/i.test(n) ||
    /[→>]/.test(n) ||
    /^(unattributed|unknown|deposit|hub|cluster)\b/i.test(n)
  );
}

/** True only for a named, custodial exchange that can answer a request. */
export function isServableEntity(known: KnownAddress | null | undefined): boolean {
  if (!known) return false;
  if (known.role !== "hot" && known.role !== "deposit") return false;
  if (known.type !== "VASP" && known.type !== "Exchange" && known.type !== "Custodial Wallet") return false;
  if (isDescriptiveLabel(known.name)) return false;
  if (isNonCustodialName(known.name)) return false;
  return true;
}

/**
 * Category baseline risk for a label that carries no measured risk score of
 * its own. This is a per-category BASELINE, not a measurement of this
 * address — previously every unscored label got a flat 55 regardless of
 * whether it was an exchange or a mixer.
 */
export function categoryBaselineRisk(type: KnownAddress["type"]): number {
  switch (type) {
    case "Sanctioned":
      return 95;
    case "Mixer":
      return 80;
    case "Scam":
    case "Ransomware":
    case "Darknet":
      return 85;
    case "Exchange":
    case "VASP":
    case "Custodial Wallet":
      return 20;
    case "DeFi":
    case "Bridge":
      return 35;
    default:
      return 40;
  }
}

/** Only an exchange / VASP plausibly holds (partial) KYC for an account;
 *  contracts, mixers, threat actors and unknown labels hold none. */
export function kycForType(type: KnownAddress["type"]): KnownAddress["kyc"] {
  return type === "Exchange" || type === "VASP" ? "PARTIAL" : "NONE";
}

const MIXER_NAME =/\b(mixer|tornado|railgun|wasabi|samourai|coinjoin|tumbler)\b/i;
const BRIDGE_NAME =
  /\b(bridge|portal|wormhole|layerzero|stargate|across|synapse|celer|multichain|hop protocol|orbiter|mayan|allbridge|debridge|relay|thorchain|rango|squid|li\.?fi|socket|bungee)\b/i;

/**
 * Corrects a role/type pair that a label source defaulted to "custodial hot
 * wallet / VASP" when the name itself shows the address is a contract, bridge,
 * swap protocol or mixer. Threat classifications (scam, ransomware, darknet,
 * sanctioned) are left untouched.
 */
export function correctRoleByName<T extends Pick<KnownAddress, "name" | "role" | "type">>(k: T): T {
  if (k.role !== "hot" && k.role !== "deposit") return k;
  if (k.type === "Scam" || k.type === "Ransomware" || k.type === "Darknet" || k.type === "Sanctioned") return k;
  if (!isNonCustodialName(k.name)) return k;
  if (MIXER_NAME.test(k.name)) return { ...k, role: "mixer", type: "Mixer" };
  if (BRIDGE_NAME.test(k.name)) return { ...k, role: "bridge", type: "Bridge" };
  return { ...k, role: "defi", type: "DeFi" };
}
