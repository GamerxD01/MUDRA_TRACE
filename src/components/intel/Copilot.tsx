import { useState } from "react";
import { Bot, ChevronDown, ChevronUp, CornerDownLeft, Sparkles } from "lucide-react";
import type { Investigation } from "@/lib/intel/types";
import { usd } from "@/lib/intel/format";
import { shortAddr } from "@/lib/intel/data";
import { cn } from "@/lib/utils";

const PROMPTS = [
  "Why is this wallet high risk?",
  "Which VASP is most likely?",
  "Show the shortest path to an exchange.",
  "Identify possible laundering techniques.",
  "Summarize this investigation.",
  "Which transactions should I investigate first?",
];

function answer(q: string, c: Investigation): string {
  const top = c.attributions[0];
  const second = c.attributions[1];
  const q1 = q.toLowerCase();
  const path = c.graph.vaspPath
    .map((id) => c.graph.nodes.find((n) => n.id === id)?.label ?? id)
    .join(" → ");

  if (q1.includes("high risk") || q1.includes("why") && q1.includes("risk")) {
    const f = c.riskProfile.factors;
    return `${c.primaryWallet.slice(0, 10)}… scores ${c.riskProfile.score}/100 (${c.riskProfile.band}). The dominant contributors are ${f
      .slice(0, 3)
      .map((x) => `${x.reason} (+${x.points})`)
      .join(", ")}. Laundering risk is the highest category at ${
      c.riskProfile.categories.find((x) => x.name === "Laundering Risk")?.score
    }/100.`;
  }
  if (q1.includes("vasp") && (q1.includes("likely") || q1.includes("which"))) {
    if (!top) return "No VASP candidate exceeds the attribution threshold for this case. The trail terminates at an unattributed cluster.";
    return `${top.entityName} at ${top.confidence}% confidence, ${top.hops} hops from the suspect wallet, direct deposit ${top.directDeposit}. Deposit address ${shortAddr(top.depositAddress, 10, 6)}.`;
  }
  if (q1.includes("shortest path") || q1.includes("exchange")) {
    return `Shortest identified path (${c.graph.vaspPath.length - 1} hops): ${path}.`;
  }
  if (q1.includes("laundering") || q1.includes("technique") || q1.includes("typolog")) {
    return `Detected typologies: ${c.typologies
      .map((t) => `${t.name} (${t.confidence}%, ${t.severity})`)
      .join("; ")}.`;
  }
  if (q1.includes("summar")) {
    return `${c.id} — ${c.name}. ${c.summary} Overall risk ${c.riskProfile.score}/100, traced value ${usd(
      c.amountUsd,
    )}, status ${c.status}.${top ? ` Recommended disclosure target: ${top.entityName} (${top.confidence}%).` : ""}`;
  }
  if (q1.includes("first") || q1.includes("investigate")) {
    const risky = [...c.graph.edges].sort((a, b) => b.risk - a.risk).slice(0, 3);
    return `Prioritise these flows: ${risky
      .map((e) => {
        const from = c.graph.nodes.find((n) => n.id === e.from)?.label;
        const to = c.graph.nodes.find((n) => n.id === e.to)?.label;
        return `${from} → ${to} (${usd(e.usd)}, risk ${e.risk})`;
      })
      .join("; ")}.`;
  }
  if (q1.includes("ranked above") || (second && q1.includes(second.entityName.toLowerCase()))) {
    if (!top || !second) return "Only one candidate is above threshold in this case.";
    return `${top.entityName} outranks ${second.entityName} because it satisfies the Entity Match criterion (35% of the evidence weight) with a verified hot wallet downstream, while ${second.entityName} does not. Proximity also favours ${top.entityName} (${top.hops} vs ${second.hops} hops).`;
  }
  if (q1.includes("after") || q1.includes("happened")) {
    return c.timeline
      .slice(-4)
      .map((t) => `${t.time} — ${t.title}: ${t.detail}`)
      .join(" | ");
  }
  return `Working from ${c.id} only. Traced value ${usd(c.amountUsd)} across ${c.graph.nodes.length} graph nodes; ${
    top ? `nearest VASP is ${top.entityName} at ${top.hops} hops` : "no VASP within threshold"
  }. Ask about risk, typologies, attribution ranking, or the fund path.`;
}

export function Copilot({ activeCase }: { activeCase: Investigation }) {
  const [open, setOpen] = useState(true);
  const [input, setInput] = useState("");
  const [log, setLog] = useState<{ role: "user" | "copilot"; text: string }[]>([
    {
      role: "copilot",
      text: `Copilot attached to ${activeCase.id}. Grounded strictly on the live chain data retrieved for this case — no external model calls.`,
    },
  ]);

  const ask = (q: string) => {
    if (!q.trim()) return;
    setLog((l) => [...l, { role: "user", text: q }, { role: "copilot", text: answer(q, activeCase) }]);
    setInput("");
  };

  return (
    <section className="panel overflow-hidden">
      <header
        className="flex cursor-pointer items-center justify-between border-b border-border px-4 py-2.5"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-sm border border-primary/40 bg-primary/10 text-primary">
            <Bot className="size-3.5" />
          </span>
          <span className="label-xs text-foreground/80">TRACE Intelligence Copilot</span>
          <span className="mono text-[0.625rem] text-primary">{activeCase.id}</span>
        </div>
        {open ? (
          <ChevronDown className="size-4 text-muted-foreground" />
        ) : (
          <ChevronUp className="size-4 text-muted-foreground" />
        )}
      </header>
      {open ? (
        <div className="flex flex-col">
          <div className="max-h-72 space-y-2 overflow-y-auto px-4 py-3">
            {log.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-sm border px-3 py-2 text-xs leading-relaxed",
                  m.role === "user"
                    ? "ml-8 border-border bg-surface text-foreground"
                    : "mr-4 border-primary/25 bg-primary/5 text-foreground/90",
                )}
              >
                <div className="label-xs mb-1 text-[0.5625rem]">
                  {m.role === "user" ? "Investigator" : "Copilot"}
                </div>
                {m.text}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 border-t border-border px-4 py-2">
            {PROMPTS.map((p) => (
              <button
                key={p}
                onClick={() => ask(p)}
                className="rounded-sm border border-border bg-surface px-2 py-1 text-[0.625rem] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                <Sparkles className="mr-1 inline size-3" />
                {p}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="flex items-center gap-2 border-t border-border px-3 py-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about this case…"
              className="h-8 flex-1 rounded-sm border border-border bg-surface px-2 text-xs outline-none focus:border-primary/50"
            />
            <button
              type="submit"
              className="grid size-8 place-items-center rounded-sm border border-primary/40 bg-primary/10 text-primary"
              aria-label="Ask copilot"
            >
              <CornerDownLeft className="size-3.5" />
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
