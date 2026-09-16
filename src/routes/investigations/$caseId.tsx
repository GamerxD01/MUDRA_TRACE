import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { shortAddr } from "@/lib/intel/data";
import { addressUrl, txUrl } from "@/lib/intel/explorer";
import {
  addCaseNote,
  removeLiveCase,
  setActiveCase,
  setCaseStatus,
  useCaseNotes,
  useCases,
  useCaseTransactions,
} from "@/lib/intel/store";
import { WalletTracking } from "@/components/intel/WalletTracking";
import {
  CopyableAddress,
  KeyValue,
  Meter,
  Mono,
  PageHeader,
  Panel,
  RiskChip,
  RiskGauge,
  Tag,
} from "@/components/intel/primitives";
import { LazyFlowGraph } from "@/components/intel/LazyFlowGraph";
import { Copilot } from "@/components/intel/Copilot";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { severityBg, statusTone, usd, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { getDraftingFloor } from "@/lib/intel/drafting-floor";
import { canonicalNearestVasp } from "@/lib/intel/nearest";

/** Mirrors the shortening the trace builder uses for graph node labels. */
function graphShort(a: string) {
  return a.length > 16 ? `${a.slice(0, 8)}\u2026${a.slice(-4)}` : a;
}

export const Route = createFileRoute("/investigations/$caseId")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.caseId} — Mudra Trace Case Workspace` },
      {
        name: "description",
        content: `Investigation workspace for ${params.caseId}: fund flow, entities, VASP attribution, risk scoring and disclosure requests.`,
      },
      { property: "og:title", content: `${params.caseId} — Mudra Trace` },
      { property: "og:description", content: "Crypto investigation workspace with attribution evidence." },
    ],
  }),
  component: CaseWorkspace,
});

function CaseWorkspace() {
  const { caseId } = Route.useParams();
  const cases = useCases();
  const c = cases.find((x) => x.id === caseId);
  const txs = useCaseTransactions(caseId).slice(0, 12);
  const notes = useCaseNotes(caseId);
  const [draft, setDraft] = useState("");
  const navigate = useNavigate();
  const floor = getDraftingFloor();
  const candidates = c?.vaspCandidates ?? [];
  const nearestCandidate = canonicalNearestVasp(candidates);
  const allTxs = useCaseTransactions(caseId);

  // Full addresses seen anywhere in this case, keyed by the shortened form the
  // graph stores, so every table can show and copy the complete address.
  const addressBook = new Map<string, string>();
  const remember = (a?: string) => {
    if (!a) return;
    addressBook.set(graphShort(a), a);
  };
  remember(c?.primaryWallet);
  for (const t of allTxs) {
    remember(t.from);
    remember(t.to);
    remember(t.counterparty);
  }
  for (const cand of candidates) remember(cand.depositAddress);
  for (const a of c?.attributions ?? []) remember(a.depositAddress);

  // Terminal wallets: addresses that received traced value and sent none onward.
  const destinations = (() => {
    const received = new Map<string, { usd: number; label: string; txCount: number; last: string }>();
    const sent = new Set<string>();
    for (const t of allTxs) {
      if (t.to) {
        const key = t.to.toLowerCase();
        const prev = received.get(key);
        received.set(key, {
          usd: (prev?.usd ?? 0) + t.usd,
          label: t.counterpartyLabel && t.direction === "OUT" ? t.counterpartyLabel : (prev?.label ?? ""),
          txCount: (prev?.txCount ?? 0) + 1,
          last: !prev || t.timestamp > prev.last ? t.timestamp : prev.last,
        });
      }
      if (t.from) sent.add(t.from.toLowerCase());
    }
    const subject = c?.primaryWallet?.toLowerCase();
    const rows = [...received.entries()]
      .filter(([addr]) => addr !== subject)
      .map(([addr, v]) => ({ address: addr, ...v, terminal: !sent.has(addr) }));
    const terminal = rows.filter((r) => r.terminal);
    return (terminal.length ? terminal : rows).sort((a, b) => b.usd - a.usd).slice(0, 8);
  })();

  useEffect(() => {
    if (c) setActiveCase(c.id);
  }, [c]);

  if (!c) {
    return (
      <div className="rounded-sm border border-border bg-card p-6">
        <div className="label-xs text-high">Case not available</div>
        <p className="mt-2 text-xs text-muted-foreground">
          {caseId} could not be loaded — it may have been deleted, or the case list is still
          loading. Open it again from Investigations, or re-run the trace.
        </p>
      </div>
    );
  }

  const top = c.attributions[0];

  return (
    <>
      <Link
        to="/investigations"
        className="inline-flex w-fit items-center gap-1.5 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-3.5" /> BACK TO INVESTIGATIONS
      </Link>
      <PageHeader
        eyebrow={`${c.fir} · Priority ${c.priority} · Opened ${utc(c.opened)}`}
        title={c.name}
        description={c.summary}
        actions={
          <>
            <select
              value={c.status}
              onChange={(e) => setCaseStatus(c.id, e.target.value as typeof c.status)}
              className={cn(
                "mono h-8 rounded-sm border px-2 text-[0.625rem] font-semibold tracking-wider",
                statusTone(c.status),
              )}
            >
              {["NEW", "ANALYZING", "ATTRIBUTED", "UNDER REVIEW", "REQUEST SENT", "FROZEN", "CLOSED"].map(
                (s) => (
                  <option key={s} value={s} className="bg-surface text-foreground">
                    {s}
                  </option>
                ),
              )}
            </select>
            <Button
              variant="outline"
              className="h-8 text-[0.6875rem] tracking-wider"
              onClick={() => navigate({ to: "/reports" })}
            >
              GENERATE REPORT
            </Button>
            <Button
              className="h-8 text-[0.6875rem] tracking-wider"
              onClick={() => navigate({ to: "/requests" })}
            >
              VASP REQUEST
            </Button>
            <Button
              variant="outline"
              className="h-8 border-high/40 text-[0.6875rem] tracking-wider text-high hover:bg-high/10"
              onClick={() => {
                if (!window.confirm(`Delete ${c.id}? This removes the case and its ledger.`)) return;
                removeLiveCase(c.id);
                toast.success(`${c.id} deleted`);
                navigate({ to: "/investigations" });
              }}
            >
              DELETE CASE
            </Button>
          </>
        }
      />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <Panel bodyClassName="p-3">
          <div className="label-xs">Primary wallet</div>
          <div className="mt-1">
            <CopyableAddress value={c.primaryWallet} head={14} tail={8} className="text-primary" />
          </div>
          <Link
            to="/wallet"
            search={{ address: c.primaryWallet }}
            className="text-[0.625rem] tracking-wider text-primary hover:underline"
          >
            OPEN WALLET →
          </Link>
          <div className="mt-1 text-xs text-muted-foreground">{c.chainPath ?? c.chain}</div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Risk</div>
          <div className="mt-1">
            <RiskChip score={c.risk} />
          </div>
          <div className="mt-2">
            <Meter value={c.risk} tone="risk" />
          </div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Nearest VASP</div>
          <div className="mt-1 text-lg font-semibold text-vasp">
            {c.vasp ?? nearestCandidate?.entityName ?? "None reached"}
          </div>
          <div className="mono text-xs text-muted-foreground">
            {c.confidence
              ? `${c.confidence}% confidence${c.confidence < floor ? " · below drafting floor" : ""}${
                  nearestCandidate ? ` · ${nearestCandidate.hops} hop${nearestCandidate.hops > 1 ? "s" : ""}` : ""
                }`
              : nearestCandidate
                ? `${nearestCandidate.hops} hop${nearestCandidate.hops > 1 ? "s" : ""} · ${nearestCandidate.share}% of traced value · context only`
                : "No exchange reached in traced path"}
          </div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Traced value</div>
          <div className="mono mt-1 text-lg font-semibold">{usd(c.amountUsd)}</div>
          <div className="text-xs text-muted-foreground">{c.graph.edges.length} traced flows</div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Investigator</div>
          <div className="mt-1 text-sm">{c.investigator}</div>
          <div className="text-xs text-muted-foreground">Updated {utc(c.updated)}</div>
        </Panel>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-transparent p-0">
          {[
            "overview",
            "tracking",
            "wallets",
            "transactions",
            "fund flow",
            "entities",
            "attribution",
            "risk",
            "evidence",
            "notes",
          ].map((t) => (
            <TabsTrigger
              key={t}
              value={t}
              className="rounded-sm border border-border bg-surface px-3 py-1.5 text-[0.6875rem] font-semibold tracking-wider uppercase data-[state=active]:border-primary/50 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"
            >
              {t}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-5 xl:grid-cols-3">
          <Panel title="Investigation timeline" className="xl:col-span-2" bodyClassName="p-0">
            <ol className="relative px-4 py-3">
              {c.timeline.map((t, i) => (
                <li key={i} className="relative flex gap-4 pb-4 last:pb-0">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        "mt-1 size-2.5 rounded-full border",
                        t.kind === "alert"
                          ? "border-critical bg-critical/40"
                          : t.kind === "detection"
                            ? "border-medium bg-medium/40"
                            : t.kind === "system"
                              ? "border-primary bg-primary/40"
                              : "border-border bg-surface-2",
                      )}
                    />
                    {i < c.timeline.length - 1 ? (
                      <span className="w-px flex-1 bg-border" />
                    ) : null}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-baseline gap-2">
                      <Mono className="text-primary">{t.time}</Mono>
                      <span className="text-[0.625rem] tracking-wider text-muted-foreground">
                        {t.date}
                      </span>
                    </div>
                    <div className="text-sm">{t.title}</div>
                    <div className="text-xs text-muted-foreground">{t.detail}</div>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>

          <div className="space-y-5">
          <Panel title="Detected typologies" bodyClassName="space-y-2">
              {c.typologies.map((t) => (
                <details key={t.id} className="group rounded-sm border border-border bg-surface/60 p-2.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between">
                    <span className="text-xs font-semibold tracking-wider uppercase">{t.name}</span>
                    <span
                      className={cn(
                        "rounded-sm border px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-wider",
                        severityBg(t.severity),
                      )}
                    >
                      {t.severity}
                    </span>
                  </summary>
                  <div className="mt-1.5">
                    <Meter value={t.confidence} />
                  </div>
                  <div className="mono mt-1 text-[0.625rem] text-muted-foreground">
                    {t.confidence}% · {t.evidence}
                  </div>
                  {t.evidenceBasis?.length ? (
                    <ul className="mt-2 space-y-1 border-t border-border pt-2 text-[0.625rem] text-muted-foreground">
                      {t.evidenceBasis.map((e) => (
                        <li key={e.signalId} className="flex items-start justify-between gap-2">
                          <span className="flex-1">{e.reason}</span>
                          <span className="shrink-0 text-[0.5625rem] text-foreground/70">{e.source}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </details>
              ))}
            </Panel>
            <Panel title="Where the funds landed" bodyClassName="space-y-2">
              {destinations.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No onward destinations were observed in the traced path.
                </p>
              ) : (
                destinations.map((d) => (
                  <div key={d.address} className="rounded-sm border border-border bg-surface/60 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">
                        {d.label || "Unknown wallet"}
                      </span>
                      <Mono className="text-[0.6875rem] text-muted-foreground">{usd(d.usd)}</Mono>
                    </div>
                    <div className="mt-1">
                      <CopyableAddress
                        value={d.address}
                        head={14}
                        tail={8}
                        href={addressUrl(c.chain, d.address)}
                        className="text-muted-foreground"
                      />
                    </div>
                    <div className="mono mt-1 flex items-center gap-2 text-[0.625rem] text-muted-foreground">
                      <span>
                        {d.txCount} transfer{d.txCount > 1 ? "s" : ""} · {d.terminal ? "end of traced path" : "still moving"}
                      </span>
                      <Link
                        to="/wallet"
                        search={{ address: d.address }}
                        className="ml-auto tracking-wider text-primary hover:underline"
                      >
                        TRACE →
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </Panel>
            <Panel title="Case metadata">
              <KeyValue k="FIR" v={c.fir} />
              <KeyValue k="Type" v={c.type} />
              <KeyValue k="Opened" v={utc(c.opened)} />
              <KeyValue k="Priority" v={c.priority} />
              <KeyValue k="Graph nodes" v={c.graph.nodes.length} />
            </Panel>
          </div>
        </TabsContent>

        <TabsContent value="tracking" className="mt-4">
          <WalletTracking c={c} />
        </TabsContent>



        <TabsContent value="wallets" className="mt-4">
          <Panel title="Suspect and related wallets" bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  {["Node", "Role", "Address", "Chain", "Risk"].map((h) => (
                    <th key={h} className="label-xs px-4 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.graph.nodes.map((n) => (
                  <tr key={n.id} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                    <td className="px-4 py-2.5 text-xs">{n.label}</td>
                    <td className="px-4 py-2.5">
                      <Tag tone={n.kind === "vasp" ? "vasp" : "neutral"}>{n.kind}</Tag>
                    </td>
                    <td className="px-4 py-2.5">
                      {addressBook.get(n.sub) ? (
                        <CopyableAddress
                          value={addressBook.get(n.sub)!}
                          head={12}
                          tail={8}
                          href={addressUrl(n.chain, addressBook.get(n.sub)!)}
                          className="text-muted-foreground"
                        />
                      ) : (
                        <Mono className="text-muted-foreground">{n.sub}</Mono>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs">{n.chain}</td>
                    <td className="px-4 py-2.5">
                      <RiskChip score={n.risk} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </TabsContent>

        <TabsContent value="transactions" className="mt-4">
          <Panel
            title="Recent transactions"
            action={
              <Link to="/transactions" className="text-[0.6875rem] tracking-wider text-primary">
                FULL EXPLORER →
              </Link>
            }
            bodyClassName="p-0"
          >
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  {["Timestamp", "Hash", "Dir", "Counterparty", "Amount", "USD", "Risk"].map((h) => (
                    <th key={h} className="label-xs px-4 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {txs.map((t) => (
                  <tr key={t.id} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                    <td className="px-4 py-2">
                      <Mono className="text-[0.6875rem] text-muted-foreground">{utc(t.timestamp)}</Mono>
                    </td>
                    <td className="px-4 py-2">
                      <CopyableAddress
                        value={t.hash}
                        head={10}
                        tail={6}
                        label="Transaction hash"
                        href={txUrl(t.chain, t.hash)}
                        className="text-primary"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <span className={t.direction === "IN" ? "text-low" : "text-high"}>
                        {t.direction}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-xs">{t.counterpartyLabel}</td>
                    <td className="px-4 py-2">
                      <Mono>
                        {t.amount} {t.asset}
                      </Mono>
                    </td>
                    <td className="px-4 py-2">
                      <Mono>{usd(t.usd)}</Mono>
                    </td>
                    <td className="px-4 py-2">
                      <RiskChip score={t.risk} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </TabsContent>

        <TabsContent value="fund flow" className="mt-4">
          <LazyFlowGraph graph={c.graph} vaspName={c.vasp} height={600} />
        </TabsContent>

        <TabsContent value="entities" className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from(new Set(c.graph.nodes.filter((n) => n.kind !== "unknown").map((n) => n.label))).map(
            (label) => {
              const n = c.graph.nodes.find((x) => x.label === label)!;
              return (
                <Panel key={label} bodyClassName="p-3">
                  <div className="flex items-center justify-between">
                    <Tag tone={n.kind === "vasp" ? "vasp" : "primary"}>{n.kind}</Tag>
                    <RiskChip score={n.risk} />
                  </div>
                  <div className="mt-2 text-sm font-semibold">{n.label}</div>
                  {addressBook.get(n.sub) ? (
                    <CopyableAddress
                      value={addressBook.get(n.sub)!}
                      head={12}
                      tail={8}
                      href={addressUrl(n.chain, addressBook.get(n.sub)!)}
                      className="text-muted-foreground"
                    />
                  ) : (
                    <Mono className="text-muted-foreground">{n.sub}</Mono>
                  )}
                  <Link
                    to="/entities"
                    search={{ id: "" }}
                    className="mt-2 block text-[0.6875rem] tracking-wider text-primary hover:underline"
                  >
                    OPEN ENTITY INTELLIGENCE →
                  </Link>
                </Panel>
              );
            },
          )}
        </TabsContent>

        <TabsContent value="attribution" className="mt-4 space-y-3">
          {c.attributions.length === 0 ? (
            <Panel>
              <p className="text-sm text-muted-foreground">
                No servable VASP endpoint was reached in the traced path.
              </p>
            </Panel>
          ) : (
            c.attributions.map((a, i) => (
              <details key={a.entityId} open={i === 0} className="group rounded-sm border border-border bg-surface/60">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3">
                    <span className="mono text-lg text-muted-foreground">#{i + 1}</span>
                    <span className="text-lg font-semibold text-vasp">{a.entityName}</span>
                    <Tag tone="info">{a.hops} HOPS</Tag>
                    <Tag tone={a.directDeposit === "YES" ? "primary" : "neutral"}>
                      DIRECT DEPOSIT {a.directDeposit}
                    </Tag>
                  </div>
                  <div className="mono text-2xl">{a.confidence}%</div>
                </summary>
                <div className="border-t border-border px-4 pb-4">
                  <div className="mt-2">
                    <Meter value={a.confidence} />
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{a.narrative}</p>
                  {a.evidence.length ? (
                    <div className="mt-3 space-y-1.5">
                      <div className="label-xs">Evidence basis</div>
                      {a.evidence.map((e) => (
                        <div
                          key={e.label}
                          className="flex items-start gap-3 rounded-sm border border-border bg-surface/40 p-2 text-xs"
                        >
                          <span className={e.matched ? "text-low" : "text-muted-foreground"}>
                            {e.matched ? "✓" : "✕"}
                          </span>
                          <div className="flex-1">
                            <div className="flex flex-wrap justify-between gap-2">
                              <span className="font-semibold">{e.label}</span>
                              <span className="mono text-[0.625rem] text-foreground/70">
                                {e.weight}% · {e.source ?? "Provisional"}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{e.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </details>
            ))
          )}

          {c.vaspCandidates?.length ? (
            <Panel title="All VASP candidates" bodyClassName="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    {["Rank", "Entity", "Hops", "Direction", "Role", "Share", "Confidence"].map((h) => (
                      <th key={h} className="label-xs px-4 py-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {c.vaspCandidates.map((cand, i) => (
                    <tr key={`${cand.entityName}-${i}`} className="border-b border-border/50 last:border-0">
                      <td className="px-4 py-2 text-xs">#{i + 1}</td>
                      <td className="px-4 py-2 text-xs font-semibold text-vasp">{cand.entityName}</td>
                      <td className="px-4 py-2 text-xs">{cand.hops}</td>
                      <td className="px-4 py-2 text-xs">{cand.direction ?? "—"}</td>
                      <td className="px-4 py-2 text-xs">{cand.role ?? "—"}</td>
                      <td className="px-4 py-2 text-xs">{cand.share}%</td>
                      <td className="px-4 py-2 text-xs">{cand.confidence}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          ) : null}

          <Link
            to="/attribution"
            className="inline-block text-[0.6875rem] tracking-wider text-primary hover:underline"
          >
            OPEN ATTRIBUTION ENGINE →
          </Link>
        </TabsContent>

        <TabsContent value="risk" className="mt-4 grid gap-5 lg:grid-cols-3">
          <Panel title="Overall risk" className="lg:col-span-1">
            <div className="flex justify-center py-2">
              <RiskGauge score={c.riskProfile.score} />
            </div>
          </Panel>
          <Panel title="Risk categories" className="lg:col-span-1" bodyClassName="space-y-2.5">
            {c.riskProfile.categories.map((cat) => (
              <div key={cat.name}>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{cat.name}</span>
                  <span className="mono">{cat.score}</span>
                </div>
                <div className="mt-1">
                  <Meter value={cat.score} tone="risk" />
                </div>
              </div>
            ))}
          </Panel>
          <Panel title="Score contributions" className="lg:col-span-1" bodyClassName="space-y-1.5">
            {c.riskProfile.factors.map((f) => (
              <div
                key={f.reason}
                className="rounded-sm border border-border bg-surface/60 px-2.5 py-1.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span>{f.reason}</span>
                  <span className="mono text-high">+{f.points}</span>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[0.5625rem] text-muted-foreground">
                  <span>{f.fatfCategory ?? f.category}</span>
                  <span>{f.source ?? "Provisional"}</span>
                </div>
              </div>
            ))}
          </Panel>
        </TabsContent>

        <TabsContent value="evidence" className="mt-4 space-y-4">
          <Panel title="Attribution evidence" bodyClassName="space-y-2">
            {top ? (
              top.evidence.map((e) => (
                <div
                  key={e.label}
                  className="flex items-start gap-3 rounded-sm border border-border bg-surface/60 p-2.5"
                >
                  <span className={e.matched ? "text-low" : "text-muted-foreground"}>
                    {e.matched ? "✓" : "✕"}
                  </span>
                  <div className="flex-1">
                    <div className="flex flex-wrap justify-between gap-2 text-xs font-semibold">
                      <span>{e.label}</span>
                      <span className="mono">
                        {e.weight}% · {e.source ?? "Provisional"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{e.detail}</p>
                    {e.fatfCategory ? (
                      <p className="mt-1 text-[0.5625rem] text-muted-foreground">FATF category: {e.fatfCategory}</p>
                    ) : null}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No attribution evidence recorded.</p>
            )}
          </Panel>

          <Panel title="Scoring methodology" bodyClassName="space-y-2 text-xs text-muted-foreground">
            <p>
              Risk and attribution scores are computed by combining per-signal log-likelihood ratios
              into a single probability via the logistic transform. Each signal declares its source:
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <strong>Measured</strong> — calibrated from reviewed cases with n and Wilson-score
                confidence intervals.
              </li>
              <li>
                <strong>Published prior</strong> — drawn from FATF/OFAC guidance or open academic work
                (e.g. Meiklejohn et al. 2013 for Bitcoin common-input clustering).
              </li>
              <li>
                <strong>Provisional</strong> — capped placeholder heuristics shown while reviewed data
                is collected.
              </li>
            </ul>
            <p>
              A fresh install will show <em>NOT MEASURED / n=0</em> for any signal that has not yet
              been calibrated. No score is silently defaulted to a preset percentage.
            </p>
          </Panel>
        </TabsContent>

        <TabsContent value="notes" className="mt-4">
          <Panel title="Investigator notes" bodyClassName="space-y-3">
            {notes.map((n) => (
              <div key={n.id} className="rounded-sm border border-border bg-surface/60 p-3">
                <div className="flex justify-between text-[0.625rem] tracking-wider text-muted-foreground uppercase">
                  <span>{n.author}</span>
                  <span className="mono">{utc(n.time)}</span>
                </div>
                <p className="mt-1.5 text-sm">{n.body}</p>
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                addCaseNote(c.id, c.investigator, draft);
                setDraft("");
                toast.success("Note saved to case file");
              }}
              className="space-y-2"
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={3}
                placeholder="Add an investigator note…"
                className="w-full rounded-sm border border-border bg-surface p-2 text-xs outline-none focus:border-primary/50"
              />
              <Button className="h-8 text-[0.6875rem] tracking-wider">ADD NOTE</Button>
            </form>
          </Panel>
        </TabsContent>
      </Tabs>

      <Copilot activeCase={c} />
    </>
  );
}
