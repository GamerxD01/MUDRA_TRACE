import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyValue, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  getDraftingFloor,
  getMaxAddresses,
  getMaxHops,
  setDraftingFloor,
  setMaxAddresses,
  setMaxHops,
} from "@/lib/intel/drafting-floor";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "System Settings — Mudra Trace" },
      {
        name: "description",
        content:
          "Configure attribution thresholds, trace depth, risk weighting and agency details for the Mudra Trace investigation platform.",
      },
      { property: "og:title", content: "Mudra Trace System Settings" },
      { property: "og:description", content: "Attribution thresholds, trace depth, risk weighting and agency configuration." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const [draftingFloor, setDraftingFloor] = useState(() => getDraftingFloor());
  const [maxHops, setMaxHops] = useState(() => getMaxHops());
  const [maxAddresses, setMaxAddresses] = useState(() => getMaxAddresses());
  const [mixerAlert, setMixerAlert] = useState(true);
  const [crossChainAlert, setCrossChainAlert] = useState(true);
  const [largeTransfer, setLargeTransfer] = useState(100000);

  useEffect(() => {
    setDraftingFloor(draftingFloor);
  }, [draftingFloor]);

  useEffect(() => {
    setMaxHops(maxHops);
  }, [maxHops]);

  useEffect(() => {
    setMaxAddresses(maxAddresses);
  }, [maxAddresses]);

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
              max={20}
              value={maxHops}
              onChange={(e) => setMaxHops(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--primary)]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
              Deeper traces can find a VASP endpoint but take longer and may hit provider rate limits.
            </p>
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Maximum addresses traced</span>
              <span className="mono">{maxAddresses}</span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={maxAddresses}
              onChange={(e) => setMaxAddresses(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--primary)]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
              Stops the trace after this many unique wallets have been fetched.
            </p>
          </div>

          <KeyValue k="Model version" v="attribution v2.0 (log-odds)" />
          <KeyValue k="Evidence weighting" v="Log-odds combination of per-signal likelihood ratios" />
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

      <Panel title="Methodology note" className="mt-5" bodyClassName="space-y-2 text-xs text-muted-foreground">
        <p>
          Mudra Trace combines public address-label datasets with live on-chain data. Risk and attribution
          scores are computed by summing per-signal log-likelihood ratios and applying a logistic transform.
        </p>
        <p>
          Signals labelled <strong>Measured</strong> carry a Wilson-score confidence interval from reviewed
          cases; signals labelled <strong>Published prior</strong> cite FATF/OFAC or open academic work
          (e.g. Meiklejohn et al. 2013 for Bitcoin common-input clustering); signals labelled{" "}
          <strong>Provisional</strong> are capped and shown as placeholders until reviewed data is collected.
        </p>
        <p>
          On a fresh install with no reviewed cases, scores and confidence intervals show{" "}
          <em>NOT MEASURED / n=0</em> rather than a silent fallback.
        </p>
      </Panel>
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
