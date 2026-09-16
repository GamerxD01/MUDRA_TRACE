import { createFileRoute, Link } from "@tanstack/react-router";
import { Copy, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import type { Transaction } from "@/lib/intel/types";
import { useActiveCase, useCaseTransactions, useLiveMeta, useWallet } from "@/lib/intel/store";
import { addressUrl, txUrl } from "@/lib/intel/explorer";
import {
  CopyableAddress,
  KeyValue,
  Meter,
  Mono,
  PageHeader,
  Panel,
  RiskChip,
  RiskGauge,
  Tag,
} from "@/components/intel/primitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Copilot } from "@/components/intel/Copilot";
import { EmptyState } from "@/components/intel/EmptyState";
import { amount, severityBg, usd, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";
import { verdictLabel, canDraftRequest } from "@/lib/intel/verdict";
import { getDraftingFloor } from "@/lib/intel/drafting-floor";
import { canonicalNearestVasp } from "@/lib/intel/nearest";


export const Route = createFileRoute("/wallet")({
  validateSearch: (s: Record<string, unknown>) => ({
    address: typeof s["address"] === "string" ? (s["address"] as string) : "",
  }),
  head: () => ({
    meta: [
      { title: "Wallet Intelligence — Mudra Trace" },
      {
        name: "description",
        content:
          "Detailed suspect wallet profile: balances, counterparties, risk score, VASP proximity and attribution confidence.",
      },
      { property: "og:title", content: "Mudra Trace Wallet Intelligence" },
      { property: "og:description", content: "Suspect wallet profile with VASP proximity and risk scoring." },
    ],
  }),
  component: WalletIntel,
});

function WalletIntel() {
  const { address } = Route.useSearch();
  const activeCase = useActiveCase();
  const walletMatch = useWallet(address);
  const live = useLiveMeta(activeCase?.id);
  const wallet = walletMatch ?? live?.wallet;
  const txs = useCaseTransactions(activeCase?.id);
  const incoming = txs.filter((t) => t.direction === "IN");
  const outgoing = txs.filter((t) => t.direction === "OUT");
  const top = activeCase?.attributions?.[0];
  const vaspCandidates = activeCase?.vaspCandidates ?? [];
  const nearestCandidate = canonicalNearestVasp(vaspCandidates);
  // Single canonical hop distance: the traced value stored on the wallet, or the
  // canonical nearest candidate when no live wallet record is loaded.
  const hopDistance = wallet ? wallet.vaspProximityHops : (nearestCandidate?.hops ?? null);
  const floor = getDraftingFloor();
  const draftable = activeCase
    ? canDraftRequest(
        {
          type: activeCase.verdictType,
          confidenceCap: activeCase.confidence ?? 0,
          gate: null,
          reason: activeCase.verdictReason,
          label: verdictLabel(activeCase.verdictType),
        },
        floor,
      )
    : false;


  const counterparties = Object.values(
    txs.reduce<Record<string, { label: string; count: number; usd: number; risk: number }>>(
      (acc, t) => {
        const k = t.counterpartyLabel;
        acc[k] ??= { label: k, count: 0, usd: 0, risk: t.risk };
        acc[k].count += 1;
        acc[k].usd += t.usd;
        acc[k].risk = Math.max(acc[k].risk, t.risk);
        return acc;
      },
      {},
    ),
  ).sort((a, b) => b.usd - a.usd);

  if (!activeCase || !wallet) {
    return (
      <>
        <PageHeader
          eyebrow="Wallet intelligence"
          title="Wallet Intelligence"
          description="Balances, counterparties, risk and VASP proximity for a traced wallet."
        />
        <EmptyState
          title="No wallet traced"
          detail="Start a trace with a real Bitcoin, Ethereum, BNB Chain, Polygon, Tron or Solana address to load its live profile."
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={`${wallet.chain} · linked to ${activeCase.id}`}
        title={wallet.label}
        description="Balances and transfers are read live from the public block explorer. Risk score, typologies and attribution confidence are Mudra Trace computations over that data."
        actions={
          <div className="flex h-8 items-center gap-2 rounded-sm border border-border bg-surface px-2.5 text-xs">
            <AddressCell value={wallet.address} chain={wallet.chain} head={12} tail={8} />
          </div>
        }
      />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <Panel bodyClassName="p-3 flex items-center justify-center">
          <RiskGauge score={wallet.riskScore} />
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Candidate primary VASP</div>
          <div className="mt-1 text-xl font-semibold text-vasp">
            {top?.entityName ?? nearestCandidate?.entityName ?? "None"}
          </div>
          <div className="mono text-xs text-muted-foreground">
            {top
              ? `${top.confidence}% confidence · claim: ${(top.claim ?? "attributed_deposit").replace("_", " ")}`
              : nearestCandidate
                ? `${nearestCandidate.confidence}% confidence · context only (${nearestCandidate.direction ?? "outbound"} ${nearestCandidate.role ?? "service"})`
                : "No exchange reached in traced path"}
          </div>
          <div className="mt-2">
            <Meter value={top?.confidence ?? nearestCandidate?.confidence ?? 0} />
          </div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Distance to nearest VASP</div>
          <div className="mono mt-1 text-xl font-semibold">
            {hopDistance === null ? "Not reached" : hopDistance === 1 ? "1 HOP" : `${hopDistance} HOPS`}
          </div>
          <div className="text-xs text-muted-foreground">
            {hopDistance === null
              ? "No known exchange within traced depth"
              : hopDistance === 1
                ? top?.directDeposit === "YES"
                  ? "Direct transfer to a tagged service address"
                  : "Direct contact with a tagged service address"
                : `Via ${hopDistance - 1} intermediary wallet${hopDistance > 2 ? "s" : ""}`}
          </div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Verdict</div>
          <div className="mt-1 flex items-center gap-2 text-xl font-semibold">
            {draftable ? (
              <CheckCircle2 className="size-5 text-low" />
            ) : (
              <AlertTriangle className="size-5 text-high" />
            )}
            {activeCase ? verdictLabel(activeCase.verdictType) : "—"}
          </div>
          <div className="text-xs text-muted-foreground">
            {draftable ? `Draftable at ≥${floor}% floor` : `Below drafting floor (${floor}%) or no serviceable endpoint`}
          </div>
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Wallet type</div>
          <div className="mt-1">
            <Tag tone="primary">{wallet.type}</Tag>
          </div>
          <div className="mt-2 text-xs text-muted-foreground">
            {wallet.counterparties} unique counterparties
          </div>
        </Panel>
      </div>


      <Tabs defaultValue="overview">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1 bg-transparent p-0">
          {[
            "overview",
            "incoming",
            "outgoing",
            "counterparties",
            "timeline",
            "entities",
            "cross-chain",
            "risk",
            "vasp attribution",
            "candidates",
          ].map((t) => (

            <TabsTrigger
              key={t}
              value={t}
              className="rounded-sm border border-border bg-surface px-3 py-1.5 text-[0.6875rem] font-semibold tracking-wider uppercase data-[state=active]:border-primary/50 data-[state=active]:bg-primary/10 data-[state=active]:text-primary"
            >
              {t}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-5 lg:grid-cols-3">
          <Panel title="Wallet facts" className="lg:col-span-1">
            <KeyValue
              k="Address"
              v={<AddressCell value={wallet.address} chain={wallet.chain} head={12} tail={8} />}
            />
            <KeyValue k="Network" v={wallet.chain} />
            <KeyValue k="First seen" v={<Mono>{utc(wallet.firstSeen)}</Mono>} />
            <KeyValue k="Last active" v={<Mono>{utc(wallet.lastActive)}</Mono>} />
            <KeyValue k="Total received" v={<Mono>{amount(wallet.totalReceived, wallet.asset)}</Mono>} />
            <KeyValue k="Total sent" v={<Mono>{amount(wallet.totalSent, wallet.asset)}</Mono>} />
            <KeyValue k="Transactions" v={<Mono>{wallet.txCount.toLocaleString()}</Mono>} />
            <KeyValue k="Counterparties" v={<Mono>{wallet.counterparties}</Mono>} />
          </Panel>
          <Panel title="Typologies detected" className="lg:col-span-1" bodyClassName="space-y-2">
            {activeCase.typologies.map((t) => (
              <div key={t.id} className="rounded-sm border border-border bg-surface/60 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wider uppercase">{t.name}</span>
                  <span
                    className={cn(
                      "rounded-sm border px-1.5 py-0.5 text-[0.5625rem] font-semibold",
                      severityBg(t.severity),
                    )}
                  >
                    {t.severity}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{t.detail}</p>
              </div>
            ))}
          </Panel>
          <Panel title="Traced path" className="lg:col-span-1">
            <ol className="space-y-2">
              {activeCase.graph.vaspPath.map((id, i) => {
                const n = activeCase.graph.nodes.find((x) => x.id === id)!;
                return (
                  <li key={id} className="flex items-center gap-3">
                    <span className="mono w-5 text-xs text-muted-foreground">{i}</span>
                    <div className="flex-1 rounded-sm border border-border bg-surface/60 px-2.5 py-1.5">
                      <div className="text-xs font-semibold">{n.label}</div>
                      <AddressCell
                        value={n.address ?? n.sub}
                        chain={n.chain}
                        head={12}
                        tail={8}
                        className="text-[0.625rem] text-muted-foreground"
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
            <Link
              to="/graph"
              className="mt-3 block rounded-sm border border-primary/40 bg-primary/10 py-1.5 text-center text-[0.6875rem] font-semibold tracking-wider text-primary"
            >
              OPEN FUND FLOW GRAPH
            </Link>
          </Panel>
        </TabsContent>

        <TabsContent value="incoming" className="mt-4">
          <TxTable rows={incoming.slice(0, 20)} />
        </TabsContent>
        <TabsContent value="outgoing" className="mt-4">
          <TxTable rows={outgoing.slice(0, 20)} />
        </TabsContent>

        <TabsContent value="counterparties" className="mt-4">
          <Panel bodyClassName="p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  {["Counterparty", "Transactions", "Value", "Peak risk"].map((h) => (
                    <th key={h} className="label-xs px-4 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {counterparties.map((c) => (
                  <tr key={c.label} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                    <td className="px-4 py-2.5 text-xs">{c.label}</td>
                    <td className="px-4 py-2.5">
                      <Mono>{c.count}</Mono>
                    </td>
                    <td className="px-4 py-2.5">
                      <Mono>{usd(c.usd)}</Mono>
                    </td>
                    <td className="px-4 py-2.5">
                      <RiskChip score={c.risk} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </TabsContent>

        <TabsContent value="timeline" className="mt-4">
          <Panel bodyClassName="p-4">
            <ol className="space-y-3">
              {activeCase.timeline.map((t, i) => (
                <li key={i} className="flex gap-3">
                  <Mono className="w-14 text-primary">{t.time}</Mono>
                  <div>
                    <div className="text-sm">{t.title}</div>
                    <div className="text-xs text-muted-foreground">{t.detail}</div>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </TabsContent>

        <TabsContent value="entities" className="mt-4 grid gap-3 md:grid-cols-3">
          {Array.from(new Set(txs.map((t) => t.entity))).map((e) => (
            <Panel key={e} bodyClassName="p-3">
              <div className="text-sm font-semibold">{e}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {txs.filter((t) => t.entity === e).length} transactions ·{" "}
                {usd(txs.filter((t) => t.entity === e).reduce((s, t) => s + t.usd, 0))}
              </div>
              <Link
                to="/entities"
                search={{ id: "" }}
                className="mt-2 block text-[0.6875rem] tracking-wider text-primary hover:underline"
              >
                ENTITY PROFILE →
              </Link>
            </Panel>
          ))}
        </TabsContent>

        <TabsContent value="cross-chain" className="mt-4">
          <Panel bodyClassName="p-0">
            {activeCase.crossChain.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                No cross-chain activity observed for this wallet.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    {["Time", "Source", "Destination", "Bridge", "Asset", "Value", "Risk"].map((h) => (
                      <th key={h} className="label-xs px-4 py-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeCase.crossChain.map((h) => (
                    <tr key={h.time} className="border-b border-border/50 last:border-0">
                      <td className="px-4 py-2.5">
                        <Mono className="text-[0.6875rem]">{utc(h.time)}</Mono>
                      </td>
                      <td className="px-4 py-2.5 text-xs">{h.from}</td>
                      <td className="px-4 py-2.5 text-xs">{h.to}</td>
                      <td className="px-4 py-2.5 text-xs">{h.bridge}</td>
                      <td className="px-4 py-2.5 text-xs">{h.asset}</td>
                      <td className="px-4 py-2.5">
                        <Mono>{usd(h.usd)}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <RiskChip score={h.risk} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="risk" className="mt-4 grid gap-5 lg:grid-cols-2">
          <Panel title="Risk categories" bodyClassName="space-y-2.5">
            {activeCase.riskProfile.categories.map((c) => (
              <div key={c.name}>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{c.name}</span>
                  <span className="mono">{c.score}</span>
                </div>
                <div className="mt-1">
                  <Meter value={c.score} tone="risk" />
                </div>
              </div>
            ))}
          </Panel>
          <Panel title="Score contributions" bodyClassName="space-y-1.5">
            {activeCase.riskProfile.factors.map((f) => (
              <div
                key={f.reason}
                className="flex items-center justify-between rounded-sm border border-border bg-surface/60 px-2.5 py-1.5 text-xs"
              >
                <span>{f.reason}</span>
                <span className="mono text-high">+{f.points}</span>
              </div>
            ))}
          </Panel>
        </TabsContent>

        <TabsContent value="vasp attribution" className="mt-4">
          <Panel title="Primary respondent VASP">
            {top ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-2xl font-semibold text-vasp">{top.entityName}</span>
                  <Tag tone="info">{top.hops} HOPS</Tag>
                  <Tag tone="primary">DIRECT DEPOSIT {top.directDeposit}</Tag>
                  <Tag tone={top.claim === "attributed_deposit" ? "success" : "warning"}>
                    {(top.claim ?? "attributed_deposit").replace("_", " ")}
                  </Tag>
                  <span className="mono ml-auto text-2xl">{top.confidence}%</span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{top.narrative}</p>
                <Link
                  to="/attribution"
                  className="mt-3 inline-block text-[0.6875rem] tracking-wider text-primary hover:underline"
                >
                  WHY THIS ATTRIBUTION? →
                </Link>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No candidate above the threshold.</p>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="candidates" className="mt-4">
          <Panel title="Ranked VASP candidates" bodyClassName="p-0">
            {vaspCandidates.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No VASP candidates found.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    {["Rank", "Entity", "Address", "Hops", "Share", "Evidence", "Confidence", "Claim"].map(
                      (h) => (
                        <th key={h} className="label-xs px-4 py-2">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {vaspCandidates.map((c, i) => (
                    <tr key={c.depositAddress} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                      <td className="px-4 py-2.5">
                        <Mono>{i + 1}</Mono>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium">{c.entityName}</td>
                      <td className="px-4 py-2.5">
                        <AddressCell value={c.depositAddress} chain={wallet.chain} head={12} tail={8} className="text-[0.625rem]" />
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{c.hops}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{c.share}%</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{c.evidenceQuality}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{c.confidence}%</Mono>
                      </td>
                      <td className="px-4 py-2.5 text-xs">{(c.claim ?? "attributed_deposit").replace("_", " ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </TabsContent>
      </Tabs>


      <Copilot activeCase={activeCase} />
    </>
  );
}

function TxTable({ rows }: { rows: Transaction[] }) {
  return (
    <Panel bodyClassName="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              {["Timestamp", "Hash", "Counterparty", "Amount", "USD", "Block", "Entity", "Risk"].map(
                (h) => (
                  <th key={h} className="label-xs px-4 py-2">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                <td className="px-4 py-2">
                  <Mono className="text-[0.6875rem] text-muted-foreground">{utc(t.timestamp)}</Mono>
                </td>
                <td className="px-4 py-2">
                  <CopyableAddress value={t.hash} head={10} tail={6} label="Transaction hash" href={txUrl(t.chain, t.hash)} className="text-primary" />
                </td>
                <td className="px-4 py-2 text-xs">{t.counterpartyLabel}</td>
                <td className="px-4 py-2">
                  <Mono>
                    {t.amount} {t.asset}
                  </Mono>
                </td>
                <td className="px-4 py-2">
                  <Mono>{usd(t.usd)}</Mono>
                </td>
                <td className="px-4 py-2">
                  <Mono className="text-muted-foreground">{t.block.toLocaleString()}</Mono>
                </td>
                <td className="px-4 py-2 text-xs">{t.entity}</td>
                <td className="px-4 py-2">
                  <RiskChip score={t.risk} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
