import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowUpDown, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell, counterpartyName } from "@/components/intel/AddressCell";
import { setActiveCase, useActiveCase, useCases } from "@/lib/intel/store";
import { caseStats, fetchAllTransactions, queryTransactions, type CaseStats } from "@/lib/intel/db";
import { EmptyState } from "@/components/intel/EmptyState";
import { txUrl } from "@/lib/intel/explorer";
import { CopyableAddress, Mono, PageHeader, Panel, RiskChip } from "@/components/intel/primitives";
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
      { title: "Transaction Explorer — Mudra Trace" },
      {
        name: "description",
        content:
          "Search, filter and export indexed blockchain transactions with entity labels, VASP tags and per-transaction risk scores.",
      },
      { property: "og:title", content: "Mudra Trace Transaction Explorer" },
      { property: "og:description", content: "Indexed transactions with entity labels and risk scoring." },
    ],
  }),
  component: Explorer,
});

const PAGE = 50;

function Explorer() {
  const activeCase = useActiveCase();
  const cases = useCases();
  const [q, setQ] = useState("");
  const [dir, setDir] = useState<"ALL" | "IN" | "OUT">("ALL");
  const [minUsd, setMinUsd] = useState(0);
  const [sortKey, setSortKey] = useState<"ts" | "usd" | "risk">("ts");
  const [asc, setAsc] = useState(false);
  const [page, setPage] = useState(0);
  const [detail, setDetail] = useState<Transaction | null>(null);

  const [rows, setRows] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [stats, setStats] = useState<CaseStats | null>(null);

  const caseId = activeCase?.id ?? null;

  /* Query the database directly — filtering, sorting and paging all run
     server-side against indexes, so a million-row case stays responsive. */
  useEffect(() => {
    if (!caseId) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      void queryTransactions({
        caseId,
        search: q,
        direction: dir,
        minUsd,
        sortKey,
        ascending: asc,
        page,
        size: PAGE,
      })
        .then((res) => {
          if (cancelled) return;
          setRows(res.rows);
          setTotal(res.total);
        })
        .catch(() => {
          if (!cancelled) toast.error("Could not read the case ledger");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [caseId, q, dir, minUsd, sortKey, asc, page]);

  useEffect(() => {
    if (!caseId) return;
    void caseStats(caseId).then(setStats);
  }, [caseId]);

  const pages = Math.max(1, Math.ceil(total / PAGE));

  const exportCsv = async () => {
    if (!caseId) return;
    setExporting(true);
    try {
      const all = await fetchAllTransactions(caseId);
      const head = "timestamp,hash,direction,counterparty,amount,asset,usd,block,risk,entity,vasp";
      const body = all
        .map((t) =>
          [t.timestamp, t.hash, t.direction, t.counterparty, t.amount, t.asset, t.usd, t.block, t.risk, t.entity, t.vasp ?? ""].join(","),
        )
        .join("\n");
      const blob = new Blob([`${head}\n${body}`], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${caseId}-transactions.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${all.length.toLocaleString()} transactions`);
    } catch {
      toast.error("Export failed");
    } finally {
      setExporting(false);
    }
  };

  const sortBtn = (key: typeof sortKey, label: string) => (
    <button
      onClick={() => {
        setSortKey(key);
        setAsc(key === sortKey ? !asc : false);
        setPage(0);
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
        description="Live transfers retrieved from the chain and indexed in the case database. Search, sort and paging run on the database, so full-volume ledgers stay fast."
        actions={
          <button
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="flex h-8 items-center gap-2 rounded-sm border border-primary/40 bg-primary/10 px-3 text-[0.6875rem] font-semibold tracking-wider text-primary disabled:opacity-60"
          >
            {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {exporting ? "EXPORTING…" : "EXPORT FULL CSV"}
          </button>
        }
      />

      {stats ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {[
            ["Indexed transfers", stats.transactions.toLocaleString()],
            ["Traced value", usd(stats.total_usd)],
            ["Distinct counterparties", stats.counterparties.toLocaleString()],
            ["High-risk transfers", stats.high_risk_transactions.toLocaleString()],
          ].map(([k, v]) => (
            <div key={k} className="rounded-sm border border-border bg-surface px-3 py-2">
              <div className="label-xs">{k}</div>
              <Mono className="text-sm">{v}</Mono>
            </div>
          ))}
        </div>
      ) : null}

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
            onClick={() => {
              setDir(d);
              setPage(0);
            }}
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
        <select
          value={minUsd}
          onChange={(e) => {
            setMinUsd(Number(e.target.value));
            setPage(0);
          }}
          className="h-8 rounded-sm border border-border bg-surface px-2 text-[0.6875rem] tracking-wider text-muted-foreground"
        >
          <option value={0}>ANY VALUE</option>
          <option value={1000}>≥ $1K</option>
          <option value={10000}>≥ $10K</option>
          <option value={100000}>≥ $100K</option>
          <option value={1000000}>≥ $1M</option>
        </select>
        <span className="mono ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {loading ? <Loader2 className="size-3 animate-spin" /> : null}
          {total.toLocaleString()} transactions match
        </span>
      </div>

      <Panel bodyClassName="p-0">
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
              <tr className="border-b border-border text-left">
                <th className="px-4 py-2.5">{sortBtn("ts", "Timestamp")}</th>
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
              {rows.map((t) => (
                <tr
                  key={`${t.hash}-${t.id}`}
                  onClick={() => setDetail(t)}
                  className="cursor-pointer border-b border-border/50 last:border-0 hover:bg-surface/70"
                >
                  <td className="px-4 py-2">
                    <Mono className="text-[0.6875rem] text-muted-foreground">{utc(t.timestamp)}</Mono>
                  </td>
                  <td className="px-4 py-2">
                    <CopyableAddress value={t.hash} head={10} tail={8} label="Transaction hash" className="text-primary" />
                  </td>
                  <td className="px-4 py-2">
                    <span className={t.direction === "IN" ? "text-low" : "text-high"}>{t.direction}</span>
                  </td>
                  <td className="px-4 py-2 text-xs">
                    <div className="mb-1">{counterpartyName(t.counterpartyLabel)}</div>
                    <AddressCell full
                      value={t.counterparty}
                      chain={t.chain}
                      head={8}
                      tail={6}
                      className="text-[0.625rem] text-muted-foreground"
                    />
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
              {!rows.length && !loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-muted-foreground">
                    No transactions match these filters.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
          <span className="text-xs text-muted-foreground">
            Page {page + 1} of {pages.toLocaleString()}
          </span>
          <div className="flex gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="rounded-sm border border-border bg-surface px-2.5 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground disabled:opacity-50"
            >
              PREV
            </button>
            <button
              onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
              disabled={page >= pages - 1}
              className="rounded-sm border border-border bg-surface px-2.5 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground disabled:opacity-50"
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
