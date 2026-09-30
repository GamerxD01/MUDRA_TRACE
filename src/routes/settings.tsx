import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { KeyValue, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  type AgencyProfile,
  getAgencyProfile,
  getAlertCrossChain,
  getAlertMixer,
  getDraftingFloor,
  getLargeTransferThreshold,
  getMaxAddresses,
  getMaxHops,
  setAgencyProfile as persistAgencyProfile,
  setAlertCrossChain as persistAlertCrossChain,
  setAlertMixer as persistAlertMixer,
  setDraftingFloor as persistDraftingFloor,
  setLargeTransferThreshold as persistLargeTransfer,
  setMaxAddresses as persistMaxAddresses,
  setMaxHops as persistMaxHops,
} from "@/lib/intel/drafting-floor";
import { publicAmlFreshness } from "@/lib/intel/live/health.functions";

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
  // Fire publicAmlFreshness server-side (but don't await/return it) on
  // every visit to this route. This forces the fn's module through the SSR
  // compiler so TanStack registers its server-function ID before the
  // client ever asks for it directly — calling it for the first time from
  // a client-only useQuery hits a startup race where the module hasn't
  // been compiled server-side yet ("Invalid server function ID"). It must
  // NOT be awaited or returned as loader data: publicAmlFreshness makes a
  // live network call with its own multi-second timeout, and awaiting it
  // here would block this route's entire SSR render — and therefore every
  // page load/reload — on that call finishing.
  loader: () => {
    void publicAmlFreshness().catch(() => undefined);
  },
  component: SettingsPage,
});

function SettingsPage() {
  // Start from defaults (matches SSR) and load persisted values after mount;
  // every change persists immediately through the drafting-floor.ts setters.
  const [draftingFloor, setDraftingFloor] = useState(60);
  const [maxHops, setMaxHops] = useState(6);
  const [maxAddresses, setMaxAddresses] = useState(30);
  const [mixerAlert, setMixerAlert] = useState(true);
  const [crossChainAlert, setCrossChainAlert] = useState(true);
  const [largeTransfer, setLargeTransfer] = useState(100000);
  const [profile, setProfile] = useState<AgencyProfile>({
    agency: "",
    jurisdiction: "",
    officer: "",
    rank: "",
  });

  useEffect(() => {
    setDraftingFloor(getDraftingFloor());
    setMaxHops(getMaxHops());
    setMaxAddresses(getMaxAddresses());
    setMixerAlert(getAlertMixer());
    setCrossChainAlert(getAlertCrossChain());
    setLargeTransfer(getLargeTransferThreshold());
    setProfile(getAgencyProfile());
  }, []);

  const freshnessCheck = useServerFn(publicAmlFreshness);
  const { data: freshness } = useQuery({
    queryKey: ["publicaml-freshness"],
    queryFn: () => freshnessCheck(),
    refetchInterval: 5 * 60_000,
  });

  /** Persists every field (sliders/toggles also autosave; the agency profile
   *  text fields are saved here). */
  const saveAll = () => {
    persistDraftingFloor(draftingFloor);
    persistMaxHops(maxHops);
    persistMaxAddresses(maxAddresses);
    persistAlertMixer(mixerAlert);
    persistAlertCrossChain(crossChainAlert);
    persistLargeTransfer(largeTransfer);
    persistAgencyProfile(profile);
    toast.success("Configuration saved");
  };

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="System Settings"
        description="Tuning these values changes how aggressively the attribution and risk engines report findings."
        actions={
          <Button onClick={saveAll} className="h-8 text-[0.6875rem] tracking-wider">
            SAVE CONFIGURATION
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Attribution engine" bodyClassName="space-y-4">
          <div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">SAHYOG drafting floor</span>
              <span className="mono">{draftingFloor}%</span>
            </div>
            <input
              type="range"
              min={30}
              max={95}
              value={draftingFloor}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDraftingFloor(v);
                persistDraftingFloor(v);
              }}
              className="mt-2 w-full accent-[var(--primary)]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
              Minimum governed confidence before a SAHYOG request can be drafted. Verdicts that fall below this floor are export-only.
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
              onChange={(e) => {
                const v = Number(e.target.value);
                setMaxHops(v);
                persistMaxHops(v);
              }}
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
              onChange={(e) => {
                const v = Number(e.target.value);
                setMaxAddresses(v);
                persistMaxAddresses(v);
              }}
              className="mt-2 w-full accent-[var(--primary)]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
              Stops the trace after this many unique wallets have been fetched.
            </p>
          </div>

          <KeyValue k="Scoring model" v="log-odds" />
          <KeyValue k="Evidence weighting" v="Log-odds combination of per-signal likelihood ratios" />
          <KeyValue
            k="PublicAML dataset"
            v={
              !freshness ? (
                "Checking…"
              ) : freshness.reachable ? (
                <Tag tone="success">{freshness.updatedAt ? `Updated ${freshness.updatedAt}` : "REACHABLE"}</Tag>
              ) : (
                <Tag tone="critical">UNREACHABLE</Tag>
              )
            }
          />
        </Panel>

        <Panel title="Alert rules" bodyClassName="space-y-4">
          <Toggle
            label="Mixer interaction"
            checked={mixerAlert}
            onChange={(v) => {
              setMixerAlert(v);
              persistAlertMixer(v);
            }}
          />
          <Toggle
            label="Cross-chain movement"
            checked={crossChainAlert}
            onChange={(v) => {
              setCrossChainAlert(v);
              persistAlertCrossChain(v);
            }}
          />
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
              onChange={(e) => {
                const v = Number(e.target.value);
                setLargeTransfer(v);
                persistLargeTransfer(v);
              }}
              className="mt-2 w-full accent-[var(--primary)]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
              Largest transfer at or above this raises a MEDIUM alert; 5× this raises HIGH.
            </p>
          </div>
        </Panel>

        <Panel title="Agency profile" bodyClassName="space-y-3">
          {(
            [
              ["agency", "Agency", "e.g. Cyber Crime Police Station"],
              ["jurisdiction", "Jurisdiction", "e.g. District / Commissionerate"],
              ["officer", "Officer name", "Investigating officer"],
              ["rank", "Rank", "e.g. Inspector"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <label key={key} className="block">
              <span className="label-xs">{label}</span>
              <Input
                value={profile[key]}
                placeholder={placeholder}
                onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
                className="mt-1 h-8 text-xs"
              />
            </label>
          ))}
          <p className="text-[0.6875rem] text-muted-foreground">
            Used on the sidebar, reports and request packets. Click SAVE CONFIGURATION to store.
          </p>
        </Panel>
      </div>

      <Panel title="Methodology note" className="mt-5" bodyClassName="space-y-2 text-xs text-muted-foreground">
        <p>
          Mudra Trace combines public address-label datasets with live on-chain data. Risk and attribution
          scores are computed by summing per-signal log-likelihood ratios and applying a logistic transform.
        </p>
        <p>
          Signals labelled <strong>Published prior</strong> cite FATF/OFAC guidance or open academic work
          (e.g. Meiklejohn et al. 2013 for Bitcoin common-input clustering); signals labelled{" "}
          <strong>Provisional</strong> are capped heuristic weights that have not been calibrated against
          reviewed case outcomes.
        </p>
        <p>
          Where PublicAML returns an AML score for a wallet, the displayed risk score blends that score with
          this app's local behavioural detectors (layering, peel chain, rapid movement and similar).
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
