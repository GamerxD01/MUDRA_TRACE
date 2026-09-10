import type { LiveChain, LiveTransfer, LiveWalletPayload } from "./types";

type EvmChain = Exclude<LiveChain, "Tron" | "Bitcoin">;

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
};

const EXPLORER: Record<LiveChain, string> = {
  Ethereum: "https://etherscan.io",
  "BNB Chain": "https://bscscan.com",
  Polygon: "https://polygonscan.com",
  Tron: "https://tronscan.org/#",
  Bitcoin: "https://mempool.space",
};

const FALLBACK_PRICE: Record<string, number> = {
  ETH: 3200,
  BNB: 600,
  POL: 0.4,
  TRX: 0.24,
  BTC: 65000,
};

const COINBASE_PAIR: Record<string, string> = {
  ETH: "ETH-USD",
  BNB: "BNB-USD",
  POL: "POL-USD",
  TRX: "TRX-USD",
  BTC: "BTC-USD",
};

const MAX_ROWS = 400;

export class ProviderError extends Error {}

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
    throw new ProviderError(detail || "Etherscan request rejected");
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
    throw new ProviderError(detail || "Balance lookup failed");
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

async function fetchEvm(chain: EvmChain, address: string): Promise<LiveWalletPayload> {
  const apiKey = process.env["ETHERSCAN_API_KEY"];
  if (!apiKey) throw new ProviderError("ETHERSCAN_API_KEY is not configured");
  const chainId = EVM_CHAIN_ID[chain];
  const asset = NATIVE_ASSET[chain];
  const page = { page: "1", offset: String(MAX_ROWS), sort: "desc" };

  const [balance, normal, internal, token, price] = await Promise.all([
    etherscanBalance(chainId, apiKey, address),
    etherscan(chainId, apiKey, { module: "account", action: "txlist", address, ...page }),
    etherscan(chainId, apiKey, { module: "account", action: "txlistinternal", address, ...page }).catch(
      () => [],
    ),
    etherscan(chainId, apiKey, { module: "account", action: "tokentx", address, ...page }).catch(
      () => [],
    ),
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
    truncated: normal.length >= MAX_ROWS || token.length >= MAX_ROWS,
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

async function fetchTron(address: string): Promise<LiveWalletPayload> {
  const [account, native, trc20, price] = await Promise.all([
    trongrid(`/v1/accounts/${address}`),
    trongrid(`/v1/accounts/${address}/transactions?limit=200&order_by=block_timestamp,desc`),
    trongrid(`/v1/accounts/${address}/transactions/trc20?limit=200&order_by=block_timestamp,desc`),
    spotPrice("TRX"),
  ]);

  const accData = (account["data"] as { balance?: number }[] | undefined)?.[0];
  const balance = (accData?.balance ?? 0) / 1e6;

  const nativeRows = (native["data"] as TronNativeTx[] | undefined) ?? [];
  const trcRows = (trc20["data"] as TronTrc20Tx[] | undefined) ?? [];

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
    truncated: nativeRows.length >= 200 || trcRows.length >= 200,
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
const BTC_MAX_TX = 50; // one page of the public API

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
  const [info, txs, price] = await Promise.all([
    btc<BtcAddress>(`/address/${address}`),
    btc<BtcTx[]>(`/address/${address}/txs`),
    spotPrice("BTC"),
  ]);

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
        }
      }
    } else if (received > 0) {
      // Inbound: attribute to the largest funding input address.
      const senders = new Map<string, number>();
      for (const i of vin) {
        const a = i.prevout?.scriptpubkey_address;
        if (!a || a === me) continue;
        senders.set(a, (senders.get(a) ?? 0) + (i.prevout?.value ?? 0));
      }
      const top = [...senders.entries()].sort((a, b) => b[1] - a[1])[0];
      transfers.push({
        hash,
        ts,
        from: top?.[0] ?? "coinbase",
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
    truncated: (stats.tx_count ?? 0) > txs.length || txs.length >= BTC_MAX_TX,
    fetchedAt: new Date().toISOString(),
    explorer: `${EXPLORER.Bitcoin}/address/${address}`,
  };
}

export async function fetchWallet(chain: LiveChain, address: string): Promise<LiveWalletPayload> {
  if (chain === "Tron") return fetchTron(address);
  if (chain === "Bitcoin") return fetchBitcoin(address);
  return fetchEvm(chain, address);
}
