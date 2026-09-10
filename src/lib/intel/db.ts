import { supabase } from "@/integrations/supabase/client";
import type { BuiltLiveCase } from "./live/build";
import type { Investigation, Transaction, VaspRequest } from "./types";
import type { Json } from "@/integrations/supabase/types";

/**
 * Shared case store. Every traced case, its transactions, notes, requests and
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
    const { error: txError } = await supabase.from("case_transactions").insert(rows.slice(i, i + 500));
    if (txError) throw new Error(txError.message);
  }
}

function rowToTransaction(r: Record<string, unknown>, caseId: string): Transaction {
  return {
    id: String(r["tx_id"]),
    hash: String(r["hash"]),
    caseId,
    timestamp: String(r["ts"]),
    direction: r["direction"] === "OUT" ? "OUT" : "IN",
    from: String(r["from_address"]),
    to: String(r["to_address"]),
    counterparty: String(r["counterparty"]),
    counterpartyLabel: String(r["counterparty_label"] ?? ""),
    amount: Number(r["amount"] ?? 0),
    asset: String(r["asset"]),
    usd: Number(r["usd"] ?? 0),
    block: Number(r["block"] ?? 0),
    chain: String(r["chain"]) as Transaction["chain"],
    risk: Number(r["risk"] ?? 0),
    entity: String(r["entity"] ?? "Unattributed"),
    vasp: (r["vasp"] as string | null) ?? null,
  };
}

/** Loads the most recent cases plus their transactions. */
export async function loadCases(limit = 25): Promise<BuiltLiveCase[]> {
  const { data, error } = await supabase
    .from("cases")
    .select("id, payload, updated")
    .order("updated", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as CaseRow[];
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const txByCase = new Map<string, Transaction[]>();
  for (let from = 0; ; from += TX_PAGE) {
    const { data: txData, error: txError } = await supabase
      .from("case_transactions")
      .select("*")
      .in("case_id", ids)
      .order("ts", { ascending: false })
      .range(from, from + TX_PAGE - 1);
    if (txError) throw new Error(txError.message);
    const page = (txData ?? []) as Record<string, unknown>[];
    for (const r of page) {
      const caseId = String(r["case_id"]);
      const list = txByCase.get(caseId) ?? [];
      list.push(rowToTransaction(r, caseId));
      txByCase.set(caseId, list);
    }
    if (page.length < TX_PAGE) break;
  }

  return rows.map((row) => {
    const payload = row.payload as CasePayload;
    return { ...payload, transactions: txByCase.get(row.id) ?? [] };
  });
}

export async function deleteCase(id: string): Promise<void> {
  const { error } = await supabase.from("cases").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function updateCaseStatus(id: string, status: Investigation["status"], payload: unknown) {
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
  const { error } = await supabase
    .from("alert_acks")
    .upsert(ids.map((alert_id) => ({ alert_id })), { onConflict: "alert_id" });
  if (error) throw new Error(error.message);
}
