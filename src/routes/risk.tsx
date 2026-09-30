import { createFileRoute } from "@tanstack/react-router";
import { setActiveCase, useActiveCase, useCases } from "@/lib/intel/store";
import {
  Meter,
  PageHeader,
  Panel,
  RiskGauge,
  Tag,
} from "@/components/intel/primitives";
import { Copilot } from "@/components/intel/Copilot";
import { EmptyState } from "@/components/intel/EmptyState";
import { severityBg } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/risk")({
  head: () => ({
    meta: [
      { title: "Risk & Typology Engine — Mudra Trace" },
      {
        name: "description",
        content:
          "Composite 0-100 risk scoring across seven categories with laundering typology detection: layering, peel chains, chain hopping and more.",
      },
      { property: "og:title", content: "Mudra Trace Risk & Typology Engine" },
      { property: "og:description", content: "Explainable crypto risk scoring and laundering typology detection." },
    ],
  }),
  component: RiskPage,
});

// Names match the engine's typology output exactly (live/build.ts), so the
// DETECTED badge lights up; matching is case-insensitive.
const CATALOGUE = [
  ["Mixer Interaction", "Transfers with a mixing or tumbling service."],
  ["Bridge Obfuscation", "Cross-chain bridges used to break value correspondence."],
  ["Rapid Movement", "Funds received and forwarded within a short window."],
  ["Layering", "Multiple intermediary wallets between source and cash-out."],
  ["Structuring", "Funds divided into smaller amounts below monitoring thresholds."],
  ["High Velocity", "Unusually many transfers concentrated in a short period."],
  ["Dormant Wallet Activation", "Long-inactive wallet suddenly moving value."],
  ["Exchange Cash-Out", "Value sent to an exchange deposit address."],
  ["Peel Chain", "Repeated partial transfers with change retained by the actor."],
  ["Fan-In Consolidation", "Many wallets consolidating into a single address."],
  ["Fan-Out Distribution", "One wallet splitting value across many recipients."],
  ["Round-Amount Transfers", "Repeated transfers of suspiciously round amounts."],
  ["Chain Hopping", "Rapid movement across separate blockchain networks."],
];

function RiskPage() {
  const c = useActiveCase();
  const cases = useCases();
  if (!c) {
    return (
      <>
        <PageHeader
          eyebrow="Risk engine"
          title="Risk & Typology Engine"
          description="Composite risk scoring and laundering typology detection over real transaction behaviour."
        />
        <EmptyState title="Nothing scored yet" detail="Trace a wallet and its risk profile is computed from the transfers retrieved." />
      </>
    );
  }

  const detected = new Set(c.typologies.map((t) => t.name.toLowerCase()));

  return (
    <>
      <PageHeader
        eyebrow={`${c.id} · ${c.chain}`}
        title="Risk & Typology Engine"
        description="The risk score is PublicAML's AML score (where available) blended with this app's local behavioural detectors; the contributions below show what each signal added."
        actions={
          <select
            value={c.id}
            onChange={(e) => setActiveCase(e.target.value)}
            className="mono h-8 rounded-sm border border-border bg-surface px-2 text-xs"
          >
            {cases.map((x) => (
              <option key={x.id} value={x.id}>
                {x.id} — {x.type}
              </option>
            ))}
          </select>
        }
      />

      <div className="grid gap-5 lg:grid-cols-4">
        <Panel title="Overall risk" bodyClassName="flex justify-center py-6">
          <RiskGauge score={c.riskProfile.score} />
        </Panel>
        <Panel title="Risk categories" className="lg:col-span-2" bodyClassName="grid gap-2.5 sm:grid-cols-2">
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
        <Panel title="Score contributions" bodyClassName="space-y-1.5">
          {c.riskProfile.factors.map((f) => (
            <div
              key={f.reason}
              className="rounded-sm border border-border bg-surface/60 px-2.5 py-1.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span>{f.reason}</span>
                <span className="mono text-high">+{f.points}</span>
              </div>
              <div className="text-[0.625rem] text-muted-foreground">{f.category}</div>
            </div>
          ))}
        </Panel>
      </div>

      <Panel title="Detected typologies (computed from on-chain behaviour)" bodyClassName="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {c.typologies.map((t) => (
          <div key={t.id} className="rounded-sm border border-border bg-surface/60 p-3">
            <div className="label-xs">Typology detected</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-sm font-semibold tracking-wide uppercase">{t.name}</span>
              <span
                className={cn(
                  "rounded-sm border px-1.5 py-0.5 text-[0.5625rem] font-semibold tracking-wider",
                  severityBg(t.severity),
                )}
              >
                {t.severity}
              </span>
            </div>
            <div className="mt-2">
              <Meter value={t.confidence} />
            </div>
            <div className="mono mt-1 text-[0.625rem] text-primary">Confidence {t.confidence}%</div>
            <div className="mt-2 text-xs text-muted-foreground">
              <span className="label-xs block text-[0.5625rem]">Evidence</span>
              {t.evidence}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t.detail}</p>
          </div>
        ))}
      </Panel>

      <Panel title="Typology catalogue" bodyClassName="grid gap-2 md:grid-cols-3">
        {[
          ...CATALOGUE,
          // Typologies the engine emitted for this case that the static
          // catalogue doesn't list (AML score, cluster exposure, sanctions /
          // threat exposure…) — previously never shown here.
          ...c.typologies
            .filter((t) => !CATALOGUE.some(([n]) => (n ?? "").toLowerCase() === t.name.toLowerCase()))
            .map((t) => [t.name, t.detail] as const),
        ].map(([name = "", detail = ""]) => (
          <div
            key={name}
            className={cn(
              "rounded-sm border p-2.5",
              detected.has(name.toLowerCase()) ? "border-primary/40 bg-primary/5" : "border-border bg-surface/40",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wider uppercase">{name}</span>
              {detected.has(name.toLowerCase()) ? <Tag tone="primary">DETECTED</Tag> : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
          </div>
        ))}
      </Panel>

      <Copilot key={c.id} activeCase={c} />
    </>
  );
}
