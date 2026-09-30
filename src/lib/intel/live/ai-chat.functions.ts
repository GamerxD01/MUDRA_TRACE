import { createServerFn } from "@tanstack/react-start";
import { randomUUID } from "node:crypto";
import { isValidAddress, LIVE_CHAINS, type LiveChain } from "./types";

/* ------------------------------------------------------------------ */
/* /check — start a new scoped chat session for one wallet              */
/* ------------------------------------------------------------------ */

interface StartCheckInput {
  address: string;
  chain: LiveChain;
  /** Optional trace limits from the caller's Settings; clamped like lookupWallet. */
  maxDepth?: number;
  maxAddresses?: number;
}

export interface AiChatMessage {
  id: string;
  role: "user" | "assistant";
  body: string;
  createdAt: string;
}

export interface AiChatSession {
  chatCaseId: string;
  address: string;
  chain: string;
  createdAt: string;
  updatedAt: string;
  messages: AiChatMessage[];
}

export interface AiChatError {
  error: string;
}

function isAiChatError(x: unknown): x is AiChatError {
  return !!x && typeof x === "object" && "error" in x;
}

/** Deterministic, code-generated case brief — never LLM-generated, so it
 *  costs no Gemini call and can't hallucinate. Every line traces back to a
 *  real field on the built Investigation, same fields the case dashboard
 *  itself shows. */
function formatBrief(investigation: import("../types").Investigation, wallet: { balance: number; asset: string }): string {
  const rp = investigation.riskProfile;
  const lines: string[] = [];
  lines.push(`**Case brief — ${investigation.primaryWallet} (${investigation.chain})**`);
  lines.push(`Balance: ${wallet.balance} ${wallet.asset} · source: ${investigation.dataSource ?? "live"}`);
  lines.push("");
  lines.push(`**Risk: ${rp.score}/100 — ${rp.band}**`);
  lines.push(`Verdict: \`${investigation.verdictType}\` — ${investigation.verdictReason}`);
  if (rp.factors.length) {
    const top = [...rp.factors].sort((a, b) => b.points - a.points).slice(0, 3);
    lines.push("");
    lines.push("Top risk factors: " + top.map((f) => `${f.reason} (${f.points} pts)`).join(" · "));
  }
  if (investigation.typologies.length) {
    lines.push(
      // Typology.confidence is already a 0-100 score (see build.ts), not a
      // 0-1 fraction — multiplying by 100 here was producing "4500%
      // confidence" instead of "45% confidence".
      "Typologies detected: " +
        investigation.typologies.map((t) => `${t.name} (${Math.round(t.confidence)}% confidence)`).join(" · "),
    );
  }
  lines.push("");
  lines.push(
    investigation.vasp
      ? `**Primary VASP: ${investigation.vasp}**${investigation.confidence !== null ? ` — estimated confidence ${Math.round(investigation.confidence)}%` : ""} (status: ${investigation.status})`
      : `**Primary VASP: none attributed yet** (status: ${investigation.status})`,
  );
  // Only servable candidates are lawful-disclosure routes; bridges, swaps,
  // inbound-only contacts etc. are listed separately as context only.
  const servable = investigation.vaspCandidates.filter((c) => c.servable);
  const contextOnly = investigation.vaspCandidates.filter((c) => !c.servable);
  if (servable.length) {
    lines.push("");
    lines.push("VASP candidates (lawful-disclosure routes):");
    for (const c of servable.slice(0, 3)) {
      lines.push(`- ${c.entityName} — ${c.hops} hop(s), ${Math.round(c.share)}% of outbound value, servable ✅`);
    }
  }
  if (contextOnly.length) {
    lines.push("");
    lines.push("Other known services touched (context only — not a disclosure route):");
    for (const c of contextOnly.slice(0, 3)) {
      lines.push(`- ${c.entityName} — ${c.hops} hop(s), ${c.direction ?? "unknown"} direction`);
    }
  }
  if (investigation.crossChain.length) {
    const h = investigation.crossChain[0]!;
    lines.push("");
    lines.push(`Cross-chain: ${investigation.crossChain.length} hop(s), e.g. ${h.from} → ${h.to} via ${h.bridge}`);
  }
  lines.push("");
  lines.push(
    `Trace covered this wallet's neighbourhood${investigation.traceIncomplete ? " — ⚠️ incomplete, unexplored branches remain beyond the configured limit" : ""}.`,
  );
  lines.push("");
  lines.push('*Ask me anything about this wallet — I\'ll only answer from what this trace actually found.*');
  return lines.join("\n");
}

export const startAiCheck = createServerFn({ method: "POST" })
  .validator((input: StartCheckInput) => {
    const address = String(input?.address ?? "").trim();
    const chain = input?.chain;
    if (!LIVE_CHAINS.includes(chain)) throw new Error(`Unsupported network: ${String(chain)}`);
    if (!isValidAddress(address, chain)) throw new Error(`That is not a valid ${chain} address`);
    // Optional trace limits, clamped exactly as lookupWallet does.
    const maxDepth =
      typeof input?.maxDepth === "number" && Number.isFinite(input.maxDepth)
        ? Math.min(20, Math.max(2, Math.round(input.maxDepth)))
        : undefined;
    const maxAddresses =
      typeof input?.maxAddresses === "number" && Number.isFinite(input.maxAddresses)
        ? Math.min(100, Math.max(5, Math.round(input.maxAddresses)))
        : undefined;
    return { address, chain, maxDepth, maxAddresses };
  })
  .handler(async ({ data }): Promise<AiChatSession | AiChatError> => {
    const { getClientIp, checkRateLimits } = await import("./ai-chat.server");
    await import("@/integrations/supabase/websocket-polyfill.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { buildLiveCase } = await import("./build");
    const { lookupWallet } = await import("./chain.functions");
    const { isLookupError } = await import("./types");

    const rl = await checkRateLimits(getClientIp());
    if (!rl.allowed) return { error: rl.reason ?? "Rate limited." };

    // Forward the caller's maxDepth/maxAddresses when given; otherwise
    // lookupWallet's own defaults apply (6 hops / 30 addresses).
    const trace = await lookupWallet({
      data: {
        address: data.address,
        chain: data.chain,
        expand: true,
        ...(data.maxDepth !== undefined ? { maxDepth: data.maxDepth } : {}),
        ...(data.maxAddresses !== undefined ? { maxAddresses: data.maxAddresses } : {}),
      },
    });
    if (isLookupError(trace)) return { error: trace.error };

    const caseId = `AI-${randomUUID().slice(0, 8)}`;
    const built = buildLiveCase(trace, {
      caseId,
      name: `AI check: ${data.address.slice(0, 12)}…`,
      type: "AI Assistant Lookup",
      priority: "P3",
      fir: "N/A — AI assistant session, not a formal case",
      investigator: "MUDRA_TRACE AI",
    });

    const topTransactions = [...built.transactions].sort((a, b) => b.usd - a.usd).slice(0, 50);
    const walletInfo = { balance: built.wallet.balance, asset: built.wallet.asset };
    const brief = formatBrief(built.investigation, walletInfo);

    const { data: caseRow, error: caseErr } = await supabaseAdmin
      .from("ai_chat_cases")
      .insert({
        address: data.address,
        chain: data.chain,
        trace_snapshot: { investigation: built.investigation, topTransactions, wallet: walletInfo } as never,
      })
      .select("id, address, chain, created_at, updated_at")
      .single();
    if (caseErr || !caseRow) return { error: caseErr?.message ?? "Could not start a chat session." };

    const { data: msgRow, error: msgErr } = await supabaseAdmin
      .from("ai_chat_messages")
      .insert({ chat_case_id: caseRow.id, role: "assistant", body: brief })
      .select("id, role, body, created_at")
      .single();
    if (msgErr || !msgRow) return { error: msgErr?.message ?? "Could not save the case brief." };

    return {
      chatCaseId: caseRow.id as string,
      address: caseRow.address as string,
      chain: caseRow.chain as string,
      createdAt: caseRow.created_at as string,
      updatedAt: caseRow.updated_at as string,
      messages: [{ id: msgRow.id as string, role: "assistant", body: msgRow.body as string, createdAt: msgRow.created_at as string }],
    };
  });

/* ------------------------------------------------------------------ */
/* Chat — send a message within an existing session                    */
/* ------------------------------------------------------------------ */

interface SendMessageInput {
  chatCaseId: string;
  message: string;
}

const MAX_MESSAGE_CHARS = 2000;

export const sendAiMessage = createServerFn({ method: "POST" })
  .validator((input: SendMessageInput) => {
    const chatCaseId = String(input?.chatCaseId ?? "").trim();
    const message = String(input?.message ?? "").trim();
    if (!chatCaseId) throw new Error("Missing chat session.");
    if (!message) throw new Error("Message is empty.");
    if (message.length > MAX_MESSAGE_CHARS) throw new Error(`Message is too long (max ${MAX_MESSAGE_CHARS} characters).`);
    return { chatCaseId, message };
  })
  .handler(async ({ data }): Promise<{ reply: string } | AiChatError> => {
    const {
      getClientIp,
      checkRateLimits,
      buildSystemPrompt,
      buildChatContext,
      callGemini,
      SESSION_MESSAGE_LIMIT,
      AiChatError: AiChatErrorClass,
    } = await import("./ai-chat.server");
    await import("@/integrations/supabase/websocket-polyfill.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const rl = await checkRateLimits(getClientIp());
    if (!rl.allowed) return { error: rl.reason ?? "Rate limited." };

    const { count, error: countErr } = await supabaseAdmin
      .from("ai_chat_messages")
      .select("id", { count: "exact", head: true })
      .eq("chat_case_id", data.chatCaseId);
    if (countErr) return { error: countErr.message };
    if ((count ?? 0) >= SESSION_MESSAGE_LIMIT * 2) {
      return { error: "This conversation has reached its message limit. Start a new /check to continue investigating." };
    }

    const { data: caseRow, error: caseErr } = await supabaseAdmin
      .from("ai_chat_cases")
      .select("trace_snapshot")
      .eq("id", data.chatCaseId)
      .single();
    if (caseErr || !caseRow) return { error: "Chat session not found." };

    const snapshot = caseRow.trace_snapshot as unknown as {
      investigation: import("../types").Investigation;
      topTransactions: import("../types").Transaction[];
      wallet: { balance: number; asset: string };
    } | null;
    if (!snapshot?.investigation) return { error: "This chat session's case data is missing or corrupted." };
    const ctx = buildChatContext(snapshot.investigation, snapshot.topTransactions ?? [], snapshot.wallet ?? { balance: 0, asset: "" });

    const { data: historyRows, error: histErr } = await supabaseAdmin
      .from("ai_chat_messages")
      .select("role, body")
      .eq("chat_case_id", data.chatCaseId)
      // Newest 20 (descending), then reversed back to chronological order —
      // ascending+limit sent the OLDEST 20 and dropped recent context.
      .order("created_at", { ascending: false })
      .limit(20);
    if (histErr) return { error: histErr.message };

    const history = [...(historyRows ?? [])].reverse().map((r) => ({ role: r.role as "user" | "assistant", body: r.body as string }));

    let reply: string;
    try {
      reply = await callGemini(buildSystemPrompt(ctx), history, data.message);
    } catch (e) {
      const detail = e instanceof AiChatErrorClass ? e.message : e instanceof Error ? e.message : "AI request failed.";
      return { error: detail };
    }

    const now = new Date().toISOString();
    await supabaseAdmin.from("ai_chat_messages").insert([
      { chat_case_id: data.chatCaseId, role: "user", body: data.message },
      { chat_case_id: data.chatCaseId, role: "assistant", body: reply },
    ]);
    await supabaseAdmin.from("ai_chat_cases").update({ updated_at: now }).eq("id", data.chatCaseId);

    return { reply };
  });

/* ------------------------------------------------------------------ */
/* /history and session resume                                          */
/* ------------------------------------------------------------------ */

export interface AiChatHistoryEntry {
  chatCaseId: string;
  address: string;
  chain: string;
  createdAt: string;
  updatedAt: string;
  riskScore: number | null;
  riskBand: string | null;
}

export const loadAiChatHistory = createServerFn({ method: "POST" })
  .validator(() => undefined)
  .handler(async (): Promise<AiChatHistoryEntry[]> => {
    await import("@/integrations/supabase/websocket-polyfill.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("ai_chat_cases")
      .select("id, address, chain, created_at, updated_at, trace_snapshot")
      .order("updated_at", { ascending: false })
      .limit(25);
    if (error || !data) return [];
    return data.map((row) => {
      const snapshot = row.trace_snapshot as unknown as { investigation?: { riskProfile?: { score?: number; band?: string } } } | null;
      return {
        chatCaseId: row.id as string,
        address: row.address as string,
        chain: row.chain as string,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
        riskScore: snapshot?.investigation?.riskProfile?.score ?? null,
        riskBand: snapshot?.investigation?.riskProfile?.band ?? null,
      };
    });
  },
);

async function loadSessionById(chatCaseId: string): Promise<AiChatSession | null> {
  await import("@/integrations/supabase/websocket-polyfill.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: caseRow, error: caseErr } = await supabaseAdmin
    .from("ai_chat_cases")
    .select("id, address, chain, created_at, updated_at")
    .eq("id", chatCaseId)
    .single();
  if (caseErr || !caseRow) return null;

  const { data: msgRows, error: msgErr } = await supabaseAdmin
    .from("ai_chat_messages")
    .select("id, role, body, created_at")
    .eq("chat_case_id", chatCaseId)
    .order("created_at", { ascending: true });
  if (msgErr) return null;

  return {
    chatCaseId: caseRow.id as string,
    address: caseRow.address as string,
    chain: caseRow.chain as string,
    createdAt: caseRow.created_at as string,
    updatedAt: caseRow.updated_at as string,
    messages: (msgRows ?? []).map((m) => ({
      id: m.id as string,
      role: m.role as "user" | "assistant",
      body: m.body as string,
      createdAt: m.created_at as string,
    })),
  };
}

/** Resumes whatever session was most recently active — this is what the
 *  header button opens by default, so dismissing the popup and reopening
 *  it (or closing the tab and coming back) always lands back in the same
 *  conversation. */
export const loadLatestAiChat = createServerFn({ method: "POST" })
  .validator(() => undefined)
  .handler(async (): Promise<AiChatSession | null> => {
    await import("@/integrations/supabase/websocket-polyfill.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("ai_chat_cases")
      .select("id")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return loadSessionById(data.id as string);
  },
);

interface LoadSessionInput {
  chatCaseId: string;
}

export const loadAiChatSession = createServerFn({ method: "POST" })
  .validator((input: LoadSessionInput) => {
    const chatCaseId = String(input?.chatCaseId ?? "").trim();
    if (!chatCaseId) throw new Error("Missing chat session id.");
    return { chatCaseId };
  })
  .handler(async ({ data }): Promise<AiChatSession | AiChatError> => {
    const session = await loadSessionById(data.chatCaseId);
    if (!session) return { error: "Chat session not found." };
    return session;
  });

export function isAiChatSessionError(x: AiChatSession | AiChatError): x is AiChatError {
  return isAiChatError(x);
}
