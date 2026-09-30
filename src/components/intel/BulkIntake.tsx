import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, Download, Loader2, Play, RotateCcw, Square, Upload } from "lucide-react";
import { toast } from "sonner";
import { addLiveCase, createRequest } from "@/lib/intel/store";
import { lookupWallet } from "@/lib/intel/live/chain.functions";
import { buildLiveCase } from "@/lib/intel/live/build";
import { detectChain, isLookupError, isValidAddress, type LiveChain } from "@/lib/intel/live/types";
import { Mono, Panel, RiskChip } from "@/components/intel/primitives";
import { riskBand, usd } from "@/lib/intel/format";
import { getAgencyProfile, getDraftingFloor, getMaxAddresses, getMaxHops } from "@/lib/intel/drafting-floor";
import { cn } from "@/lib/utils";

/** Wallets traced at once — kept low so free provider rate limits hold. */
const CONCURRENCY = 3;

type RowState = "invalid" | "queued" | "tracing" | "done" | "failed" | "stopped";

interface BulkRow {
  key: string;
  address: string;
  chain: LiveChain | null;
  state: RowState;
  message?: string | undefined;
  caseId?: string;
  transfers?: number;
  valueUsd?: number;
  vasp?: string | null;
  confidence?: number | null;
  risk?: number;
  selected?: boolean;
  /** Same gate the VASP Request Center enforces: a reachable exchange
   *  deposit route with confidence at or above the drafting floor. */
  draftable?: boolean;
}

function parseList(text: string): BulkRow[] {
  const seen = new Set<string>();
  const rows: BulkRow[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const address = raw.trim().replace(/^["']|["']$/g, "");
    if (!address) continue;
    const dedupeKey = address.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const chain = detectChain(address);
    rows.push({
      key: dedupeKey,
      address,
      chain,
      state: chain && isValidAddress(address, chain) ? "queued" : "invalid",
      ...(chain ? {} : { message: "Unrecognised address format" }),
    });
  }
  return rows;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

const hex = (n: number) => crypto.randomUUID().replace(/-/g, "").slice(0, n).toUpperCase();

/** New reference per batch run (random suffix — minute resolution collided). */
function batchRef() {
  const d = new Date();
  return `BATCH-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${hex(6)}`;
}

export function BulkIntake() {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<BulkRow[]>([]);
  // Optional officer-supplied prefix; empty = a fresh BATCH-… ref per run.
  const [ref, setRef] = useState("");
  const [lastBatch, setLastBatch] = useState<string | null>(null);
  const [kind, setKind] = useState("Unknown Wallet");
  const [priority, setPriority] = useState<"P1" | "P2" | "P3">("P2");
  const [fir, setFir] = useState("");
  const [officer, setOfficer] = useState("");
  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const stopRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const lookup = useServerFn(lookupWallet);
  // Default officer from Settings → Agency profile.
  useEffect(() => {
    setOfficer((o) => o || getAgencyProfile().officer);
  }, []);
  const officerName = () => officer.trim() || getAgencyProfile().officer || "Unassigned";

  const counts = useMemo(() => {
    const c = { total: rows.length, invalid: 0, queued: 0, tracing: 0, done: 0, failed: 0 };
    for (const r of rows) {
      if (r.state === "invalid") c.invalid++;
      else if (r.state === "queued" || r.state === "stopped") c.queued++;
      else if (r.state === "tracing") c.tracing++;
      else if (r.state === "done") c.done++;
      else if (r.state === "failed") c.failed++;
    }
    return c;
  }, [rows]);

  const summary = useMemo(() => {
    const done = rows.filter((r) => r.state === "done");
    const tally = (pick: (r: BulkRow) => string | undefined) => {
      const m = new Map<string, { wallets: number; value: number }>();
      for (const r of done) {
        const k = pick(r);
        if (!k) continue;
        const cur = m.get(k) ?? { wallets: 0, value: 0 };
        m.set(k, { wallets: cur.wallets + 1, value: cur.value + (r.valueUsd ?? 0) });
      }
      return [...m.entries()].sort((a, b) => b[1].value - a[1].value);
    };
    return {
      value: done.reduce((s, r) => s + (r.valueUsd ?? 0), 0),
      transfers: done.reduce((s, r) => s + (r.transfers ?? 0), 0),
      attributed: done.filter((r) => r.vasp).length,
      unhosted: done.filter((r) => !r.vasp).length,
      // Same HIGH/CRITICAL band as every risk chip (not an ad-hoc 75).
      highRisk: done.filter((r) => {
        const b = riskBand(r.risk ?? 0);
        return b === "HIGH" || b === "CRITICAL";
      }).length,
      byChain: tally((r) => r.chain ?? undefined),
      byVasp: tally((r) => r.vasp ?? (r.state === "done" ? "No VASP in traced depth" : undefined)),
    };
  }, [rows]);

  /** Finished wallets first, highest risk on top — the queue reads as a triage list. */
  const sortedRows = useMemo(
    () =>
      [...rows].sort((a, b) => {
        const rank = (r: BulkRow) => (r.state === "done" ? 0 : r.state === "failed" ? 2 : 1);
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if ((b.risk ?? -1) !== (a.risk ?? -1)) return (b.risk ?? -1) - (a.risk ?? -1);
        return (b.valueUsd ?? 0) - (a.valueUsd ?? 0);
      }),
    [rows],
  );

  const update = (key: string, patch: Partial<BulkRow>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const loadText = (value: string) => {
    setText(value);
    setRows(parseList(value));
  };

  const onFile = async (file: File) => {
    const content = await file.text();
    loadText(content);
    toast.success(`Loaded ${file.name}`);
  };

  /** Traces one wallet and stores it as a normal case. */
  const traceOne = async (row: BulkRow, batch: string) => {
    if (!row.chain) return;
    update(row.key, { state: "tracing", message: undefined });
    try {
      const res = await lookup({
        data: {
          address: row.address,
          chain: row.chain,
          maxDepth: getMaxHops(),
          maxAddresses: getMaxAddresses(),
        },
      });
      if (isLookupError(res)) {
        update(row.key, { state: "failed", message: res.error });
        return;
      }
      // Unique per row even across re-runs/retries of the same batch.
      const caseId = `${batch}-${hex(6)}`;
      const built = buildLiveCase(res, {
        caseId,
        name: `${kind} — ${row.address.slice(0, 10)}…`,
        type: kind,
        priority,
        fir: fir.trim() || "—",
        investigator: officerName(),
      });
      if (!(await addLiveCase(built))) {
        update(row.key, { state: "failed", message: `Case ID ${caseId} already exists` });
        return;
      }
      update(row.key, {
        state: "done",
        caseId: built.investigation.id,
        transfers: built.transactions.length,
        valueUsd: built.investigation.amountUsd,
        vasp: built.investigation.vasp,
        confidence: built.investigation.confidence,
        risk: built.investigation.risk,
        draftable:
          built.investigation.verdictType === "VASP_DEPOSIT" &&
          (built.investigation.confidence ?? 0) >= getDraftingFloor(),
        selected:
          built.investigation.verdictType === "VASP_DEPOSIT" &&
          (built.investigation.confidence ?? 0) >= getDraftingFloor(),
      });
    } catch (e) {
      update(row.key, { state: "failed", message: e instanceof Error ? e.message : "Trace failed" });
    }
  };

  /** Simple bounded worker pool over the queued rows. */
  const runBatch = async (only?: Set<string>) => {
    const targets = rows.filter(
      (r) => r.state !== "invalid" && (only ? only.has(r.key) : r.state === "queued" || r.state === "stopped"),
    );
    if (!targets.length) {
      toast.error("Nothing queued to trace");
      return;
    }
    stopRef.current = false;
    const batch = ref.trim() || batchRef();
    setLastBatch(batch);
    setRunning(true);
    setStartedAt(Date.now());
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    setElapsed(0);

    let cursor = 0;
    const worker = async () => {
      while (!stopRef.current) {
        const i = cursor++;
        if (i >= targets.length) break;
        const row = targets[i];
        if (!row) break;
        await traceOne(row, batch);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));

    clearInterval(timer);
    setRunning(false);
    setStartedAt(null);
    if (stopRef.current) {
      setRows((prev) => prev.map((r) => (r.state === "queued" ? { ...r, state: "stopped" } : r)));
      toast.info("Batch stopped — completed wallets are saved");
    } else {
      toast.success("Batch complete");
    }
  };

  const retryFailed = () => {
    const failed = new Set(rows.filter((r) => r.state === "failed").map((r) => r.key));
    if (!failed.size) return;
    void runBatch(failed);
  };

  const exportCsv = () => {
    const head = "address,chain,status,case,transfers,usd,vasp,confidence,risk,message";
    const body = rows
      .map((r) =>
        [
          r.address,
          r.chain ?? "",
          r.state,
          r.caseId ?? "",
          r.transfers ?? "",
          r.valueUsd ?? "",
          r.vasp ?? "",
          r.confidence ?? "",
          r.risk ?? "",
          (r.message ?? "").replace(/,/g, ";"),
        ].join(","),
      )
      .join("\n");
    const blob = new Blob([`${head}\n${body}`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${lastBatch ?? (ref || "batch")}-summary.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const raiseGrouped = () => {
    // Grouped disclosure used to draft for any row with a VASP name,
    // bypassing the verdict / drafting-floor gate the Request Center applies.
    const picked = rows.filter((r) => r.state === "done" && r.selected && r.vasp && r.draftable);
    if (!picked.length) {
      toast.error("Select at least one wallet with an eligible exchange route (verdict VASP deposit, confidence at or above the drafting floor)");
      return;
    }
    const byVasp = new Map<string, BulkRow[]>();
    for (const r of picked) {
      const list = byVasp.get(r.vasp as string) ?? [];
      list.push(r);
      byVasp.set(r.vasp as string, list);
    }
    // One request per case (grouped by VASP) — a joined "A + B" caseId
    // matched no real case and broke every case-scoped view of the request.
    let drafted = 0;
    for (const [vasp, list] of byVasp) {
      for (const r of list) {
        if (!r.caseId) continue;
        createRequest({
          caseId: r.caseId,
          vasp,
          kind: "DISCLOSURE",
          status: "DRAFT",
          officer: officerName(),
        });
        drafted++;
      }
    }
    toast.success(
      `Drafted ${drafted} disclosure request${drafted === 1 ? "" : "s"} to ${byVasp.size} VASP${byVasp.size === 1 ? "" : "s"}`,
    );
  };

  const stateTone: Record<RowState, string> = {
    invalid: "text-high",
    queued: "text-muted-foreground",
    stopped: "text-muted-foreground",
    tracing: "text-primary",
    done: "text-low",
    failed: "text-high",
  };

  const progress = counts.total ? ((counts.done + counts.failed) / Math.max(1, counts.total - counts.invalid)) * 100 : 0;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Wallet list">
          <textarea
            value={text}
            onChange={(e) => loadText(e.target.value)}
            placeholder={"Paste wallet addresses — one per line, or comma separated.\n0x28C6c06298d514Db089934071355E5743bf21d60\nTQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE\nbc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh"}
            className="mono h-44 w-full resize-y rounded-sm border border-border bg-surface p-3 text-xs outline-none focus:border-primary/50"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,text/plain,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="flex h-8 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground"
            >
              <Upload className="size-3.5" /> LOAD CSV / TXT
            </button>
            <button
              onClick={() => loadText("")}
              className="h-8 rounded-sm border border-border bg-surface px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground"
            >
              CLEAR
            </button>
            <span className="mono ml-auto text-xs text-muted-foreground">
              {counts.total} parsed · {counts.invalid} invalid
            </span>
          </div>
        </Panel>

        <Panel title="Case details">
          <div className="space-y-2.5">
            {[
              ["Batch reference (optional)", ref, setRef, lastBatch ?? "Auto-generated per run"],
              ["FIR / DD number", fir, setFir, "FIR 0142/2026"],
              ["Investigating officer", officer, setOfficer, "Unassigned"],
            ].map(([label, value, setter, ph]) => (
              <label key={label as string} className="block">
                <span className="label-xs">{label as string}</span>
                <input
                  value={value as string}
                  onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                  placeholder={ph as string}
                  className="mono mt-1 h-8 w-full rounded-sm border border-border bg-surface px-2.5 text-xs outline-none focus:border-primary/50"
                />
              </label>
            ))}
            <label className="block">
              <span className="label-xs">Crime type</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="mt-1 h-8 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              >
                {[
                  "Unknown Wallet",
                  "Investment Fraud",
                  "Ransomware Payment",
                  "Darknet Proceeds",
                  "Cross-Chain Laundering",
                  "Terror Financing",
                  "Sextortion",
                  "Phishing",
                  "Money Laundering",
                ].map(
                  (k) => (
                    <option key={k}>{k}</option>
                  ),
                )}
              </select>
            </label>
            <div>
              <span className="label-xs">Priority</span>
              <div className="mt-1 flex gap-1.5">
                {(["P1", "P2", "P3"] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPriority(p)}
                    className={cn(
                      "h-8 flex-1 rounded-sm border text-[0.625rem] font-semibold tracking-wider",
                      priority === p
                        ? "border-primary/50 bg-primary/10 text-primary"
                        : "border-border bg-surface text-muted-foreground",
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => void runBatch()}
          disabled={running || counts.queued === 0}
          className="flex h-9 items-center gap-2 rounded-sm border border-primary/40 bg-primary/10 px-4 text-[0.6875rem] font-semibold tracking-wider text-primary disabled:opacity-50"
        >
          {running ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
          {running ? "TRACING BATCH…" : `RUN BATCH (${counts.queued})`}
        </button>
        {running ? (
          <button
            onClick={() => {
              stopRef.current = true;
            }}
            className="flex h-9 items-center gap-2 rounded-sm border border-high/40 bg-high/10 px-3 text-[0.6875rem] font-semibold tracking-wider text-high"
          >
            <Square className="size-3.5" /> STOP
          </button>
        ) : null}
        <button
          onClick={retryFailed}
          disabled={running || counts.failed === 0}
          className="flex h-9 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground disabled:opacity-50"
        >
          <RotateCcw className="size-3.5" /> RETRY FAILED ({counts.failed})
        </button>
        <button
          onClick={exportCsv}
          disabled={!rows.length}
          className="flex h-9 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground disabled:opacity-50"
        >
          <Download className="size-3.5" /> EXPORT SUMMARY
        </button>
        <button
          onClick={raiseGrouped}
          disabled={!summary.attributed}
          className="flex h-9 items-center gap-2 rounded-sm border border-vasp/40 bg-vasp/10 px-3 text-[0.6875rem] font-semibold tracking-wider text-vasp disabled:opacity-50"
        >
          RAISE GROUPED DISCLOSURE
        </button>
        {startedAt ? (
          <span className="mono ml-auto text-xs text-muted-foreground">
            {counts.done + counts.failed}/{counts.total - counts.invalid} · {elapsed}s elapsed
          </span>
        ) : null}
      </div>

      {counts.total - counts.invalid > 0 ? (
        <div className="h-1 w-full overflow-hidden rounded-full bg-surface">
          <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, progress)}%` }} />
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {[
          ["Wallets traced", `${counts.done}`],
          ["Transfers indexed", summary.transfers.toLocaleString()],
          ["Value traced", usd(summary.value)],
          ["High risk wallets", `${summary.highRisk}`],
          ["Reached a VASP / none in traced depth", `${summary.attributed} / ${summary.unhosted}`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-sm border border-border bg-surface px-3 py-2">
            <div className="label-xs">{k}</div>
            <Mono className="text-sm">{v}</Mono>
          </div>
        ))}
      </div>

      {summary.byChain.length > 0 ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[
            { title: "By blockchain", data: summary.byChain },
            { title: "By nearest exchange / VASP", data: summary.byVasp },
          ].map((b) => (
            <Panel key={b.title} title={b.title} bodyClassName="p-0">
              <ul className="divide-y divide-border/50">
                {b.data.slice(0, 8).map(([k, v]) => (
                  <li key={k} className="flex items-center justify-between gap-3 px-4 py-2">
                    <span className="truncate text-xs">{k}</span>
                    <Mono className="text-[0.6875rem] text-muted-foreground">
                      {v.wallets} wallet{v.wallets > 1 ? "s" : ""} · {usd(v.value)}
                    </Mono>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      ) : null}


      <Panel title="Batch queue" bodyClassName="p-0">
        {!rows.length ? (
          <p className="p-4 text-xs text-muted-foreground">
            Paste or load a wallet list above to build the queue.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="label-xs px-3 py-2.5">Pick</th>
                  <th className="label-xs px-3 py-2.5">Address</th>
                  <th className="label-xs px-3 py-2.5">Chain</th>
                  <th className="label-xs px-3 py-2.5">Status</th>
                  <th className="label-xs px-3 py-2.5">Transfers</th>
                  <th className="label-xs px-3 py-2.5">Value</th>
                  <th className="label-xs px-3 py-2.5">Nearest VASP</th>
                  <th className="label-xs px-3 py-2.5">Conf.</th>
                  <th className="label-xs px-3 py-2.5">Risk</th>
                  <th className="label-xs px-3 py-2.5">Case</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((r) => (
                  <tr key={r.key} className="border-b border-border/50 last:border-0">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={!!r.selected}
                        disabled={r.state !== "done"}
                        onChange={(e) => update(r.key, { selected: e.target.checked })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Mono className="text-[0.6875rem]">{r.address}</Mono>
                      {r.message ? (
                        <div className="flex items-center gap-1 text-[0.625rem] text-high">
                          <AlertTriangle className="size-3" /> {r.message}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-xs">{r.chain ?? "—"}</td>
                    <td className={cn("px-3 py-2 text-[0.6875rem] font-semibold tracking-wider", stateTone[r.state])}>
                      <span className="inline-flex items-center gap-1.5">
                        {r.state === "tracing" ? <Loader2 className="size-3 animate-spin" /> : null}
                        {r.state === "done" ? <Check className="size-3" /> : null}
                        {r.state.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <Mono>{r.transfers?.toLocaleString() ?? "—"}</Mono>
                    </td>
                    <td className="px-3 py-2">
                      <Mono>{r.valueUsd != null ? usd(r.valueUsd) : "—"}</Mono>
                    </td>
                    <td className="px-3 py-2 text-xs text-vasp">{r.vasp ?? (r.state === "done" ? "No VASP in traced depth" : "—")}</td>
                    <td className="px-3 py-2">
                      <Mono>{r.confidence != null ? `${r.confidence}%` : "—"}</Mono>
                    </td>
                    <td className="px-3 py-2">{r.risk != null ? <RiskChip score={r.risk} /> : "—"}</td>
                    <td className="px-3 py-2 text-xs">
                      {r.caseId ? (
                        <Link
                          to="/investigations/$caseId"
                          params={{ caseId: r.caseId }}
                          className="text-primary hover:underline"
                        >
                          {r.caseId}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
