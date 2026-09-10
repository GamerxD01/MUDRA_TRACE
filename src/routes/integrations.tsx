import { createFileRoute } from "@tanstack/react-router";
import { networkStatus } from "@/lib/intel/data";
import { Meter, Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";

export const Route = createFileRoute("/integrations")({
  head: () => ({
    meta: [
      { title: "API & Integrations — TRACE-X" },
      {
        name: "description",
        content:
          "Ingestion architecture and live connection status for Bitcoin, Ethereum, Tron, BNB Chain, Solana and Polygon data providers.",
      },
      { property: "og:title", content: "TRACE-X API & Integrations" },
      { property: "og:description", content: "Blockchain ingestion architecture and provider status." },
    ],
  }),
  component: Integrations,
});

const LAYERS = [
  ["SAHYOG PORTAL", "Case intake and lawful request exchange"],
  ["API GATEWAY", "Authentication, rate limiting, audit logging"],
  ["BLOCKCHAIN DATA INGESTION", "BTC | ETH | TRON | BNB | SOL | MATIC"],
  ["DATA NORMALIZATION", "Unified transaction and address schema"],
  ["GRAPH ANALYTICS ENGINE", "Clustering, path finding, expansion"],
  ["ENTITY / VASP ATTRIBUTION", "Weighted evidence scoring model"],
  ["RISK + TYPOLOGY ENGINE", "0-100 composite scoring, pattern detection"],
  ["INVESTIGATION WORKSPACE", "Cases, reports, disclosure requests"],
];

function Integrations() {
  return (
    <>
      <PageHeader
        eyebrow="Platform"
        title="API & Integration Architecture"
        description="The intelligence provider is an interface, not a vendor. Swapping the simulated layer for commercial APIs requires no downstream changes."
      />

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Provider status" bodyClassName="space-y-3">
          {networkStatus.map((n) => (
            <div key={n.chain} className="rounded-sm border border-border bg-surface/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{n.chain}</span>
                <Tag
                  tone={n.status === "CONNECTED" ? "primary" : n.status === "DEGRADED" ? "neutral" : "neutral"}
                  className={
                    n.status === "CONNECTED"
                      ? "border-low/40 bg-low/10 text-low"
                      : n.status === "DEGRADED"
                        ? "border-medium/40 bg-medium/10 text-medium"
                        : "border-critical/40 bg-critical/10 text-critical"
                  }
                >
                  {n.status}
                </Tag>
              </div>
              <div className="mt-2">
                <Meter value={n.status === "CONNECTED" ? 100 : n.status === "DEGRADED" ? 48 : 4} />
              </div>
              <div className="mono mt-1.5 flex justify-between text-[0.625rem] text-muted-foreground">
                <span>{n.provider}</span>
                <span>
                  block {n.height ? n.height.toLocaleString() : "—"} ·{" "}
                  {n.latency ? `${n.latency} ms` : "no response"}
                </span>
              </div>
            </div>
          ))}
        </Panel>

        <Panel title="Processing pipeline" bodyClassName="space-y-2">
          {LAYERS.map(([name, detail], i) => (
            <div key={name}>
              <div className="rounded-sm border border-border bg-surface/60 px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wider">{name}</span>
                  <Mono className="text-[0.625rem] text-muted-foreground">layer {i + 1}</Mono>
                </div>
                <div className="text-xs text-muted-foreground">{detail}</div>
              </div>
              {i < LAYERS.length - 1 ? (
                <div className="my-1 text-center text-primary">↓</div>
              ) : null}
            </div>
          ))}
        </Panel>
      </div>

      <Panel title="Provider interface contract">
        <pre className="mono overflow-auto rounded-sm border border-border bg-surface/60 p-3 text-[0.6875rem] leading-relaxed text-foreground/90">{`interface BlockchainIntelligenceProvider {
  detectNetwork(address: string): Chain
  getWallet(address: string, chain: Chain): Wallet
  getTransactions(address: string, chain: Chain): Transaction[]
  getEntityLabels(addresses: string[]): Entity[]
  getCrossChainEvents(address: string): CrossChainHop[]
}

// Current binding: MockIntelligenceProvider (simulated dataset)
// Swap for: ChainalysisProvider | TRMProvider | SelfHostedIndexer`}</pre>
      </Panel>
    </>
  );
}
