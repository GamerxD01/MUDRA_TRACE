/**
 * MUDRA_TRACE AI — server-only logic for the case-scoped chat assistant.
 *
 * Everything here runs server-side only (this file is a .server.ts, never
 * bundled to the browser — same convention as provider.server.ts and
 * publicaml.server.ts). The Gemini API key never leaves this module.
 *
 * Three layers of protection, all enforced here before a Gemini call is
 * ever made:
 *  1. Global daily circuit breaker (ai_usage_counters, scope=global_day) —
 *     the real backstop protecting the API budget regardless of how many
 *     distinct visitors show up.
 *  2. Per-IP hourly rate limit (ai_usage_counters, scope=ip_hour) — stops
 *     one visitor from exhausting the budget alone.
 *  3. Per-session message cap — stops a single runaway conversation from
 *     looping forever even from an allowed IP.
 *
 * Grounding: the assistant only ever sees a compact, purpose-built summary
 * of ONE case's trace (buildChatContext below) — never the raw prompt text
 * of other cases, never this app's source, never anything outside what
 * that trace actually found. The system prompt explicitly instructs the
 * model to decline anything outside that scope rather than answer from its
 * own general knowledge.
 */

import "@/integrations/supabase/websocket-polyfill.server";
import { getRequest } from "@tanstack/react-start/server";
import { GoogleGenAI } from "@google/genai";
import type { Investigation, Transaction } from "../types";

const GEMINI_MODEL = process.env["GEMINI_MODEL"] || "gemini-2.0-flash";
const GEMINI_API_KEY = () => process.env["GEMINI_API_KEY"] || undefined;

/* ------------------------------------------------------------------ */
/* Rate limiting                                                        */
/* ------------------------------------------------------------------ */

// Deliberately conservative defaults for a hackathon-scale FREE-TIER Gemini
// key — tune these constants, not the call sites, if the real numbers
// change. Free-tier gemini-2.0-flash is throttled by Google itself to
// roughly 15 requests/minute and ~1,500 requests/day (per-project, shared
// across every caller of this key). These limits sit well under both,
// leaving headroom for the key owner's own manual testing in AI Studio and
// for Google's ceiling being a moving target across accounts:
//  - IP_HOURLY_LIMIT=10 keeps any single visitor far under the 15/minute
//    cap even in a worst-case burst (10 spread across an hour never gets
//    close to 15 in any one minute).
//  - GLOBAL_DAILY_LIMIT=120 leaves ~92% of the ~1,500/day free-tier budget
//    untouched no matter how many visitors show up during judging.
export const IP_HOURLY_LIMIT = 10;
export const GLOBAL_DAILY_LIMIT = 120;
export const SESSION_MESSAGE_LIMIT = 40;
export const MAX_OUTPUT_TOKENS = 700;

export function getClientIp(): string {
  try {
    const req = getRequest();
    const fwd = req?.headers?.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0]!.trim();
    const real = req?.headers?.get("x-real-ip");
    if (real) return real.trim();
  } catch {
    // getRequest() can throw outside a request context (shouldn't happen in
    // a server-fn handler, but never let IP resolution crash the chat).
  }
  return "unknown";
}

function hourBucket(d = new Date()): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours())).toISOString();
}

function dayBucket(d = new Date()): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
}

export interface RateLimitResult {
  allowed: boolean;
  reason?: string;
}

/** Checks (and, if allowed, spends) one request against both the global
 *  daily circuit breaker and the per-IP hourly limit. Global is checked
 *  first — the more important of the two to fail closed on, since it's
 *  what actually protects the API budget. */
export async function checkRateLimits(ip: string): Promise<RateLimitResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: globalOk, error: globalErr } = await supabaseAdmin.rpc("try_increment_ai_usage", {
    p_scope: "global_day",
    p_bucket_key: "global",
    p_bucket_start: dayBucket(),
    p_limit: GLOBAL_DAILY_LIMIT,
  });
  if (globalErr) {
    // Fail OPEN on our own infra error (a Supabase hiccup shouldn't take
    // the assistant down), but fail CLOSED on an actual limit — see below.
    console.error("[ai-chat] global rate-limit check failed:", globalErr.message);
  } else if (globalOk === false) {
    return { allowed: false, reason: "AI assistant has reached its daily usage limit. Please try again tomorrow." };
  }

  const { data: ipOk, error: ipErr } = await supabaseAdmin.rpc("try_increment_ai_usage", {
    p_scope: "ip_hour",
    p_bucket_key: ip,
    p_bucket_start: hourBucket(),
    p_limit: IP_HOURLY_LIMIT,
  });
  if (ipErr) {
    console.error("[ai-chat] per-IP rate-limit check failed:", ipErr.message);
  } else if (ipOk === false) {
    return { allowed: false, reason: "You've reached the hourly limit for the AI assistant. Please try again in a bit." };
  }

  return { allowed: true };
}

/* ------------------------------------------------------------------ */
/* Grounding context                                                    */
/* ------------------------------------------------------------------ */

/** Compact, purpose-built context handed to the model — never the raw
 *  Investigation object (which carries a full graph/timeline/notes that
 *  would blow the token budget on a large case for no benefit to the
 *  chat). Every field here is something the system prompt explicitly
 *  tells the model it may cite. */
export interface ChatContext {
  address: string;
  chain: string;
  balance: number;
  asset: string;
  dataSource?: string;
  risk: { score: number; band: string; categories: { name: string; score: number }[] };
  topRiskFactors: { reason: string; category: string; points: number }[];
  typologies: { name: string; severity: string; confidence: number; evidence: string }[];
  verdict: { type: string; reason: string };
  /** The single best-attributed VASP for lawful disclosure, distinct from
   *  vaspCandidates below (the fuller ranked list) — this is what the case
   *  dashboard shows as the "primary respondent". */
  primaryVasp: { name: string | null; confidence: number | null; status: string };
  vaspCandidates: {
    entityName: string;
    hops: number;
    share: number;
    confidence: number;
    servable?: boolean;
    role?: string;
  }[];
  crossChain: { from: string; to: string; bridge: string; asset: string; usd: number }[];
  traceIncomplete: boolean;
  traceIncompleteReason?: string;
  transactionCount: number;
  topTransactions: {
    hash: string;
    timestamp: string;
    direction: string;
    counterparty: string;
    counterpartyLabel: string;
    amount: number;
    asset: string;
    usd: number;
    entity: string;
  }[];
}

export function buildChatContext(
  investigation: Investigation,
  transactions: Transaction[],
  wallet: { balance: number; asset: string },
): ChatContext {
  const topTransactions = [...transactions]
    .sort((a, b) => b.usd - a.usd)
    .slice(0, 30)
    .map((t) => ({
      hash: t.hash,
      timestamp: t.timestamp,
      direction: t.direction,
      counterparty: t.counterparty,
      counterpartyLabel: t.counterpartyLabel,
      amount: t.amount,
      asset: t.asset,
      usd: t.usd,
      entity: t.entity,
    }));

  return {
    address: investigation.primaryWallet,
    chain: investigation.chain,
    balance: wallet.balance,
    asset: wallet.asset,
    ...(investigation.dataSource ? { dataSource: investigation.dataSource } : {}),
    risk: {
      score: investigation.riskProfile.score,
      band: investigation.riskProfile.band,
      categories: investigation.riskProfile.categories,
    },
    topRiskFactors: [...investigation.riskProfile.factors]
      .sort((a, b) => b.points - a.points)
      .slice(0, 8)
      .map((f) => ({ reason: f.reason, category: f.category, points: f.points })),
    typologies: investigation.typologies.map((t) => ({
      name: t.name,
      severity: t.severity,
      confidence: t.confidence,
      evidence: t.evidence,
    })),
    verdict: { type: investigation.verdictType, reason: investigation.verdictReason },
    primaryVasp: { name: investigation.vasp, confidence: investigation.confidence, status: investigation.status },
    vaspCandidates: investigation.vaspCandidates.slice(0, 5).map((c) => ({
      entityName: c.entityName,
      hops: c.hops,
      share: c.share,
      confidence: c.confidence,
      // Always explicit: the prompt treats ONLY servable=true as a
      // lawful-disclosure route, so a missing flag must read as false.
      servable: c.servable === true,
      ...(c.role !== undefined ? { role: c.role } : {}),
    })),
    crossChain: investigation.crossChain.map((h) => ({
      from: h.from,
      to: h.to,
      bridge: h.bridge,
      asset: h.asset,
      usd: h.usd,
    })),
    traceIncomplete: investigation.traceIncomplete ?? false,
    ...(investigation.traceIncompleteReason ? { traceIncompleteReason: investigation.traceIncompleteReason } : {}),
    transactionCount: transactions.length,
    topTransactions,
  };
}

const SYSTEM_PROMPT_TEMPLATE = (ctx: ChatContext) => `You are MUDRA_TRACE AI, an assistant embedded in a blockchain AML investigation tool. You are answering questions about EXACTLY ONE traced wallet — nothing else.

STRICT RULES, follow all of them:
1. Only use facts present in the CASE DATA JSON below. Never use outside knowledge about specific addresses, entities, exchanges, or "known scam wallets" — if it isn't in the JSON, you don't know it for this conversation.
2. Never speculate beyond the data. If asked something the data doesn't answer (e.g. "who owns this wallet in real life", "is this person guilty"), say plainly that the trace data doesn't establish that, rather than guessing.
3. This chat is scoped to THIS wallet and case only. If asked about anything else — a different address, general crypto/investing questions, coding help, unrelated topics, or anything about how you (the AI) or this app work internally — politely decline and redirect: say you're scoped to this one case, and suggest they start a new /check for a different address.
4. When you state a fact, cite what it's based on (a risk factor name, a typology, a transaction hash, a VASP candidate) so an investigator can verify it against the case screen rather than take it on faith.
5. Be concise. Investigators are busy — lead with the answer, keep it to a few sentences unless a list is clearer.
6. Never fabricate a transaction hash, entity name, or number that isn't in the JSON below.
7. Only describe a VASP candidate as a lawful-disclosure / freeze route when its "servable" field is true. Candidates with servable=false (bridges, swap routers, DeFi contracts, inbound-only contacts, threat-labelled addresses) are context only — say so and do not suggest sending them a request. The same applies to primaryVasp: it is a disclosure route only if the matching candidate is servable and the verdict type is VASP_DEPOSIT.

CASE DATA (the only source of truth for this conversation):
${JSON.stringify(ctx, null, 2)}`;

export function buildSystemPrompt(ctx: ChatContext): string {
  return SYSTEM_PROMPT_TEMPLATE(ctx);
}

/* ------------------------------------------------------------------ */
/* Gemini call                                                          */
/* ------------------------------------------------------------------ */

export class AiChatError extends Error {}

export interface ChatTurn {
  role: "user" | "assistant";
  body: string;
}

// The official SDK, not a raw fetch to generativelanguage.googleapis.com —
// Google has been rolling out a new "AQ."-prefixed API key format (replacing
// the old "AIzaSy..." keys) that multiple developers have reported failing
// against the plain REST endpoint with 401s, while the SDK is Google's own
// client and gets updated in lockstep with their auth changes. Using it
// here avoids depending on us tracking that transition by hand.
let _client: GoogleGenAI | undefined;
function client(): GoogleGenAI {
  const key = GEMINI_API_KEY();
  if (!key) throw new AiChatError("GEMINI_API_KEY is not configured on the server.");
  if (!_client) _client = new GoogleGenAI({ apiKey: key });
  return _client;
}

export async function callGemini(systemPrompt: string, history: ChatTurn[], userMessage: string): Promise<string> {
  const contents = [
    ...history.map((h) => ({ role: h.role === "user" ? ("user" as const) : ("model" as const), parts: [{ text: h.body }] })),
    { role: "user" as const, parts: [{ text: userMessage }] },
  ];

  let response;
  try {
    response = await client().models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        systemInstruction: systemPrompt,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        temperature: 0.2,
        abortSignal: AbortSignal.timeout(30_000),
      },
    });
  } catch (e) {
    if (e instanceof AiChatError) throw e;
    throw new AiChatError(e instanceof Error ? e.message : "Gemini request failed.");
  }

  if (response.promptFeedback?.blockReason) {
    throw new AiChatError(`Response blocked: ${response.promptFeedback.blockReason}`);
  }
  const text = (response.text ?? "").trim();
  if (!text) throw new AiChatError("Gemini returned an empty response.");
  return text;
}
