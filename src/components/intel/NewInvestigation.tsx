import { useState } from "react";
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
import { getMaxAddresses, getMaxHops } from "@/lib/intel/drafting-floor";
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


function newCaseId() {
  const d = new Date();
  return `CASE-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
}

export function NewInvestigation({ trigger }: { trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [chain, setChain] = useState<LiveChain>("Ethereum");
  const [caseId, setCaseId] = useState(newCaseId());
  const [kind, setKind] = useState("Investment Fraud");
  const [priority, setPriority] = useState<"P1" | "P2" | "P3">("P1");
  const [fir, setFir] = useState("");
  const [officer, setOfficer] = useState("Investigating Officer");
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
    setStage(-1);
    setError(null);
    setResult(null);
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
    setStage(1);

    const tick = setInterval(() => setStage((s) => (s < LIVE_STAGES.length - 2 ? s + 1 : s)), 900);
    try {
      const res = await lookup({
        data: { address: addr, chain, maxDepth: getMaxHops(), maxAddresses: getMaxAddresses() },
      });
      clearInterval(tick);
      if (isLookupError(res)) {
        setError(res.error);
        setRunning(false);
        setStage(-1);
        return;
      }
      setStage(LIVE_STAGES.length - 1);
      const built = buildLiveCase(res, {
        caseId: caseId.trim() || newCaseId(),
        name: `${kind} — ${addr.slice(0, 10)}…`,
        type: kind,
        priority,
        fir: fir.trim() || "—",
        investigator: officer.trim() || "Investigating Officer",
        ...(notes.trim() ? { note: notes.trim() } : {}),
      });
      await addLiveCase(built);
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

  const openResult = () => {
    if (!result) return;
    setOpen(false);
    reset();
    setCaseId(newCaseId());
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
      <DialogContent className="max-w-3xl border-border bg-card">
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
            <Field label="Investigating officer">
              <input
                value={officer}
                onChange={(e) => setOfficer(e.target.value)}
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
              <span className="label-xs">Live trace pipeline</span>
              <span className="mono text-xs text-primary">
                {Math.min(stage, LIVE_STAGES.length)}/{LIVE_STAGES.length}
              </span>
            </div>
            <Meter value={(Math.min(stage, LIVE_STAGES.length) / LIVE_STAGES.length) * 100} />
            <ul className="mt-4 max-h-72 space-y-1.5 overflow-y-auto">
              {LIVE_STAGES.map((s, i) => {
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
