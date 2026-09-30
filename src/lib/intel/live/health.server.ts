import type { ChainHealth } from "./health.functions";
import type { LiveChain } from "./types";

const EVM: { chain: LiveChain; id: number; provider: string }[] = [
  { chain: "Ethereum", id: 1, provider: "etherscan-v2" },
  { chain: "BNB Chain", id: 56, provider: "etherscan-v2" },
  { chain: "Polygon", id: 137, provider: "etherscan-v2" },
];

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T | null; err?: string }> {
  const t0 = Date.now();
  try {
    const value = await fn();
    return { ms: Date.now() - t0, value };
  } catch (e) {
    return { ms: Date.now() - t0, value: null, err: e instanceof Error ? e.message : "failed" };
  }
}

function classify(ms: number, ok: boolean): ChainHealth["status"] {
  if (!ok) return "OFFLINE";
  return ms > 1500 ? "DEGRADED" : "CONNECTED";
}

export async function probeChains(): Promise<ChainHealth[]> {
  const key = process.env["ETHERSCAN_API_KEY"];
  const tronKey = process.env["TRONGRID_API_KEY"];
  const solRpc = process.env["SOLANA_RPC_URL"] || "https://api.mainnet-beta.solana.com";
  const opts = { signal: AbortSignal.timeout(10_000) };

  // Free Etherscan keys rate-limit bursts, so probe the EVM chains in sequence.
  const evmProbes = (async () => {
    const out: ChainHealth[] = [];
    for (const c of EVM) {
      const r = await timed(async () => {
        if (!key) throw new Error("ETHERSCAN_API_KEY missing");
        const call = async () => {
          const res = await fetch(
            `https://api.etherscan.io/v2/api?chainid=${c.id}&module=proxy&action=eth_blockNumber&apikey=${key}`,
            opts,
          );
          return (await res.json()) as { result?: string };
        };
        let j = (await call()) as { result?: string; message?: string };
        if (!j.result?.startsWith("0x")) {
          await new Promise((res) => setTimeout(res, 900));
          j = (await call()) as { result?: string; message?: string };
        }
        if (!j.result?.startsWith("0x")) {
          const detail = typeof j.result === "string" ? j.result : (j.message ?? "");
          throw new Error(
            detail.includes("Free API access")
              ? "not included in the current Etherscan API plan"
              : detail || "no block height returned",
          );
        }
        return parseInt(j.result, 16);
      });
      out.push({
        chain: c.chain,
        status: classify(r.ms, r.value !== null),
        latency: r.ms,
        provider: c.provider,
        height: r.value ?? 0,
        detail: r.err ?? "chain tip reachable",
      });
      await new Promise((res) => setTimeout(res, 250));
    }
    return out;
  })();


  const tron = timed(async () => {
    if (!tronKey) throw new Error("TRONGRID_API_KEY missing");
    const res = await fetch("https://api.trongrid.io/wallet/getnowblock", {
      method: "POST",
      headers: { "TRON-PRO-API-KEY": tronKey, "content-type": "application/json" },
      body: "{}",
      ...opts,
    });
    const j = (await res.json()) as { block_header?: { raw_data?: { number?: number } } };
    const n = j.block_header?.raw_data?.number;
    if (!n) throw new Error("no block height returned");
    return n;
  }).then(
    (r) =>
      ({
        chain: "Tron",
        status: classify(r.ms, r.value !== null),
        latency: r.ms,
        provider: "trongrid",
        height: r.value ?? 0,
        detail: r.err ?? "chain tip reachable",
      }) satisfies ChainHealth,
  );

  const btc = timed(async () => {
    const res = await fetch("https://mempool.space/api/blocks/tip/height", opts);
    return Number(await res.text());
  }).then(
    (r) =>
      ({
        chain: "Bitcoin",
        status: classify(r.ms, !!r.value),
        latency: r.ms,
        provider: "mempool.space",
        height: r.value ?? 0,
        detail: r.err ?? "chain tip reachable",
      }) satisfies ChainHealth,
  );

  const sol = timed(async () => {
    const res = await fetch(solRpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }),
      ...opts,
    });
    const j = (await res.json()) as { result?: number };
    if (!j.result) throw new Error("no slot returned");
    return j.result;
  }).then(
    (r) =>
      ({
        chain: "Solana",
        status: classify(r.ms, !!r.value),
        latency: r.ms,
        provider: new URL(solRpc).host,
        height: r.value ?? 0,
        detail: r.err ?? "slot reachable",
      }) satisfies ChainHealth,
  );

  const publicAml = timed(async () => {
    const { fetchPublicAmlHealth, fetchPublicAmlStats } = await import("./publicaml.server");
    const [health, stats] = await Promise.all([fetchPublicAmlHealth(), fetchPublicAmlStats()]);
    // Require an explicit POSITIVE signal (ok === true, or status "ok"/
    // "healthy") rather than merely the absence of a negative one. The
    // previous check only threw when `ok` was literally `false` or
    // `status` was a string other than "ok"/"healthy" — so a malformed or
    // empty response (`{}`, or a body that failed to parse as JSON and
    // came back as `{}`/undefined fields) had `ok === undefined` and
    // `status === undefined`, tripped neither branch, and was silently
    // reported healthy.
    const explicitlyOk = health.ok === true || health.status === "ok" || health.status === "healthy";
    if (!explicitlyOk) {
      throw new Error(typeof health.status === "string" ? health.status : "malformed or empty health response");
    }
    return stats;
  }).then((r) => {
    const stats = r.value;
    const coverage =
      stats && typeof stats["clusters"] === "number" ? `${(stats["clusters"] as number).toLocaleString()} clusters indexed` : undefined;
    return {
      chain: "PublicAML",
      status: classify(r.ms, r.value !== null),
      latency: r.ms,
      provider: "intelapi.publicaml.org",
      height: 0,
      detail: r.err ?? coverage ?? "attribution dataset reachable",
    } satisfies ChainHealth;
  });

  const [evm, ...rest] = await Promise.all([evmProbes, btc, tron, sol, publicAml]);
  return [...evm, ...rest];
}
