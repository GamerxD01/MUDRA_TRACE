import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import { setActiveCase, useActiveCase, useCases } from "@/lib/intel/store";
import { CopyableAddress, Meter, Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Copilot } from "@/components/intel/Copilot";
import { EmptyState } from "@/components/intel/EmptyState";
import { cn } from "@/lib/utils";
import { pts } from "@/lib/intel/format";

export const Route = createFileRoute("/attribution")({
  head: () => ({
    meta: [
      { title: "VASP Attribution Engine — Mudra Trace" },
      {
        name: "description",
        content:
          "Ranked exchange and VASP candidates with weighted evidence, hop distance, deposit relationship and full attribution reasoning.",
      },
      { property: "og:title", content: "Mudra Trace VASP Attribution Engine" },
      { property: "og:description", content: "Ranked VASP candidates with explainable evidence scoring." },
    ],
  }),
  component: AttributionPage,
});

function AttributionPage() {
  const activeCase = useActiveCase();
  const cases = useCases();
  const [openId, setOpenId] = useState<string | null>(null);
  const attributions = activeCase?.attributions ?? [];
  const expanded = openId ?? attributions[0]?.entityId ?? null;

  if (!activeCase) {
    return (
      <>
        <PageHeader
          eyebrow="Attribution"
          title="VASP Attribution Engine"
          description="Ranks the nearest deposit-accepting exchange for a traced wallet using weighted on-chain evidence."
        />
        <EmptyState
          title="No case selected"
          detail="Trace a suspect wallet first — attribution runs against the counterparties found on-chain."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={`${activeCase.id} · ${activeCase.chain}`}
        title="VASP Attribution Engine"
        description="Candidates are ranked by weighted evidence, not by proximity alone. Every score is fully decomposed below."
        actions={
          <select
            value={activeCase.id}
            onChange={(e) => setActiveCase(e.target.value)}
            className="mono h-8 rounded-sm border border-border bg-surface px-2 text-xs"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} — {c.type}
              </option>
            ))}
          </select>
        }
      />

      {attributions.length === 0 ? (
        <Panel>
          <p className="text-sm text-muted-foreground">
            No VASP candidate was identified on the traced path. Recommend continued monitoring.
          </p>
        </Panel>
      ) : null}

      <div className="space-y-3">
        {attributions.map((a, i) => {
          const open = expanded === a.entityId;
          const matchedWeight = a.evidence.filter((e) => e.matched).reduce((s, e) => s + e.weight, 0);
          // Weights are log-odds points; bars scale to the largest weight shown.
          const maxWeight = Math.max(1, ...a.evidence.map((e) => Math.abs(e.weight)));
          return (
            <Panel key={a.entityId} bodyClassName="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="mono text-lg text-muted-foreground">#{i + 1}</span>
                <span className="text-xl font-semibold text-vasp">{a.entityName}</span>
                <Tag tone="info">{a.hops} HOPS</Tag>
                <Tag tone={a.directDeposit === "YES" ? "primary" : "neutral"}>
                  DIRECT DEPOSIT {a.directDeposit}
                </Tag>
                <Tag>{a.evidence.filter((e) => e.matched).length} INDICATORS</Tag>
                <span className="mono ml-auto text-2xl">{a.confidence}%</span>
              </div>
              <div className="mt-2">
                <Meter value={a.confidence} />
              </div>
              <div className="mono mt-2 text-xs text-muted-foreground">
                Deposit address{" "}
                <AddressCell full value={a.depositAddress} head={14} tail={8} /> · matched evidence{" "}
                {pts(matchedWeight)}
              </div>

              <button
                onClick={() => setOpenId(open ? null : a.entityId)}
                className="mt-3 flex items-center gap-1.5 text-[0.6875rem] font-semibold tracking-wider text-primary"
              >
                WHY THIS ATTRIBUTION?
                <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
              </button>

              {open ? (
                <div className="mt-3 grid gap-4 lg:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="label-xs">Attribution evidence</div>
                    {a.evidence.map((e) => (
                      <div
                        key={e.label}
                        className="flex items-start gap-2.5 rounded-sm border border-border bg-surface/60 p-2.5"
                      >
                        <span className={e.matched ? "text-low" : "text-muted-foreground"}>
                          {e.matched ? "✓" : "—"}
                        </span>
                        <div className="flex-1">
                          <div className="flex justify-between text-xs font-semibold">
                            <span>
                              {e.label}
                              {e.matched ? null : (
                                <span className="ml-1.5 font-normal text-muted-foreground">(not observed)</span>
                              )}
                            </span>
                            <span className="mono">{pts(e.weight)}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">{e.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="label-xs">Evidence score breakdown</div>
                    <div className="mt-2 space-y-2">
                      {a.evidence.map((e) => (
                        <div key={e.label}>
                          <div className="flex justify-between text-xs">
                            <span className={e.matched ? "" : "text-muted-foreground line-through"}>
                              {e.label}
                            </span>
                            <span className="mono">{pts(e.weight)}</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                            <div
                              className={cn("h-full rounded-full", e.matched ? "bg-primary" : "bg-muted")}
                              style={{ width: `${(Math.abs(e.weight) / maxWeight) * 100}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="mt-3 rounded-sm border border-border bg-surface/60 p-2.5 text-xs leading-relaxed text-muted-foreground">
                      {a.narrative}
                    </p>
                  </div>
                </div>
              ) : null}
            </Panel>
          );
        })}
      </div>

      {attributions[0] ? (
        <Panel title="Recommended action">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="label-xs">Recommended VASP</div>
              <div className="text-xl font-semibold text-vasp">
                {attributions[0].entityName}
              </div>
              <Mono className="text-xs text-muted-foreground">
                confidence {attributions[0].confidence}% ·{" "}
                {attributions[0].evidence.filter((e) => e.matched).length} indicators
              </Mono>
            </div>
            <div className="flex gap-2">
              <Link
                to="/requests"
                className="rounded-sm border border-primary/40 bg-primary/10 px-3 py-2 text-[0.6875rem] font-semibold tracking-wider text-primary"
              >
                GENERATE DISCLOSURE REQUEST
              </Link>
              <Link
                to="/reports"
                className="rounded-sm border border-border bg-surface px-3 py-2 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground"
              >
                GENERATE REPORT
              </Link>
            </div>
          </div>
        </Panel>
      ) : null}

      <Copilot key={activeCase.id} activeCase={activeCase} />
    </>
  );
}
