/**
 * Typed client for PublicAML (https://publicaml.org), a free, no-signup
 * blockchain AML intelligence API covering Bitcoin, Ethereum, BNB Chain
 * (their "bsc") and Tron. Base URL and endpoint shapes below were confirmed
 * live against the service's own reference (https://publicaml.org/api/) and
 * its OpenAPI description before this client was written.
 *
 * Every request goes through a shared POST/GET helper with a 20s timeout and
 * one retry on network failure, a timeout, or a 5xx/429 response. Nothing
 * here throws for an ordinary "not found" result — callers get an empty
 * array/undefined and decide whether that counts as a fallback trigger.
 *
 * No API key is required for the documented free tier (1,000 req/hour
 * anonymous); an optional PUBLICAML_API_KEY raises the limit and is sent as
 * `X-API-Key` when present. Key issuance no longer requires going through
 * PublicAML's team: self-serve sign-in/key creation is at
 * https://publicaml.org/signin-code/ (email -> 6-digit code -> Dashboard ->
 * API Usage -> Create key; up to 5 active keys per account).
 *
 * PublicAML sends no RateLimit-* or Retry-After headers on success, so there
 * is nothing to pace a client against ahead of time — confirmed directly with
 * PublicAML (2026-09-22): on a keyed account they ran 100-address /v1/enrich
 * batches back to back and 203 sequential /v1/counterparties calls without a
 * single 429. The pacing/backoff logic below is kept as a safety net for the
 * anonymous tier and for whatever undocumented limit does exist, but it is
 * deliberately no longer tuned as if the limit were tight.
 */

import { categoryBaselineRisk, correctRoleByName, isCustodialCategory, isCustodialName, kycForType } from "../custodial";
import type { LiveChain } from "./types";
import type { AddressRole, KnownAddress } from "../known-addresses-types";
import type { EntityType } from "../types";

const BASE_URL = "https://intelapi.publicaml.org";

/** Chains PublicAML's own dataset covers today. Confirmed against the
 *  service's live API reference (publicaml.org/api/): the chain parameter
 *  is these uppercase short codes, NOT full lowercase names — every prior
 *  version of this client sent "ethereum"/"bitcoin"/"bsc"/"tron" and had
 *  every request silently rejected as a result. */
export type PublicAmlChain = "BTC" | "ETH" | "BSC" | "TRON";

const CHAIN_MAP: Partial<Record<LiveChain, PublicAmlChain>> = {
  Bitcoin: "BTC",
  Ethereum: "ETH",
  "BNB Chain": "BSC",
  Tron: "TRON",
};

export function toPublicAmlChain(chain: LiveChain): PublicAmlChain | null {
  return CHAIN_MAP[chain] ?? null;
}

export function isPublicAmlChain(chain: LiveChain): boolean {
  return toPublicAmlChain(chain) !== null;
}

export class PublicAmlError extends Error {}

function apiKey(): string | undefined {
  return process.env["PUBLICAML_API_KEY"] || undefined;
}

/** A RateLimitError carries the seconds the server asked us to wait (from a
 *  Retry-After header), when it sent one. */
class RateLimitError extends PublicAmlError {
  constructor(message: string, public retryAfterSec?: number) {
    super(message);
  }
}

/**
 * All PublicAML calls in this app funnel through this module. This queue
 * used to pace at ~1 req/sec on the theory that the free anonymous tier's
 * burst limit was tight; PublicAML has since confirmed (see header comment)
 * that a keyed account handled 100-address batches and 200+ sequential
 * calls back to back with zero 429s — 1 req/sec was far more conservative
 * than anything they could trigger. Serialize every request behind a single
 * queue with a small minimum gap so calls from one wide trace don't fire
 * literally simultaneously, without artificially throttling a workload
 * PublicAML has shown their API can absorb.
 */
const MIN_GAP_MS = 250;
let queue: Promise<void> = Promise.resolve();
let lastCallAt = 0;

function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = Math.max(0, lastCallAt + MIN_GAP_MS - Date.now());
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
  });
  queue = run.catch(() => undefined);
  return run.then(fn);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
  timeoutMs = 20_000,
  maxAttempts = 3,
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  const key = apiKey();
  if (key) headers["X-API-Key"] = key;
  if (method === "POST") headers["content-type"] = "application/json";

  const attempt = async () => {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    if (res.status === 429 || res.status >= 500) {
      const retryAfterHeader = res.headers.get("retry-after");
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : undefined;
      throw new RateLimitError(
        `PublicAML ${path} responded ${res.status}`,
        Number.isFinite(retryAfterSec) ? retryAfterSec : undefined,
      );
    }
    if (!res.ok) {
      // 400/401/404/422 are informative, not transient — surface once, no retry.
      let detail = `PublicAML ${path} responded ${res.status}`;
      try {
        const j = (await res.json()) as { message?: string; detail?: string };
        detail = j.message ?? j.detail ?? detail;
      } catch {
        /* body wasn't JSON; keep the generic detail */
      }
      throw new PublicAmlError(detail);
    }
    return (await res.json()) as T;
  };

  // Up to `maxAttempts` tries, with backoff on 429/5xx: the server's own
  // Retry-After when it sends one, otherwise an increasing default delay. A
  // plain timeout (the endpoint just took too long, e.g. a heavier cluster-
  // mappings query) also gets a retry with a short pause, since it's
  // usually a transient slow response rather than a permanent failure.
  // Every attempt — including retries — goes back through the shared queue
  // so a retry from one call can't jump ahead of other pending requests.
  // Callers doing best-effort enrichment (cluster propagation) pass a lower
  // maxAttempts so a call the free tier is rate-limiting hard fails fast
  // instead of burning the whole trace's time budget on retries.
  //
  // The Retry-After wait used to be capped at 6s. In practice PublicAML's
  // free tier appears to trip a per-minute burst budget partway through a
  // wide multi-hop trace, and once tripped its own Retry-After (or the
  // absence of one, meaning "back off and try later") calls for a real
  // cooldown — 6s was nowhere near long enough, so every retry just re-hit
  // the same 429 and the whole rest of the trace came back unattributed
  // even though maxAttempts had "used up" its retries. Capping at 20s
  // instead gives a rate-limited call an actual chance to succeed on retry,
  // at the cost of a slower per-node lookup only when the limit has already
  // been hit — a fast trace that never trips the limit is unaffected.
  let lastErr: unknown;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await schedule(attempt);
    } catch (e) {
      lastErr = e;
      const isTimeout = e instanceof Error && e.name === "TimeoutError";
      if (!(e instanceof RateLimitError) && !isTimeout) throw e;
      if (i < maxAttempts - 1) {
        const backoffMs = e instanceof RateLimitError ? Math.min((e.retryAfterSec ?? 4 * (i + 1)) * 1000, 20_000) : 1000;
        await sleep(backoffMs);
      }
    }
  }
  throw lastErr;
}

function post<T>(
  path: string,
  body: Record<string, unknown>,
  timeoutMs?: number,
  maxAttempts?: number,
): Promise<T> {
  return request<T>("POST", path, body, timeoutMs, maxAttempts);
}

function get<T>(path: string, query?: Record<string, string | undefined>): Promise<T> {
  const qs = query
    ? "?" +
      Object.entries(query)
        .filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length > 0)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join("&")
    : "";
  return request<T>("GET", `${path}${qs}`);
}

/* ------------------------------------------------------------------ */
/* Response shapes — kept defensive (optional fields) since PublicAML's     */
/* full field-level schema for /v1/entities and /v1/cluster-mappings is not */
/* fully published; every consumer here treats missing fields as absent.    */
/* ------------------------------------------------------------------ */

/** Real per-transaction fields from /v1/address-transactions. Note there is
 *  no tx hash or per-tx timestamp here — PublicAML's history endpoint is not
 *  evidence-grade, so it is used only as a coverage signal, never to build
 *  this app's transfer list (that still comes from the direct chain
 *  provider, which does carry a real hash and timestamp). */
export interface PublicAmlTransaction {
  block_number: string;
  counterparty: string;
  amount_raw: string;
  decimals: number;
  direction: "in" | "out";
}

export interface AddressTransactionsResponse {
  address: string;
  chain: string;
  count: number;
  limit: number;
  offset: number;
  has_more: boolean;
  plan?: string;
  transactions: PublicAmlTransaction[];
}

export interface PublicAmlCounterpartyToken {
  symbol: string;
  token: string;
  decimals: number;
  received: number;
  received_tx_count: number;
  sent: number;
  sent_tx_count: number;
}

export interface PublicAmlCounterparty {
  address: string;
  label?: string | null;
  category?: string | null;
  kind?: string;
  kind_reason?: string;
  tx_count: number;
  received_usd?: number;
  sent_usd?: number;
  first_ts?: number;
  last_ts?: number;
  tokens?: PublicAmlCounterpartyToken[];
  /** Undocumented on the reference page's counterparty example, but kept
   *  optional in case the live API includes it for a sanctioned entity. */
  sanctioned?: boolean;
}

export interface CounterpartiesResponse {
  wallet_address: string;
  chain: string;
  counterparties: PublicAmlCounterparty[];
}

export interface PublicAmlEnrichEntity {
  wallet_address: string;
  chain: string;
  label?: string | null;
  category?: string | null;
  /** Per PublicAML: explains what `category` is actually resting on — a
   *  direct label on this exact address vs. inherited from the cluster it
   *  belongs to. */
  category_basis?: string | null;
  cluster_id?: string | null;
  /** The cluster block PublicAML's own address pages are built from — no
   *  separate /v1/entities + /v1/cluster-mappings call needed to get this,
   *  it rides along on every /v1/enrich response. `kind` distinguishes a
   *  real ownership cluster from a shared deposit/community hub; `basis`
   *  explains how the cluster was formed. Per PublicAML directly: cluster_id
   *  alone is NOT proof of common ownership (they have community clusters
   *  with 500k+ unrelated addresses) — always gate on `kind`/`cluster_size`
   *  before treating same-cluster as same-entity. */
  cluster?: {
    cluster_id?: string;
    kind?: string;
    basis?: string;
    cluster_size?: number;
  } | null;
  aml_score: number;
  /** Seen in the service's own documented example for a sanctioned entity;
   *  not listed in the generic schema table, so still treated as optional. */
  sanctioned?: boolean | null;
  aml_score_breakdown?: {
    direct_exposure?: number;
    indirect_exposure?: number;
    exposure_direction?: string;
    propagated_sources?: { category?: string; source?: string; hops?: number; score?: number }[];
  };
}

export interface EnrichResponse {
  entities: PublicAmlEnrichEntity[];
  not_found?: { wallet_address: string; chain: string; reason?: string }[];
}

/** Real schema per publicaml.org/api/entities/. Note there is no free-text
 *  "label"/name field here — only a machine category, confidence, and
 *  cluster size. A human-readable name still has to come from /v1/enrich's
 *  `label`, which this app then propagates to every address /v1/cluster-
 *  mappings reports for the same entity_id. */
export interface PublicAmlEntityProfile {
  entity_id: string;
  cluster_id?: string;
  chain?: string;
  cluster_type?: string;
  category?: string | null;
  category_confidence?: number | null;
  confidence?: number | null;
  member_count?: number;
  cluster_size?: number;
}

export interface EntitiesResponse {
  entities: PublicAmlEntityProfile[];
  not_found?: unknown[];
}

export interface PublicAmlClusterWallet {
  wallet_address: string;
  chain: string;
  mapping_type: string;
  confidence?: number;
  first_block?: number | null;
  last_block?: number | null;
}

export interface PublicAmlClusterMapping {
  entity_id: string;
  chain: string;
  cluster_type?: string;
  total_wallets?: number;
  returned?: number;
  next_cursor?: string | null;
  wallets: PublicAmlClusterWallet[];
}

export interface ClusterMappingsResponse {
  mappings: PublicAmlClusterMapping[];
  not_found?: unknown[];
}

export interface AddressFlowsResponse {
  address: string;
  chain: string;
  flows?: unknown;
}

export interface FeedStatsResponse {
  cached?: boolean;
  updated_at?: string;
  sanctions?: { listed?: unknown[]; delisting?: unknown[] };
  [k: string]: unknown;
}

export interface RiskLabelEntry {
  label_id: number;
  label: string;
  category: string;
  category_name?: string;
  risk_score: number;
}

export interface RiskLabelsResponse {
  labels: RiskLabelEntry[];
  categories?: unknown[];
  total?: number;
  source?: "postgres" | "builtin";
}

export interface HealthResponse {
  status?: string;
  ok?: boolean;
  label_cache_age_seconds?: number;
  [k: string]: unknown;
}

export interface StatsResponse {
  chain?: string;
  clusters?: number;
  labelled_entities?: number;
  sanction_seeds?: number;
  [k: string]: unknown;
}

/* ------------------------------------------------------------------ */
/* Endpoints                                                             */
/* ------------------------------------------------------------------ */

export function fetchAddressTransactions(
  chain: PublicAmlChain,
  address: string,
  opts: { limit?: number; offset?: number; since?: string | number } = {},
): Promise<AddressTransactionsResponse> {
  return post("/v1/address-transactions", {
    address,
    chain,
    limit: opts.limit ?? 100,
    offset: opts.offset ?? 0,
    ...(opts.since !== undefined ? { since: opts.since } : {}),
  });
}

/** Every counterparty "kind" PublicAML classifies, per its own reference —
 *  passed explicitly because the endpoint 400s on a bare wallet_address +
 *  chain body: it requires at least one of filter[]/category/kinds[]. */
const ALL_COUNTERPARTY_KINDS = [
  "personal",
  "venue",
  "hub",
  "deposit_wallet",
  "contract",
  "mint_burn",
  "unknown",
];

export function fetchCounterparties(
  chain: PublicAmlChain,
  address: string,
  opts: { limit?: number } = {},
): Promise<CounterpartiesResponse> {
  return post("/v1/counterparties", {
    wallet_address: address,
    chain,
    kinds: ALL_COUNTERPARTY_KINDS,
    limit: opts.limit ?? 50,
  });
}

/** Hard server-side cap per PublicAML, confirmed live: address #101 in a
 *  single /v1/enrich call gets the whole request rejected with
 *  "batch_limit_exceeded: max 100 addresses per request". A key does not
 *  raise this. Callers must chunk at or under this. */
export const PUBLICAML_ENRICH_MAX_BATCH = 100;

export function fetchEnrich(
  addresses: { wallet_address: string; chain: PublicAmlChain }[],
  opts: { include?: ("aml_score" | "category")[] } = {},
): Promise<EnrichResponse> {
  return post("/v1/enrich", {
    addresses,
    // Per PublicAML directly: requesting aml_score pulls from a materially
    // heavier store than category/label alone — dropping it from a bulk
    // screening job took them from 50 to 1,570 addresses/minute. Callers
    // that only need the label/category for graph display (i.e. every
    // traced address except the risk-scoring subject) should pass
    // include: ["category"] explicitly rather than relying on this default.
    // "counterparties" used to be requested here too but nothing in this
    // client ever reads it off the response — dropped as dead weight that
    // was only slowing every call down.
    include: opts.include ?? ["aml_score", "category"],
    top_n: 5,
  });
}

// Cluster expansion (entities + cluster-mappings) used to propagate a label
// found on one address in a cluster to every other member address, as a way
// to explain wallets that resolved on PublicAML's own site but came back
// unattributed here. Per PublicAML directly, this was the wrong fix: /v1/
// enrich already returns label, category, category_basis and a cluster
// block (kind/basis/cluster_size) per address — the same data their own
// address pages are built from, with no cluster expansion involved. provider
// .server.ts's attributeViaPublicAml() now reads that cluster block straight
// off /v1/enrich instead of calling these two endpoints. They're kept here
// (unused by this app for now) since they're still valid, documented
// endpoints — just not the right tool for the "why is this unattributed"
// problem they were being used for. If some future caller does need real
// cluster-member enumeration, note PublicAML's explicit warning:
// cluster_id is NOT proof of common ownership (they have community clusters
// with 500k+ unrelated addresses) — always check cluster_size and kind
// before treating same-cluster as same-entity.
export function fetchEntities(entityIds: string[]): Promise<EntitiesResponse> {
  return post("/v1/entities", { entity_ids: entityIds }, 20_000, 3);
}

export function fetchClusterMappings(
  entityIds: string[],
  limit = 100,
): Promise<ClusterMappingsResponse> {
  return post("/v1/cluster-mappings", { entity_ids: entityIds, limit }, 20_000, 3);
}

/** Ethereum-only per PublicAML's own documentation. */
export function fetchAddressFlows(address: string): Promise<AddressFlowsResponse> {
  return post("/v1/address-flows", { address, chain: "ethereum" });
}

export function fetchFeedStats(): Promise<FeedStatsResponse> {
  return get("/v1/feed-stats");
}

// /v1/risk-labels is a static reference list (label -> FATF category ->
// baseline risk score) that does not change mid-trace, yet
// attributeViaPublicAml() in provider.server.ts calls fetchRiskLabels() once
// per node it attributes — up to maxAddresses (30) identical, wasted calls
// for a single multi-hop trace, competing for the same free-tier rate-limit
// budget as the actually-useful counterparty/enrich/cluster calls. Cache it
// in-memory per category for a few minutes so only the first call in a
// trace (or the first since the cache went stale) hits the network.
const RISK_LABELS_TTL_MS = 5 * 60_000;
const riskLabelsCache = new Map<string, { at: number; value: Promise<RiskLabelsResponse> }>();

export function fetchRiskLabels(category?: string): Promise<RiskLabelsResponse> {
  const key = category ?? "";
  const hit = riskLabelsCache.get(key);
  if (hit && Date.now() - hit.at < RISK_LABELS_TTL_MS) return hit.value;
  const value = get<RiskLabelsResponse>("/v1/risk-labels", { category }).catch((e) => {
    riskLabelsCache.delete(key); // don't cache a failure
    throw e;
  });
  riskLabelsCache.set(key, { at: Date.now(), value });
  return value;
}

export function fetchPublicAmlHealth(): Promise<HealthResponse> {
  return get("/health");
}

export function fetchPublicAmlStats(address?: string, chain?: PublicAmlChain): Promise<StatsResponse> {
  return get("/stats", { address, chain });
}

/* ------------------------------------------------------------------ */
/* Category → app taxonomy mapping                                      */
/* ------------------------------------------------------------------ */

/** Categories that name a token/contract standard rather than a
 *  wallet-owning entity (e.g. WETH showing up as a "token" hop in a trace).
 *  These should never become a VASP/attribution tag — there's no operator
 *  to subpoena behind a token contract, and tagging one risks a false
 *  "servable nearest VASP" match. */
export function isNonEntityCategory(category: string | null | undefined): boolean {
  const c = (category ?? "").toLowerCase();
  // Substring match, like every other category classifier in this file
  // (categoryToRole, categoryToEntityType) — an exact-equality check here
  // would miss a compound category PublicAML returns (e.g. "ERC20 Token",
  // "native_asset"), silently letting a token/contract address through as
  // if it were a real attributed entity with an operator to subpoena.
  return c.includes("token") || c.includes("native") || c.includes("asset");
}

/** PublicAML sometimes labels an address with a warning describing it as
 *  spam/dust rather than naming a real entity — e.g. "Address-poisoning
 *  target — no real funds; 3 spam/impersonator token transfer(s). Amounts
 *  shown on explorers are fake tokens." The label text says outright that
 *  there is no real entity or economic relationship here (the attacker
 *  planted a lookalike address to trick a human copying from history; the
 *  "transfer" moved a worthless self-minted token, not real funds). Without
 *  this check, categoryToRole()'s catch-all default ("hot" — a custodial
 *  exchange contact, since PublicAML normally only labels addresses it has
 *  real attribution for) let these outrank genuine VASPs as the "nearest
 *  VASP" candidate, and categoryToEntityType() defaulted to "VASP" — neither
 *  of which threatOf() recognizes as a threat, so it also never showed up as
 *  a risk signal. Treated as a non-entity, same as isNonEntityCategory(),
 *  rather than reclassified as a scam/threat entity: PublicAML is not
 *  vouching that the SENDER of the poisoning attempt is who they're
 *  impersonating, and the "attacker" address itself isn't reliably
 *  identified by this text either — it's simply not real attribution
 *  evidence about who the subject wallet actually transacted with. */
export function isSpamOrPoisoningLabel(label: string | null | undefined): boolean {
  const l = (label ?? "").toLowerCase();
  return (
    l.includes("no real funds") ||
    l.includes("fake token") ||
    l.includes("address-poisoning") ||
    l.includes("address poisoning") ||
    l.includes("spam/impersonator") ||
    l.includes("dust attack") ||
    l.includes("dust-attack")
  );
}

/** Maps PublicAML's free-text category to this app's role/type taxonomy.
 *  Unknown categories fall back to a generic VASP "hot wallet" contact
 *  rather than being dropped, since PublicAML only labels an address when
 *  it has some attribution for it. `kind` (from /v1/counterparties —
 *  personal/venue/hub/deposit_wallet/contract/mint_burn/unknown) refines
 *  custodial-vs-not when the category alone is ambiguous. */
export function categoryToRole(
  category: string | null | undefined,
  sanctioned: boolean | null | undefined,
  kind?: string | null,
): AddressRole {
  const c = (category ?? "").toLowerCase();
  const k = (kind ?? "").toLowerCase();
  if (sanctioned) return "sanctioned";
  if (c.includes("mixer") || c.includes("tumbler")) return "mixer";
  if (c.includes("bridge") || c.includes("crosschain") || c.includes("cross-chain") || c.includes("interoperability"))
    return "bridge";
  if (
    c.includes("swap") ||
    c.includes("dex") ||
    // "Decentralized Exchange" (spelled out) contains neither "dex" nor
    // "swap", so without this it fell through to the generic cex/exchange
    // default below and got tagged as a custodial hot wallet.
    c.includes("decentralized") ||
    c.includes("aggregator") ||
    c.includes("nft") ||
    c.includes("yield") ||
    c.includes("derivative") ||
    c.includes("defi") ||
    c.includes("lending") ||
    c.includes("protocol") ||
    c.includes("scaling") // e.g. "blockchain scaling" (POA Network): non-custodial infra, not a VASP.
  )
    return "defi";
  // Threat labels get their own non-custodial role — previously "hot", which
  // made a scam/darknet address eligible as an exchange disclosure route.
  // Checked before otc/deposit so e.g. a "scam deposit" kind can't read as a
  // custodial deposit wallet.
  if (c.includes("darknet") || c.includes("scam") || c.includes("fraud") || c.includes("ransomware")) return "illicit";
  if (c.includes("otc") || c.includes("desk")) return "otc";
  if (c.includes("deposit") || k === "deposit_wallet") return "deposit";
  // "cex"/"exchange" and anything else PublicAML chose to label: a
  // contract-kind hit is non-custodial infra, everything else defaults to a
  // custodial hot wallet contact.
  if (k === "contract") return "defi";
  return "hot";
}

export function categoryToEntityType(category: string | null | undefined, sanctioned: boolean | null | undefined): EntityType {
  const c = (category ?? "").toLowerCase();
  if (sanctioned) return "Sanctioned";
  if (c.includes("mixer") || c.includes("tumbler")) return "Mixer";
  if (c.includes("bridge") || c.includes("crosschain") || c.includes("cross-chain") || c.includes("interoperability"))
    return "Bridge";
  if (
    c.includes("defi") ||
    c.includes("swap") ||
    c.includes("dex") ||
    c.includes("decentralized") ||
    c.includes("nft") ||
    c.includes("yield") ||
    c.includes("derivative") ||
    c.includes("lending") ||
    c.includes("protocol") ||
    c.includes("scaling")
  )
    return "DeFi";
  // Threat types before OTC, matching categoryToRole's order, so an "illicit"
  // role always carries a threat type that threatOf() recognises.
  if (c.includes("ransomware")) return "Ransomware";
  if (c.includes("darknet")) return "Darknet";
  if (c.includes("scam") || c.includes("fraud")) return "Scam";
  if (c.includes("otc")) return "OTC";
  // "wallet" alone (personal wallet, wallet app) is NOT an exchange.
  if ((c.includes("cex") || c.includes("exchange") || c.includes("vasp") || c.includes("custod")) && !c.includes("decentral")) return "Exchange";
  return "VASP";
}

/**
 * Builds a synthetic KnownAddress from a PublicAML label/category result, in
 * the same shape the curated known-address registry uses, so it can be
 * merged into the existing attribution lookup path without any change to
 * how the graph, typology or scoring code consumes it.
 */
export function toKnownAddress(
  label: string,
  category: string | null | undefined,
  riskScore: number | null | undefined,
  sanctioned: boolean | null | undefined,
  confidence: number | null | undefined,
  chain: LiveChain,
  kind?: string | null,
): KnownAddress {
  // A label the category alone would default to "custodial hot wallet"
  // (e.g. "ERC1967Proxy", "Mayan Finance") is corrected from its name, so
  // contracts and protocols can never be picked as the nearest VASP.
  let corrected = correctRoleByName({
    name: label,
    type: categoryToEntityType(category, sanctioned),
    role: categoryToRole(category, sanctioned, kind),
  });
  // An unrecognised category (gambling, mining, payment processor, personal
  // wallet…) used to fall through to "custodial hot wallet / VASP", which
  // made it eligible as the nearest VASP. Only a category or name that
  // positively says "exchange" keeps the custodial role now.
  if (
    (corrected.role === "hot" || corrected.role === "deposit") &&
    corrected.type !== "Sanctioned" &&
    !isCustodialCategory(category) &&
    !isCustodialName(label) &&
    !(category ?? "").toLowerCase().includes("deposit")
  ) {
    corrected = { ...corrected, role: "unknown", type: "Unknown" };
  }
  return {
    name: label,
    entityId: `publicaml:${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)}`,
    type: corrected.type,
    role: corrected.role,
    // No measured aml score → category baseline (not a measurement), instead
    // of a flat 55 for every label type.
    risk: riskScore ?? categoryBaselineRisk(corrected.type),
    // Only exchanges/VASPs get PARTIAL KYC; everything else holds none.
    kyc: kycForType(corrected.type),
    source: "PublicAML live dataset",
    confidence: (confidence ?? 0) >= 0.8 ? "high" : "medium",
    chain,
  };
}
