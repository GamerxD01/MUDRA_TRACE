import { createHash } from "node:crypto";
import { solanaStableSymbol } from "../stablecoins";
import type { LiveChain, LiveTransfer, LiveWalletPayload } from "./types";
import { lookupKnown } from "../known-addresses";
import type { KnownAddress } from "../known-addresses-types";
import {
  fetchCounterparties,
  fetchEnrich,
  fetchRiskLabels,
  isNonEntityCategory,
  isSpamOrPoisoningLabel,
  toKnownAddress,
  toPublicAmlChain,
  PUBLICAML_ENRICH_MAX_BATCH,
  type PublicAmlChain,
  type PublicAmlCounterparty,
  type PublicAmlEnrichEntity,
} from "./publicaml.server";

type PublicAmlScoreBreakdown = PublicAmlEnrichEntity["aml_score_breakdown"];
import { ensurePublicLabelsReady, lookupPublicLabels, toKnownAddressFromPublicLabel } from "./public-labels.server";

type EvmChain = Exclude<LiveChain, "Tron" | "Bitcoin" | "Solana">;

const EVM_CHAIN_ID: Record<EvmChain, number> = {
  Ethereum: 1,
  "BNB Chain": 56,
  Polygon: 137,
};

const NATIVE_ASSET: Record<LiveChain, string> = {
  Ethereum: "ETH",
  "BNB Chain": "BNB",
  Polygon: "POL",
  Tron: "TRX",
  Bitcoin: "BTC",
  Solana: "SOL",
};

const EXPLORER: Record<LiveChain, string> = {
  Ethereum: "https://etherscan.io",
  "BNB Chain": "https://bscscan.com",
  Polygon: "https://polygonscan.com",
  Tron: "https://tronscan.org/#",
  Bitcoin: "https://mempool.space",
  Solana: "https://solscan.io",
};

const FALLBACK_PRICE: Record<string, number> = {
  ETH: 3200,
  BNB: 600,
  POL: 0.4,
  TRX: 0.24,
  BTC: 65000,
  SOL: 150,
};

const COINBASE_PAIR: Record<string, string> = {
  ETH: "ETH-USD",
  BNB: "BNB-USD",
  POL: "POL-USD",
  TRX: "TRX-USD",
  BTC: "BTC-USD",
  SOL: "SOL-USD",
};


/**
 * Deep-fetch ceilings for a primary wallet. High-volume exchange/mixer wallets
 * routinely hold tens of thousands of transfers; we page the providers up to
 * these limits and flag the result as truncated beyond them.
 */
const EVM_PAGE = 1000;
const EVM_MAX = 5000;
const TRON_PAGE = 200;
const TRON_MAX = 1000;
const BTC_PAGE = 25; // mempool.space returns 25 per page
const BTC_MAX = 250;
const SOL_MAX = 200;

export class ProviderError extends Error {}

/** Turns provider plan/rate messages into something an investigator can act on. */
function friendly(detail?: string): string {
  if (!detail) return "";
  if (detail.includes("Free API access")) {
    return "This chain is not included in the configured Etherscan API plan. Upgrade the key or trace this address on a supported network.";
  }
  if (detail.toLowerCase().includes("rate limit")) {
    return "The chain data provider is rate limiting requests. Wait a few seconds and retry.";
  }
  if (detail.toLowerCase().includes("invalid api key")) {
    return "The configured chain API key was rejected by the provider.";
  }
  return detail;
}

// Returns whether the price is the hard-coded fallback so the payload can be
// marked (priceIsFallback) and the case builder can warn that USD values are
// approximate — previously a stale fallback was silently used as if live.
async function spotPrice(asset: string): Promise<{ price: number; isFallback: boolean }> {
  const pair = COINBASE_PAIR[asset];
  const fallback = { price: FALLBACK_PRICE[asset] ?? 0, isFallback: true };
  if (!pair) return fallback;
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as { data?: { amount?: string } };
    const amount = Number(json.data?.amount);
    return Number.isFinite(amount) && amount > 0 ? { price: amount, isFallback: false } : fallback;
  } catch {
    return fallback;
  }
}

function decimal(raw: string, decimals: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return n / 10 ** decimals;
}

/* ------------------------------------------------------------------ */
/* Etherscan V2 (Ethereum / BNB Chain / Polygon on one key)            */
/* ------------------------------------------------------------------ */

interface EtherscanEnvelope {
  status?: string;
  message?: string;
  result?: unknown;
}

async function etherscan(
  chainId: number,
  apiKey: string,
  params: Record<string, string>,
): Promise<unknown[]> {
  const qs = new URLSearchParams({
    chainid: String(chainId),
    apikey: apiKey,
    ...params,
  });
  const json = await esRequest(qs);
  const msg = (json.message ?? "").toLowerCase();
  if (json.status === "0") {
    // "No transactions found" is a valid empty result, not a failure.
    if (msg.includes("no transactions") || msg.includes("no records")) return [];
    const detail = typeof json.result === "string" ? json.result : json.message;
    throw new ProviderError(friendly(detail) || "Etherscan request rejected");
  }
  return Array.isArray(json.result) ? json.result : [];
}

/** Free Etherscan keys allow ~5 calls/sec; serialise with a small gap and retry once. */
let queue: Promise<unknown> = Promise.resolve();
function throttle<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const out = await fn();
    await new Promise((r) => setTimeout(r, 230));
    return out;
  });
  queue = run.catch(() => undefined);
  return run;
}

async function esRequest(qs: URLSearchParams): Promise<EtherscanEnvelope> {
  const call = async () => {
    const res = await fetch(`https://api.etherscan.io/v2/api?${qs.toString()}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new ProviderError(`Etherscan responded ${res.status}`);
    return (await res.json()) as EtherscanEnvelope;
  };
  let json = await throttle(call);
  const rate = (v: EtherscanEnvelope) =>
    typeof v.result === "string" && v.result.toLowerCase().includes("rate limit");
  if (rate(json)) {
    await new Promise((r) => setTimeout(r, 1200));
    json = await throttle(call);
  }
  return json;
}

async function etherscanBalance(chainId: number, apiKey: string, address: string): Promise<number> {
  const qs = new URLSearchParams({
    chainid: String(chainId),
    apikey: apiKey,
    module: "account",
    action: "balance",
    address,
    tag: "latest",
  });
  const json = await esRequest(qs);
  if (json.status !== "1") {
    const detail = typeof json.result === "string" ? json.result : json.message;
    throw new ProviderError(friendly(detail) || "Balance lookup failed");
  }
  return decimal(String(json.result ?? "0"), 18);
}

interface EvmTx {
  hash?: string;
  timeStamp?: string;
  from?: string;
  to?: string;
  value?: string;
  blockNumber?: string;
  tokenSymbol?: string;
  tokenDecimal?: string;
  isError?: string;
  contractAddress?: string;
}

function mapEvm(rows: unknown[], kind: LiveTransfer["kind"], nativeAsset: string): LiveTransfer[] {
  return (rows as EvmTx[])
    .filter((r) => r.isError !== "1")
    .map((r) => {
      const decimals = kind === "token" ? Number(r.tokenDecimal ?? 18) : 18;
      return {
        hash: r.hash ?? "",
        ts: Number(r.timeStamp ?? 0),
        from: (r.from ?? "").toLowerCase(),
        to: (r.to ?? r.contractAddress ?? "").toLowerCase(),
        value: decimal(r.value ?? "0", Number.isFinite(decimals) ? decimals : 18),
        asset: kind === "token" ? (r.tokenSymbol ?? "TOKEN") : nativeAsset,
        ...(kind === "token" && r.contractAddress ? { contract: r.contractAddress.toLowerCase() } : {}),
        block: Number(r.blockNumber ?? 0),
        kind,
      } satisfies LiveTransfer;
    })
    .filter((t) => t.hash !== "" && t.to !== "");
}

/** Pages an Etherscan account feed until the cap or the end of the history. */
async function etherscanAll(
  chainId: number,
  apiKey: string,
  action: string,
  address: string,
  max: number,
): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 1; out.length < max; page++) {
    const rows = await etherscan(chainId, apiKey, {
      module: "account",
      action,
      address,
      page: String(page),
      offset: String(EVM_PAGE),
      sort: "desc",
    });
    out.push(...rows);
    if (rows.length < EVM_PAGE) break;
  }
  return out.slice(0, max);
}

async function fetchEvm(chain: EvmChain, address: string): Promise<LiveWalletPayload> {
  const apiKey = process.env["ETHERSCAN_API_KEY"];
  if (!apiKey) throw new ProviderError("ETHERSCAN_API_KEY is not configured");
  const chainId = EVM_CHAIN_ID[chain];
  const asset = NATIVE_ASSET[chain];
  const [balance, normal, internal, token, priceQuote] = await Promise.all([
    etherscanBalance(chainId, apiKey, address),
    etherscanAll(chainId, apiKey, "txlist", address, EVM_MAX),
    etherscanAll(chainId, apiKey, "txlistinternal", address, EVM_MAX).catch(() => []),
    etherscanAll(chainId, apiKey, "tokentx", address, EVM_MAX).catch(() => []),
    spotPrice(asset),
  ]);

  const transfers = [
    ...mapEvm(normal, "native", asset),
    ...mapEvm(internal, "internal", asset),
    ...mapEvm(token, "token", asset),
  ]
    .filter((t) => t.value > 0)
    .sort((a, b) => b.ts - a.ts);

  return {
    address: address.toLowerCase(),
    chain,
    asset,
    balance,
    nativePriceUsd: priceQuote.price,
    ...(priceQuote.isFallback ? { priceIsFallback: true } : {}),
    transfers,
    truncated: normal.length >= EVM_MAX || token.length >= EVM_MAX || internal.length >= EVM_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER[chain]}/address/${address}`,
    source: "direct",
  };
}

/* ------------------------------------------------------------------ */
/* TronGrid                                                            */
/* ------------------------------------------------------------------ */

async function trongrid(path: string): Promise<Record<string, unknown>> {
  const apiKey = process.env["TRONGRID_API_KEY"];
  if (!apiKey) throw new ProviderError("TRONGRID_API_KEY is not configured");
  const res = await fetch(`https://api.trongrid.io${path}`, {
    headers: { "TRON-PRO-API-KEY": apiKey, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ProviderError(`TronGrid responded ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

interface TronNativeTx {
  txID?: string;
  block_timestamp?: number;
  blockNumber?: number;
  raw_data?: {
    contract?: {
      type?: string;
      parameter?: { value?: { amount?: number; owner_address?: string; to_address?: string } };
    }[];
  };
}

interface TronTrc20Tx {
  transaction_id?: string;
  block_timestamp?: number;
  from?: string;
  to?: string;
  value?: string;
  token_info?: { symbol?: string; decimals?: number; address?: string };
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(buf: Buffer): string {
  let num = BigInt(buf.length ? `0x${buf.toString("hex")}` : "0x0");
  let out = "";
  while (num > 0n) {
    const rem = num % 58n;
    num /= 58n;
    out = BASE58_ALPHABET[Number(rem)] + out;
  }
  for (const byte of buf) {
    if (byte === 0) out = `1${out}`;
    else break;
  }
  return out || "1";
}

/**
 * TronGrid's native-transfer feed (raw_data.contract[].parameter.value.
 * owner_address/to_address) returns 21-byte hex (0x41 network-prefix byte +
 * 20-byte address), NOT the base58 "T…" format TronGrid's own trc20 feed,
 * the subject wallet's address, and every known-address/PublicAML lookup in
 * this app use. This used to be a no-op passthrough (returned the hex
 * unchanged), which meant native TRX transfers could never self-match the
 * subject wallet or resolve against any known VASP/exchange address — a
 * silent correctness gap on the second-most-used chain in this app. This
 * does the real hex -> base58check conversion (double-SHA256 checksum,
 * standard Tron/Bitcoin base58 alphabet).
 */
function tronBase58(hex?: string): string {
  if (!hex) return "";
  try {
    const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
    if (!clean || clean.length % 2 !== 0) return hex;
    const bytes = Buffer.from(clean, "hex");
    if (bytes.length === 0) return "";
    const checksum = createHash("sha256")
      .update(createHash("sha256").update(bytes).digest())
      .digest()
      .subarray(0, 4);
    return base58Encode(Buffer.concat([bytes, checksum]));
  } catch {
    return hex;
  }
}

/** Pages a TronGrid account feed using the fingerprint cursor. */
async function trongridAll<T>(base: string, max: number): Promise<T[]> {
  const out: T[] = [];
  let fingerprint: string | undefined;
  while (out.length < max) {
    const url = `${base}&limit=${TRON_PAGE}${fingerprint ? `&fingerprint=${fingerprint}` : ""}`;
    const json = await trongrid(url);
    const rows = (json["data"] as T[] | undefined) ?? [];
    out.push(...rows);
    const meta = json["meta"] as { fingerprint?: string } | undefined;
    if (rows.length < TRON_PAGE || !meta?.fingerprint) break;
    fingerprint = meta.fingerprint;
  }
  return out.slice(0, max);
}

async function fetchTron(address: string): Promise<LiveWalletPayload> {
  const [account, nativeRows, trcRows, priceQuote] = await Promise.all([
    trongrid(`/v1/accounts/${address}`),
    trongridAll<TronNativeTx>(
      `/v1/accounts/${address}/transactions?order_by=block_timestamp,desc`,
      TRON_MAX,
    ),
    trongridAll<TronTrc20Tx>(
      `/v1/accounts/${address}/transactions/trc20?order_by=block_timestamp,desc`,
      TRON_MAX,
    ),
    spotPrice("TRX"),
  ]);

  const accData = (account["data"] as { balance?: number }[] | undefined)?.[0];
  const balance = (accData?.balance ?? 0) / 1e6;

  const transfers: LiveTransfer[] = [];

  for (const r of nativeRows) {
    const c = r.raw_data?.contract?.[0];
    if (c?.type !== "TransferContract") continue;
    const v = c.parameter?.value;
    transfers.push({
      hash: r.txID ?? "",
      ts: Math.floor((r.block_timestamp ?? 0) / 1000),
      from: tronBase58(v?.owner_address),
      to: tronBase58(v?.to_address),
      value: (v?.amount ?? 0) / 1e6,
      asset: "TRX",
      block: r.blockNumber ?? 0,
      kind: "native",
    });
  }

  for (const r of trcRows) {
    const decimals = r.token_info?.decimals ?? 6;
    transfers.push({
      hash: r.transaction_id ?? "",
      ts: Math.floor((r.block_timestamp ?? 0) / 1000),
      from: r.from ?? "",
      to: r.to ?? "",
      value: decimal(r.value ?? "0", decimals),
      asset: r.token_info?.symbol ?? "TRC20",
      block: 0,
      kind: "token",
      ...(r.token_info?.address ? { contract: r.token_info.address } : {}),
    });
  }

  return {
    address,
    chain: "Tron",
    asset: "TRX",
    balance,
    nativePriceUsd: priceQuote.price,
    ...(priceQuote.isFallback ? { priceIsFallback: true } : {}),
    transfers: transfers.filter((t) => t.hash !== "" && t.value > 0).sort((a, b) => b.ts - a.ts),
    truncated: nativeRows.length >= TRON_MAX || trcRows.length >= TRON_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Tron}/address/${address}`,
    source: "direct",
  };
}

/* ------------------------------------------------------------------ */
/* Bitcoin — mempool.space public API (no key required)                */
/* ------------------------------------------------------------------ */

interface BtcVin {
  prevout?: { scriptpubkey_address?: string; value?: number };
}
interface BtcVout {
  scriptpubkey_address?: string;
  value?: number;
}
interface BtcTx {
  txid?: string;
  vin?: BtcVin[];
  vout?: BtcVout[];
  status?: { block_height?: number; block_time?: number; confirmed?: boolean };
}
interface BtcAddress {
  chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number; tx_count?: number };
  mempool_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
}

const BTC_API = "https://mempool.space/api";

async function btc<T>(path: string): Promise<T> {
  const res = await fetch(`${BTC_API}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 400 || res.status === 404) {
    throw new ProviderError("Bitcoin address not found on-chain");
  }
  if (!res.ok) throw new ProviderError(`Bitcoin explorer responded ${res.status}`);
  return (await res.json()) as T;
}

const sats = (v: number) => v / 1e8;

async function fetchBitcoin(address: string): Promise<LiveWalletPayload> {
  const [info, priceQuote] = await Promise.all([
    btc<BtcAddress>(`/address/${address}`),
    spotPrice("BTC"),
  ]);

  // Page the confirmed-transaction chain with the last-seen txid cursor.
  const txs: BtcTx[] = [];
  let cursor = "";
  while (txs.length < BTC_MAX) {
    const page = await btc<BtcTx[]>(`/address/${address}/txs/chain${cursor ? `/${cursor}` : ""}`);
    txs.push(...page);
    const last = page[page.length - 1]?.txid;
    if (page.length < BTC_PAGE || !last) break;
    cursor = last;
  }

  const stats = info.chain_stats ?? {};
  const mem = info.mempool_stats ?? {};
  const balance = sats(
    (stats.funded_txo_sum ?? 0) -
      (stats.spent_txo_sum ?? 0) +
      (mem.funded_txo_sum ?? 0) -
      (mem.spent_txo_sum ?? 0),
  );

  const me = address;
  const transfers: LiveTransfer[] = [];

  // Common-input-ownership clustering (Meiklejohn et al. 2013 heuristic):
  // every address that appears together as an input in the fetched tx set is
  // treated as controlled by the same entity. We record address -> clusterId
  // so graph/attribution can surface a single labelled wallet when any member
  // of the cluster is known.
  //
  // This is a real union-find (disjoint-set) over addresses, not a flat
  // "repoint touched addresses to the min id" pass. The previous version
  // only repointed the addresses that were literal inputs of the CURRENT
  // tx when merging two clusters — so when tx3 spends A (already in cluster
  // cA from tx1) and B (already in cluster cB from tx2) together, A and B
  // got merged, but any OTHER member of cB that wasn't itself an input of
  // tx3 (e.g. some address C only ever grouped with B) kept pointing at the
  // old cB and was silently left out of the merged cluster — a real
  // fragmentation bug whenever a merge spans more than two transactions
  // touching the same entity. Path-compressed find/union doesn't have that
  // gap: merging two sets always brings every existing member along,
  // regardless of processing order.
  const parent = new Map<string, string>();
  function find(x: string): string {
    let root = x;
    while (parent.has(root) && parent.get(root) !== root) root = parent.get(root)!;
    // Path compression.
    let cur = x;
    while (parent.has(cur) && parent.get(cur) !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    if (!parent.has(root)) parent.set(root, root);
    return root;
  }
  function union(a: string, b: string) {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    // Deterministic winner (lexicographic min) so cluster ids are stable
    // regardless of tx processing order.
    const winner = ra < rb ? ra : rb;
    const loser = ra < rb ? rb : ra;
    parent.set(loser, winner);
  }
  for (const tx of txs) {
    const inputs = (tx.vin ?? [])
      .map((i) => i.prevout?.scriptpubkey_address?.toLowerCase())
      .filter((a): a is string => typeof a === "string" && a.length > 0);
    if (inputs.length < 2) continue;
    for (let i = 1; i < inputs.length; i++) union(inputs[0]!, inputs[i]!);
  }
  const clusters = new Map<string, string>();
  for (const addr of parent.keys()) {
    clusters.set(addr, `btc-cluster:${find(addr)}`);
  }

  for (const tx of txs) {
    const hash = tx.txid ?? "";
    if (!hash) continue;
    const ts = tx.status?.block_time ?? Math.floor(Date.now() / 1000);
    const block = tx.status?.block_height ?? 0;
    const vin = tx.vin ?? [];
    const vout = tx.vout ?? [];

    const spent = vin
      .filter((i) => i.prevout?.scriptpubkey_address === me)
      .reduce((s, i) => s + (i.prevout?.value ?? 0), 0);
    const received = vout
      .filter((o) => o.scriptpubkey_address === me)
      .reduce((s, o) => s + (o.value ?? 0), 0);

    if (spent > 0) {
      // Outbound: everything that left our control, credited to the largest
      // non-self output (UTXO change is excluded).
      const external = vout.filter((o) => o.scriptpubkey_address && o.scriptpubkey_address !== me);
      const sent = spent - received;
      if (sent > 0 && external.length) {
        const total = external.reduce((s, o) => s + (o.value ?? 0), 0) || 1;
        for (const o of external) {
          const share = ((o.value ?? 0) / total) * sent;
          if (share <= 0) continue;
          transfers.push({
            hash,
            ts,
            from: me,
            to: o.scriptpubkey_address!,
            value: sats(share),
            asset: "BTC",
            block,
            kind: "native",
          });
          // NOTE: payees are deliberately NOT added to this wallet's cluster.
          // Common-input ownership applies only to co-spent INPUTS; merging
          // outputs into the sender's cluster falsely labelled payees (and
          // the subject) with whatever known entity shared the cluster.
        }
      }
    } else if (received > 0) {
      // Inbound: attribute to the cluster that funded the transaction when
      // inputs share an ownership cluster; otherwise the largest single input.
      const senders = new Map<string, number>();
      for (const i of vin) {
        const a = i.prevout?.scriptpubkey_address;
        if (!a || a === me) continue;
        senders.set(a, (senders.get(a) ?? 0) + (i.prevout?.value ?? 0));
      }
      // If the largest sender is part of a cluster, label the source as that
      // cluster's representative address so the graph can resolve the whole
      // cluster through the known-address fallback.
      const top = [...senders.entries()].sort((a, b) => b[1] - a[1])[0];
      // Always the real input address that funded this transaction — never a
      // substituted cluster member or a "btc-cluster:" pseudo-address, both
      // of which showed addresses that never took part in the transaction.
      // lookupKnownWithCluster() resolves the label from the cluster instead.
      const from = top?.[0] ?? "coinbase";
      transfers.push({
        hash,
        ts,
        from,
        to: me,
        value: sats(received),
        asset: "BTC",
        block,
        kind: "native",
      });
    }
  }

  return {
    address,
    chain: "Bitcoin",
    asset: "BTC",
    balance,
    nativePriceUsd: priceQuote.price,
    ...(priceQuote.isFallback ? { priceIsFallback: true } : {}),
    transfers: transfers.filter((t) => t.value > 0).sort((a, b) => b.ts - a.ts),
    truncated: (stats.tx_count ?? 0) > txs.length || txs.length >= BTC_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Bitcoin}/address/${address}`,
    clusters: Object.fromEntries(clusters),
    source: "direct",
  };
}

/* ------------------------------------------------------------------ */
/* Solana — public JSON-RPC (no key required)                          */
/* ------------------------------------------------------------------ */

const solEndpoint = () => process.env["SOLANA_RPC_URL"] || "https://api.mainnet-beta.solana.com";
const SOL_PAGE = 100;

interface RpcResponse<T> {
  result?: T;
  error?: { message?: string };
}

async function solRpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(solEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new ProviderError(`Solana RPC responded ${res.status}`);
  const json = (await res.json()) as RpcResponse<T>;
  if (json.error) throw new ProviderError(json.error.message ?? "Solana RPC error");
  return json.result as T;
}

async function solRpcBatch<T>(calls: { method: string; params: unknown[] }[]): Promise<(T | null)[]> {
  if (!calls.length) return [];
  const res = await fetch(solEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i, ...c }))),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new ProviderError(`Solana RPC responded ${res.status}`);
  const json = (await res.json()) as (RpcResponse<T> & { id: number })[];
  const out: (T | null)[] = calls.map(() => null);
  for (const row of Array.isArray(json) ? json : []) {
    out[row.id] = row.error ? null : ((row.result ?? null) as T | null);
  }
  return out;
}

interface SolTx {
  blockTime?: number;
  slot?: number;
  transaction?: { message?: { accountKeys?: ({ pubkey?: string } | string)[] } };
  meta?: {
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: TokenBal[];
    postTokenBalances?: TokenBal[];
  };
}
interface TokenBal {
  owner?: string;
  mint?: string;
  uiTokenAmount?: { uiAmount?: number | null; decimals?: number };
}

function solKeys(tx: SolTx): string[] {
  const keys = tx.transaction?.message?.accountKeys ?? [];
  return keys.map((k) => (typeof k === "string" ? k : (k.pubkey ?? "")));
}

async function fetchSolana(address: string): Promise<LiveWalletPayload> {
  const [balanceRes, priceQuote] = await Promise.all([
    solRpc<{ value?: number }>("getBalance", [address]),
    spotPrice("SOL"),
  ]);

  // Page signatures with the `before` cursor up to the ceiling.
  const signatures: string[] = [];
  let before: string | undefined;
  while (signatures.length < SOL_MAX) {
    const params: Record<string, unknown> = { limit: SOL_PAGE };
    if (before) params["before"] = before;
    const sigs = await solRpc<{ signature?: string }[]>("getSignaturesForAddress", [address, params]);
    const page = (sigs ?? []).map((s) => s.signature).filter((s): s is string => !!s);
    signatures.push(...page);
    if (page.length < SOL_PAGE) break;
    before = page[page.length - 1];
  }
  const txs: SolTx[] = [];
  const txSigs: string[] = [];
  for (let i = 0; i < signatures.length; i += 10) {
    const chunk = signatures.slice(i, i + 10);
    const batch = await solRpcBatch<SolTx>(
      chunk.map((sig) => ({
        method: "getTransaction",
        params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
      })),
    );
    // Keep each transaction paired with ITS signature: a null result must not
    // shift every later hash onto the wrong transaction.
    batch.forEach((t, j) => {
      if (t) txs.push(t);
      if (t) txSigs.push(chunk[j]!);
    });
    if (i + 10 < signatures.length) await new Promise((r) => setTimeout(r, 150));
  }

  const transfers: LiveTransfer[] = [];
  for (let idx = 0; idx < txs.length; idx++) {
    const tx = txs[idx]!;
    if (tx.meta?.err) continue;
    const hash = txSigs[idx] ?? "";
    const ts = tx.blockTime ?? 0;
    const block = tx.slot ?? 0;
    const keys = solKeys(tx);
    const pre = tx.meta?.preBalances ?? [];
    const post = tx.meta?.postBalances ?? [];
    const mine = keys.indexOf(address);

    if (mine >= 0 && pre.length === post.length && pre.length) {
      const deltas = keys.map((k, i) => ({ k, d: ((post[i] ?? 0) - (pre[i] ?? 0)) / 1e9 }));
      const myDelta = deltas[mine]?.d ?? 0;
      if (Math.abs(myDelta) > 0.000005) {
        const other = deltas
          .filter((x, i) => i !== mine && x.k && Math.sign(x.d) === -Math.sign(myDelta))
          .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
        if (other) {
          transfers.push({
            hash,
            ts,
            from: myDelta < 0 ? address : other.k,
            to: myDelta < 0 ? other.k : address,
            value: Math.abs(myDelta),
            asset: "SOL",
            block,
            kind: "native",
          });
        }
      }
    }

    // SPL token movement for our owner account
    const preTok = tx.meta?.preTokenBalances ?? [];
    const postTok = tx.meta?.postTokenBalances ?? [];
    const mintDelta = new Map<string, number>();
    const add = (rows: TokenBal[], sign: number) => {
      for (const r of rows) {
        if (r.owner !== address || !r.mint) continue;
        const v = r.uiTokenAmount?.uiAmount ?? 0;
        mintDelta.set(r.mint, (mintDelta.get(r.mint) ?? 0) + sign * v);
      }
    };
    add(preTok, -1);
    add(postTok, 1);
    for (const [mint, d] of mintDelta) {
      if (Math.abs(d) < 1e-9) continue;
      // Find the actual counterparty owner for this mint, not just the first
      // other owner mentioned anywhere in the transaction's token balances.
      // A tx can touch several token accounts for the same mint owned by
      // different parties (e.g. a multi-hop DEX swap) — picking the first
      // one found can attribute our transfer to an unrelated party. Instead,
      // compute each other owner's own net delta for this mint and pick the
      // one whose delta best offsets ours (opposite sign, closest magnitude).
      const ownerDelta = new Map<string, number>();
      for (const r of preTok) {
        if (r.mint !== mint || !r.owner || r.owner === address) continue;
        ownerDelta.set(r.owner, (ownerDelta.get(r.owner) ?? 0) - (r.uiTokenAmount?.uiAmount ?? 0));
      }
      for (const r of postTok) {
        if (r.mint !== mint || !r.owner || r.owner === address) continue;
        ownerDelta.set(r.owner, (ownerDelta.get(r.owner) ?? 0) + (r.uiTokenAmount?.uiAmount ?? 0));
      }
      let counter: string = mint;
      let bestDiff = Infinity;
      for (const [owner, od] of ownerDelta) {
        if (Math.sign(od) !== -Math.sign(d) && od !== 0) continue;
        const diff = Math.abs(Math.abs(od) - Math.abs(d));
        if (diff < bestDiff) {
          bestDiff = diff;
          counter = owner;
        }
      }
      if (counter === mint) {
        // No owner delta was a clean opposite-sign match (e.g. a fee/dust
        // remainder skewed the sums) — fall back to any other owner touched
        // for this mint rather than leaving it unattributed.
        counter =
          [...postTok, ...preTok].find((r) => r.mint === mint && r.owner && r.owner !== address)
            ?.owner ?? mint;
      }
      transfers.push({
        hash,
        ts,
        from: d < 0 ? address : counter,
        to: d < 0 ? counter : address,
        value: Math.abs(d),
        asset: solanaStableSymbol(mint) ?? `SPL:${mint.slice(0, 6)}`,
        contract: mint,
        block,
        kind: "token",
      });
    }
  }

  return {
    address,
    chain: "Solana",
    asset: "SOL",
    balance: (balanceRes?.value ?? 0) / 1e9,
    nativePriceUsd: priceQuote.price,
    ...(priceQuote.isFallback ? { priceIsFallback: true } : {}),
    transfers: transfers.filter((t) => t.hash !== "" && t.value > 0).sort((a, b) => b.ts - a.ts),
    truncated: signatures.length >= SOL_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Solana}/account/${address}`,
    source: "direct",
  };
}

/* ------------------------------------------------------------------ */
/* PublicAML attribution overlay for Bitcoin / Ethereum / BNB Chain / Tron */
/* ------------------------------------------------------------------ */
//
// PublicAML's own /v1/address-transactions endpoint returns no transaction
// hash and no per-transaction timestamp (confirmed directly against its
// published API reference), so it cannot stand in as this app's
// evidence-grade transfer feed — a case file needs a real, clickable tx
// hash and a real timestamp for every line. That feed still comes from the
// direct chain provider below, exactly as before PublicAML was added. What
// PublicAML adds on top is attribution and risk scoring: labeled
// counterparties from /v1/counterparties, and the subject wallet's own AML
// score/category from /v1/enrich.

type PublicAmlSupported = Exclude<LiveChain, "Polygon" | "Solana">;

/** Turns PublicAML's /v1/counterparties results into this app's KnownAddress
 *  shape, keyed by lowercased address, so build.ts's existing attribution
 *  lookup can consult them exactly like a curated tag. */
function collectCounterpartyTags(
  counterparties: PublicAmlCounterparty[],
  chain: LiveChain,
  into: Record<string, KnownAddress>,
) {
  for (const c of counterparties) {
    if (!c.address || !c.label) continue;
    if (isNonEntityCategory(c.category)) continue; // token/contract-standard label, not a wallet-owning entity
    if (isSpamOrPoisoningLabel(c.label)) continue; // spam/address-poisoning warning text, not a real entity
    const key = c.address.toLowerCase();
    if (into[key]) continue; // first (highest-confidence) tag wins
    // PublicAML only returns a counterparty here because it already
    // recognizes it, so treat every hit as high-confidence rather than
    // guessing a score from unconfirmed fields.
    into[key] = toKnownAddress(c.label, c.category, undefined, c.sanctioned, 0.9, chain, c.kind);
  }
}

const MAX_COUNTERPARTIES_TO_ENRICH = 20;

/** Cluster "kind" values PublicAML has told us directly are NOT reliable
 *  evidence of common ownership — a community/shared-deposit cluster can
 *  hold hundreds of thousands of unrelated addresses. Only a cluster whose
 *  kind isn't one of these is trusted as attribution-strength evidence. */
const UNTRUSTED_CLUSTER_KINDS = new Set(["community", "deposit_hub", "shared", "hub"]);
/** Even for a cluster kind not in the untrusted set above, a very large
 *  cluster is still weak evidence of common ownership on its own — kept as
 *  a belt-and-braces size check alongside `kind`. */
const MAX_TRUSTED_CLUSTER_SIZE = 2000;

function isTrustedCluster(cluster: { kind?: string; cluster_size?: number } | null | undefined): boolean {
  if (!cluster) return false;
  const kind = (cluster.kind ?? "").toLowerCase();
  if (UNTRUSTED_CLUSTER_KINDS.has(kind)) return false;
  if (typeof cluster.cluster_size === "number" && cluster.cluster_size > MAX_TRUSTED_CLUSTER_SIZE) return false;
  return true;
}

/**
 * Layers PublicAML's attribution and risk scoring onto a payload already
 * fetched from the direct chain provider. Never throws — any PublicAML
 * failure (unreachable, rate-limited, no coverage for this address) just
 * leaves the direct-provider payload as it was, with `source` staying
 * "direct".
 */
async function attributeViaPublicAml(
  chain: PublicAmlSupported,
  address: string,
  base: LiveWalletPayload,
): Promise<LiveWalletPayload> {
  const pChain: PublicAmlChain | null = toPublicAmlChain(chain);
  if (!pChain) return base;

  const entityTags: Record<string, KnownAddress> = {};
  const perAddressAmlScore: Record<string, number> = {};
  let amlScore: number | undefined;
  let amlCategoryName: string | undefined;
  let amlScoreBreakdown: LiveWalletPayload["amlScoreBreakdown"];
  let matched = false;

  let counterpartyAddresses: string[] = [];
  try {
    const counterparties = await fetchCounterparties(pChain, address, { limit: 50 });
    collectCounterpartyTags(counterparties.counterparties, chain, entityTags);
    counterpartyAddresses = counterparties.counterparties.map((c) => c.address).filter(Boolean);
    if (Object.keys(entityTags).length > 0) matched = true;
    console.log(
      `[publicaml] counterparties(${pChain}, ${address}): ${counterparties.counterparties.length} returned, ` +
        `${Object.keys(entityTags).length} labeled so far`,
    );
  } catch (e) {
    // No counterparty coverage for this address; enrichment below may still
    // contribute.
    console.error(`[publicaml] counterparties(${pChain}, ${address}) failed:`, e instanceof Error ? e.message : e);
  }

  // Batch-enrich the subject wallet together with its top counterparties in
  // one call, so each gets its own aml_score/category/cluster rather than
  // only the subject wallet. Per PublicAML directly: /v1/enrich's response
  // already carries the same label/category/cluster attribution their own
  // address pages are built from — there is no separate cluster-expansion
  // call needed to get a wallet to resolve the way it does on their site.
  const enrichTargets = [address, ...counterpartyAddresses.slice(0, MAX_COUNTERPARTIES_TO_ENRICH)];
  try {
    const [enriched, riskLabels] = await Promise.all([
      fetchEnrich(enrichTargets.map((a) => ({ wallet_address: a, chain: pChain }))),
      fetchRiskLabels().catch(() => null),
    ]);

    for (const entity of enriched.entities) {
      const key = entity.wallet_address?.toLowerCase();
      if (!key || isNonEntityCategory(entity.category)) continue;
      if (entity.label && !isSpamOrPoisoningLabel(entity.label)) {
        entityTags[key] = toKnownAddress(entity.label, entity.category, entity.aml_score, entity.sanctioned, 0.9, chain);
        matched = true;
        console.log(
          `[publicaml]   labeled ${key} -> "${entity.label}" (${entity.category ?? "no category"}` +
            `${entity.cluster ? `, cluster ${entity.cluster.kind ?? "?"}/${entity.cluster.cluster_size ?? "?"}` : ""})`,
        );
      } else if (entity.category && !isSpamOrPoisoningLabel(entity.category) && isTrustedCluster(entity.cluster)) {
        // No human-readable label, but a category resting on a cluster
        // PublicAML itself would treat as ownership-strength evidence (not
        // a community/deposit hub, and not implausibly large) — worth
        // surfacing as a lower-confidence tag rather than dropping it.
        entityTags[key] = toKnownAddress(entity.category, entity.category, entity.aml_score, entity.sanctioned, 0.6, chain);
        matched = true;
      }
      if (typeof entity.aml_score === "number") {
        perAddressAmlScore[key] = entity.aml_score;
        matched = true;
      }
    }

    // Subject wallet's own score/category drives the overall risk score and
    // its FATF-style category, resolved against PublicAML's own published
    // risk-label reference list rather than guessed locally.
    const self = enriched.entities.find((e) => e.wallet_address?.toLowerCase() === address.toLowerCase());
    if (self && typeof self.aml_score === "number") {
      amlScore = self.aml_score;
      const needle = (self.category ?? "").toLowerCase();
      const match = riskLabels?.labels.find(
        (l) => needle && (l.label.toLowerCase().includes(needle) || l.category.toLowerCase().includes(needle)),
      );
      amlCategoryName = match?.category_name ?? match?.category ?? self.category ?? undefined;
      const b = self.aml_score_breakdown;
      if (b) {
        amlScoreBreakdown = {
          ...(b.direct_exposure !== undefined ? { directExposure: b.direct_exposure } : {}),
          ...(b.indirect_exposure !== undefined ? { indirectExposure: b.indirect_exposure } : {}),
          ...(b.exposure_direction !== undefined ? { exposureDirection: b.exposure_direction } : {}),
          ...(b.propagated_sources
            ? {
                propagatedSources: b.propagated_sources.map((s) => ({
                  ...(s.category !== undefined ? { category: s.category } : {}),
                  ...(s.source !== undefined ? { source: s.source } : {}),
                  ...(s.hops !== undefined ? { hops: s.hops } : {}),
                  ...(s.score !== undefined ? { score: s.score } : {}),
                })),
              }
            : {}),
        };
      }
    }
    console.log(
      `[publicaml] enrich(${pChain}, ${enrichTargets.length} addrs): ${enriched.entities.length} entities returned, ` +
        `${Object.keys(entityTags).length} labeled total, amlScore=${amlScore ?? "n/a"}`,
    );
  } catch (e) {
    // Enrichment is a nice-to-have; counterparty tags above may still carry
    // attribution value on their own.
    console.error(`[publicaml] enrich(${pChain}, ${address}) failed:`, e instanceof Error ? e.message : e);
  }

  console.log(`[publicaml] attributeViaPublicAml(${pChain}, ${address}): matched=${matched}, tags=${Object.keys(entityTags).length}`);
  if (!matched) return base;

  return {
    ...base,
    source: "publicaml",
    entityTags: { ...base.entityTags, ...entityTags },
    ...(amlScore !== undefined ? { amlScore } : {}),
    ...(amlCategoryName !== undefined ? { amlCategoryName } : {}),
    ...(amlScoreBreakdown !== undefined ? { amlScoreBreakdown } : {}),
    ...(Object.keys(perAddressAmlScore).length > 0 ? { perAddressAmlScore } : {}),
  };
}

/** One entry of what a batched attribution pass learns about a single
 *  address: its label/category (for graph display) and, when this was the
 *  address /v1/enrich itself scored, the raw score fields the risk-scoring
 *  pipeline needs (scoreRisk() only ever reads these off the SUBJECT
 *  wallet's own payload — see usesPublicAmlScore()/scoreRiskFromPublicAml()
 *  in build.ts — so every other traced address only needs `known`). */
interface BatchAttribution {
  known?: KnownAddress;
  amlScore?: number;
  amlCategoryName?: string;
  amlScoreBreakdown?: LiveWalletPayload["amlScoreBreakdown"];
}

function applyScoreFields(entry: BatchAttribution, entity: { aml_score: number; category?: string | null; aml_score_breakdown?: PublicAmlScoreBreakdown }) {
  entry.amlScore = entity.aml_score;
  if (entity.category) entry.amlCategoryName = entity.category;
  const b = entity.aml_score_breakdown;
  if (b) {
    entry.amlScoreBreakdown = {
      ...(b.direct_exposure !== undefined ? { directExposure: b.direct_exposure } : {}),
      ...(b.indirect_exposure !== undefined ? { indirectExposure: b.indirect_exposure } : {}),
      ...(b.exposure_direction !== undefined ? { exposureDirection: b.exposure_direction } : {}),
      ...(b.propagated_sources
        ? {
            propagatedSources: b.propagated_sources.map((s) => ({
              ...(s.category !== undefined ? { category: s.category } : {}),
              ...(s.source !== undefined ? { source: s.source } : {}),
              ...(s.hops !== undefined ? { hops: s.hops } : {}),
              ...(s.score !== undefined ? { score: s.score } : {}),
            })),
          }
        : {}),
    };
  }
}

/**
 * Attributes many addresses from a single multi-hop trace in a small, fixed
 * number of PublicAML calls, instead of the per-node counterparties ->
 * enrich -> cluster-expansion pipeline attributeViaPublicAml() runs for a
 * single address. A wide trace used to fire that whole pipeline once per
 * visited node — up to ~4 PublicAML calls each — which is what actually
 * exhausted the rate limit partway through a trace and left the remaining
 * nodes unattributed. Batching every address discovered by the
 * (already-complete, direct-chain-only) trace into /v1/enrich calls
 * decouples PublicAML load from trace depth entirely.
 *
 * Deliberately drops /v1/counterparties and /v1/entities+/v1/cluster-
 * mappings — /v1/enrich's own cluster block already carries the same
 * attribution those calls existed to reconstruct (confirmed directly with
 * PublicAML; see publicaml.server.ts's fetchEntities/fetchClusterMappings
 * comment), so they were pure overhead for this batched path, not a source
 * of extra coverage.
 *
 * Only the FIRST address in `addresses` (the trace's root/subject wallet —
 * every caller passes it first) has its aml_score requested: scoreRisk()
 * only ever reads amlScore/amlCategoryName/amlScoreBreakdown off the
 * subject's own payload (see usesPublicAmlScore()/scoreRiskFromPublicAml()
 * in build.ts), every other node only needs its label. Per PublicAML
 * directly, requesting aml_score is materially heavier than label/category
 * alone (they measured ~30x throughput difference), so the wide pass below
 * asks for category only and the score is fetched separately for just that
 * one address.
 */
export async function attributeAddressesBatchViaPublicAml(
  chain: LiveChain,
  addresses: string[],
): Promise<Record<string, BatchAttribution>> {
  const pChain: PublicAmlChain | null = toPublicAmlChain(chain);
  const out: Record<string, BatchAttribution> = {};
  if (!pChain || addresses.length === 0) return out;

  // Results are keyed by lowercase address (how entityTags are looked up),
  // but the addresses SENT to PublicAML keep their original case — Tron
  // base58 and legacy Bitcoin addresses are case-sensitive, and a
  // lowercased copy is rejected as "not a valid address on any supported
  // chain".
  const primaryOriginal = addresses[0];
  const primary = primaryOriginal?.toLowerCase();
  const byKey = new Map<string, string>();
  for (const a of addresses) if (a && !byKey.has(a.toLowerCase())) byKey.set(a.toLowerCase(), a);
  const unique = [...byKey.values()];
  // 100 is PublicAML's confirmed hard per-request cap (PUBLICAML_ENRICH_MAX_BATCH) —
  // chunking at exactly that keeps every chunk legal and minimizes round-trips.
  const CHUNK = PUBLICAML_ENRICH_MAX_BATCH;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK);
    try {
      const enriched = await fetchEnrich(
        chunk.map((a) => ({ wallet_address: a, chain: pChain })),
        { include: ["category"] },
      );
      for (const entity of enriched.entities) {
        const key = entity.wallet_address?.toLowerCase();
        if (!key) continue;
        const entry: BatchAttribution = out[key] ?? {};
        if (!isNonEntityCategory(entity.category) && entity.label && !isSpamOrPoisoningLabel(entity.label)) {
          entry.known = toKnownAddress(entity.label, entity.category, entity.aml_score, entity.sanctioned, 0.9, chain);
        } else if (
          entity.category &&
          !isSpamOrPoisoningLabel(entity.category) &&
          !isNonEntityCategory(entity.category) &&
          isTrustedCluster(entity.cluster)
        ) {
          entry.known = toKnownAddress(entity.category, entity.category, entity.aml_score, entity.sanctioned, 0.6, chain);
        }
        out[key] = entry;
      }
      console.log(
        `[publicaml] batch enrich(${pChain}, ${chunk.length} addrs): ${enriched.entities.length} entities returned, ` +
          `${Object.values(out).filter((e) => e.known).length} labeled so far`,
      );
    } catch (e) {
      console.error(`[publicaml] batch enrich(${pChain}, chunk of ${chunk.length}) failed:`, e instanceof Error ? e.message : e);
    }
  }

  if (primary) {
    try {
      const scored = await fetchEnrich([{ wallet_address: primaryOriginal!, chain: pChain }], { include: ["aml_score", "category"] });
      const self = scored.entities.find((e) => e.wallet_address?.toLowerCase() === primary);
      if (self && typeof self.aml_score === "number") {
        const entry: BatchAttribution = out[primary] ?? {};
        applyScoreFields(entry, self);
        out[primary] = entry;
      }
    } catch (e) {
      console.error(`[publicaml] batch score fetch for subject ${primary} failed:`, e instanceof Error ? e.message : e);
    }
  }

  return out;
}

/**
 * Layers the public, rate-limit-free `ImMike/crypto-wallet-address-labels`
 * dataset (see public-labels.server.ts) onto a payload after PublicAML (or,
 * for Polygon, the direct provider alone) has already had its chance. Only
 * fills in an address nothing else already tagged — never overrides a
 * PublicAML or curated-registry match — and any failure here (GitHub slow
 * or unreachable) just leaves the payload as it already was.
 */
async function attributeViaPublicLabels(
  chain: LiveChain,
  address: string,
  payload: LiveWalletPayload,
): Promise<LiveWalletPayload> {
  if (chain !== "Ethereum" && chain !== "BNB Chain" && chain !== "Polygon") return payload;

  try {
    await ensurePublicLabelsReady();
  } catch {
    return payload;
  }

  const candidates = new Set<string>([address.toLowerCase()]);
  for (const t of payload.transfers) {
    if (t.from) candidates.add(t.from.toLowerCase());
    if (t.to) candidates.add(t.to.toLowerCase());
  }

  const matches = lookupPublicLabels([...candidates]);
  if (Object.keys(matches).length === 0) return payload;

  const additions: Record<string, KnownAddress> = {};
  for (const [addr, entries] of Object.entries(matches)) {
    if (payload.entityTags?.[addr]) continue;
    additions[addr] = toKnownAddressFromPublicLabel(entries, chain);
  }
  if (Object.keys(additions).length === 0) return payload;

  return { ...payload, entityTags: { ...payload.entityTags, ...additions } };
}

export async function fetchWallet(chain: LiveChain, address: string): Promise<LiveWalletPayload> {
  if (chain === "Tron") {
    const base = await fetchTron(address);
    return attributeViaPublicAml("Tron", address, base);
  }
  if (chain === "Bitcoin") {
    const base = await fetchBitcoin(address);
    return attributeViaPublicAml("Bitcoin", address, base);
  }
  if (chain === "Solana") {
    try {
      return await fetchSolana(address);
    } catch {
      // Never fabricate transfers: the old demo fallback returned synthetic
      // transactions that flowed into a real case as if they were chain data.
      throw new ProviderError("Solana RPC unavailable — set SOLANA_RPC_URL to a dedicated provider");
    }
  }
  if (chain === "Ethereum" || chain === "BNB Chain") {
    const base = await fetchEvm(chain, address);
    const withPublicAml = await attributeViaPublicAml(chain, address, base);
    return attributeViaPublicLabels(chain, address, withPublicAml);
  }
  // Polygon: no PublicAML coverage, but the public label dataset still applies.
  const base = await fetchEvm(chain, address);
  return attributeViaPublicLabels(chain, address, base);
}

/**
 * Same direct-chain data as fetchWallet(), but skips attributeViaPublicAml()
 * entirely — no counterparties/enrich/cluster-expansion calls for this one
 * address. Used by the multi-hop frontier walk in chain.functions.ts so the
 * walk's depth/breadth is never bottlenecked by PublicAML's rate limit; the
 * whole trace's addresses get attributed afterward in one batched pass via
 * attributeAddressesBatchViaPublicAml() instead of once per node here. The
 * free, local, rate-limit-free public-label dataset (attributeViaPublicLabels)
 * still runs inline per node since it makes no network call of its own.
 */
export async function fetchWalletChainOnly(chain: LiveChain, address: string): Promise<LiveWalletPayload> {
  if (chain === "Tron") return fetchTron(address);
  if (chain === "Bitcoin") return fetchBitcoin(address);
  if (chain === "Solana") {
    try {
      return await fetchSolana(address);
    } catch {
      // Never fabricate transfers: the old demo fallback returned synthetic
      // transactions that flowed into a real case as if they were chain data.
      throw new ProviderError("Solana RPC unavailable — set SOLANA_RPC_URL to a dedicated provider");
    }
  }
  const base = await fetchEvm(chain, address);
  // Ethereum/BNB Chain/Polygon: local label dataset only, no PublicAML call.
  return attributeViaPublicLabels(chain, address, base);
}
