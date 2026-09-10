import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, Loader2, Radar, ScanSearch } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ANALYSIS_STAGES, CHAINS, demoCase } from "@/lib/intel/data";
import { addLiveCase, setActiveCase } from "@/lib/intel/store";
import { lookupWallet } from "@/lib/intel/live/chain.functions";
import { buildLiveCase } from "@/lib/intel/live/build";
import { detectChain, isLiveChain, isLookupError, isValidAddress } from "@/lib/intel/live/types";
import type { LiveChain } from "@/lib/intel/live/types";
import { cn } from "@/lib/utils";
import { Meter } from "./primitives";
import type { Chain } from "@/lib/intel/types";

const LIVE_STAGES = [
  "Validating address format",
  "Querying chain explorer for balance",
  "Pulling native, internal and token transfers",
  "Expanding high-value counterparties (hop 2)",
  "Matching against known entity address sets",
  "Scoring risk and detecting typologies",
  "Building fund-flow graph and attribution",
];

export function NewInvestigation({ trigger }: { trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"LIVE" | "DEMO">("LIVE");
  const [address, setAddress] = useState(demoCase.primaryWallet);
  const [chain, setChain] = useState<Chain>("Ethereum");
  const [caseId, setCaseId] = useState("CASE-2026-0148");
  const [kind, setKind] = useState("Investment Fraud");
  const [priority, setPriority] = useState<"P1" | "P2" | "P3">("P1");
  const [fir, setFir] = useState("");
  const [notes, setNotes] = useState("");
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    caseId: string;
    address: string;
    vasp: string | null;
    confidence: number | null;
    transfers: number;
    warnings: string[];
  } | null>(null);
  const navigate = useNavigate();

  const lookup = useServerFn(lookupWallet);
  const stages = mode === "LIVE" ? LIVE_STAGES : ANALYSIS_STAGES;
  const liveCapable = isLiveChain(chain);

  // demo pipeline ticks on a timer; live pipeline advances with real work
  useEffect(() => {
    if (!running || mode !== "DEMO") return;
    if (stage >= ANALYSIS_STAGES.length) return;
    const t = setTimeout(() => setStage((s) => s + 1), 420);
    return () => clearTimeout(t);
  }, [running, stage, mode]);

  const demoDone = mode === "DEMO" && stage >= ANALYSIS_STAGES.length;

  const detect = () => {
    const d = detectChain(address);
    if (d) setChain(d);
    else if (address.startsWith("bc1") || /^[13]/.test(address)) setChain("Bitcoin");
    else setChain("Solana");
  };

  const reset = () => {
    setRunning(false);
    setStage(-1);
    setError(null);
    setResult(null);
  };

  const startDemo = () => {
    setError(null);
    setResult(null);
    setRunning(true);
    setStage(0);
  };

  const startLive = async () => {
    const addr = address.trim();
    if (!liveCapable) {
      setError(`${chain} live lookups are not available — no data provider is connected for it.`);
      return;
    }
    if (!isValidAddress(addr, chain as LiveChain)) {
      setError(`That does not look like a valid ${chain} address.`);
      return;
    }
    setError(null);
    setResult(null);
    setRunning(true);
    setStage(1);

    const tick = setInterval(() => setStage((s) => (s < LIVE_STAGES.length - 2 ? s + 1 : s)), 900);
    try {
      const res = await lookup({ data: { address: addr, chain: chain as LiveChain } });
      clearInterval(tick);
      if (isLookupError(res)) {
        setError(res.error);
        setRunning(false);
        setStage(-1);
        return;
      }
      setStage(LIVE_STAGES.length - 1);
      const built = buildLiveCase(res, {
        caseId: caseId.trim() || `LIVE-${Date.now()}`,
        name: `${kind} — ${addr.slice(0, 10)}…`,
        type: kind,
        priority,
        fir: fir.trim() || "—",
        investigator: "Insp. R. Chandrasekhar",
        ...(notes.trim() ? { note: notes.trim() } : {}),
      });
      addLiveCase(built);
      setStage(LIVE_STAGES.length);
      setResult({
        caseId: built.investigation.id,
        address: built.wallet.address,
        vasp: built.investigation.vasp,
        confidence: built.investigation.confidence,
        transfers: built.transactions.length,
        warnings: built.warnings,
      });
    } catch (e) {
      clearInterval(tick);
      setError(e instanceof Error ? e.message : "Live lookup failed");
      setRunning(false);
      setStage(-1);
    }
  };

  const openLive = () => {
    if (!result) return;
    setOpen(false);
    reset();
    navigate({ to: "/wallet", search: { address: result.address } });
  };

  const openDemo = () => {
    setActiveCase(demoCase.id);
    setOpen(false);
    reset();
    navigate({ to: "/wallet", search: { address: demoCase.primaryWallet } });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) reset();
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button className="gap-2 text-[0.6875rem] font-semibold tracking-wider">
            <ScanSearch className="size-4" /> START NEW INVESTIGATION
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-3xl border-border bg-card">
        <DialogHeader>
          <DialogTitle className="tracking-tight">Wallet Investigation</DialogTitle>
          <DialogDescription>
            {mode === "LIVE"
              ? "Live mode reads real on-chain data from Etherscan, TronGrid and mempool.space. Risk scores and typologies are TRACE-X estimates."
              : "Demo mode replays the built-in simulated case — no chain queries are made."}
          </DialogDescription>
        </DialogHeader>

        {!running ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2 flex gap-1 rounded-sm border border-border bg-surface p-1">
              {(["LIVE", "DEMO"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "flex-1 rounded-sm px-3 py-1.5 text-[0.6875rem] font-semibold tracking-wider transition-colors",
                    mode === m
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m === "LIVE" ? "LIVE CHAIN DATA" : "SIMULATED DEMO"}
                </button>
              ))}
            </div>

            <div className="md:col-span-2">
              <label className="label-xs">Wallet address</label>
              <div className="mt-1 flex gap-2">
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="0x… or T…"
                  className="mono h-9 flex-1 rounded-sm border border-border bg-surface px-2 text-xs outline-none focus:border-primary/50"
                />
                <Button variant="outline" onClick={detect} className="h-9 gap-1.5 text-[0.6875rem]">
                  <Radar className="size-3.5" /> AUTO-DETECT NETWORK
                </Button>
              </div>
            </div>
            <Field label="Blockchain">
              <select
                value={chain}
                onChange={(e) => setChain(e.target.value as Chain)}
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              >
                {CHAINS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                    {isLiveChain(c) ? " — live" : " — demo only"}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Case ID">
              <input
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                className="mono h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              />
            </Field>
            <Field label="Investigation type">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              >
                {[
                  "Investment Fraud",
                  "Ransomware Payment",
                  "Darknet Proceeds",
                  "Cross-Chain Laundering",
                  "Unknown Wallet",
                  "Terror Financing",
                ].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as "P1" | "P2" | "P3")}
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              >
                <option>P1</option>
                <option>P2</option>
                <option>P3</option>
              </select>
            </Field>
            <Field label="FIR / reference (optional)">
              <input
                value={fir}
                onChange={(e) => setFir(e.target.value)}
                placeholder="FIR 0142/2026"
                className="mono h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              />
            </Field>
            <Field label="Investigator">
              <input
                readOnly
                value="Insp. R. Chandrasekhar"
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs text-muted-foreground"
              />
            </Field>
            <div className="md:col-span-2">
              <label className="label-xs">Investigation notes</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Context, FIR reference, complainant details…"
                className="mt-1 w-full rounded-sm border border-border bg-surface p-2 text-xs outline-none focus:border-primary/50"
              />
            </div>
            {mode === "LIVE" && !liveCapable ? (
              <div className="md:col-span-2 flex items-start gap-2 rounded-sm border border-high/40 bg-high/5 p-2.5 text-xs text-muted-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-high" />
                <span>
                  {chain} has no connected data provider. Live tracing is available for Bitcoin,
                  Ethereum, BNB Chain, Polygon and Tron; other networks fall back to simulated demo
                  data.
                </span>
              </div>
            ) : null}
            {error ? (
              <div className="md:col-span-2 rounded-sm border border-critical/40 bg-critical/5 p-2.5 text-xs text-critical">
                {error}
              </div>
            ) : null}
            <div className="md:col-span-2 flex justify-end">
              <Button
                onClick={mode === "LIVE" ? startLive : startDemo}
                className="gap-2 text-[0.6875rem] font-semibold tracking-wider"
              >
                {mode === "LIVE" ? "RUN LIVE CHAIN TRACE" : "START SIMULATED ANALYSIS"}
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="label-xs">
                {mode === "LIVE" ? "Live trace pipeline" : "Analysis pipeline"}
              </span>
              <span className="mono text-xs text-primary">
                {Math.min(stage, stages.length)}/{stages.length}
              </span>
            </div>
            <Meter value={(Math.min(stage, stages.length) / stages.length) * 100} />
            <ul className="mt-4 max-h-72 space-y-1.5 overflow-y-auto">
              {stages.map((s, i) => {
                const complete = i < stage;
                const current = i === stage;
                return (
                  <li
                    key={s}
                    className={cn(
                      "flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs transition-all",
                      complete
                        ? "border-low/30 bg-low/5 text-foreground"
                        : current
                          ? "border-primary/40 bg-primary/5 text-foreground"
                          : "border-border/50 bg-surface/40 text-muted-foreground",
                    )}
                  >
                    {complete ? (
                      <Check className="size-3.5 text-low" />
                    ) : current ? (
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                    ) : (
                      <span className="size-3.5 rounded-full border border-border" />
                    )}
                    {s}
                  </li>
                );
              })}
            </ul>

            {result ? (
              <div className="mt-4 rounded-sm border border-low/40 bg-low/5 p-3">
                <div className="label-xs text-low">Live trace complete</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {result.transfers} transfers retrieved.{" "}
                  {result.vasp ? (
                    <>
                      Nearest exchange: <span className="text-vasp">{result.vasp}</span> · estimated
                      confidence {result.confidence}%.
                    </>
                  ) : (
                    <>No known exchange reached within the traced depth.</>
                  )}
                </p>
                {result.warnings.length ? (
                  <ul className="mt-2 space-y-0.5 text-[0.6875rem] text-muted-foreground">
                    {result.warnings.map((w) => (
                      <li key={w}>· {w}</li>
                    ))}
                  </ul>
                ) : null}
                <Button onClick={openLive} className="mt-3 h-8 text-[0.6875rem] tracking-wider">
                  OPEN WALLET INTELLIGENCE
                </Button>
              </div>
            ) : demoDone ? (
              <div className="mt-4 rounded-sm border border-low/40 bg-low/5 p-3">
                <div className="label-xs text-low">Attribution complete</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nearest direct-deposit VASP: <span className="text-vasp">Binance</span> · confidence
                  94.7% · 2 hops · direct deposit YES.
                </p>
                <Button onClick={openDemo} className="mt-3 h-8 text-[0.6875rem] tracking-wider">
                  OPEN WALLET INTELLIGENCE
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label-xs">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
