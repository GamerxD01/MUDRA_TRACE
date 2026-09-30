import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FileDown, FileText } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import { setActiveCase, useActiveCase, useCaseTransactions, useCases } from "@/lib/intel/store";
import { fetchAllTransactions } from "@/lib/intel/db";
import type { Transaction } from "@/lib/intel/types";
import { Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/intel/EmptyState";
import { usd, utc } from "@/lib/intel/format";
import { LazyFlowGraph } from "@/components/intel/LazyFlowGraph";
import { generateReportPdf } from "@/lib/intel/report-pdf";

export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "Investigation Reports — Mudra Trace" },
      {
        name: "description",
        content:
          "Generate investigation-ready reports covering fund flow, attribution evidence, risk assessment, typologies and recommended action.",
      },
      { property: "og:title", content: "Mudra Trace Investigation Reports" },
      { property: "og:description", content: "Court-ready crypto investigation report generator." },
    ],
  }),
  component: Reports,
});

function Reports() {
  const c = useActiveCase();
  const cases = useCases();
  const [generated, setGenerated] = useState(true);
  const [exporting, setExporting] = useState(false);
  const txs = useCaseTransactions(c?.id ?? null);

  // The on-screen preview used to compute its transaction/counterparty counts
  // and entity list from the capped 400-transaction `txs` sample, while the
  // downloaded PDF fetched the full ledger — so a case with 400+ transactions
  // could show different figures in the preview vs. the PDF for the same
  // evidence, which matters for a document meant to be court-ready. Loading
  // the full ledger here once and sharing it with both the preview and the
  // PDF export keeps the two from ever disagreeing.
  const [fullTxs, setFullTxs] = useState<Transaction[] | null>(null);
  useEffect(() => {
    setFullTxs(null);
    if (!c?.id) return;
    let cancelled = false;
    void fetchAllTransactions(c.id)
      .then((rows) => {
        if (!cancelled) setFullTxs(rows);
      })
      .catch(() => {
        // Leave fullTxs null — the preview falls back to the capped sample
        // below, and the PDF button falls back the same way at click time.
      });
    return () => {
      cancelled = true;
    };
  }, [c?.id]);
  // Prefer the full ledger once it loads; fall back to the capped sample
  // (still accurate, just possibly partial) so the preview never goes empty.
  const reportTxs = fullTxs ?? txs;

  if (!c) {
    return (
      <>
        <PageHeader
          eyebrow="Reporting"
          title="Investigation Report Generator"
          description="Compiles traced evidence into a single investigation-ready document."
        />
        <EmptyState title="Nothing to report" detail="Trace a wallet and its report is compiled from the retrieved on-chain evidence." />
      </>
    );
  }

  const top = c.attributions[0];
  const maxUsd = reportTxs.length ? Math.max(...reportTxs.map((t) => t.usd)) : 0;

  return (
    <>
      <PageHeader
        eyebrow="Reporting"
        title="Investigation Report Generator"
        description="Compiles the full evidentiary picture for the selected case into a single classified document."
        actions={
          <>
            <select
              value={c.id}
              onChange={(e) => setActiveCase(e.target.value)}
              className="mono h-8 rounded-sm border border-border bg-surface px-2 text-xs"
            >
              {cases.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.id}
                </option>
              ))}
            </select>
            <Button
              onClick={() => {
                setGenerated(true);
                toast.success("Report compiled from case evidence");
              }}
              className="h-8 gap-2 text-[0.6875rem] tracking-wider"
            >
              <FileText className="size-3.5" /> GENERATE INVESTIGATION REPORT
            </Button>
            <Button
              variant="outline"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  // Reuse the same full-ledger fetch the preview already made
                  // (or re-fetch if it hasn't resolved yet) so the PDF can
                  // never disagree with what's on screen.
                  const full = fullTxs ?? (await fetchAllTransactions(c.id).catch(() => txs));
                  const file = await generateReportPdf(c, full.length ? full : txs);
                  toast.success(`Saved ${file}`);
                } catch {
                  toast.error("Could not build the PDF. Try again.");
                } finally {
                  setExporting(false);
                }
              }}
              className="h-8 gap-2 text-[0.6875rem] tracking-wider"
            >
              <FileDown className="size-3.5" /> {exporting ? "BUILDING PDF…" : "DOWNLOAD PDF"}
            </Button>
          </>
        }
      />

      {generated ? (
        <Panel bodyClassName="p-0">
          <div className="border-b border-border px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="label-xs">Cyber Crime Investigation Unit · Metro Police</div>
                <h2 className="mt-1 text-xl font-semibold">Blockchain Investigation Report</h2>
                <Mono className="text-xs text-muted-foreground">
                  {c.id} · {c.fir} · generated {utc(new Date().toISOString())}
                </Mono>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <Tag tone="primary">CLASSIFIED — RESTRICTED</Tag>
                <Tag>LIVE CHAIN DATA</Tag>
              </div>
            </div>
          </div>

          <div className="space-y-6 px-6 py-5 text-sm">
            <Section title="1. Executive summary">
              <p className="text-muted-foreground">{c.summary}</p>
              <p className="mt-2 text-muted-foreground">
                Composite risk is {c.riskProfile.score}/100 ({c.riskProfile.band}).{" "}
                {top
                  ? `The nearest direct-deposit-accepting VASP is ${top.entityName}, ${top.hops} hops downstream, with ${top.confidence}% attribution confidence.`
                  : "No VASP candidate exceeded the attribution threshold."}
              </p>
            </Section>

            <Section title="2. Suspect wallet information">
              <Table
                rows={[
                  ["Primary wallet", <AddressCell value={c.primaryWallet} chain={c.chain} head={20} tail={12} />],
                  ["Blockchain", c.chainPath ?? c.chain],
                  ["Case opened", utc(c.opened)],
                  ["Investigator", c.investigator],
                  ["Priority", c.priority],
                  ["Traced value", usd(c.amountUsd)],
                ]}
              />
            </Section>

            <Section title="3. Blockchain activity & transaction analysis">
              <p className="text-muted-foreground">
                {reportTxs.length} transactions were indexed for this case across{" "}
                {new Set(reportTxs.map((t) => t.counterparty)).size} counterparties. The highest-value single
                movement was {usd(maxUsd)}.
              </p>
            </Section>

            <Section title="4. Fund flow">
              <p className="mono text-xs text-foreground">
                {c.graph.vaspPath
                  .map((id) => c.graph.nodes.find((n) => n.id === id)?.label ?? id)
                  .join("  →  ")}
              </p>
              <p className="mt-2 text-muted-foreground">
                {c.graph.nodes.length} nodes and {c.graph.edges.length} directed value flows were
                reconstructed from the normalized ledger.
              </p>
              <div className="mt-3 overflow-hidden rounded-sm border border-border">
                <LazyFlowGraph graph={c.graph} vaspName={c.vasp} height={340} />
              </div>
            </Section>

            <Section title="5. Entity identification">
              <ul className="list-disc pl-5 text-muted-foreground">
                {Array.from(new Set(reportTxs.map((t) => t.entity))).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Section>

            <Section title="6. Primary respondent VASP">
              {top ? (
                <>
                  <Table
                    rows={[
                      ["Primary respondent VASP", top.entityName],
                      ["Confidence", `${top.confidence}%`],
                      ["Hop distance", `${top.hops}`],
                      ["Direct deposit", top.directDeposit],
                      ["Claim", (top.claim ?? "interacts_with").replace("_", " ")],
                      ["Deposit address", <AddressCell value={top.depositAddress} chain={c.chain} head={20} tail={12} />],
                    ]}
                  />
                  <p className="mt-2 text-muted-foreground">{top.narrative}</p>
                </>
              ) : (
                <p className="text-muted-foreground">No candidate VASP exceeded the attribution threshold.</p>
              )}
            </Section>


            <Section title="7. Risk assessment">
              <Table rows={c.riskProfile.categories.map((x) => [x.name, String(x.score)])} />
            </Section>

            <Section title="8. Laundering typologies">
              <ul className="list-disc pl-5 text-muted-foreground">
                {c.typologies.map((t) => (
                  <li key={t.id}>
                    <span className="text-foreground">{t.name}</span> — {t.confidence}% ({t.severity}):{" "}
                    {t.evidence}
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="9. Cross-chain activity">
              {c.crossChain.length ? (
                <Table
                  rows={c.crossChain.map((h) => [
                    `${h.from} → ${h.to}`,
                    `${h.bridge} · ${h.asset} · ${usd(h.usd)}`,
                  ])}
                />
              ) : (
                <p className="text-muted-foreground">None observed.</p>
              )}
            </Section>

            <Section title="10. Evidence summary">
              <ul className="space-y-1 text-muted-foreground">
                {(top?.evidence ?? []).map((e) => (
                  <li key={e.label}>
                    {e.matched ? "✓" : "✕"} {e.label} ({e.weight}%) — {e.detail}
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="11. Facts vs inference">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                    Facts (chain data + public tags)
                  </h4>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    <li>Wallet address, balance and transfers retrieved from live providers.</li>
                    <li>Counterparty addresses and transaction hashes recorded on-chain.</li>
                    <li>Public entity tags matched from curated address datasets.</li>
                  </ul>
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                    Inference (Mudra Trace computation)
                  </h4>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    <li>Attribution confidence, VASP ranking and claim strength.</li>
                    <li>Risk score, typologies and laundering pattern detections.</li>
                    <li>Verdict and drafting-gate recommendation.</li>
                  </ul>
                </div>
              </div>
            </Section>

            <Section title="12. Recommended action">
              <p className="text-muted-foreground">
                {top && c.verdictType === "VASP_DEPOSIT"
                  ? `Prepare a lawful disclosure request to ${top.entityName} for KYC records, deposit history and linked account information for deposit address ${top.depositAddress}. Where the balance remains on-platform, prepare a parallel preservation request. Neither step has been executed automatically.`
                  : "Continue passive monitoring; re-run attribution after the next intelligence refresh."}
              </p>
            </Section>

            <Section title="13. Technical appendix">
              <p className="text-muted-foreground">
                Data sources: Etherscan V2 multichain API (Ethereum, BNB Chain, Polygon), TronGrid
                (Tron), mempool.space (Bitcoin) and Solana JSON-RPC — retrieved {utc(c.updated)}.
                Balances, transfers and counterparties are as reported by those sources. Entity
                attribution is matched against a curated public registry of exchange, mixer, bridge and
                swap-router addresses; attribution confidence, risk scores, typology detections and
                verdicts are Mudra Trace computations over that data, not third-party intelligence feeds.
                All timestamps UTC.
              </p>
            </Section>

          </div>
        </Panel>
      ) : null}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="label-xs mb-2 border-b border-border pb-1 text-foreground/80">{title}</h3>
      {children}
    </section>
  );
}

function Table({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <div className="grid gap-1">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-6 border-b border-border/50 py-1">
          <span className="text-muted-foreground">{k}</span>
          <span className="mono truncate text-right text-xs">{v}</span>
        </div>
      ))}
    </div>
  );
}
