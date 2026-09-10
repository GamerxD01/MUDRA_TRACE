import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check, Loader2, Radar, ScanSearch } from "lucide-react";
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
import { setActiveCase } from "@/lib/intel/store";
import { cn } from "@/lib/utils";
import { Meter } from "./primitives";
import type { Chain } from "@/lib/intel/types";

export function NewInvestigation({ trigger }: { trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState(demoCase.primaryWallet);
  const [chain, setChain] = useState<Chain | "">("Ethereum");
  const [caseId, setCaseId] = useState("CASE-2026-0148");
  const [kind, setKind] = useState("Investment Fraud");
  const [priority, setPriority] = useState("P1");
  const [txHash, setTxHash] = useState("");
  const [notes, setNotes] = useState("");
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState(-1);
  const navigate = useNavigate();

  useEffect(() => {
    if (!running) return;
    if (stage >= ANALYSIS_STAGES.length) return;
    const t = setTimeout(() => setStage((s) => s + 1), 420);
    return () => clearTimeout(t);
  }, [running, stage]);

  const done = stage >= ANALYSIS_STAGES.length;

  const detect = () => {
    if (address.startsWith("0x")) setChain("Ethereum");
    else if (address.startsWith("bc1") || address.startsWith("1") || address.startsWith("3"))
      setChain("Bitcoin");
    else if (address.startsWith("T")) setChain("Tron");
    else setChain("Solana");
  };

  const start = () => {
    setRunning(true);
    setStage(0);
  };

  const openResult = () => {
    setActiveCase(demoCase.id);
    setOpen(false);
    setRunning(false);
    setStage(-1);
    navigate({ to: "/wallet", search: { address: demoCase.primaryWallet } });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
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
            Simulated intelligence layer — no live blockchain API keys required.
          </DialogDescription>
        </DialogHeader>

        {!running ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="label-xs">Wallet address</label>
              <div className="mt-1 flex gap-2">
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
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
                  <option key={c}>{c}</option>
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
                onChange={(e) => setPriority(e.target.value)}
                className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
              >
                <option>P1</option>
                <option>P2</option>
                <option>P3</option>
              </select>
            </Field>
            <Field label="Transaction hash (optional)">
              <input
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="0x…"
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
            <div className="md:col-span-2 flex justify-end">
              <Button onClick={start} className="gap-2 text-[0.6875rem] font-semibold tracking-wider">
                START INTELLIGENCE ANALYSIS
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="label-xs">Analysis pipeline</span>
              <span className="mono text-xs text-primary">
                {Math.min(stage, ANALYSIS_STAGES.length)}/{ANALYSIS_STAGES.length}
              </span>
            </div>
            <Meter value={(Math.min(stage, ANALYSIS_STAGES.length) / ANALYSIS_STAGES.length) * 100} />
            <ul className="mt-4 max-h-72 space-y-1.5 overflow-y-auto">
              {ANALYSIS_STAGES.map((s, i) => {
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
            {done ? (
              <div className="mt-4 rounded-sm border border-low/40 bg-low/5 p-3">
                <div className="label-xs text-low">Attribution complete</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nearest direct-deposit VASP: <span className="text-vasp">Binance</span> · confidence
                  94.7% · 2 hops · direct deposit YES.
                </p>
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
