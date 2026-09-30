import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { chainHealth } from "@/lib/intel/live/health.functions";
import { Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { cn } from "@/lib/utils";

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
  // Fire chainHealth server-side (but don't await/return it) on every visit
  // to this route. This forces the fn's module through the SSR compiler so
  // TanStack registers its server-function ID before the client ever asks
  // for it directly — calling it for the first time from a client-only
  // useQuery hits a startup race where the module hasn't been compiled
  // server-side yet ("Invalid server function ID"). It must NOT be awaited
  // or returned as loader data: chainHealth makes several live provider
  // probes (each with its own multi-second timeout), and awaiting it here
  // would block this route's entire SSR render — and therefore every page
  // load/reload — on those probes finishing.
  loader: () => {
    void chainHealth().catch(() => undefined);
  },
  component: Integrations,
});

const LAYERS = [
  ["SAHYOG PORTAL", "Lawful disclosure and freeze packet transmission"],
  ["CHAIN DATA INGESTION", "Etherscan V2 · TronGrid · mempool.space · Solana RPC · Coinbase spot prices"],
  ["DATA NORMALIZATION", "Unified transaction and address schema across chains"],
  ["GRAPH ANALYTICS ENGINE", "Counterparty clustering, path finding, hop expansion"],
  ["ENTITY / VASP ATTRIBUTION", "PublicAML labels · public wallet-label dataset · OpenSanctions (sanctions, terror-financing, ransomware) · curated registry + evidence scoring"],
  ["RISK + TYPOLOGY ENGINE", "PublicAML AML score blended with local behavioural detectors (0-100)"],
  ["INVESTIGATION WORKSPACE", "Cases, reports, disclosure requests — persisted in Supabase"],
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
                  {/* Status dot + tag; the old meter showed invented fill levels. */}
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        n.status === "CONNECTED"
                          ? "bg-low"
                          : n.status === "DEGRADED"
                            ? "bg-medium"
                            : "bg-critical",
                      )}
                    />
                    {n.chain}
                  </span>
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
            chain APIs at trace time; USD values use Coinbase spot prices. Traced cases, ledgers,
            notes and requests are then persisted in the case database (Supabase).
          </li>
          <li>
            Entity attribution uses PublicAML address labels, the OpenSanctions sanctions list and a
            curated public registry of exchange hot/deposit wallets, mixers and bridges.
          </li>
          <li>
            Risk scores blend PublicAML's AML score (where available) with local detectors; attribution
            confidence and laundering typologies are computed by Mudra Trace from the retrieved
            transaction behaviour, and are investigative leads rather than proof.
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
