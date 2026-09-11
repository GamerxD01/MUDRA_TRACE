import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { ackAlert, ackAllAlerts, setActiveCase, useAlerts } from "@/lib/intel/store";
import { Mono, PageHeader, Panel } from "@/components/intel/primitives";
import { EmptyState } from "@/components/intel/EmptyState";
import { severityBg, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/alerts")({
  head: () => ({
    meta: [
      { title: "Alerts — Mudra Trace Blockchain Intelligence" },
      {
        name: "description",
        content:
          "Alerts for mixer interaction, VASP proximity, large transfers, rapid movement and cross-chain laundering detected in live traces.",
      },
      { property: "og:title", content: "Mudra Trace Alerts" },
      { property: "og:description", content: "Severity-ranked blockchain intelligence alerts." },
    ],
  }),
  component: Alerts,
});

const SEV = ["ALL", "CRITICAL", "HIGH", "MEDIUM", "LOW"];

function Alerts() {
  const [sev, setSev] = useState("ALL");
  const alerts = useAlerts();
  const navigate = useNavigate();
  const rows = alerts.filter((a) => sev === "ALL" || a.severity === sev);

  return (
    <>
      <PageHeader
        eyebrow="Monitoring"
        title="Alerts"
        description="Raised by the risk and typology engines whenever a traced wallet breaches a detection rule."
        actions={
          alerts.length ? (
            <button
              onClick={() => {
                ackAllAlerts();
                toast.success("All alerts acknowledged");
              }}
              className="rounded-sm border border-border bg-surface px-3 py-1.5 text-[0.625rem] font-semibold tracking-wider text-muted-foreground"
            >
              ACKNOWLEDGE ALL
            </button>
          ) : undefined
        }
      />

      {alerts.length === 0 ? (
        <EmptyState
          title="No alerts"
          detail="Alerts are generated from the typologies and risk indicators found in your live traces."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {SEV.map((s) => (
              <button
                key={s}
                onClick={() => setSev(s)}
                className={cn(
                  "rounded-sm border px-2 py-1 text-[0.625rem] font-semibold tracking-wider",
                  sev === s
                    ? "border-primary/50 bg-primary/10 text-primary"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {s}
              </button>
            ))}
            <span className="mono ml-auto text-xs text-muted-foreground">
              {rows.filter((r) => !r.ack).length} unacknowledged
            </span>
          </div>

          <Panel bodyClassName="p-0">
            <ul>
              {rows.map((a) => (
                <li
                  key={a.id}
                  className={cn(
                    "flex flex-wrap items-center gap-3 border-b border-border/50 px-4 py-3 last:border-0",
                    a.ack ? "opacity-60" : "hover:bg-surface/60",
                  )}
                >
                  <span
                    className={cn(
                      "rounded-sm border px-2 py-0.5 text-[0.5625rem] font-semibold tracking-wider",
                      severityBg(a.severity),
                    )}
                  >
                    {a.severity}
                  </span>
                  <div className="min-w-[240px] flex-1">
                    <div className="text-sm font-medium">{a.title}</div>
                    <div className="text-xs text-muted-foreground">{a.detail}</div>
                  </div>
                  <button
                    onClick={() => {
                      setActiveCase(a.caseId);
                      navigate({ to: "/investigations/$caseId", params: { caseId: a.caseId } });
                    }}
                    className="mono text-xs text-primary hover:underline"
                  >
                    {a.caseId}
                  </button>
                  <Mono className="text-[0.6875rem] text-muted-foreground">{utc(a.time)}</Mono>
                  <button
                    disabled={a.ack}
                    onClick={() => {
                      ackAlert(a.id);
                      toast.success("Alert acknowledged");
                    }}
                    className="rounded-sm border border-border bg-surface px-2 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground disabled:opacity-50"
                  >
                    {a.ack ? "ACKNOWLEDGED" : "ACKNOWLEDGE"}
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </>
  );
}
