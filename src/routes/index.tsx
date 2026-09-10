import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Radio } from "lucide-react";
import {
  commandCenterStats,
  mockAlerts,
  mockFeed,
  networkStatus,
  shortAddr,
} from "@/lib/intel/data";
import { setActiveCase, useActiveCase, useCases } from "@/lib/intel/store";
import { Meter, Mono, PageHeader, Panel, RiskChip, StatTile, Tag } from "@/components/intel/primitives";
import { Copilot } from "@/components/intel/Copilot";
import { NewInvestigation } from "@/components/intel/NewInvestigation";
import { severityBg, statusTone, usd } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Command Center — TRACE-X Blockchain Intelligence" },
      {
        name: "description",
        content:
          "Live cryptocurrency investigation command centre: active cases, wallet attributions, cross-chain events and high-risk alerts.",
      },
      { property: "og:title", content: "TRACE-X Command Center" },
      {
        property: "og:description",
        content: "Active investigations, VASP attributions and live blockchain intelligence feed.",
      },
    ],
  }),
  component: CommandCenter,
});

function CommandCenter() {
  const activeCase = useActiveCase();
  const cases = useCases();
  const navigate = useNavigate();

  const openCase = (id: string) => {
    setActiveCase(id);
    navigate({ to: "/investigations/$caseId", params: { caseId: id } });
  };

  return (
    <>
      <PageHeader
        eyebrow="Cyber Crime Unit · Metro Command"
        title="Blockchain Intelligence Command Center"
        description="Automated wallet tracing, VASP attribution and laundering typology detection across six networks. All data on this deployment is simulated."
        actions={<NewInvestigation />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {commandCenterStats.map((s) => (
          <StatTile
            key={s.label}
            label={s.label}
            value={s.value}
            delta={s.delta}
            {...(s.label === "High Risk Wallets" ? { tone: "critical" as const } : {})}
          />
        ))}
      </div>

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
                    <Mono className="text-muted-foreground">{shortAddr(c.primaryWallet, 10, 6)}</Mono>
                  </td>
                  <td className="px-4 py-2.5 text-xs">{c.chainPath ?? c.chain}</td>
                  <td className="px-4 py-2.5">
                    <RiskChip score={c.risk} />
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {c.vasp ? <span className="text-vasp">{c.vasp}</span> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <Mono>{c.confidence ? `${c.confidence}%` : "—"}</Mono>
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
        </Panel>

        <Panel
          title={
            <span className="flex items-center gap-1.5">
              <Radio className="size-3.5 text-primary" /> Live investigation feed
            </span>
          }
          bodyClassName="p-0"
        >
          <ul className="max-h-[420px] overflow-y-auto">
            {mockFeed.map((f, i) => (
              <li
                key={f.time}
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
        </Panel>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel title="Priority alerts" bodyClassName="p-0" className="xl:col-span-1">
          <ul>
            {mockAlerts.slice(0, 5).map((a) => (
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
        </Panel>

        <Panel title="Network ingestion status" className="xl:col-span-1">
          <ul className="space-y-2.5">
            {networkStatus.map((n) => (
              <li key={n.chain}>
                <div className="flex items-center justify-between text-xs">
                  <span>{n.chain}</span>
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
                <div className="mt-1">
                  <Meter
                    value={n.status === "CONNECTED" ? 100 : n.status === "DEGRADED" ? 48 : 4}
                    tone="primary"
                  />
                </div>
                <div className="mono mt-1 flex justify-between text-[0.625rem] text-muted-foreground">
                  <span>{n.provider}</span>
                  <span>{n.latency ? `${n.latency} ms` : "no response"}</span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Current case snapshot" className="xl:col-span-1">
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
        </Panel>
      </div>

      <Copilot activeCase={activeCase} />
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
