import { ScanSearch } from "lucide-react";
import { Panel } from "./primitives";
import { NewInvestigation } from "./NewInvestigation";
import { Button } from "@/components/ui/button";
import { useSync } from "@/lib/intel/store";

/**
 * Shown wherever a screen has nothing to display because no live trace has been
 * run yet. Mudra Trace ships with no sample cases — every screen is fed by real
 * chain lookups the officer performs.
 *
 * While the caseload is still being read from the database, a skeleton stands
 * in so the screen never looks empty-but-finished before it actually is.
 */
export function EmptyState({
  title = "No live traces yet",
  detail = "Run a wallet trace to populate this screen. Mudra Trace queries the chain directly and attributes a candidate VASP — nothing here is pre-loaded.",
}: {
  title?: string;
  detail?: string;
}) {
  const sync = useSync();

  if (sync.state === "loading") {
    return (
      <Panel>
        <div className="min-h-[220px] space-y-3 py-6">
          <div className="h-3 w-40 animate-pulse rounded-sm bg-muted" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="size-8 shrink-0 animate-pulse rounded-sm bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-2.5 w-1/3 animate-pulse rounded-sm bg-muted" />
                <div className="h-2.5 w-2/3 animate-pulse rounded-sm bg-muted/70" />
              </div>
            </div>
          ))}
          <div className="text-[0.6875rem] text-muted-foreground">Loading your caseload…</div>
        </div>
      </Panel>
    );
  }

  return (
    <Panel>
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 py-10 text-center">
        <ScanSearch className="size-8 text-muted-foreground" />
        <div className="text-sm font-semibold">{title}</div>
        <p className="max-w-md text-xs leading-relaxed text-muted-foreground">{detail}</p>
        <NewInvestigation
          trigger={
            <Button className="mt-1 gap-2 text-[0.6875rem] font-semibold tracking-wider">
              <ScanSearch className="size-4" /> TRACE A WALLET
            </Button>
          }
        />
      </div>
    </Panel>
  );
}
