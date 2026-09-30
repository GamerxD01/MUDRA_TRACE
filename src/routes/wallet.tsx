import { createFileRoute, Link } from "@tanstack/react-router";
import { Copy, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell, CounterpartyCell, LastExchangeLine } from "@/components/intel/AddressCell";
import type { Transaction } from "@/lib/intel/types";
import { useEffect, useState } from "react";
import { topCounterparties, type CounterpartyRollup } from "@/lib/intel/db";
import {
  setActiveCase,
  useActiveCase,
  useCaseTransactions,
  useLiveCases,
  useLiveMeta,
  useSync,
  useWallet,
} from "@/lib/intel/store";
import { OPEN_NEW_INVESTIGATION_EVENT } from "@/components/intel/NewInvestigation";
import { Button } from "@/components/ui/button";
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
import { canonicalNearestVasp, lastExchange } from "@/lib/intel/nearest";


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
  // An explicit ?address= must match a traced wallet — never fall back to the
  // active case's primary wallet (that showed another wallet's data).
  const unmatchedAddress = !!address && !walletMatch;
  const wallet = address ? walletMatch : live?.wallet;
  // If the address belongs to a different case, make that case active so the
  // ledger/attribution shown below belong to the same wallet.
  const liveCases = useLiveCases();
  const sync = useSync();
  const owningCaseId = walletMatch
    ? liveCases.find((c) => c.wallet?.address?.toLowerCase() === walletMatch.address.toLowerCase())
        ?.investigation?.id
    : undefined;
  useEffect(() => {
    if (owningCaseId && owningCaseId !== activeCase?.id) setActiveCase(owningCaseId);
  }, [owningCaseId, activeCase?.id]);
  const txs = useCaseTransactions(activeCase?.id);
  const incoming = txs.filter((t) => t.direction === "IN");
  const outgoing = txs.filter((t) => t.direction === "OUT");
  const top = activeCase?.attributions?.[0];
  const vaspCandidates = activeCase?.vaspCandidates ?? [];
  const nearestCandidate = canonicalNearestVasp(vaspCandidates);
  const lastCandidate = lastExchange(vaspCandidates, activeCase?.attributions[0] ?? nearestCandidate);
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


  // Full-ledger top counterparties by value, from the case_transactions table
  // directly (not the capped ANALYSIS_SAMPLE=400 sample `txs` below) — a
  // wallet with more than 400 transfers has long-tail counterparties whose
  // individual transactions never rank in the top-400-by-USD sample, so
  // deriving this list from `txs` used to undercount vs. `wallet.counterparties`
  // (the full-ledger figure shown in the stat cards above), on the same page.
  const [topCps, setTopCps] = useState<CounterpartyRollup[] | null>(null);
  useEffect(() => {
    setTopCps(null);
    if (!activeCase?.id) return;
    let cancelled = false;
    void topCounterparties(activeCase.id).then((rows) => {
      if (!cancelled) setTopCps(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCase?.id]);

  const sampleCounterparties = Object.values(
    txs.reduce<Record<string, { label: string; address: string; count: number; usd: number; risk: number }>>(
      (acc, t) => {
        // One row per counterparty address, so every wallet is listed in full
        // rather than merged under a shared label.
        const k = (t.counterparty || t.counterpartyLabel).toLowerCase();
        acc[k] ??= { label: t.counterpartyLabel, address: t.counterparty, count: 0, usd: 0, risk: t.risk };
        acc[k].count += 1;
        acc[k].usd += t.usd;
        acc[k].risk = Math.max(acc[k].risk, t.risk);
        return acc;
      },
      {},
    ),
  ).sort((a, b) => b.usd - a.usd);
  // Prefer the full-ledger rollup once it loads; fall back to the sample-
  // derived list (still useful while loading, or if the RPC errors) so the
  // tab never goes empty.
  const counterparties =
    topCps?.map((c) => ({
      label: c.label ?? c.entity ?? c.vasp ?? c.counterparty,
      address: c.counterparty,
      count: c.transfers,
      usd: c.total_usd,
      risk: c.top_risk,
    })) ?? sampleCounterparties;

  if (unmatchedAddress) {
    return (
      <>
        <PageHeader
          eyebrow="Wallet intelligence"
          title="Wallet Intelligence"
          description="Balances, counterparties, risk and VASP proximity for a traced wallet."
        />
        <EmptyState
          title="This address hasn't been traced yet"
          detail={`${address} is not the subject wallet of any traced case. Run a trace to build its profile.`}
        />
        <div className={cn("flex justify-center", sync.state !== "ready" && "hidden")}>
          <Button
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent(OPEN_NEW_INVESTIGATION_EVENT, { detail: { address } }),
              )
            }
            className="h-8 text-[0.6875rem] tracking-wider"
          >
            TRACE THIS ADDRESS
          </Button>
        </div>
      </>
    );
  }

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
          <>
            {wallet.dataSource === "demo" ? <Tag tone="critical">DEMO DATA</Tag> : null}
            <div className="flex h-8 items-center gap-2 rounded-sm border border-border bg-surface px-2.5 text-xs">
              <AddressCell full value={wallet.address} chain={wallet.chain} head={12} tail={8} />
            </div>
          </>
        }
      />

      {activeCase.traceIncomplete ? (
        <div className="rounded-sm border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-warning">
          <span className="font-semibold tracking-wide uppercase">Trace incomplete — </span>
          {activeCase.traceIncompleteReason ??
            "The trace stopped before fully exploring this wallet's neighbourhood; the risk score and counterparty list reflect only what was visited."}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <Panel bodyClassName="p-3 flex items-center justify-center">
          <RiskGauge score={wallet.riskScore} />
        </Panel>
        <Panel bodyClassName="p-3">
          <div className="label-xs">Candidate primary VASP</div>
          <div className="mt-1 text-xl leading-tight font-semibold break-words text-vasp">
            {top?.entityName ?? nearestCandidate?.entityName ?? "None"}
          </div>
          {/* This name is often a PublicAML auto-generated label for an
           *  unbranded cluster hub with the address already elided inside
           *  the label string itself (e.g. "Deposit → Hub 0x0166..."), so
           *  there's nothing more of that specific string to reveal. The
           *  real deposit address — what actually gets copied into a
           *  disclosure request — is shown here in full. */}
          {(top?.depositAddress ?? nearestCandidate?.depositAddress) ? (
            <div className="mt-1">
              <AddressCell full
                value={top?.depositAddress ?? nearestCandidate?.depositAddress}
                chain={wallet?.chain}
                head={14}
                tail={8}
                label="Deposit address"
              />
            </div>
          ) : null}
          <div className="mono text-xs text-muted-foreground">
            {top
              ? `${top.confidence}% confidence · claim: ${(top.claim ?? "interacts_with").replace("_", " ")}`
              : nearestCandidate
                ? `${nearestCandidate.confidence}% confidence · context only (${nearestCandidate.direction ?? "—"} ${nearestCandidate.role ?? "—"})`
                : "No exchange reached in traced path"}
          </div>
          <div className="mt-2">
            <Meter value={top?.confidence ?? nearestCandidate?.confidence ?? 0} />
          </div>
          {lastCandidate ? (
            <LastExchangeLine
              name={lastCandidate.entityName}
              address={lastCandidate.depositAddress}
              hops={lastCandidate.hops}
              chain={wallet?.chain ?? null}
            />
          ) : top ?? nearestCandidate ? (
            <LastExchangeLine />
          ) : null}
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
              v={<AddressCell full value={wallet.address} chain={wallet.chain} head={12} tail={8} />}
            />
            <KeyValue k="Network" v={wallet.chain} />
            <KeyValue
              k="Data source"
              v={
                // Transfers and balance always come from the chain provider;
                // PublicAML contributes labels and the AML score.
                wallet.dataSource === "publicaml"
                  ? "Chain provider (transfers) + PublicAML (labels, AML score)"
                  : wallet.dataSource === "demo"
                    ? "Seeded demo data (no live source wired)"
                    : "Direct chain provider"
              }
            />
            <KeyValue k="First seen" v={<Mono>{utc(wallet.firstSeen)}</Mono>} />
            <KeyValue k="Last active" v={<Mono>{utc(wallet.lastActive)}</Mono>} />
            <KeyValue
              k="Total received"
              v={
                <Mono>
                  {wallet.totalReceivedUsd !== undefined ? `${usd(wallet.totalReceivedUsd)} · ` : ""}
                  {amount(wallet.totalReceived, wallet.asset)}
                </Mono>
              }
            />
            <KeyValue
              k="Total sent"
              v={
                <Mono>
                  {wallet.totalSentUsd !== undefined ? `${usd(wallet.totalSentUsd)} · ` : ""}
                  {amount(wallet.totalSent, wallet.asset)}
                </Mono>
              }
            />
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
                      <AddressCell full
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
          <TxTable rows={incoming} />
        </TabsContent>
        <TabsContent value="outgoing" className="mt-4">
          <TxTable rows={outgoing} />
        </TabsContent>

        <TabsContent value="counterparties" className="mt-4">
          <Panel bodyClassName="p-0">
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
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
                    <tr key={c.address || c.label} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                      <td className="px-4 py-2.5">
                        <CounterpartyCell label={c.label} address={c.address} chain={wallet.chain} />
                      </td>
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
            </div>
            <div className="border-t border-border px-4 py-2 label-xs text-muted-foreground">
              {topCps && counterparties.length < wallet.counterparties
                ? `Top ${counterparties.length} of ${wallet.counterparties} counterparties, by value`
                : `${counterparties.length} counterpart${counterparties.length === 1 ? "y" : "ies"}`}
            </div>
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
          {Array.from(new Set(txs.map((t) => t.entity)))
            .filter((e) => e && !/^unattributed/i.test(e))
            .map((e) => {
            // Real entity id from the transactions themselves (null = unattributed).
            const entityId = txs.find((t) => t.entity === e && t.entityId)?.entityId ?? null;
            return (
            <Panel key={e} bodyClassName="p-3">
              <div className="text-sm font-semibold">{e}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {txs.filter((t) => t.entity === e).length} transactions ·{" "}
                {usd(txs.filter((t) => t.entity === e).reduce((s, t) => s + t.usd, 0))}
              </div>
              {entityId ? (
                <Link
                  to="/entities"
                  search={{ id: entityId }}
                  className="mt-2 block text-[0.6875rem] tracking-wider text-primary hover:underline"
                >
                  ENTITY PROFILE →
                </Link>
              ) : null}
            </Panel>
            );
          })}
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
                    {(top.claim ?? "interacts_with").replace("_", " ")}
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
                        <AddressCell full value={c.depositAddress} chain={wallet.chain} head={12} tail={8} className="text-[0.625rem]" />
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
                      <td className="px-4 py-2.5 text-xs">{(c.claim ?? "interacts_with").replace("_", " ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </TabsContent>
      </Tabs>


      <Copilot key={activeCase.id} activeCase={activeCase} />
    </>
  );
}

function TxTable({ rows }: { rows: Transaction[] }) {
  return (
    <Panel bodyClassName="p-0">
      {/* max-h + overflow-auto scrolls both axes inside a fixed-height
       *  viewport instead of stretching the page to the row count — a wide
       *  trace can have hundreds of transactions, and a sticky header keeps
       *  the column labels visible while scrolling through them. */}
      <div className="max-h-[70vh] overflow-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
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
                <td className="px-4 py-2">
                  <CounterpartyCell label={t.counterpartyLabel} address={t.counterparty} chain={t.chain} />
                </td>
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
      <div className="border-t border-border px-4 py-2 label-xs text-muted-foreground">
        {rows.length} transaction{rows.length === 1 ? "" : "s"}
      </div>
    </Panel>
  );
}
