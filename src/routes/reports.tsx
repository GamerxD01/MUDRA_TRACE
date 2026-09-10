import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { FileDown, FileText } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { setActiveCase, useActiveCase, useCaseTransactions, useCases } from "@/lib/intel/store";
import { Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/intel/EmptyState";
import { usd, utc } from "@/lib/intel/format";
import { FlowGraph } from "@/components/intel/FlowGraph";
import { generateReportPdf } from "@/lib/intel/report-pdf";

export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "Investigation Reports — TRACE-X" },
      {
        name: "description",
        content:
          "Generate investigation-ready reports covering fund flow, attribution evidence, risk assessment, typologies and recommended action.",
      },
      { property: "og:title", content: "TRACE-X Investigation Reports" },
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
  const graphWrap = useRef<HTMLDivElement>(null);
  const txs = useCaseTransactions(c?.id ?? null);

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
  const maxUsd = txs.length ? Math.max(...txs.map((t) => t.usd)) : 0;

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
                  const svg = graphWrap.current?.querySelector("svg") ?? null;
                  const file = await generateReportPdf(c, txs, svg as SVGSVGElement | null);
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
                  ["Primary wallet", c.primaryWallet],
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
                {txs.length} transactions were indexed for this case across{" "}
                {new Set(txs.map((t) => t.counterparty)).size} counterparties. The highest-value single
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
              <div ref={graphWrap} className="mt-3 overflow-hidden rounded-sm border border-border">
                <FlowGraph graph={c.graph} vaspName={c.vasp} height={340} />
              </div>
            </Section>

            <Section title="5. Entity identification">
              <ul className="list-disc pl-5 text-muted-foreground">
                {Array.from(new Set(txs.map((t) => t.entity))).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Section>

            <Section title="6. VASP attribution">
              {top ? (
                <>
                  <Table
                    rows={[
                      ["Recommended VASP", top.entityName],
                      ["Confidence", `${top.confidence}%`],
                      ["Hop distance", `${top.hops}`],
                      ["Direct deposit", top.directDeposit],
                      ["Deposit address", top.depositAddress],
                    ]}
                  />
                  <p className="mt-2 text-muted-foreground">{top.narrative}</p>
                </>
              ) : (
                <p className="text-muted-foreground">No attribution above threshold.</p>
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

            <Section title="11. Recommended action">
              <p className="text-muted-foreground">
                {top
                  ? `Issue a lawful disclosure request to ${top.entityName} for KYC records, deposit history and linked account information for deposit address ${shortAddr(top.depositAddress, 12, 8)}. Consider a parallel freeze request where the balance remains on-platform.`
                  : "Continue passive monitoring; re-run attribution after the next intelligence refresh."}
              </p>
            </Section>

            <Section title="12. Technical appendix">
              <p className="text-muted-foreground">
                Data sources: Etherscan V2 multichain API (Ethereum, BNB Chain, Polygon), TronGrid
                (Tron), mempool.space (Bitcoin) and Solana JSON-RPC — retrieved {utc(c.updated)}.
                Balances, transfers and counterparties are as reported by those sources. Entity
                attribution is matched against a curated public registry of exchange, mixer and bridge
                addresses; attribution confidence, risk scores and typology detections are TRACE-X
                computations over that data, not third-party intelligence feeds. All timestamps UTC.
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

function Table({ rows }: { rows: string[][] }) {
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
