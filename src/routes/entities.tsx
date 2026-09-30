import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useEntities } from "@/lib/intel/store";
import { KeyValue, Mono, PageHeader, Panel, RiskChip, Tag } from "@/components/intel/primitives";
import { EmptyState } from "@/components/intel/EmptyState";
import { usd, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/entities")({
  validateSearch: (s: Record<string, unknown>) => ({
    id: typeof s["id"] === "string" ? (s["id"] as string) : "",
  }),
  head: () => ({
    meta: [
      { title: "Entity Intelligence — Mudra Trace" },
      {
        name: "description",
        content:
          "Exchanges, VASPs, mixers, bridges and OTC desks observed in your live traces, with address counts, flow volumes and risk posture.",
      },
      { property: "og:title", content: "Mudra Trace Entity Intelligence" },
      { property: "og:description", content: "VASP, mixer and bridge entity profiles built from traced flows." },
    ],
  }),
  component: Entities,
});

const TYPES = [
  "ALL",
  "VASP",
  "Exchange",
  "Mixer",
  "Bridge",
  "DeFi",
  "OTC",
  "Custodial Wallet",
  "Scam",
  "Sanctioned",
  "Ransomware",
  "Darknet",
  "Unknown",
];

function Entities() {
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const [type, setType] = useState("ALL");
  const entities = useEntities();
  const list = entities.filter((e) => type === "ALL" || e.type === type);
  const selected = entities.find((e) => e.id === id) ?? list[0] ?? entities[0];

  if (entities.length === 0) {
    return (
      <>
        <PageHeader
          eyebrow="Entity explorer"
          title="Entity Intelligence"
          description="Entities are built from real counterparties seen in your traces, matched against PublicAML labels, OpenSanctions and the curated VASP, mixer and bridge address set."
        />
        <EmptyState
          title="No entities observed yet"
          detail="Once a trace touches a known exchange, mixer, bridge or OTC address, that entity's profile is assembled here."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Entity explorer"
        title="Entity Intelligence"
        description="Every VASP, mixer, bridge, DeFi protocol and OTC desk actually found in your live traces — at any hop depth, not just the subject wallet's direct counterparties."
      />

      <div className="flex flex-wrap gap-1">
        {TYPES.map((t) => (
          <button
            key={t}
            onClick={() => setType(t)}
            className={cn(
              "rounded-sm border px-2 py-1 text-[0.625rem] font-semibold tracking-wider uppercase",
              type === t
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-surface text-muted-foreground hover:text-foreground",
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel title="Entities" bodyClassName="p-0" className="xl:col-span-1">
          <ul className="max-h-[560px] overflow-y-auto">
            {list.map((e) => (
              <li
                key={e.id}
                onClick={() => navigate({ to: "/entities", search: { id: e.id } })}
                className={cn(
                  "cursor-pointer border-b border-border/50 px-4 py-2.5 last:border-0 hover:bg-surface/70",
                  e.id === selected?.id && "bg-surface/80",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{e.name}</span>
                  <RiskChip score={e.risk} />
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <Tag tone={e.type === "VASP" ? "vasp" : "neutral"}>{e.type}</Tag>
                  <Mono className="text-[0.625rem] text-muted-foreground">
                    {e.addresses.toLocaleString()} addresses seen
                  </Mono>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-5 xl:col-span-2">
          {selected ? (
            <Panel
              title={`${selected.name} — entity profile`}
              action={<Tag tone={selected.type === "VASP" ? "vasp" : "primary"}>{selected.type}</Tag>}
            >
              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  {/* kycKnown=false means no KYC data, not a confirmed "NONE". */}
                  <KeyValue k="KYC posture" v={selected.kycKnown ? selected.kyc : "Unknown"} />
                  <KeyValue k="Networks observed" v={selected.chains.join(", ")} />
                  <KeyValue k="First seen in traces" v={<Mono>{utc(selected.firstSeen)}</Mono>} />
                  <KeyValue k="Last seen in traces" v={<Mono>{utc(selected.lastSeen)}</Mono>} />
                </div>
                <div>
                  <KeyValue k="Addresses observed" v={<Mono>{selected.addresses.toLocaleString()}</Mono>} />
                  <KeyValue k="Hot wallets" v={<Mono>{selected.hotWallets}</Mono>} />
                  <KeyValue k="Deposit wallets" v={<Mono>{selected.depositWallets.toLocaleString()}</Mono>} />
                  <KeyValue k="Value received from subjects" v={<Mono>{usd(selected.incomingUsd)}</Mono>} />
                  <KeyValue k="Value sent to subjects" v={<Mono>{usd(selected.outgoingUsd)}</Mono>} />
                </div>
              </div>
              <p className="mt-3 rounded-sm border border-border bg-surface/60 p-2.5 text-xs text-muted-foreground">
                {selected.notes} Entity labels and roles come from PublicAML labels, the OpenSanctions
                sanctions list and a curated public address registry; flow volumes are measured from the
                transfers retrieved on-chain and persisted in the case database.
              </p>
            </Panel>
          ) : null}

          {selected ? (
            <Panel title="Observed cluster structure">
              <svg viewBox="0 0 640 230" className="w-full">
                <ClusterBox
                  x={250}
                  y={10}
                  label="HOT WALLETS"
                  sub={`${selected.hotWallets} observed`}
                  tone="var(--info)"
                />
                <path d="M320 54 L320 82" stroke="var(--border)" />
                <path d="M120 82 L520 82" stroke="var(--border)" />
                {[120, 320, 520].map((x) => (
                  <path key={x} d={`M${x} 82 L${x} 100`} stroke="var(--border)" />
                ))}
                <ClusterBox x={50} y={100} label="DEPOSIT ADDRESSES" sub={`${selected.depositWallets} observed`} tone="var(--primary)" />
                <ClusterBox x={250} y={100} label="SUBJECT EXPOSURE" sub={usd(selected.incomingUsd)} tone="var(--primary)" />
                <ClusterBox x={450} y={100} label="RETURN FLOW" sub={usd(selected.outgoingUsd)} tone="var(--primary)" />
                {[120, 320, 520].map((x) => (
                  <path key={x} d={`M${x} 144 L${x} 165`} stroke="var(--border)" />
                ))}
                <path d="M120 165 L520 165" stroke="var(--border)" />
                <path d="M320 165 L320 182" stroke="var(--border)" />
                <ClusterBox x={250} y={182} label={selected.name.toUpperCase()} sub="entity ledger" tone="var(--vasp)" />
              </svg>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}

function ClusterBox({
  x,
  y,
  label,
  sub,
  tone,
}: {
  x: number;
  y: number;
  label: string;
  sub: string;
  tone: string;
}) {
  return (
    <g transform={`translate(${x},${y})`}>
      <rect width="140" height="44" rx="4" fill="var(--card)" stroke={tone} />
      <rect width="3" height="44" rx="1.5" fill={tone} />
      <text x="12" y="20" fontSize="11" fontWeight="600" fill="var(--foreground)">
        {label.length > 16 ? `${label.slice(0, 15)}…` : label}
      </text>
      <text x="12" y="34" fontSize="9" fill="var(--muted-foreground)">
        {sub}
      </text>
    </g>
  );
}
