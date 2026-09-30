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
import { addLiveCase } from "@/lib/intel/store";
import { lookupWallet } from "@/lib/intel/live/chain.functions";
import { buildLiveCase } from "@/lib/intel/live/build";
import { getAgencyProfile, getMaxAddresses, getMaxHops } from "@/lib/intel/drafting-floor";
import {
  LIVE_CHAINS,
  detectChain,
  isLookupError,
  isValidAddress,
  type LiveChain,
} from "@/lib/intel/live/types";
import { cn } from "@/lib/utils";
import { Meter } from "./primitives";

const LIVE_STAGES = [
  "Validating address format",
  "Querying chain provider for balance",
  "Pulling native, internal and token transfers",
  "Expanding high-value counterparties iteratively",
  "Matching against known VASP address sets",
  "Scoring risk and detecting typologies",
  "Building fund-flow graph and candidate attribution",
];

// Rough, fixed budgets (ms) for the steps that happen quickly and in a
// predictable order before the real PublicAML-bound work starts. There's no
// server-side progress channel, so these just give each step its own honest
// fill instead of everything sitting at 0% until the very end.
const STEP_DURATIONS_MS = [300, 450, 650, 850, 550];
// "Scoring risk and detecting typologies" is where the multi-hop crawl and
// PublicAML enrichment actually happen — rate-limited to ~1 call/sec per
// node, with retries — so it's the one step whose real duration we can't
// predict. It fills on an asymptotic curve that approaches but never quite
// reaches 100% until the lookup actually resolves.
const ATTRIBUTION_STEP_INDEX = 5;
const FINAL_STEP_INDEX = 6;

function computeStepPct(elapsedMs: number): number[] {
  // Only address validation happens in the browser. Every other step runs
  // inside ONE server call with no progress channel, so those steps are shown
  // as running together until the result arrives — previously they were
  // ticked "done" on fixed timers while the server was still crawling.
  const pct = new Array(LIVE_STAGES.length).fill(0);
  pct[0] = elapsedMs >= (STEP_DURATIONS_MS[0] ?? 300) ? 100 : Math.round((elapsedMs / (STEP_DURATIONS_MS[0] ?? 300)) * 100);
  return pct;
}


/** CASE-YYYYMMDD-<8 hex>. Random suffix: the old minute-resolution id
 *  collided for two traces in the same minute and silently overwrote a case. */
export function newCaseId() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `CASE-${ymd}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

/** Window event other views dispatch to open this dialog prefilled. */
export const OPEN_NEW_INVESTIGATION_EVENT = "mudra:new-investigation";

export function NewInvestigation({ trigger }: { trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [chain, setChain] = useState<LiveChain>("Ethereum");
  // Empty = auto-generate a fresh unique id when the trace starts.
  const [caseId, setCaseId] = useState("");
  // Neutral defaults: an untouched form must not file every case as a P1
  // investment fraud.
  const [kind, setKind] = useState("Unknown Wallet");
  const [priority, setPriority] = useState<"P1" | "P2" | "P3">("P2");
  const [fir, setFir] = useState("");
  const [officer, setOfficer] = useState("");
  const [notes, setNotes] = useState("");
  const [running, setRunning] = useState(false);
  const [stepPct, setStepPct] = useState<number[]>(() => new Array(LIVE_STAGES.length).fill(0));
  // The one server call (chain fetch + counterparty expansion + PublicAML
  // attribution) has no progress channel, so it's shown as a single honest
  // "running" row with an elapsed clock instead of several stage rows that
  // all flip to the same "on server" label the instant validation finishes
  // — which, sitting frozen in lockstep for a rate-limited multi-minute
  // call, read as a duplicated/stuck UI rather than real progress.
  const [serverCallDone, setServerCallDone] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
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

  // Default the officer to the configured agency profile when the dialog opens.
  useEffect(() => {
    if (open && !officer) setOfficer(getAgencyProfile().officer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Allow e.g. Wallet Intelligence to open this dialog prefilled. Only the
  // header instance (no custom trigger) listens, so one dialog opens.
  const listens = !trigger;
  useEffect(() => {
    if (!listens) return;
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ address?: string; chain?: LiveChain }>).detail ?? {};
      if (d.address) {
        setAddress(d.address);
        const detected = d.chain ?? detectChain(d.address);
        if (detected) setChain(detected);
      }
      setOpen(true);
    };
    window.addEventListener(OPEN_NEW_INVESTIGATION_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_NEW_INVESTIGATION_EVENT, onOpen);
  }, [listens]);

  const lookup = useServerFn(lookupWallet);
  const addrValid = address.trim() !== "" && isValidAddress(address.trim(), chain);

  const detect = () => {
    const d = detectChain(address);
    if (d) {
      setChain(d);
      setError(null);
    } else {
      setError("Could not recognise that address format.");
    }
  };

  const reset = () => {
    setRunning(false);
    setStepPct(new Array(LIVE_STAGES.length).fill(0));
    setServerCallDone(false);
    setElapsedMs(0);
    setError(null);
    setResult(null);
    setCaseId(""); // next trace gets a fresh id
  };

  const start = async () => {
    const addr = address.trim();
    if (!isValidAddress(addr, chain)) {
      setError(`That does not look like a valid ${chain} address.`);
      return;
    }
    setError(null);
    setResult(null);
    setRunning(true);
    // Case id fixed at trace start (not on mount), unique per trace.
    const traceCaseId = caseId.trim() || newCaseId();
    setStepPct(new Array(LIVE_STAGES.length).fill(0));
    setServerCallDone(false);
    setElapsedMs(0);

    const startedAt = Date.now();
    const tick = setInterval(() => {
      setStepPct(computeStepPct(Date.now() - startedAt));
      setElapsedMs(Date.now() - startedAt);
    }, 150);
    try {
      const res = await lookup({
        data: { address: addr, chain, maxDepth: getMaxHops(), maxAddresses: getMaxAddresses() },
      });
      clearInterval(tick);
      if (isLookupError(res)) {
        setError(res.error);
        setRunning(false);
        setStepPct(new Array(LIVE_STAGES.length).fill(0));
        setServerCallDone(false);
        return;
      }
      // The real (server-side) work is done; fill every step up through
      // attribution to 100% and let "Building fund-flow graph" animate as
      // buildLiveCase/addLiveCase actually run, rather than faking a wait.
      setServerCallDone(true);
      setStepPct((p) => {
        const next = [...p];
        for (let i = 0; i <= ATTRIBUTION_STEP_INDEX; i++) next[i] = 100;
        next[FINAL_STEP_INDEX] = 35;
        return next;
      });
      const built = buildLiveCase(res, {
        caseId: traceCaseId,
        name: `${kind} — ${addr.slice(0, 10)}…`,
        type: kind,
        priority,
        fir: fir.trim() || "—",
        investigator: officer.trim() || getAgencyProfile().officer || "Unassigned",
        ...(notes.trim() ? { note: notes.trim() } : {}),
      });
      setStepPct((p) => {
        const next = [...p];
        next[FINAL_STEP_INDEX] = 70;
        return next;
      });
      const added = await addLiveCase(built);
      if (!added) {
        // Case id already taken — addLiveCase showed a toast; nothing was saved.
        setError(`Case ID ${traceCaseId} already exists. Choose a different case ID and re-run.`);
        setRunning(false);
        setStepPct(new Array(LIVE_STAGES.length).fill(0));
        return;
      }
      setStepPct(new Array(LIVE_STAGES.length).fill(100));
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
      setStepPct(new Array(LIVE_STAGES.length).fill(0));
      setServerCallDone(false);
    }
  };

  const openResult = () => {
    if (!result) return;
    setOpen(false);
    reset();
    navigate({ to: "/wallet", search: { address: result.address } });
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
      <DialogContent
        className="max-w-3xl border-border bg-card"
        onPointerDownOutside={(e) => {
          // Never close on an accidental outside click — only the explicit
          // X button (top-right, always present) or Escape should dismiss
          // this dialog. This matters most while a live trace is running
          // (a couple of minutes, rate-limited upstream, with no cancel
          // path for the in-flight request — an accidental close then
          // resets the form while the lookup keeps running underneath and
          // stomps whatever comes back, which was the "investigation just
          // stops and glitches out" behaviour being reported), but the
          // person asked for outside-click to never close it at all, not
          // just mid-trace, so this is unconditional now.
          e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          // Same reasoning as onPointerDownOutside above — only the X
          // button should be able to close this dialog.
          e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="tracking-tight">Wallet Investigation</DialogTitle>
          <DialogDescription>
            Reads real on-chain data from Etherscan V2, TronGrid, mempool.space and Solana RPC. Risk
            scores, typologies and attribution confidence are computed by summing per-signal
            log-likelihood ratios; provisional signals are capped and labelled.
          </DialogDescription>
        </DialogHeader>

        {!running ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="label-xs">Suspect wallet address</label>
              <div className="mt-1 flex gap-2">
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="0x… · T… · bc1… · Solana base58"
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
                onChange={(e) => setChain(e.target.value as LiveChain)}
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              >
                {LIVE_CHAINS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Case ID">
              <input
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
                placeholder="Auto-generated at trace start"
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
                  "Sextortion",
                  "Phishing",
                  "Money Laundering",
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
            <Field label="Investigating officer">
              <input
                value={officer}
                onChange={(e) => setOfficer(e.target.value)}
                placeholder="Unassigned"
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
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
            {address.trim() && !addrValid ? (
              <div className="md:col-span-2 flex items-start gap-2 rounded-sm border border-high/40 bg-high/5 p-2.5 text-xs text-muted-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-high" />
                <span>That address does not match the {chain} format. Use auto-detect or change the network.</span>
              </div>
            ) : null}
            {error ? (
              <div className="md:col-span-2 rounded-sm border border-critical/40 bg-critical/5 p-2.5 text-xs text-critical">
                {error}
              </div>
            ) : null}
            <div className="md:col-span-2 flex justify-end">
              <Button
                onClick={start}
                disabled={!addrValid}
                className="gap-2 text-[0.6875rem] font-semibold tracking-wider"
              >
                RUN LIVE CHAIN TRACE
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-3 flex items-center justify-between">
              {/* Stage timings are estimates (no server progress channel), so no
                  precise percentage is shown for unconfirmed stages. */}
              <span className="label-xs">Estimated progress</span>
            </div>
            <Meter value={stepPct.reduce((a, b) => a + b, 0) / stepPct.length} />
            <ul className="mt-4 space-y-1.5">
              {/* Step 0 is the only stage that actually runs in the browser
                  and has a real, granular percentage. */}
              {(() => {
                const pct = stepPct[0] ?? 0;
                const complete = pct >= 100;
                return (
                  <li
                    className={cn(
                      "flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs transition-all",
                      complete ? "border-low/30 bg-low/5 text-foreground" : "border-primary/40 bg-primary/5 text-foreground",
                    )}
                  >
                    {complete ? (
                      <Check className="size-3.5 text-low" />
                    ) : (
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                    )}
                    <span className="flex-1">{LIVE_STAGES[0]}</span>
                    <span className={cn("mono text-[0.65rem] tabular-nums", complete ? "text-low" : "text-primary")}>
                      {complete ? "done" : "running"}
                    </span>
                  </li>
                );
              })()}

              {/* Everything else — chain fetch, counterparty expansion,
                  VASP matching, risk scoring and attribution — happens
                  inside ONE server call with no per-step progress channel.
                  Previously each of those was rendered as its own row and
                  all of them flipped to "running"/"on server" the instant
                  validation finished, then sat frozen in that state in
                  lockstep for however long the (rate-limited) call took —
                  which read as a stuck or duplicated UI rather than real
                  progress. Showing them as one honest row with a live
                  elapsed clock makes clear it's still actively working. */}
              {stepPct[0] >= 100 ? (
                <li
                  className={cn(
                    "flex items-start gap-2 rounded-sm border px-3 py-2 text-xs transition-all",
                    serverCallDone ? "border-low/30 bg-low/5 text-foreground" : "border-primary/40 bg-primary/5 text-foreground",
                  )}
                >
                  {serverCallDone ? (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-low" />
                  ) : (
                    <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-primary" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span>Fetching chain data & attributing counterparties</span>
                      <span className={cn("mono shrink-0 text-[0.65rem] tabular-nums", serverCallDone ? "text-low" : "text-primary")}>
                        {serverCallDone ? "done" : `${Math.floor(elapsedMs / 1000)}s`}
                      </span>
                    </div>
                    {!serverCallDone ? (
                      <p className="mt-1 text-[0.65rem] leading-relaxed text-muted-foreground">
                        {LIVE_STAGES.slice(1).join(" · ")}
                        {elapsedMs > 8000
                          ? " — attribution lookups are rate-limited upstream, so this can take a bit longer; still running, not stuck."
                          : ""}
                      </p>
                    ) : null}
                  </div>
                </li>
              ) : null}

              {/* Local, synchronous case-record build (buildLiveCase /
                  addLiveCase) — this DOES have a real granular percentage. */}
              {serverCallDone ? (
                <li
                  className={cn(
                    "flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs transition-all",
                    (stepPct[FINAL_STEP_INDEX] ?? 0) >= 100
                      ? "border-low/30 bg-low/5 text-foreground"
                      : "border-primary/40 bg-primary/5 text-foreground",
                  )}
                >
                  {(stepPct[FINAL_STEP_INDEX] ?? 0) >= 100 ? (
                    <Check className="size-3.5 text-low" />
                  ) : (
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                  )}
                  <span className="flex-1">Building case record</span>
                  <span
                    className={cn(
                      "mono text-[0.65rem] tabular-nums",
                      (stepPct[FINAL_STEP_INDEX] ?? 0) >= 100 ? "text-low" : "text-primary",
                    )}
                  >
                    {(stepPct[FINAL_STEP_INDEX] ?? 0) >= 100 ? "done" : `${stepPct[FINAL_STEP_INDEX] ?? 0}%`}
                  </span>
                </li>
              ) : null}
            </ul>

            {error ? (
              <div className="mt-4 rounded-sm border border-critical/40 bg-critical/5 p-3 text-xs text-critical">
                {error}
              </div>
            ) : null}

            {result ? (
              <div className="mt-4 rounded-sm border border-low/40 bg-low/5 p-3">
                <div className="label-xs text-low">Live trace complete</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {result.transfers} transfers retrieved.{" "}
                  {result.vasp ? (
                    <>
                      Candidate primary respondent: <span className="text-vasp">{result.vasp}</span> ·
                      estimated confidence {result.confidence}%.
                    </>
                  ) : (
                    <>No candidate VASP reached within the traced depth.</>
                  )}
                </p>
                {result.warnings.length ? (
                  <ul className="mt-2 space-y-0.5 text-[0.6875rem] text-muted-foreground">
                    {result.warnings.map((w) => (
                      <li key={w}>· {w}</li>
                    ))}
                  </ul>
                ) : null}
                <Button onClick={openResult} className="mt-3 h-8 text-[0.6875rem] tracking-wider">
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
