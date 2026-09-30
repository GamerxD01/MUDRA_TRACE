import { createFileRoute } from "@tanstack/react-router";
import { setActiveCase, useActiveCase, useCases } from "@/lib/intel/store";
import { PageHeader, Tag } from "@/components/intel/primitives";
import { LazyFlowGraph } from "@/components/intel/LazyFlowGraph";
import { Copilot } from "@/components/intel/Copilot";
import { EmptyState } from "@/components/intel/EmptyState";

export const Route = createFileRoute("/graph")({
  head: () => ({
    meta: [
      { title: "Fund Flow Graph — Mudra Trace" },
      {
        name: "description",
        content:
          "Interactive cryptocurrency fund flow graph with intermediary wallets, mixers, bridges and one-click tracing to the nearest VASP.",
      },
      { property: "og:title", content: "Mudra Trace Fund Flow Graph" },
      { property: "og:description", content: "Interactive transaction graph with VASP path tracing." },
    ],
  }),
  component: GraphPage,
});

function GraphPage() {
  const activeCase = useActiveCase();
  const cases = useCases();

  if (!activeCase) {
    return (
      <>
        <PageHeader
          eyebrow="Graph analytics"
          title="Fund Flow Graph"
          description="Interactive transaction graph with tracing to the nearest deposit-accepting VASP."
        />
        <EmptyState title="No graph yet" detail="Trace a wallet to build its fund-flow graph from real counterparties." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={`${activeCase.id} · ${activeCase.chainPath ?? activeCase.chain}`}
        title="Fund Flow Graph"
        description="Drag to pan, scroll to zoom, click a node to inspect, double-click to collapse a branch."
        actions={
          <>
            {activeCase.dataSource === "demo" ? <Tag tone="critical">DEMO DATA</Tag> : null}
            <select
              value={activeCase.id}
              onChange={(e) => setActiveCase(e.target.value)}
              className="mono h-8 rounded-sm border border-border bg-surface px-2 text-xs"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id} — {c.type}
                </option>
              ))}
            </select>
          </>
        }
      />
      <LazyFlowGraph
        graph={activeCase.graph}
        vaspName={activeCase.vasp}
        height={640}
        demoData={activeCase.dataSource === "demo"}
      />
      <Copilot key={activeCase.id} activeCase={activeCase} />
    </>
  );
}
