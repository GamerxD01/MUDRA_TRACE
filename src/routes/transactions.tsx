import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowUpDown, Download } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { setActiveCase, useActiveCase, useCaseTransactions, useCases } from "@/lib/intel/store";
import { EmptyState } from "@/components/intel/EmptyState";
import { txUrl } from "@/lib/intel/explorer";
import { Mono, PageHeader, Panel, RiskChip } from "@/components/intel/primitives";
import { usd, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Transaction } from "@/lib/intel/types";

export const Route = createFileRoute("/transactions")({
  head: () => ({
    meta: [
      { title: "Transaction Explorer — TRACE-X" },
      {
        name: "description",
        content:
          "Search, filter and export indexed blockchain transactions with entity labels, VASP tags and per-transaction risk scores.",
      },
      { property: "og:title", content: "TRACE-X Transaction Explorer" },
      { property: "og:description", content: "Indexed transactions with entity labels and risk scoring." },
    ],
  }),
  component: Explorer,
});

const PAGE = 15;

function Explorer() {
  const activeCase = useActiveCase();
  const cases = useCases();
  const [q, setQ] = useState("");
  const [dir, setDir] = useState<"ALL" | "IN" | "OUT">("ALL");
  const [sortKey, setSortKey] = useState<"timestamp" | "usd" | "risk">("timestamp");
  const [asc, setAsc] = useState(false);
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<Transaction | null>(null);
  const caseTx = useCaseTransactions(activeCase?.id ?? null);

  const rows = useMemo(() => {
    const base = caseTx.filter(
      (t) =>
        (dir === "ALL" || t.direction === dir) &&
        `${t.hash} ${t.counterparty} ${t.counterpartyLabel} ${t.entity} ${t.vasp ?? ""}`
          .toLowerCase()
          .includes(q.toLowerCase()),
    );
    const sorted = [...base].sort((a, b) => {
      const x = sortKey === "timestamp" ? a.timestamp.localeCompare(b.timestamp) : a[sortKey] - b[sortKey];
      return asc ? x : -x;
    });
    return sorted;
  }, [caseTx, q, dir, sortKey, asc]);

  const pageRows = rows.slice(page * PAGE, page * PAGE + PAGE);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));

  const exportCsv = () => {
    const head = "timestamp,hash,direction,counterparty,amount,asset,usd,block,risk,entity,vasp";
    const body = rows
      .map((t) =>
        [t.timestamp, t.hash, t.direction, t.counterparty, t.amount, t.asset, t.usd, t.block, t.risk, t.entity, t.vasp ?? ""].join(","),
      )
      .join("\n");
    const blob = new Blob([`${head}\n${body}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeCase?.id ?? "trace"}-transactions.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} transactions`);
  };

  const sortBtn = (key: typeof sortKey, label: string) => (
    <button
      onClick={() => {
        setSortKey(key);
        setAsc(key === sortKey ? !asc : false);
      }}
      className="label-xs flex items-center gap-1 hover:text-foreground"
    >
      {label} <ArrowUpDown className="size-3" />
    </button>
  );

  if (!activeCase) {
    return (
      <>
        <PageHeader
          eyebrow="Ledger"
          title="Transaction Explorer"
          description="Normalised transfer ledger for a traced wallet."
        />
        <EmptyState title="No transactions" detail="Run a wallet trace to index its transfers here." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={`${activeCase.id} · ${activeCase.chain}`}
        title="Transaction Explorer"
        description="Live transfers retrieved from the chain for the selected case. Click any row for full detail and an explorer link."
        actions={
          <button
            onClick={exportCsv}
            className="flex h-8 items-center gap-2 rounded-sm border border-primary/40 bg-primary/10 px-3 text-[0.6875rem] font-semibold tracking-wider text-primary"
          >
            <Download className="size-3.5" /> EXPORT CSV
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={activeCase.id}
          onChange={(e) => {
            setActiveCase(e.target.value);
            setPage(0);
          }}
          className="mono h-8 rounded-sm border border-border bg-surface px-2 text-xs"
        >
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id} — {c.type}
            </option>
          ))}
        </select>
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder="Search hash, counterparty, entity…"
          className="h-8 w-72 rounded-sm border border-border bg-surface px-2.5 text-xs outline-none focus:border-primary/50"
        />
        {(["ALL", "IN", "OUT"] as const).map((d) => (
          <button
            key={d}
            onClick={() => setDir(d)}
            className={cn(
              "h-8 rounded-sm border px-2.5 text-[0.625rem] font-semibold tracking-wider",
              dir === d
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-surface text-muted-foreground",
            )}
          >
            {d}
          </button>
        ))}
        <span className="mono ml-auto text-xs text-muted-foreground">
          {rows.length} transactions indexed
        </span>
      </div>

      <Panel bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="px-4 py-2.5">{sortBtn("timestamp", "Timestamp")}</th>
                <th className="label-xs px-4 py-2.5">Hash</th>
                <th className="label-xs px-4 py-2.5">Dir</th>
                <th className="label-xs px-4 py-2.5">Counterparty</th>
                <th className="label-xs px-4 py-2.5">Amount</th>
                <th className="px-4 py-2.5">{sortBtn("usd", "USD value")}</th>
                <th className="label-xs px-4 py-2.5">Block</th>
                <th className="px-4 py-2.5">{sortBtn("risk", "Risk")}</th>
                <th className="label-xs px-4 py-2.5">Entity</th>
                <th className="label-xs px-4 py-2.5">VASP</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => setDetail(t)}
                  className="cursor-pointer border-b border-border/50 last:border-0 hover:bg-surface/70"
                >
                  <td className="px-4 py-2">
                    <Mono className="text-[0.6875rem] text-muted-foreground">{utc(t.timestamp)}</Mono>
                  </td>
                  <td className="px-4 py-2">
                    <Mono className="text-primary">{shortAddr(t.hash, 10, 8)}</Mono>
                  </td>
                  <td className="px-4 py-2">
                    <span className={t.direction === "IN" ? "text-low" : "text-high"}>{t.direction}</span>
                  </td>
                  <td className="px-4 py-2 text-xs">
                    <div>{t.counterpartyLabel}</div>
                    <Mono className="text-[0.625rem] text-muted-foreground">
                      {shortAddr(t.counterparty, 8, 6)}
                    </Mono>
                  </td>
                  <td className="px-4 py-2">
                    <Mono>
                      {t.amount} {t.asset}
                    </Mono>
                  </td>
                  <td className="px-4 py-2">
                    <Mono>{usd(t.usd)}</Mono>
                  </td>
                  <td className="px-4 py-2">
                    <Mono className="text-muted-foreground">{t.block.toLocaleString()}</Mono>
                  </td>
                  <td className="px-4 py-2">
                    <RiskChip score={t.risk} />
                  </td>
                  <td className="px-4 py-2 text-xs">{t.entity}</td>
                  <td className="px-4 py-2 text-xs text-vasp">{t.vasp ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
          <span className="text-xs text-muted-foreground">
            Page {page + 1} of {pages}
          </span>
          <div className="flex gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="rounded-sm border border-border bg-surface px-2.5 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground"
            >
              PREV
            </button>
            <button
              onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
              className="rounded-sm border border-border bg-surface px-2.5 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground"
            >
              NEXT
            </button>
          </div>
        </div>
      </Panel>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-2xl bg-card">
          <DialogHeader>
            <DialogTitle>Transaction detail</DialogTitle>
          </DialogHeader>
          {detail ? (
            <div className="space-y-2 text-sm">
              {[
                ["Hash", detail.hash],
                ["Timestamp", utc(detail.timestamp)],
                ["Chain", detail.chain],
                ["Direction", detail.direction],
                ["From", detail.from],
                ["To", detail.to],
                ["Amount", `${detail.amount} ${detail.asset}`],
                ["USD value", usd(detail.usd)],
                ["Block", detail.block.toLocaleString()],
                ["Entity", detail.entity],
                ["VASP", detail.vasp ?? "—"],
                ["Risk", String(detail.risk)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-6 border-b border-border/60 py-1.5">
                  <span className="label-xs">{k}</span>
                  <Mono className="truncate text-right">{v}</Mono>
                </div>
              ))}
            </div>
          ) : null}
          {detail ? (
            <a
              href={txUrl(detail.chain, detail.hash)}
              target="_blank"
              rel="noreferrer"
              className="mt-2 block rounded-sm border border-primary/40 bg-primary/10 py-1.5 text-center text-[0.6875rem] font-semibold tracking-wider text-primary"
            >
              VIEW ON PUBLIC BLOCK EXPLORER
            </a>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
