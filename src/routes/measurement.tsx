import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { PageHeader, Panel } from "@/components/intel/primitives";
import { runSeedSplit } from "@/lib/intel/measurement/recall";
import { HEURISTICS, updateHeuristicMeasurements } from "@/lib/intel/measurement/heuristics";
import { canDraftRequest } from "@/lib/intel/verdict";
import { getDraftingFloor } from "@/lib/intel/measurement/settings";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

export const Route = createFileRoute("/measurement")({
  head: () => ({
    meta: [
      { title: "Measurement — Mudra Trace" },
      {
        name: "description",
        content:
          "Held-out recall, analyst-reviewed precision, Wilson intervals and reliability bins for Mudra Trace attribution heuristics.",
      },
      { property: "og:title", content: "Measurement — Mudra Trace" },
      {
        property: "og:description",
        content:
          "Held-out recall, analyst-reviewed precision and reliability bins for attribution heuristics.",
      },
    ],
  }),
  component: MeasurementPage,
});

function MeasurementPage() {
  const [recall, setRecall] = useState<ReturnType<typeof runSeedSplit> | null>(null);
  const [heuristics, setHeuristics] = useState(HEURISTICS);
  const floor = getDraftingFloor();

  useEffect(() => {
    setRecall(runSeedSplit());
  }, []);

  const reviewable = useMemo(
    () => heuristics.filter((h) => !h.measured),
    [heuristics],
  );

  return (
    <>
      <PageHeader
        eyebrow="Quality"
        title="Measurement & confidence"
        description="Honest measurement of the heuristics that gate SAHYOG request drafting. Every rate shows n and a 95% Wilson interval; unmeasured metrics are labelled NOT MEASURED."
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Held-out deposit-sweep recall" bodyClassName="space-y-3">
          <p className="text-xs text-muted-foreground">
            Deterministic seeded 70/30 split of the curated VASP seed list. The recall
            estimator asks whether the held-out 30% of addresses are independently
            recovered by the same deposit-sweep detection used in live traces.
          </p>
          {recall ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Metric label="Seed ratio" value={`${Math.round(recall.ratio * 100)}%`} />
                <Metric label="Seed set (n)" value={String(recall.seedCount)} />
                <Metric label="Held-out (n)" value={String(recall.heldOutCount)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Metric
                  label="Recovered"
                  value={`${recall.recovered} / ${recall.heldOutCount}`}
                />
                <Metric
                  label="Recall (95% Wilson)"
                  value={recall.recall.formatted}
                  sub={`n=${recall.heldOutCount}`}
                />
              </div>
              <p className="text-[0.6875rem] text-muted-foreground">
                Split seed: {recall.seed}. Generated: {recall.date}.
              </p>
            </>
          ) : (
            <div className="text-sm text-muted-foreground">NOT MEASURED</div>
          )}
        </Panel>

        <Panel title="Heuristic measurement status" bodyClassName="space-y-3">
          <p className="text-xs text-muted-foreground">
            A heuristic must be measured before its evidence can authorise a
            SAHYOG request. Review counts are updated by analyst review below.
          </p>
          <div className="space-y-2">
            {heuristics.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between rounded-sm border border-border bg-surface/60 px-3 py-2"
              >
                <div className="text-xs">
                  <div className="font-medium">{h.name}</div>
                  <div className="text-muted-foreground">{h.description}</div>
                </div>
                <div
                  className={`mono text-[0.625rem] ${h.measured ? "text-low" : "text-high"}`}
                >
                  {h.measured ? `MEASURED · n=${h.reviewed}` : "NOT MEASURED"}
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Analyst review queue" bodyClassName="space-y-3">
          <p className="text-xs text-muted-foreground">
            Review a sample of heuristic predictions against ground truth. Each
            review increments the measured count; precision is tracked by bin.
          </p>
          {reviewable.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              All heuristics have initial review samples. Increase sample size in
              settings to review more.
            </div>
          ) : (
            <div className="space-y-2">
              {reviewable.slice(0, 5).map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded-sm border border-border bg-surface/60 px-3 py-2"
                >
                  <span className="text-xs font-medium">{h.name}</span>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[0.6875rem]">
                      <Checkbox
                        checked={h.correct > 0}
                        onCheckedChange={() =>
                          setHeuristics((prev) =>
                            updateHeuristicMeasurements(prev, h.id, true, 1),
                          )
                        }
                      />
                      Correct
                    </label>
                    <label className="flex items-center gap-1.5 text-[0.6875rem]">
                      <Checkbox
                        checked={h.incorrect > 0}
                        onCheckedChange={() =>
                          setHeuristics((prev) =>
                            updateHeuristicMeasurements(prev, h.id, false, 1),
                          )
                        }
                      />
                      Incorrect
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <ReliabilityBins heuristics={heuristics} />


        <Panel title="Drafting gate" bodyClassName="space-y-3">
          <p className="text-xs text-muted-foreground">
            A SAHYOG request can only be drafted when the verdict is a reachable
            VASP deposit route and the actionable confidence meets the floor.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Metric label="Drafting floor" value={`${floor}%`} />
            <Metric label="Gate rule" value="VASP_DEPOSIT + confidence ≥ floor" />
          </div>
          <div className="rounded-sm border border-border bg-surface/60 p-3">
            <div className="text-xs font-medium">Example gate checks</div>
            <ul className="mt-2 space-y-1 text-[0.6875rem] text-muted-foreground">
              <li>
                VASP_DEPOSIT @ 72%:{" "}
                {canDraftRequest(
                  { type: "VASP_DEPOSIT", confidenceCap: 72 } as any,
                  floor,
                )
                  ? "draftable"
                  : "export only"}
              </li>
              <li>
                INSUFFICIENT_EVIDENCE @ 55%:{" "}
                {canDraftRequest(
                  { type: "INSUFFICIENT_EVIDENCE", confidenceCap: 55 } as any,
                  floor,
                )
                  ? "draftable"
                  : "export only"}
              </li>
              <li>
                NO_SERVABLE_ENDPOINT (swap router):{" "}
                {canDraftRequest(
                  { type: "NO_SERVABLE_ENDPOINT", confidenceCap: 0 } as any,
                  floor,
                )
                  ? "draftable"
                  : "export only"}
              </li>
            </ul>
          </div>
        </Panel>
      </div>
    </>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-sm border border-border bg-surface/60 p-3">
      <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-lg font-medium">{value}</div>
      {sub ? <div className="text-[0.625rem] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function ReliabilityBins({
  heuristics,
}: {
  heuristics: typeof HEURISTICS;
}) {
  const bins = ["very low", "low", "medium", "high"] as const;
  const data = bins.map((bin) => {
    const binHeuristics = heuristics.filter((h) => h.measured && h.reliabilityBin === bin);
    const correct = binHeuristics.reduce((s, h) => s + h.correct, 0);
    const total = binHeuristics.reduce((s, h) => s + h.reviewed, 0);
    return { bin, correct, total };
  });

  return (
    <Panel title="Reliability bins" bodyClassName="space-y-3">
      <p className="text-xs text-muted-foreground">
        Each bin shows how many samples have been reviewed and the current
        precision estimate (95% Wilson). Empty bins display NOT MEASURED.
      </p>
      <div className="grid grid-cols-4 gap-2">
        {data.map(({ bin, correct, total }) => (
          <div
            key={bin}
            className="rounded-sm border border-border bg-surface/60 p-2.5 text-center"
          >
            <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              {bin}
            </div>
            <div className="mt-1 text-sm font-medium">
              {total === 0 ? "NOT MEASURED" : `${correct}/${total}`}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

