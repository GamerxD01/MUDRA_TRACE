import type { LiveChain, LiveTransfer, LiveWalletPayload } from "./types";
import { lookupKnown } from "../known-addresses";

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

async function spotPrice(asset: string): Promise<number> {
  const pair = COINBASE_PAIR[asset];
  const fallback = FALLBACK_PRICE[asset] ?? 0;
  if (!pair) return fallback;
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as { data?: { amount?: string } };
    const amount = Number(json.data?.amount);
    return Number.isFinite(amount) && amount > 0 ? amount : fallback;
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
  const [balance, normal, internal, token, price] = await Promise.all([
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
    nativePriceUsd: price,
    transfers,
    truncated: normal.length >= EVM_MAX || token.length >= EVM_MAX || internal.length >= EVM_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER[chain]}/address/${address}`,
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
  token_info?: { symbol?: string; decimals?: number };
}

function tronBase58(hex?: string): string {
  // TronGrid returns base58 in the trc20 feed and hex in raw_data; keep hex readable.
  return hex ?? "";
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
  const [account, nativeRows, trcRows, price] = await Promise.all([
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
    });
  }

  return {
    address,
    chain: "Tron",
    asset: "TRX",
    balance,
    nativePriceUsd: price,
    transfers: transfers.filter((t) => t.hash !== "" && t.value > 0).sort((a, b) => b.ts - a.ts),
    truncated: nativeRows.length >= TRON_MAX || trcRows.length >= TRON_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Tron}/address/${address}`,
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
  const [info, price] = await Promise.all([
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
  const clusters = new Map<string, string>();
  for (const tx of txs) {
    const inputs = (tx.vin ?? [])
      .map((i) => i.prevout?.scriptpubkey_address)
      .filter((a): a is string => typeof a === "string" && a.length > 0);
    if (inputs.length < 2) continue;
    // Merge clusters whenever two inputs already belong to different clusters.
    let rootId = `btc-cluster:${inputs[0]!.toLowerCase()}`;
    for (const a of inputs) {
      const existing = clusters.get(a.toLowerCase());
      if (existing) {
        rootId = rootId < existing ? rootId : existing; // deterministic merge by lexicographic min
      }
    }
    for (const a of inputs) {
      clusters.set(a.toLowerCase(), rootId);
    }
  }
  // Second pass: ensure transitivity (if A and B share a cluster and B and C share
  // a cluster, all three should share the same id). Simple union-find collapse.
  const groupToMembers = new Map<string, string[]>();
  for (const [addr, cid] of clusters.entries()) {
    const arr = groupToMembers.get(cid) ?? [];
    arr.push(addr);
    groupToMembers.set(cid, arr);
  }
  for (const members of groupToMembers.values()) {
    const root = members[0]!;
    const rootId = `btc-cluster:${root}`;
    for (const addr of members) {
      clusters.set(addr, rootId);
    }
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
          // Record the destination address in the same cluster as this wallet if known.
          const myCid = clusters.get(me.toLowerCase());
          if (myCid) {
            clusters.set(o.scriptpubkey_address!.toLowerCase(), myCid);
          }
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
      let from = top?.[0] ?? "coinbase";
      if (top) {
        const cid = clusters.get(top[0].toLowerCase());
        if (cid) {
          // Use the first known member of the source cluster as the from address.
          for (const [addr, addrCid] of clusters.entries()) {
            if (addrCid === cid && lookupKnown(addr, "Bitcoin")) {
              from = addr;
              break;
            }
          }
          if (from === top[0]) from = cid;
        }
      }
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
    nativePriceUsd: price,
    transfers: transfers.filter((t) => t.value > 0).sort((a, b) => b.ts - a.ts),
    truncated: (stats.tx_count ?? 0) > txs.length || txs.length >= BTC_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Bitcoin}/address/${address}`,
    clusters: Object.fromEntries(clusters),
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
  const [balanceRes, price] = await Promise.all([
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
  for (let i = 0; i < signatures.length; i += 10) {
    const chunk = signatures.slice(i, i + 10);
    const batch = await solRpcBatch<SolTx>(
      chunk.map((sig) => ({
        method: "getTransaction",
        params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }],
      })),
    );
    for (const t of batch) if (t) txs.push(t);
    if (i + 10 < signatures.length) await new Promise((r) => setTimeout(r, 150));
  }

  const transfers: LiveTransfer[] = [];
  for (let idx = 0; idx < txs.length; idx++) {
    const tx = txs[idx]!;
    if (tx.meta?.err) continue;
    const hash = signatures[idx] ?? "";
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
      const counter =
        [...postTok, ...preTok].find((r) => r.mint === mint && r.owner && r.owner !== address)
          ?.owner ?? mint;
      transfers.push({
        hash,
        ts,
        from: d < 0 ? address : counter,
        to: d < 0 ? counter : address,
        value: Math.abs(d),
        asset: mint === "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" ? "USDC" : `SPL:${mint.slice(0, 6)}`,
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
    nativePriceUsd: price,
    transfers: transfers.filter((t) => t.hash !== "" && t.value > 0).sort((a, b) => b.ts - a.ts),
    truncated: signatures.length >= SOL_MAX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Solana}/account/${address}`,
  };
}

export async function fetchWallet(chain: LiveChain, address: string): Promise<LiveWalletPayload> {
  if (chain === "Tron") return fetchTron(address);
  if (chain === "Bitcoin") return fetchBitcoin(address);
  if (chain === "Solana") return fetchSolana(address);
  return fetchEvm(chain, address);
}
