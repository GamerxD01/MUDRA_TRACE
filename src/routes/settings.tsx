import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyValue, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

const FLOOR_KEY = "mudra-attribution-floor";


export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "System Settings — Mudra Trace" },
      {
        name: "description",
        content:
          "Configure attribution thresholds, risk weighting, alert rules and agency details for the Mudra Trace investigation platform.",
      },
      { property: "og:title", content: "Mudra Trace System Settings" },
      { property: "og:description", content: "Attribution thresholds, risk weighting and agency configuration." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const [draftingFloor, setDraftingFloor] = useState(() => {
    if (typeof window === "undefined") return 60;
    const v = window.localStorage.getItem(FLOOR_KEY);
    return v ? Math.min(95, Math.max(30, Number(v) || 60)) : 60;
  });
  const [maxHops, setMaxHops] = useState(5);
  const [mixerAlert, setMixerAlert] = useState(true);
  const [crossChainAlert, setCrossChainAlert] = useState(true);
  const [largeTransfer, setLargeTransfer] = useState(100000);

  useEffect(() => {
    window.localStorage.setItem(FLOOR_KEY, String(draftingFloor));
  }, [draftingFloor]);

  return (

    <>
      <PageHeader
        eyebrow="Administration"
        title="System Settings"
        description="Tuning these values changes how aggressively the attribution and risk engines report findings."
        actions={
          <Button
            onClick={() => toast.success("Configuration saved")}
            className="h-8 text-[0.6875rem] tracking-wider"
          >
            SAVE CONFIGURATION
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Attribution engine" bodyClassName="space-y-4">
          <div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Minimum confidence to report</span>
              <span className="mono">{draftingFloor}%</span>
            </div>
            <input
              type="range"
              min={30}
              max={95}
              value={draftingFloor}
              onChange={(e) => setDraftingFloor(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--primary)]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
              Also used as the SAHYOG request drafting floor. Verdicts that fall below this floor are export-only.
            </p>
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Maximum trace depth</span>
              <span className="mono">{maxHops} hops</span>
            </div>
            <input
              type="range"
              min={2}
              max={10}
              value={maxHops}
              onChange={(e) => setMaxHops(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--primary)]"
            />
          </div>
          <KeyValue k="Model version" v="attribution v1.8" />
          <KeyValue k="Evidence weighting" v="Entity 35 / Proximity 20 / Behaviour 15 / Cluster 15 / Time 10 / History 5" />
        </Panel>

        <Panel title="Alert rules" bodyClassName="space-y-4">
          <Toggle label="Mixer interaction" checked={mixerAlert} onChange={setMixerAlert} />
          <Toggle label="Cross-chain movement" checked={crossChainAlert} onChange={setCrossChainAlert} />
          <div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Large transfer threshold</span>
              <span className="mono">${largeTransfer.toLocaleString()}</span>
            </div>
            <input
              type="range"
              min={10000}
              max={500000}
              step={10000}
              value={largeTransfer}
              onChange={(e) => setLargeTransfer(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--primary)]"
            />
          </div>
        </Panel>

        <Panel title="Agency profile" bodyClassName="space-y-2">
          <KeyValue k="Agency" v="Cyber Crime Investigation Unit" />
          <KeyValue k="Jurisdiction" v="Metro Police Commissionerate" />
          <KeyValue k="Officer" v="Insp. R. Chandrasekhar" />
          <KeyValue k="Clearance" v={<Tag tone="primary">RESTRICTED</Tag>} />
          <KeyValue k="Data mode" v={<Tag tone="primary">LIVE CHAIN APIs</Tag>} />
          <KeyValue k="Retention" v="7 years (evidence policy)" />
        </Panel>
      </div>
    </>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-sm border border-border bg-surface/60 px-3 py-2">
      <span className="text-xs">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
