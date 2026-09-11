import { ScanSearch } from "lucide-react";
import { Panel } from "./primitives";
import { NewInvestigation } from "./NewInvestigation";
import { Button } from "@/components/ui/button";

/**
 * Shown wherever a screen has nothing to display because no live trace has been
 * run yet. Mudra Trace ships with no sample cases — every screen is fed by real
 * chain lookups the officer performs.
 */
export function EmptyState({
  title = "No live traces yet",
  detail = "Run a wallet trace to populate this screen. Mudra Trace queries the chain directly and attributes a candidate VASP — nothing here is pre-loaded.",
}: {
  title?: string;
  detail?: string;
}) {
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

