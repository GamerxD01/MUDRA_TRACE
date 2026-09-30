import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import { clearWorkspace, removeLiveCase, setActiveCase, useCases } from "@/lib/intel/store";
import { CopyableAddress, Mono, PageHeader, Panel, RiskChip } from "@/components/intel/primitives";
import { NewInvestigation } from "@/components/intel/NewInvestigation";
import { EmptyState } from "@/components/intel/EmptyState";
import { statusTone, usd, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/investigations/")({
  head: () => ({
    meta: [
      { title: "Investigations — Mudra Trace Case Management" },
      {
        name: "description",
        content:
          "Cryptocurrency investigation case register with risk scores, VASP attribution status and assigned investigators.",
      },
      { property: "og:title", content: "Mudra Trace Investigations" },
      { property: "og:description", content: "Crypto case register with attribution and risk status." },
    ],
  }),
  component: Investigations,
});

const STATUSES = ["ALL", "NEW", "ANALYZING", "ATTRIBUTED", "UNDER REVIEW", "REQUEST SENT", "FROZEN", "CLOSED"];

function Investigations() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ALL");
  const navigate = useNavigate();
  const cases = useCases();

  const rows = useMemo(
    () =>
      cases.filter(
        (c) =>
          (status === "ALL" || c.status === status) &&
          `${c.id} ${c.name} ${c.primaryWallet} ${c.vasp ?? ""} ${c.investigator}`
            .toLowerCase()
            .includes(q.toLowerCase()),
      ),
    [q, status, cases],
  );

  const open = (id: string) => {
    setActiveCase(id);
    navigate({ to: "/investigations/$caseId", params: { caseId: id } });
  };

  return (
    <>
      <PageHeader
        eyebrow="Case management"
        title="Investigations"
        description="Every case here was opened by tracing a real wallet on-chain. Delete the ones you no longer need."
        actions={
          <>
            {cases.length > 0 ? (
              <button
                onClick={() => {
                  if (!window.confirm(`Delete all ${cases.length} cases? This cannot be undone.`))
                    return;
                  void clearWorkspace()
                    .then(() => toast.success("All cases cleared"))
                    .catch(() => toast.error("Could not clear the caseload"));
                }}
                className="h-8 rounded-sm border border-high/40 px-2.5 text-[0.6875rem] font-semibold tracking-wider text-high transition-colors hover:bg-high/10"
              >
                CLEAR ALL CASES
              </button>
            ) : null}
            <NewInvestigation />
          </>
        }
      />

      {cases.length === 0 ? <EmptyState title="No cases open" /> : null}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter by case, wallet, VASP or investigator…"
          className="h-8 w-72 rounded-sm border border-border bg-surface px-2.5 text-xs outline-none focus:border-primary/50"
        />
        <div className="flex flex-wrap gap-1">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={cn(
                "rounded-sm border px-2 py-1 text-[0.625rem] font-semibold tracking-wider",
                status === s
                  ? "border-primary/50 bg-primary/10 text-primary"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <span className="mono ml-auto text-xs text-muted-foreground">{rows.length} cases</span>
      </div>

      <Panel bodyClassName="p-0">
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
              <tr className="border-b border-border text-left">
                {[
                  "Case ID",
                  "Case name",
                  "Primary wallet",
                  "Blockchain",
                  "Risk",
                  "VASP",
                  "Confidence",
                  "Value",
                  "Status",
                  "Investigator",
                  "Last updated",
                  "",
                ].map((h) => (
                  <th key={h} className="label-xs px-4 py-2.5 font-semibold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => open(c.id)}
                  className="cursor-pointer border-b border-border/50 transition-colors last:border-0 hover:bg-surface/70"
                >
                  <td className="px-4 py-3">
                    <Mono className="text-primary">{c.id}</Mono>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-xs">{c.name}</td>
                  <td className="px-4 py-3">
                    <AddressCell value={c.primaryWallet} chain={c.chain} head={10} tail={6} className="text-muted-foreground" />
                  </td>
                  <td className="px-4 py-3 text-xs">{c.chainPath ?? c.chain}</td>
                  <td className="px-4 py-3">
                    <RiskChip score={c.risk} />
                  </td>
                  <td className="px-4 py-3 text-xs text-vasp">{c.vasp ?? "—"}</td>
                  <td className="px-4 py-3">
                    <Mono>{c.confidence ? `${c.confidence}%` : "—"}</Mono>
                  </td>
                  <td className="px-4 py-3">
                    <Mono>{usd(c.amountUsd)}</Mono>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "rounded-sm border px-2 py-0.5 text-[0.625rem] font-semibold tracking-wider whitespace-nowrap",
                        statusTone(c.status),
                      )}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{c.investigator}</td>
                  <td className="px-4 py-3">
                    <Mono className="text-[0.6875rem] text-muted-foreground">{utc(c.updated)}</Mono>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      title="Delete this case"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!window.confirm(`Delete ${c.id}?`)) return;
                        removeLiveCase(c.id);
                        toast.success(`${c.id} deleted`);
                      }}
                      className="rounded-sm border border-border p-1 text-muted-foreground transition-colors hover:border-high/50 hover:text-high"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
