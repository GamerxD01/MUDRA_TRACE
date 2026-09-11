import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { chainHealth } from "@/lib/intel/live/health.functions";
import { Meter, Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";

export const Route = createFileRoute("/integrations")({
  head: () => ({
    meta: [
      { title: "API & Integrations — Mudra Trace" },
      {
        name: "description",
        content:
          "Live connection status and latency for the Bitcoin, Ethereum, Tron, BNB Chain, Solana and Polygon data providers powering Mudra Trace.",
      },
      { property: "og:title", content: "Mudra Trace API & Integrations" },
      { property: "og:description", content: "Blockchain ingestion architecture and live provider status." },
    ],
  }),
  component: Integrations,
});

const LAYERS = [
  ["SAHYOG PORTAL", "Lawful disclosure and freeze packet transmission"],
  ["CHAIN DATA INGESTION", "Etherscan V2 · TronGrid · mempool.space · Solana RPC"],
  ["DATA NORMALIZATION", "Unified transaction and address schema across chains"],
  ["GRAPH ANALYTICS ENGINE", "Counterparty clustering, path finding, hop expansion"],
  ["ENTITY / VASP ATTRIBUTION", "Known-address registry + weighted evidence scoring"],
  ["RISK + TYPOLOGY ENGINE", "0-100 composite scoring over observed behaviour"],
  ["INVESTIGATION WORKSPACE", "Cases, reports, disclosure requests"],
];

function Integrations() {
  const probe = useServerFn(chainHealth);
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["chain-health"],
    queryFn: () => probe(),
    refetchInterval: 60_000,
  });
  const rows = data ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Platform"
        title="API & Integration Architecture"
        description="Every chain below is polled live. Latency and block height come from the provider's own response."
        actions={
          <button
            onClick={() => void refetch()}
            className="h-8 rounded-sm border border-border bg-surface px-3 text-[0.6875rem] font-semibold tracking-wider hover:border-primary/40"
          >
            {isFetching ? "PINGING…" : "RE-PING PROVIDERS"}
          </button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Provider status" bodyClassName="space-y-3">
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">Contacting providers…</p>
          ) : (
            rows.map((n) => (
              <div key={n.chain} className="rounded-sm border border-border bg-surface/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{n.chain}</span>
                  <Tag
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
                <div className="mt-1 text-[0.625rem] text-muted-foreground">{n.detail}</div>
              </div>
            ))
          )}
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
              {i < LAYERS.length - 1 ? <div className="my-1 text-center text-primary">↓</div> : null}
            </div>
          ))}
        </Panel>
      </div>

      <Panel title="Data sourcing notes">
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li>
            Balances, transfers, counterparties, block heights and timestamps are read from public
            chain APIs at request time — nothing is stored or pre-seeded.
          </li>
          <li>
            Entity attribution matches counterparties against a curated public registry of exchange
            hot/deposit wallets, mixers and bridges.
          </li>
          <li>
            Attribution confidence, risk scores and laundering typologies are computed by Mudra Trace from
            the retrieved transaction behaviour, and are investigative leads rather than proof.
          </li>
          <li>
            Lawful requests are transmitted to the SAHYOG endpoint configured for this deployment; when
            none is configured, packets remain drafts for manual upload.
          </li>
        </ul>
      </Panel>
    </>
  );
}
