import { supabase } from "@/integrations/supabase/client";
import type { BuiltLiveCase } from "./live/build";
import type { Investigation, Transaction, VaspRequest } from "./types";
import type { Json } from "@/integrations/supabase/types";
import { lookupKnown } from "./known-addresses";

/**
 * Case store. Every traced case, its transactions, notes, requests and
 * alert acknowledgements live in the unit's central database, so any officer
 * on any machine sees the same caseload. Transactions are stored row-per-
 * transfer and indexed, so case volume is not bounded by browser storage.
 */

export interface StoredNote {
  id: string;
  author: string;
  time: string;
  body: string;
}

const TX_PAGE = 1000;

/**
 * Per-case ledger sample pulled into the browser for graphing and derivation.
 * The complete ledger stays in the database and is queried page-by-page by the
 * transaction explorer, so browser memory does not bound case size.
 */
export const ANALYSIS_SAMPLE = 400;

type CaseRow = {
  id: string;
  payload: unknown;
  updated: string;
};

/** Case payload without transactions — those live in their own table. */
type CasePayload = Omit<BuiltLiveCase, "transactions">;

export async function saveCase(built: BuiltLiveCase): Promise<void> {
  const { transactions, ...payload } = built;
  const inv = built.investigation;
  const { error } = await supabase.from("cases").upsert({
    id: inv.id,
    chain: inv.chain,
    primary_wallet: inv.primaryWallet,
    status: inv.status,
    priority: inv.priority,
    investigator: inv.investigator,
    opened: inv.opened,
    updated: inv.updated,
    amount_usd: inv.amountUsd,
    payload: payload as unknown as Json,
  });
  if (error) throw new Error(error.message);

  await supabase.from("case_transactions").delete().eq("case_id", inv.id);
  const rows = transactions.map((t) => ({
    case_id: inv.id,
    tx_id: t.id,
    hash: t.hash,
    ts: t.timestamp,
    direction: t.direction,
    from_address: t.from,
    to_address: t.to,
    counterparty: t.counterparty,
    counterparty_label: t.counterpartyLabel,
    amount: t.amount,
    asset: t.asset,
    usd: t.usd,
    block: t.block,
    chain: t.chain,
    risk: t.risk,
    entity: t.entity,
    vasp: t.vasp,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error: txError } = await supabase
      .from("case_transactions")
      .insert(rows.slice(i, i + 500));
    if (txError) throw new Error(txError.message);
  }
}

/** True when a case with this id is already stored — used by the create
 *  path so a new trace never silently overwrites a different case. */
export async function caseExists(id: string): Promise<boolean> {
  const { data, error } = await supabase.from("cases").select("id").eq("id", id).limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

function rowToTransaction(r: Record<string, unknown>, caseId: string): Transaction {
  const chain = String(r["chain"]) as Transaction["chain"];
  const counterparty = String(r["counterparty"]);
  // case_transactions has no columns yet for the full resolved identity
  // (entityId/type/kyc/role) that build.ts now attaches to a freshly-built
  // Transaction — those aren't persisted. Best-effort recovery against the
  // curated registry keeps a case that's been reloaded from the database
  // from regressing to "unattributed" for entities the curated set still
  // knows about; a PublicAML-only attribution won't survive a reload this
  // way (it needs a schema change to persist), but that's no worse than
  // before this fix, and a freshly-traced case in the same session — the
  // common case — gets the full fix via build.ts directly.
  const known = lookupKnown(counterparty, chain);
  return {
    id: String(r["tx_id"]),
    hash: String(r["hash"]),
    caseId,
    timestamp: String(r["ts"]),
    direction: r["direction"] === "OUT" ? "OUT" : "IN",
    from: String(r["from_address"]),
    to: String(r["to_address"]),
    counterparty,
    counterpartyLabel: String(r["counterparty_label"] ?? ""),
    amount: Number(r["amount"] ?? 0),
    asset: String(r["asset"]),
    usd: Number(r["usd"] ?? 0),
    block: Number(r["block"] ?? 0),
    chain,
    risk: Number(r["risk"] ?? 0),
    entity: String(r["entity"] ?? "Unattributed"),
    vasp: (r["vasp"] as string | null) ?? null,
    entityId: known?.entityId ?? null,
    entityType: known?.type ?? null,
    entityKyc: known?.kyc ?? null,
    entityRole: known?.role ?? null,
  };
}

/**
 * Loads the most recent cases plus a bounded, highest-value sample of each
 * case ledger. Full ledgers are queried on demand via `queryTransactions`.
 */
/**
 * Case records only, without ledgers — returns fast so the case list can paint
 * before transfers arrive.
 */
// Was 25: older cases silently vanished from every list, selector and
// dashboard tile while the DB strip showed the true total.
export async function loadCaseShells(limit = 100): Promise<BuiltLiveCase[]> {
  const { data, error } = await supabase
    .from("cases")
    .select("id, payload, updated")
    .order("updated", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);

  return ((data ?? []) as CaseRow[]).map((row) => ({
    ...normaliseCasePayload(row.payload as CasePayload),
    transactions: [],
  }));
}

/** Bounded, highest-value ledger sample per case, keyed by case id. */
export async function loadCaseSamples(ids: string[]): Promise<Record<string, Transaction[]>> {
  const out: Record<string, Transaction[]> = {};
  await Promise.all(
    ids.map(async (id) => {
      const { data, error } = await supabase
        .from("case_transactions")
        .select("*")
        .eq("case_id", id)
        .order("usd", { ascending: false })
        .limit(ANALYSIS_SAMPLE);
      if (error) throw new Error(error.message);
      out[id] = ((data ?? []) as Record<string, unknown>[]).map((r) => rowToTransaction(r, id));
    }),
  );
  return out;
}

export async function loadCases(limit = 100): Promise<BuiltLiveCase[]> {
  const shells = await loadCaseShells(limit);
  if (!shells.length) return [];
  const samples = await loadCaseSamples(shells.map((c) => c.investigation.id));
  return shells.map((c) => ({ ...c, transactions: samples[c.investigation.id] ?? [] }));
}

/**
 * Cases saved before verdict scoring and candidate ranking existed lack those
 * fields. Fill safe defaults on read so no screen has to defend itself.
 */
export function normaliseCasePayload(payload: CasePayload): CasePayload {
  const inv = (payload?.investigation ?? {}) as Investigation;
  const graph = inv.graph ?? { nodes: [], edges: [] };
  const investigation: Investigation = {
    ...inv,
    notes: inv.notes ?? [],
    typologies: (inv.typologies ?? []).map((t) => ({
      ...t,
      evidenceBasis: t.evidenceBasis ?? [],
    })),
    timeline: inv.timeline ?? [],
    crossChain: inv.crossChain ?? [],
    graph: { ...graph, nodes: graph.nodes ?? [], edges: graph.edges ?? [] },
    riskProfile: {
      ...(inv.riskProfile ?? ({} as Investigation["riskProfile"])),
      categories: inv.riskProfile?.categories ?? [],
      factors: (inv.riskProfile?.factors ?? []).map((f) => ({
        ...f,
        source: f.source ?? "Provisional",
        fatfCategory: f.fatfCategory ?? f.category,
      })),
    },
    attributions: (inv.attributions ?? []).map((a) => ({
      ...a,
      evidence: (a.evidence ?? []).map((e) => ({
        ...e,
        source: e.source ?? "Provisional",
        fatfCategory: e.fatfCategory ?? "Transaction patterns",
      })),
      claim: a.claim ?? "interacts_with",
    })),
    vaspCandidates: (inv.vaspCandidates ?? []).map(({ direction, role, ...c }) => ({
      ...c,
      claim: c.claim ?? "interacts_with",
      // Legacy candidates predate direction/role tagging — don't invent them
      // (previously "outbound"/"hot", which made every old contact look
      // servable). Leave unknown and never servable unless the data says so.
      ...(direction ? { direction } : {}),
      ...(role ? { role } : {}),
      servable: c.servable ?? false,
    })),
    verdictType: inv.verdictType ?? "INSUFFICIENT_EVIDENCE",
    verdictReason:
      inv.verdictReason ??
      "This case was traced before verdict scoring was introduced; re-run the trace for a governed verdict.",
  };
  return { ...payload, investigation };
}

export interface TxQuery {
  caseId: string;
  search?: string;
  direction?: "ALL" | "IN" | "OUT";
  minUsd?: number;
  sortKey?: "ts" | "usd" | "risk";
  ascending?: boolean;
  page?: number;
  size?: number;
}

/** Server-side paged, filtered and sorted ledger read — scales to any case size. */
export async function queryTransactions(
  q: TxQuery,
): Promise<{ rows: Transaction[]; total: number }> {
  const size = q.size ?? 50;
  const page = q.page ?? 0;
  let builder = supabase
    .from("case_transactions")
    .select("*", { count: "exact" })
    .eq("case_id", q.caseId);

  if (q.direction && q.direction !== "ALL") builder = builder.eq("direction", q.direction);
  if (q.minUsd) builder = builder.gte("usd", q.minUsd);
  if (q.search?.trim()) {
    const term = `%${q.search.trim().replace(/[%,]/g, "")}%`;
    builder = builder.or(
      [
        `hash.ilike.${term}`,
        `counterparty.ilike.${term}`,
        `counterparty_label.ilike.${term}`,
        `entity.ilike.${term}`,
        `vasp.ilike.${term}`,
        `asset.ilike.${term}`,
      ].join(","),
    );
  }

  const { data, error, count } = await builder
    .order(q.sortKey ?? "ts", { ascending: q.ascending ?? false })
    .range(page * size, page * size + size - 1);
  if (error) throw new Error(error.message);
  return {
    rows: ((data ?? []) as Record<string, unknown>[]).map((r) => rowToTransaction(r, q.caseId)),
    total: count ?? 0,
  };
}

/** Streams an entire case ledger in pages, for CSV/report export. */
export async function fetchAllTransactions(
  caseId: string,
  onPage?: (loaded: number, total: number) => void,
): Promise<Transaction[]> {
  const out: Transaction[] = [];
  let total = 0;
  for (let page = 0; ; page++) {
    const res = await queryTransactions({ caseId, page, size: TX_PAGE, sortKey: "ts" });
    total = res.total;
    out.push(...res.rows);
    onPage?.(out.length, total);
    if (out.length >= total || res.rows.length === 0) break;
  }
  return out;
}

export interface WorkspaceStats {
  cases: number;
  transactions: number;
  total_usd: number;
  high_risk_transactions: number;
  counterparties: number;
  chains: string[];
  last_activity: string | null;
}

export async function workspaceStats(): Promise<WorkspaceStats | null> {
  const { data, error } = await supabase.rpc("workspace_stats");
  if (error) return null;
  return data as unknown as WorkspaceStats;
}

export interface CaseStats {
  transactions: number;
  total_usd: number;
  inflow_usd: number;
  outflow_usd: number;
  counterparties: number;
  high_risk_transactions: number;
  first_seen: string | null;
  last_seen: string | null;
}

export async function caseStats(caseId: string): Promise<CaseStats | null> {
  const { data, error } = await supabase.rpc("case_stats", { p_case_id: caseId });
  if (error) return null;
  return data as unknown as CaseStats;
}

export interface CounterpartyRollup {
  counterparty: string;
  label: string | null;
  entity: string | null;
  vasp: string | null;
  transfers: number;
  total_usd: number;
  top_risk: number;
  last_seen: string;
}

export async function topCounterparties(caseId: string, limit = 20): Promise<CounterpartyRollup[]> {
  const { data, error } = await supabase.rpc("top_counterparties", {
    p_case_id: caseId,
    p_limit: limit,
  });
  if (error) return [];
  return (data ?? []) as unknown as CounterpartyRollup[];
}

export async function deleteCase(id: string): Promise<void> {
  const { error } = await supabase.from("cases").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function updateCaseStatus(
  id: string,
  status: Investigation["status"],
  payload: unknown,
) {
  const { error } = await supabase
    .from("cases")
    .update({
      status,
      updated: new Date().toISOString(),
      payload: payload as Json,
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

/* ---------------- notes ---------------- */

export async function loadNotes(): Promise<Record<string, StoredNote[]>> {
  const { data, error } = await supabase
    .from("case_notes")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  const out: Record<string, StoredNote[]> = {};
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    const caseId = String(r["case_id"]);
    (out[caseId] ??= []).push({
      id: String(r["id"]),
      author: String(r["author"]),
      time: String(r["created_at"]),
      body: String(r["body"]),
    });
  }
  return out;
}

export async function insertNote(caseId: string, author: string, body: string) {
  const { error } = await supabase.from("case_notes").insert({ case_id: caseId, author, body });
  if (error) throw new Error(error.message);
}

/* ---------------- requests ---------------- */

export async function loadRequests(): Promise<VaspRequest[]> {
  const { data, error } = await supabase
    .from("vasp_requests")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    ...(r["payload"] as VaspRequest),
    id: String(r["id"]),
    status: String(r["status"]) as VaspRequest["status"],
  }));
}

export async function saveRequest(req: VaspRequest) {
  const { error } = await supabase.from("vasp_requests").upsert({
    id: req.id,
    case_id: req.caseId,
    status: req.status,
    payload: req as unknown as Json,
    created_at: req.created,
  });
  if (error) throw new Error(error.message);
}

export async function setRequestStatus(id: string, status: VaspRequest["status"]) {
  const { error } = await supabase.from("vasp_requests").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function removeRequest(id: string) {
  const { error } = await supabase.from("vasp_requests").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/* ---------------- alert acknowledgements ---------------- */

export async function loadAcks(): Promise<string[]> {
  const { data, error } = await supabase.from("alert_acks").select("alert_id");
  if (error) throw new Error(error.message);
  return ((data ?? []) as { alert_id: string }[]).map((r) => r.alert_id);
}

export async function saveAcks(ids: string[]) {
  if (!ids.length) return;
  const { error } = await supabase.from("alert_acks").upsert(
    ids.map((alert_id) => ({ alert_id })),
    { onConflict: "alert_id" },
  );
  if (error) throw new Error(error.message);
}

/* ---------------- tracked wallets ---------------- */

export interface TrackedWalletRow {
  caseId: string;
  address: string;
  chain: string;
  label: string | null;
  active: boolean;
  /** cutoff timestamp — movement newer than this counts as new */
  lastChecked: string | null;
}

export async function loadTracked(): Promise<TrackedWalletRow[]> {
  const { data, error } = await supabase.from("tracked_wallets").select("*");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    caseId: String(r["case_id"]),
    address: String(r["address"]),
    chain: String(r["chain"]),
    label: (r["label"] as string | null) ?? null,
    active: r["active"] !== false,
    lastChecked: (r["last_checked"] as string | null) ?? null,
  }));
}

export async function upsertTracked(row: TrackedWalletRow) {
  const { error } = await supabase.from("tracked_wallets").upsert(
    {
      case_id: row.caseId,
      address: row.address,
      chain: row.chain,
      label: row.label,
      active: row.active,
      last_checked: row.lastChecked,
    },
    { onConflict: "case_id,address" },
  );
  if (error) throw new Error(error.message);
}

export async function deleteTracked(caseId: string, address: string) {
  const { error } = await supabase
    .from("tracked_wallets")
    .delete()
    .eq("case_id", caseId)
    .eq("address", address);
  if (error) throw new Error(error.message);
}

export async function touchTracked(caseId: string, address: string, lastChecked: string) {
  const { error } = await supabase
    .from("tracked_wallets")
    .update({ last_checked: lastChecked })
    .eq("case_id", caseId)
    .eq("address", address);
  if (error) throw new Error(error.message);
}

/* ---------------- workspace reset ---------------- */

/** Removes every case (and, by cascade, its ledger, notes and tracked wallets). */
export async function clearAllCases(): Promise<void> {
  const { error } = await supabase.from("cases").delete().neq("id", "");
  if (error) throw new Error(error.message);
  await supabase.from("vasp_requests").delete().neq("id", "");
  await supabase.from("alert_acks").delete().neq("alert_id", "");
}
