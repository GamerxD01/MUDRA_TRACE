import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Check, Clock, FolderPlus, Loader2, Send, Sparkles, X } from "lucide-react";
import { toast } from "sonner";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { detectChain, isLookupError, isValidAddress, type LiveChain } from "@/lib/intel/live/types";
import { lookupWallet } from "@/lib/intel/live/chain.functions";
import { buildLiveCase } from "@/lib/intel/live/build";
import { getAgencyProfile, getMaxAddresses, getMaxHops } from "@/lib/intel/drafting-floor";
import { addLiveCase } from "@/lib/intel/store";
import {
  isAiChatSessionError,
  loadAiChatHistory,
  loadAiChatSession,
  loadLatestAiChat,
  sendAiMessage,
  startAiCheck,
  type AiChatHistoryEntry,
  type AiChatMessage,
  type AiChatSession,
} from "@/lib/intel/live/ai-chat.functions";

// Shared unique id generator (CASE-YYYYMMDD-<8 hex>), called at save time.
import { newCaseId } from "./NewInvestigation";

type View = "chat" | "history";

const WELCOME: AiChatMessage = {
  id: "welcome",
  role: "assistant",
  body:
    "**MUDRA_TRACE AI** — I answer questions about one traced wallet at a time, grounded only in that wallet's trace data.\n\n" +
    "Type `/check <address>` to trace a wallet and start chatting about it, or `/history` to reopen a past session.",
  createdAt: new Date().toISOString(),
};

/** Very small markdown-ish renderer for **bold** and line breaks — the
 *  assistant's replies use just enough markdown (bold, bullet dashes) that a
 *  full markdown lib would be overkill for a chat popup. */
function renderBody(body: string) {
  const lines = body.split("\n");
  return lines.map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((chunk, j) =>
      chunk.startsWith("**") && chunk.endsWith("**") ? (
        <strong key={j} className="font-semibold text-foreground">
          {chunk.slice(2, -2)}
        </strong>
      ) : (
        <span key={j}>{chunk}</span>
      ),
    );
    return (
      <span key={i} className="block">
        {parts}
        {i < lines.length - 1 ? <br /> : null}
      </span>
    );
  });
}

export function AiChatWidget() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("chat");
  const [session, setSession] = useState<AiChatSession | null>(null);
  const [hydrating, setHydrating] = useState(true);
  const [history, setHistory] = useState<AiChatHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [savedCaseId, setSavedCaseId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const doLoadLatest = useServerFn(loadLatestAiChat);
  const doLoadHistory = useServerFn(loadAiChatHistory);
  const doLoadSession = useServerFn(loadAiChatSession);
  const doStartCheck = useServerFn(startAiCheck);
  const doSendMessage = useServerFn(sendAiMessage);
  const doLookupWallet = useServerFn(lookupWallet);

  // A chatbot /check is a lightweight lookup by default — it does NOT
  // become a real investigation (Investigations page, Command Center
  // stats) unless the investigator explicitly saves it, so switching
  // sessions (a new /check, or reopening one from /history) always starts
  // this back at "not saved" rather than carrying over the previous
  // session's saved state.
  useEffect(() => {
    setSavedCaseId(null);
  }, [session?.chatCaseId]);

  const saveAsCase = async () => {
    if (!session || saving) return;
    setSaving(true);
    setError(null);
    try {
      const chain = session.chain as LiveChain;
      const trace = await doLookupWallet({
        data: { address: session.address, chain, maxDepth: getMaxHops(), maxAddresses: getMaxAddresses() },
      });
      if (isLookupError(trace)) {
        setError(trace.error);
        return;
      }
      const built = buildLiveCase(trace, {
        caseId: newCaseId(),
        name: `AI check: ${session.address.slice(0, 10)}…`,
        type: "AI Assistant Lookup",
        priority: "P3",
        // Saved by the officer using the app — not attributed to the AI, and
        // no fake FIR text that would end up in legal packets.
        fir: "—",
        investigator:
          [getAgencyProfile().rank, getAgencyProfile().officer].filter(Boolean).join(" ") || "Unassigned",
      });
      if (!(await addLiveCase(built))) return; // id collision — toast already shown
      setSavedCaseId(built.investigation.id);
      toast.success(`Saved as case ${built.investigation.id}`, {
        action: {
          label: "Open",
          onClick: () => navigate({ to: "/investigations/$caseId", params: { caseId: built.investigation.id } }),
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this as a case.");
    } finally {
      setSaving(false);
    }
  };

  // Hydrate whatever session was most recently active, once, on first mount
  // — this component stays mounted for the life of the app shell, so the
  // popup dismissing and reopening never re-triggers this; only a fresh
  // page load (including "closed the tab and came back") does.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const latest = await doLoadLatest();
        if (!cancelled && latest) setSession(latest);
      } catch {
        // No existing session yet, or a transient fetch error — either way
        // the welcome message covers it; nothing to surface as an error.
      } finally {
        if (!cancelled) setHydrating(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [session?.messages.length, view, busy]);

  const openHistory = async () => {
    setView("history");
    setError(null);
    setHistoryLoading(true);
    try {
      const rows = await doLoadHistory();
      setHistory(rows);
    } catch {
      setError("Could not load chat history.");
    } finally {
      setHistoryLoading(false);
    }
  };

  const pickHistorySession = async (chatCaseId: string) => {
    setBusy(true);
    setBusyLabel("Opening session…");
    setError(null);
    try {
      const res = await doLoadSession({ data: { chatCaseId } });
      if (isAiChatSessionError(res)) {
        setError(res.error);
      } else {
        setSession(res);
        setView("chat");
      }
    } catch {
      setError("Could not open that session.");
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const runCheck = async (raw: string) => {
    const address = raw.trim();
    if (!address) {
      setError("Usage: /check <wallet address>");
      return;
    }
    const chain: LiveChain | null = detectChain(address);
    if (!chain || !isValidAddress(address, chain)) {
      setError("That doesn't look like a wallet address MUDRA_TRACE recognises.");
      return;
    }
    setBusy(true);
    setBusyLabel(`Tracing ${address.slice(0, 10)}… on ${chain}`);
    setError(null);
    try {
      // Honour the officer's configured trace limits (engine accepts these as optional).
      const res = await doStartCheck({
        data: { address, chain, maxDepth: getMaxHops(), maxAddresses: getMaxAddresses() },
      });
      if (isAiChatSessionError(res)) {
        setError(res.error);
      } else {
        setSession(res);
        setView("chat");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Live trace failed.");
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const runSend = async (message: string) => {
    if (!session) {
      setError("Start a trace first with /check <address>.");
      return;
    }
    // Optimistic: show the user's message immediately, then reconcile with
    // the assistant's reply once it comes back.
    const optimistic: AiChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      body: message,
      createdAt: new Date().toISOString(),
    };
    setSession((s) => (s ? { ...s, messages: [...s.messages, optimistic] } : s));
    setBusy(true);
    setBusyLabel("Thinking…");
    setError(null);
    try {
      const res = await doSendMessage({ data: { chatCaseId: session.chatCaseId, message } });
      if ("error" in res) {
        setError(res.error);
        return;
      }
      const reply = res.reply;
      setSession((s) =>
        s
          ? {
              ...s,
              messages: [
                ...s.messages,
                { id: `local-a-${Date.now()}`, role: "assistant", body: reply, createdAt: new Date().toISOString() },
              ],
            }
          : s,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "The assistant didn't respond — try again.");
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const submit = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    if (text === "/history") {
      await openHistory();
      return;
    }
    if (text.startsWith("/check")) {
      await runCheck(text.slice("/check".length));
      return;
    }
    await runSend(text);
  };

  const messages = session?.messages.length ? session.messages : [WELCOME];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn(
            "relative flex h-9 items-center gap-2 rounded-sm bg-primary px-3.5 text-xs font-bold tracking-wider text-primary-foreground shadow transition-colors hover:bg-primary/90",
            open && "ring-2 ring-primary/40",
          )}
        >
          <Sparkles className="size-4" />
          MUDRA_TRACE AI
          {!open ? (
            <span className="absolute -right-1 -top-1 flex size-2.5">
              <span className="relative inline-flex size-2.5 rounded-full bg-foreground" />
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="flex h-[32rem] w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-0 border-border bg-card p-0"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <Bot className="size-4 text-primary" />
            <span className="text-xs font-semibold tracking-wide">MUDRA_TRACE AI</span>
            {session ? (
              <span className="mono ml-1 rounded-sm border border-border px-1.5 py-0.5 text-[0.6rem] text-muted-foreground">
                {session.address.slice(0, 6)}…{session.address.slice(-4)} · {session.chain}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1">
            {session && view === "chat" ? (
              <button
                onClick={savedCaseId ? () => navigate({ to: "/investigations/$caseId", params: { caseId: savedCaseId } }) : saveAsCase}
                disabled={saving}
                title={savedCaseId ? `Saved as ${savedCaseId} — open it` : "Save this trace as a real investigation case"}
                className={cn(
                  "flex items-center gap-1 rounded-sm px-1.5 py-1 text-[0.65rem] font-semibold tracking-wide transition-colors disabled:opacity-60",
                  savedCaseId
                    ? "text-low hover:bg-low/10"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                )}
              >
                {saving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : savedCaseId ? (
                  <Check className="size-3.5" />
                ) : (
                  <FolderPlus className="size-3.5" />
                )}
                {savedCaseId ? "SAVED" : "SAVE AS CASE"}
              </button>
            ) : null}
            <button
              onClick={() => (view === "chat" ? openHistory() : setView("chat"))}
              title={view === "chat" ? "View chat history" : "Back to chat"}
              className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
            >
              <Clock className="size-3.5" />
            </button>
            <button
              onClick={() => setOpen(false)}
              className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        {view === "history" ? (
          <div className="flex-1 overflow-hidden">
            <ScrollArea className="h-full">
              <div className="space-y-1 p-2">
                {historyLoading ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Loading history…
                  </div>
                ) : history.length === 0 ? (
                  <div className="p-4 text-center text-xs text-muted-foreground">
                    No past sessions yet. Try <span className="mono">/check &lt;address&gt;</span>.
                  </div>
                ) : (
                  history.map((h) => (
                    <button
                      key={h.chatCaseId}
                      onClick={() => pickHistorySession(h.chatCaseId)}
                      className="flex w-full flex-col items-start gap-0.5 rounded-sm border border-border px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-surface"
                    >
                      <span className="mono text-xs">
                        {h.address.slice(0, 10)}…{h.address.slice(-6)}
                      </span>
                      <span className="flex items-center gap-2 text-[0.65rem] text-muted-foreground">
                        {h.chain}
                        {h.riskBand ? (
                          <span className="rounded-sm border border-border px-1 py-0.5">
                            {h.riskBand} · {h.riskScore}
                          </span>
                        ) : null}
                        <span className="ml-auto">{new Date(h.updatedAt).toLocaleString()}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            </ScrollArea>
          </div>
        ) : (
          <div className="flex-1 overflow-hidden">
            <ScrollArea className="h-full">
              <div className="space-y-3 p-3">
                {hydrating ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Resuming session…
                  </div>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        "max-w-[90%] rounded-sm px-2.5 py-2 text-xs leading-relaxed",
                        m.role === "assistant"
                          ? "bg-surface text-foreground"
                          : "ml-auto bg-primary/15 text-foreground",
                      )}
                    >
                      {renderBody(m.body)}
                    </div>
                  ))
                )}
                {busy ? (
                  <div className="flex items-center gap-2 text-[0.7rem] text-muted-foreground">
                    <Loader2 className="size-3 animate-spin" /> {busyLabel}
                  </div>
                ) : null}
                <div ref={bottomRef} />
              </div>
            </ScrollArea>
          </div>
        )}

        {error ? (
          <div className="border-t border-critical/30 bg-critical/5 px-3 py-1.5 text-[0.7rem] text-critical">
            {error}
          </div>
        ) : null}

        {view === "chat" ? (
          <div className="border-t border-border p-2">
            <div className="flex items-end gap-1.5">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submit();
                  }
                }}
                disabled={busy}
                placeholder={session ? "Ask about this wallet…" : "/check <address> to start…"}
                className="h-8 flex-1 rounded-sm border border-border bg-surface px-2 text-xs outline-none focus:border-primary/50 disabled:opacity-60"
              />
              <Button size="sm" onClick={() => void submit()} disabled={busy || !input.trim()} className="h-8 px-2.5">
                <Send className="size-3.5" />
              </Button>
            </div>
            <p className="mt-1 text-[0.6rem] text-muted-foreground">
              <span className="mono">/check &lt;address&gt;</span> starts a new trace ·{" "}
              <span className="mono">/history</span> reopens a past session
            </p>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
