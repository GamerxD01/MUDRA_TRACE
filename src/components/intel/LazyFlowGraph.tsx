import { Suspense, lazy } from "react";
import type { CaseGraph } from "@/lib/intel/types";

/**
 * The fund-flow graph is a large interactive canvas. Loading it on demand keeps
 * the surrounding page painting immediately; the placeholder reserves the exact
 * height so nothing shifts when it arrives.
 */
const FlowGraphImpl = lazy(() => import("./FlowGraph").then((m) => ({ default: m.FlowGraph })));

interface Props {
  graph: CaseGraph;
  height?: number;
  vaspName?: string | null;
  demoData?: boolean;
}

export function LazyFlowGraph({ graph, height = 560, vaspName, demoData = false }: Props) {
  return (
    <Suspense
      fallback={
        <div
          style={{ height }}
          className="grid place-items-center rounded-sm border border-border bg-surface/40 text-xs text-muted-foreground"
        >
          Preparing fund flow graph…
        </div>
      }
    >
      <FlowGraphImpl graph={graph} height={height} vaspName={vaspName ?? null} demoData={demoData} />
    </Suspense>
  );
}
