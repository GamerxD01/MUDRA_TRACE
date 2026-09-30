import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Radio } from "lucide-react";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import { lastExchange } from "@/lib/intel/nearest";
import {
  setActiveCase,
  useActiveCase,
  useAgencyProfile,
  useAlerts,
  useCases,
  useFeed,
  useStats,
} from "@/lib/intel/store";
import { chainHealth } from "@/lib/intel/live/health.functions";
import { workspaceStats } from "@/lib/intel/db";
import { usd as usdFmt } from "@/lib/intel/format";
import { CopyableAddress, Mono, PageHeader, Panel, RiskChip, StatTile, Tag } from "@/components/intel/primitives";
import { Copilot } from "@/components/intel/Copilot";
import { EmptyState } from "@/components/intel/EmptyState";
import { severityBg, statusTone, usd } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Command Center — Mudra Trace Blockchain Intelligence" },
      {
        name: "description",
        content:
          "Live cryptocurrency investigation command centre: active cases, wallet attributions, cross-chain events and high-risk alerts.",
      },
      { property: "og:title", content: "Mudra Trace Command Center" },
      {
        property: "og:description",
        content: "Active investigations, VASP attributions and live blockchain intelligence feed.",
      },
    ],
  }),
  // Fire chainHealth server-side (but don't await/return it) on every visit
  // to this route. This forces the fn's module through the SSR compiler so
  // TanStack registers its server-function ID before the client ever asks
  // for it directly — calling it for the first time from a client-only
  // useQuery hits a startup race where the module hasn't been compiled
  // server-side yet ("Invalid server function ID"). It must NOT be awaited
  // or returned as loader data: chainHealth makes several live provider
  // probes (each with its own multi-second timeout), and awaiting it here
  // would block this route's entire SSR render — and therefore every page
  // load/reload — on those probes finishing.
  loader: () => {
    void chainHealth().catch(() => undefined);
  },
  component: CommandCenter,
});

function CommandCenter() {
  const activeCase = useActiveCase();
  const cases = useCases();
  const feed = useFeed();
  const alerts = useAlerts();
  const stats = useStats();
  const navigate = useNavigate();
  const profile = useAgencyProfile();

  const health = useServerFn(chainHealth);
  const { data: networks } = useQuery({
    queryKey: ["chain-health"],
    queryFn: () => health(),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  /* Workspace totals are aggregated by the database, not the browser, so the
     figures stay exact no matter how many transactions the workspace holds. */
  const { data: scale } = useQuery({
    queryKey: ["workspace-stats", cases.length],
    queryFn: () => workspaceStats(),
    refetchInterval: 60_000,
  });

  const openCase = (id: string) => {
    setActiveCase(id);
    navigate({ to: "/investigations/$caseId", params: { caseId: id } });
  };

  return (
    <>
      <PageHeader
        eyebrow={profile.agency ? `${profile.agency} · Blockchain Intelligence` : "Blockchain Intelligence"}
        title="Blockchain Intelligence Command Center"
        description="Automated wallet tracing, VASP attribution and laundering typology detection across Bitcoin, Ethereum, Tron, BNB Chain, Polygon and Solana — figures come from live chain queries, enriched with PublicAML labels and AML scores and OpenSanctions sanctions data, and persisted in the case database."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {stats.map((s) => (
          <StatTile
            key={s.label}
            label={s.label}
            value={s.value}
            delta={s.delta}
            {...(s.label === "High Risk Wallets" ? { tone: "critical" as const } : {})}
          />
        ))}
      </div>

      {scale ? (
        <div className="grid grid-cols-2 gap-2 rounded-sm border border-border bg-surface/60 p-3 md:grid-cols-5">
          {[
            ["Saved cases", scale.cases.toLocaleString()],
            ["Indexed transfers", scale.transactions.toLocaleString()],
            ["Traced value", usdFmt(scale.total_usd)],
            ["Counterparties", scale.counterparties.toLocaleString()],
            ["High-risk transfers", scale.high_risk_transactions.toLocaleString()],
          ].map(([k, v]) => (
            <div key={k}>
              <div className="label-xs">{k}</div>
              <Mono className="text-sm">{v}</Mono>
            </div>
          ))}
        </div>
      ) : null}

      {cases.length === 0 ? (
        <EmptyState
          title="No investigations yet"
          detail="Trace a suspect wallet to open your first case. Mudra Trace pulls balances, transfers, counterparties and VASP exposure straight from the chain."
        />
      ) : null}

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Active investigations"
          action={
            <Link to="/investigations" className="text-[0.6875rem] tracking-wider text-primary hover:underline">
              VIEW ALL →
            </Link>
          }
          bodyClassName="p-0"
        >
          {cases.length === 0 ? (
            <p className="panel-empty p-4 text-xs text-muted-foreground">No cases open.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  {["Case", "Primary wallet", "Chain", "Risk", "VASP", "Confidence", "Status"].map((h) => (
                    <th key={h} className="label-xs px-4 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => openCase(c.id)}
                    className="cursor-pointer border-b border-border/50 transition-colors last:border-0 hover:bg-surface/70"
                  >
                    <td className="px-4 py-2.5">
                      <Mono className="text-primary">{c.id}</Mono>
                      <div className="truncate text-xs text-muted-foreground">{c.type}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <AddressCell full value={c.primaryWallet} chain={c.chain} head={10} tail={6} className="text-muted-foreground" />
                    </td>
                    <td className="px-4 py-2.5 text-xs">{c.chainPath ?? c.chain}</td>
                    <td className="px-4 py-2.5">
                      <RiskChip score={c.risk} />
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      {c.vasp ? <span className="text-vasp">{c.vasp}</span> : <span className="text-muted-foreground">—</span>}
                      {(() => {
                        const last = lastExchange(c.vaspCandidates, c.attributions[0] ?? null);
                        return last ? (
                          <div className="mt-0.5 text-[0.625rem] text-muted-foreground">
                            last: <span className="text-vasp">{last.entityName}</span> · {last.hops} hops
                          </div>
                        ) : null;
                      })()}
                    </td>
                    <td className="px-4 py-2.5">
                      <Mono>{c.confidence != null ? `${c.confidence}%` : "—"}</Mono>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={cn(
                          "rounded-sm border px-2 py-0.5 text-[0.625rem] font-semibold tracking-wider",
                          statusTone(c.status),
                        )}
                      >
                        {c.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel
          title={
            <span className="flex items-center gap-1.5">
              <Radio className="size-3.5 text-primary" /> Investigation feed
            </span>
          }
          bodyClassName="p-0"
        >
          {feed.length === 0 ? (
            <p className="panel-empty p-4 text-xs text-muted-foreground">
              Activity appears here as traces complete.
            </p>
          ) : (
            <ul className="max-h-[420px] overflow-y-auto">
              {feed.map((f, i) => (
                <li
                  key={`${f.caseId}-${f.time}-${i}`}
                  onClick={() => openCase(f.caseId)}
                  style={{ animation: `ticker-in 320ms ease ${i * 40}ms both` }}
                  className="group cursor-pointer border-b border-border/50 px-4 py-2.5 transition-colors last:border-0 hover:bg-surface/70"
                >
                  <div className="flex items-center gap-2">
                    <Mono className="text-[0.6875rem] text-muted-foreground">{f.time}</Mono>
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        f.tone === "risk" ? "bg-critical" : f.tone === "success" ? "bg-low" : "bg-info",
                      )}
                    />
                    <span className="text-xs font-medium">{f.title}</span>
                    <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <div className="mt-0.5 pl-[3.6rem] text-xs text-muted-foreground">
                    {f.detail}
                    {f.confidence ? (
                      <span className="mono ml-2 text-low">confidence {f.confidence}%</span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel title="Priority alerts" bodyClassName="p-0" className="xl:col-span-1">
          {alerts.length === 0 ? (
            <p className="panel-empty p-4 text-xs text-muted-foreground">No detections raised.</p>
          ) : (
            <ul>
              {alerts.filter((a) => !a.ack).slice(0, 5).map((a) => (
                <li
                  key={a.id}
                  onClick={() => openCase(a.caseId)}
                  className="cursor-pointer border-b border-border/50 px-4 py-2.5 last:border-0 hover:bg-surface/70"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-sm border px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-wider",
                        severityBg(a.severity),
                      )}
                    >
                      {a.severity}
                    </span>
                    <span className="text-xs font-medium">{a.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{a.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Provider ingestion status" className="xl:col-span-1">
          {!networks ? (
            <p className="panel-empty text-xs text-muted-foreground">Probing chain data providers…</p>
          ) : (
            <ul className="space-y-2.5">
              {networks.map((n) => (
                <li key={n.chain}>
                  {/* Status dot + label — the old meter showed made-up fill levels. */}
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          n.status === "CONNECTED"
                            ? "bg-low"
                            : n.status === "DEGRADED"
                              ? "bg-medium"
                              : "bg-critical",
                        )}
                      />
                      {n.chain}
                    </span>
                    <span
                      className={
                        n.status === "CONNECTED"
                          ? "text-low"
                          : n.status === "DEGRADED"
                            ? "text-medium"
                            : "text-critical"
                      }
                    >
                      {n.status}
                    </span>
                  </div>
                  <div className="mono mt-1 flex justify-between text-[0.625rem] text-muted-foreground">
                    <span>{n.provider}</span>
                    <span>
                      {n.height ? `#${n.height.toLocaleString()} · ` : ""}
                      {n.latency ? `${n.latency} ms` : "no response"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Current case snapshot" className="xl:col-span-1">
          {!activeCase ? (
            <p className="panel-empty text-xs text-muted-foreground">Select or run a case to see its snapshot.</p>
          ) : (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <Mono className="text-primary">{activeCase.id}</Mono>
                  <div className="mt-0.5 text-sm font-medium">{activeCase.name}</div>
                </div>
                <RiskChip score={activeCase.risk} />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{activeCase.summary}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <MiniStat label="Traced value" value={usd(activeCase.amountUsd)} />
                <MiniStat label="Attribution" value={activeCase.vasp ?? "None"} />
                <MiniStat
                  label="Confidence"
                  value={activeCase.confidence ? `${activeCase.confidence}%` : "—"}
                />
                <MiniStat label="Typologies" value={String(activeCase.typologies.length)} />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {activeCase.typologies.map((t) => (
                  <Tag key={t.id}>{t.name}</Tag>
                ))}
              </div>
              <Link
                to="/graph"
                className="mt-3 block rounded-sm border border-primary/40 bg-primary/10 py-1.5 text-center text-[0.6875rem] font-semibold tracking-wider text-primary"
              >
                OPEN FUND FLOW GRAPH
              </Link>
            </>
          )}
        </Panel>
      </div>

      {/* key resets the Copilot's conversation when the active case changes */}
      {activeCase ? <Copilot key={activeCase.id} activeCase={activeCase} /> : null}
    </>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-sm border border-border bg-surface/60 px-2.5 py-1.5">
      <div className="label-xs text-[0.5625rem]">{label}</div>
      <div className="mono mt-0.5 text-sm">{value}</div>
    </div>
  );
}
