import { createFileRoute } from "@tanstack/react-router";
import { setActiveCase, useActiveCase, useCases } from "@/lib/intel/store";
import { Mono, PageHeader, Panel, RiskChip } from "@/components/intel/primitives";
import { Copilot } from "@/components/intel/Copilot";
import { EmptyState } from "@/components/intel/EmptyState";
import { usd, utc } from "@/lib/intel/format";

export const Route = createFileRoute("/cross-chain")({
  head: () => ({
    meta: [
      { title: "Cross-Chain Intelligence — Mudra Trace" },
      {
        name: "description",
        content:
          "Track value as it hops between Ethereum, BNB Chain, Tron, Bitcoin and Polygon through bridges and swaps, with a minute-level timeline.",
      },
      { property: "og:title", content: "Mudra Trace Cross-Chain Intelligence" },
      { property: "og:description", content: "Bridge and chain-hop tracking with a cross-chain timeline." },
    ],
  }),
  component: CrossChain,
});

function CrossChain() {
  const c = useActiveCase();
  const cases = useCases();
  if (!c) {
    return (
      <>
        <PageHeader
          eyebrow="Cross-chain"
          title="Cross-Chain Intelligence"
          description="Outbound transfers into bridge and cross-chain swap contracts."
        />
        <EmptyState title="No cross-chain activity" detail="Trace a wallet first — bridge and swap exposure is detected from its real transfers." />
      </>
    );
  }

  const hops = c.crossChain;

  return (
    <>
      <PageHeader
        eyebrow={`${c.id} · ${c.chainPath ?? c.chain}`}
        title="Cross-Chain Intelligence"
        description="Outbound transfers from traced wallets into known bridge and cross-chain swap contracts. The destination chain is not resolved automatically — trace the destination wallet on the receiving network to continue the trail."
        actions={
          <select
            value={c.id}
            onChange={(e) => setActiveCase(e.target.value)}
            className="mono h-8 rounded-sm border border-border bg-surface px-2 text-xs"
          >
            {cases.map((x) => (
              <option key={x.id} value={x.id}>
                {x.id} — {x.type}
              </option>
            ))}
          </select>
        }
      />

      {hops.length === 0 ? (
        <Panel>
          <p className="text-sm text-muted-foreground">
            No transfers into known bridge or cross-chain swap contracts were found in the traced path.
          </p>
        </Panel>
      ) : (
        <div className="grid gap-5 xl:grid-cols-3">
          <Panel title="Cross-chain timeline" className="xl:col-span-1" bodyClassName="p-4">
            <ol className="space-y-0">
              {hops.map((h, i) => (
                <li key={h.time} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span className="mt-1 size-2.5 rounded-full border border-primary bg-primary/40" />
                    {i < hops.length - 1 ? <span className="w-px flex-1 bg-border" /> : null}
                  </div>
                  <div className="pb-5">
                    <Mono className="text-primary">{utc(h.time).slice(11, 16)}</Mono>
                    <div className="text-sm">
                      {h.from} → {h.to}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {h.bridge} · {h.asset} · {usd(h.usd)}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>

          <Panel title="Bridge legs" className="xl:col-span-2" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    {[
                      "Timestamp",
                      "Source chain",
                      "Destination chain",
                      "Bridge",
                      "Asset",
                      "Amount",
                      "Destination wallet",
                      "Risk",
                    ].map((h) => (
                      <th key={h} className="label-xs px-4 py-2.5">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {hops.map((h) => (
                    <tr key={h.time} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                      <td className="px-4 py-2.5">
                        <Mono className="text-[0.6875rem] text-muted-foreground">{utc(h.time)}</Mono>
                      </td>
                      <td className="px-4 py-2.5 text-xs">{h.from}</td>
                      <td className="px-4 py-2.5 text-xs">{h.to}</td>
                      <td className="px-4 py-2.5 text-xs">{h.bridge}</td>
                      <td className="px-4 py-2.5 text-xs">{h.asset}</td>
                      <td className="px-4 py-2.5">
                        <Mono>{h.amount.toLocaleString()}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono className="text-muted-foreground">{h.destination}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <RiskChip score={h.risk} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      <Panel title="Chain hop map">
        <div className="flex flex-wrap items-center gap-3">
          {(c.chainPath ?? c.chain).split(" → ").map((chain, i, arr) => (
            <div key={chain} className="flex items-center gap-3">
              <div className="rounded-sm border border-primary/40 bg-primary/5 px-3 py-2">
                <div className="label-xs text-[0.5625rem]">Network {i + 1}</div>
                <div className="text-sm font-semibold">{chain}</div>
              </div>
              {i < arr.length - 1 ? (
                <span className="mono text-primary">──▶</span>
              ) : null}
            </div>
          ))}
        </div>
      </Panel>

      <Copilot key={c.id} activeCase={c} />
    </>
  );
}
