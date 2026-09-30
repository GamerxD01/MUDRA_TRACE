import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, FileDown, Snowflake, Send, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import {
  createRequest,
  deleteRequest,
  setActiveCase,
  updateRequestStatus,
  useActiveCase,
  useAgencyProfile,
  useCaseTransactions,
  useCases,
  useRequests,
} from "@/lib/intel/store";
import { submitToSahyog } from "@/lib/intel/sahyog.functions";
import { Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { EmptyState } from "@/components/intel/EmptyState";
import { Button } from "@/components/ui/button";
import { utc, usd } from "@/lib/intel/format";
import { cn } from "@/lib/utils";
import { canDraftRequest, verdictLabel } from "@/lib/intel/verdict";
import { getDraftingFloor } from "@/lib/intel/drafting-floor";
import { isDescriptiveLabel, isNonCustodialName } from "@/lib/intel/custodial";
import type { Investigation } from "@/lib/intel/types";

/** An exchange the investigator can address a request to. */
type Target = {
  key: string;
  entityName: string;
  depositAddress: string;
  hops: number;
  /** Confidence shown on the packet — capped by distance like the verdict engine. */
  confidence: number;
  share: number;
  recommended: boolean;
};

/**
 * Every custodial exchange the traced funds reached, nearest first. The first
 * one is the recommended respondent (it holds KYC for the account that received
 * the suspect's funds); later ones are where the money may have moved next, so
 * alerting them too can stop funds before they are withdrawn.
 */
function requestTargets(c: Investigation): Target[] {
  const top = c.attributions[0];
  const seen = new Set<string>();
  const out: Target[] = [];
  const cands = [...(c.vaspCandidates ?? [])]
    .filter(
      (v) =>
        v.servable &&
        v.direction !== "inbound" &&
        !isNonCustodialName(v.entityName) &&
        !isDescriptiveLabel(v.entityName),
    )
    .sort((a, b) => a.hops - b.hops || b.confidence - a.confidence);
  if (top) {
    const key = `${top.entityName}|${top.depositAddress}`.toLowerCase();
    seen.add(key);
    out.push({
      key,
      entityName: top.entityName,
      depositAddress: top.depositAddress,
      hops: top.hops,
      confidence: c.confidence ?? top.confidence,
      share: cands.find((v) => v.depositAddress.toLowerCase() === top.depositAddress.toLowerCase())?.share ?? 0,
      recommended: true,
    });
  }
  for (const v of cands) {
    const key = `${v.entityName}|${v.depositAddress}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      entityName: v.entityName,
      depositAddress: v.depositAddress,
      hops: v.hops,
      confidence: Math.min(v.confidence, v.hops > 1 ? 75 : 95),
      share: v.share,
      recommended: out.length === 0,
    });
  }
  return out;
}


export const Route = createFileRoute("/requests")({
  head: () => ({
    meta: [
      { title: "VASP Request Center — Mudra Trace" },
      {
        name: "description",
        content:
          "Draft, export and transmit lawful disclosure and freeze requests to attributed virtual asset service providers via SAHYOG.",
      },
      { property: "og:title", content: "Mudra Trace VASP Request Center" },
      { property: "og:description", content: "Lawful disclosure and freeze request generator for LEAs." },
    ],
  }),
  component: Requests,
});

function Requests() {
  const c = useActiveCase();
  const cases = useCases();
  const requests = useRequests();
  const caseTx = useCaseTransactions(c?.id ?? null);
  const submit = useServerFn(submitToSahyog);
  const profile = useAgencyProfile();

  const floor = getDraftingFloor();
  const targets = c ? requestTargets(c) : [];
  const [targetKey, setTargetKey] = useState<string | null>(null);
  const top = targets.find((t) => t.key === targetKey) ?? targets[0];
  const caseDraftable =
    !!c &&
    canDraftRequest(
      {
        type: c.verdictType,
        confidenceCap: c.confidence ?? 0,
        gate: null,
        reason: c.verdictReason,
        label: verdictLabel(c.verdictType),
      },
      floor,
    );
  /** Recommended target follows the case verdict; a downstream exchange the
   *  investigator picks is eligible when its own (distance-capped) confidence
   *  clears the drafting floor. */
  const isDraftable = (t: Target | undefined) =>
    !!t && (t.recommended ? caseDraftable : t.confidence >= floor);
  const draftable = isDraftable(top);
  const [kind, setKind] = useState<"DISCLOSURE" | "FREEZE">("DISCLOSURE");

  const [reason, setReason] = useState("");
  // IT Act s.91 is not a disclosure power — BNSS s.94 alone is the basis. Editable.
  const [legal, setLegal] = useState("Sec. 94 BNSS 2023");
  const [requested, setRequested] = useState(
    "KYC records, registered email and mobile, deposit and withdrawal history (90 days), linked bank accounts, device/IP logs at account creation and last login.",
  );
  const [sending, setSending] = useState(false);

  if (!c) {
    return (
      <>
        <PageHeader
          eyebrow="Law enforcement module"
          title="VASP Request Center"
          description="Builds lawful disclosure and freeze packets from a traced case."
        />
        <EmptyState
          title="No case to act on"
          detail="Trace a suspect wallet first — the request is populated from its attributed VASP, deposit address and real transaction hashes."
        />
      </>
    );
  }

  const reasonFor = (t: Target | undefined) =>
    reason ||
    (t && !t.recommended
      ? `Funds traced from the suspect wallet moved onward through the fund path and reached ${t.entityName} (${t.hops} hops from the suspect wallet). Records and any remaining balance associated with the receiving account are required to progress the investigation under ${c.fir}.`
      : `Funds traced from the suspect wallet reached a deposit address within the ${t?.entityName ?? "target"} cluster. Account holder details are required to progress the investigation under ${c.fir}.`);
  const reasonText = reasonFor(top);
  /** The transfers that actually support a request to this exchange: the
   *  subject's outbound transfers to its deposit address (direct route), or
   *  to the first wallet on the traced path toward it (multi-hop route).
   *  Previously the packet listed the case's first 5 transactions whatever
   *  they were, and every exchange got the same 5 hashes. */
  const hashesFor = (t: Target | undefined): string[] => {
    const out = caseTx.filter((x) => x.direction === "OUT");
    const byUsd = (a: typeof out) => [...a].sort((x, y) => y.usd - x.usd);
    if (t) {
      const dep = t.depositAddress.toLowerCase();
      const direct = out.filter((x) => (x.counterparty ?? x.to ?? "").toLowerCase() === dep);
      if (direct.length) return byUsd(direct).slice(0, 5).map((x) => x.hash);
      const pathNodeId = c.graph.vaspPath[1];
      const pathAddr = c.graph.nodes.find((n) => n.id === pathNodeId)?.address?.toLowerCase();
      if (pathAddr) {
        const firstHop = out.filter((x) => (x.counterparty ?? x.to ?? "").toLowerCase() === pathAddr);
        if (firstHop.length) return byUsd(firstHop).slice(0, 5).map((x) => x.hash);
      }
    }
    return byUsd(out).slice(0, 5).map((x) => x.hash);
  };
  const officerName = [profile.rank, profile.officer].filter(Boolean).join(" ") || c.investigator;

  const bodyFor = (top: Target | undefined) => `${kind === "FREEZE" ? "LAWFUL FREEZE REQUEST" : "LAWFUL DISCLOSURE REQUEST"}
Case ID: ${c.id}
Investigating Agency: ${[profile.agency, profile.jurisdiction].filter(Boolean).join(", ") || "Not configured"}
Wallet Address: ${c.primaryWallet}
Blockchain: ${c.chainPath ?? c.chain}
Transaction Hashes:
${hashesFor(top).map((h) => `  - ${h}`).join("\n")}
Traced Value: ${usd(c.amountUsd)}
Respondent VASP: ${top?.entityName ?? "—"} (deposit address ${top?.depositAddress ?? "—"})
Position on Fund Path: ${top ? (top.recommended ? `First exchange reached — ${top.hops} hop${top.hops === 1 ? "" : "s"} from suspect wallet` : `Downstream exchange — ${top.hops} hops from suspect wallet`) : "—"}
Attribution Confidence: ${top ? `${top.confidence}% (Mudra Trace estimate)` : "—"}
Verdict: ${verdictLabel(c.verdictType)} — ${c.verdictReason}
Reason for Request: ${reasonFor(top)}
Legal Reference: ${legal}
Requested Information: ${requested}
Requested Action: ${kind === "FREEZE" ? "Preserve records and any remaining balance associated with the identified account pending judicial order." : "Disclose the requested subscriber and transaction records within statutory timelines."}
Officer: ${officerName}
Date: ${utc(new Date().toISOString())}`;
  const body = bodyFor(top);


  const packetFor = (requestId: string, top: Target | undefined) => ({
    requestId,
    caseId: c.id,
    kind,
    vasp: top?.entityName ?? "Unattributed",
    depositAddress: top?.depositAddress ?? "",
    subjectWallet: c.primaryWallet,
    chain: c.chainPath ?? c.chain,
    amountUsd: c.amountUsd,
    txHashes: hashesFor(top),
    legalReference: legal,
    reason: reasonFor(top),
    requestedInformation: requested,
    officer: officerName,
    attributionConfidence: top?.confidence ?? null,
  });

  const saveDraftFor = (t: Target | undefined, quiet = false) => {
    const req = createRequest({
      caseId: c.id,
      vasp: t?.entityName ?? "Unattributed",
      kind,
      status: "DRAFT",
      officer: officerName,
    });
    if (!quiet) toast.success(`${req.id} saved as draft`);
    return req;
  };
  const saveDraft = () => saveDraftFor(top);

  /** Raises the same request to every exchange on the fund path at once —
   *  the first exchange plus downstream ones — so funds can be frozen wherever
   *  they currently sit. Eligible targets are submitted via SAHYOG; the rest
   *  are saved as drafts for manual review. */
  const sendAll = async () => {
    setSending(true);
    let sent = 0;
    let drafted = 0;
    try {
      for (const t of targets) {
        const req = saveDraftFor(t, true);
        if (!isDraftable(t)) {
          drafted++;
          continue;
        }
        try {
          const res = await submit({ data: packetFor(req.id, t) });
          if (res.delivered) {
            updateRequestStatus(req.id, "SENT");
            sent++;
          } else drafted++;
        } catch {
          drafted++;
        }
      }
      toast.success(`${targets.length} exchange request${targets.length === 1 ? "" : "s"} raised · ${sent} sent · ${drafted} saved as draft`);
    } finally {
      setSending(false);
    }
  };

  const send = async () => {
    const req = saveDraft();
    setSending(true);
    try {
      const res = await submit({ data: packetFor(req.id, top) });
      if (res.delivered) {
        updateRequestStatus(req.id, "SENT");
        toast.success(res.reference ? `Sent — SAHYOG ref ${res.reference}` : "Sent to SAHYOG");
      } else {
        toast.warning(res.message);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Transmission failed");
    } finally {
      setSending(false);
    }
  };

  const download = () => {
    const blob = new Blob([body], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${c.id}-${kind.toLowerCase()}-request.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Request packet downloaded");
  };

  return (
    <>
      <PageHeader
        eyebrow="Law enforcement module"
        title="VASP Request Center"
        description="Packets are built from the attributed VASP, its deposit address and the real transaction hashes retrieved for this case."
        actions={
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
        }
      />

      <Panel title="Recommended action">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="label-xs">{top?.recommended === false ? "Selected exchange (downstream)" : "Primary respondent VASP"}</div>
            <div className="text-2xl font-semibold text-vasp">{top?.entityName ?? "Unattributed"}</div>
            <Mono className="text-xs text-muted-foreground">
              confidence {top ? `${top.confidence}%` : "—"} · {top?.hops ?? "—"} hops ·{" "}
              {top?.recommended === false ? "downstream exchange" : verdictLabel(c.verdictType)}
            </Mono>
            {!draftable ? (
              <div className="mt-2 flex items-center gap-1.5 text-[0.6875rem] text-high">
                <AlertTriangle className="size-3.5" />
                {top && !top.recommended
                  ? `Confidence below drafting floor (${floor}%) — request is export only.`
                  : c.verdictType === "NO_SERVABLE_ENDPOINT"
                  ? "No serviceable VASP endpoint — request is export only."
                  : c.confidence && c.confidence < floor
                    ? `Confidence below drafting floor (${floor}%) — request is export only.`
                    : "Verdict blocks SAHYOG drafting — request is export only."}
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => setKind("DISCLOSURE")}
              className={cn("h-9 gap-2 text-[0.6875rem] tracking-wider", kind !== "DISCLOSURE" && "opacity-70")}
            >
              <Send className="size-3.5" /> DISCLOSURE REQUEST
            </Button>
            <Button
              variant="outline"
              onClick={() => setKind("FREEZE")}
              className={cn("h-9 gap-2 text-[0.6875rem] tracking-wider", kind === "FREEZE" && "border-primary/50 text-primary")}
            >
              <Snowflake className="size-3.5" /> FREEZE / PRESERVATION REQUEST
            </Button>
          </div>
        </div>
      </Panel>

      {targets.length > 0 ? (
        <Panel
          title="Choose the exchange to send the request to"
          action={
            targets.length > 1 ? (
              <Button onClick={sendAll} disabled={sending} className="h-8 gap-2 text-[0.6875rem] tracking-wider">
                <Send className="size-3.5" /> SEND TO ALL {targets.length} EXCHANGES
              </Button>
            ) : null
          }
          bodyClassName="p-0"
        >
          <div className="max-h-[360px] overflow-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                <tr className="border-b border-border text-left">
                  {["", "Exchange", "Deposit address", "Hops", "Share", "Confidence", "Position", "SAHYOG"].map((h) => (
                    <th key={h} className="label-xs px-4 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {targets.map((t) => {
                  const selected = t.key === top?.key;
                  const ok = isDraftable(t);
                  return (
                    <tr
                      key={t.key}
                      onClick={() => setTargetKey(t.key)}
                      className={cn(
                        "cursor-pointer border-b border-border/50 last:border-0 hover:bg-surface/60",
                        selected && "bg-primary/5",
                      )}
                    >
                      <td className="px-4 py-2.5">
                        <input type="radio" readOnly checked={selected} className="accent-[var(--primary)]" />
                      </td>
                      <td className="px-4 py-2.5 text-xs font-semibold text-vasp">{t.entityName}</td>
                      <td className="px-4 py-2.5">
                        <Mono className="text-[0.6875rem] text-muted-foreground">{t.depositAddress}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{t.hops}</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{t.share}%</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        <Mono>{t.confidence}%</Mono>
                      </td>
                      <td className="px-4 py-2.5">
                        {t.recommended ? (
                          <Tag tone="success">RECOMMENDED · FIRST EXCHANGE</Tag>
                        ) : (
                          <Tag tone="info">DOWNSTREAM</Tag>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[0.6875rem]">
                        {ok ? <span className="text-low">Eligible</span> : <span className="text-muted-foreground">Export only</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-2 text-[0.6875rem] text-muted-foreground">
            The first exchange holds KYC for the account that received the suspect&apos;s funds — the strongest
            respondent for disclosure. Downstream exchanges are where the money may have moved next; including
            them in a freeze request can stop funds before withdrawal.
          </p>
        </Panel>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Request fields" bodyClassName="space-y-3">
          <Field label="Reason for request">
            <textarea
              value={reasonText}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              className="w-full rounded-sm border border-border bg-surface p-2 text-xs outline-none focus:border-primary/50"
            />
          </Field>
          <Field label="Legal reference">
            <input
              value={legal}
              onChange={(e) => setLegal(e.target.value)}
              className="h-9 w-full rounded-sm border border-border bg-surface px-2 text-xs"
            />
          </Field>
          <Field label="Requested information">
            <textarea
              value={requested}
              onChange={(e) => setRequested(e.target.value)}
              rows={3}
              className="w-full rounded-sm border border-border bg-surface p-2 text-xs outline-none focus:border-primary/50"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                navigator.clipboard?.writeText(body);
                toast.success("Request copied to clipboard");
              }}
              className="h-8 gap-2 text-[0.6875rem] tracking-wider"
            >
              <Copy className="size-3.5" /> COPY
            </Button>
            <Button variant="outline" onClick={download} className="h-8 gap-2 text-[0.6875rem] tracking-wider">
              <FileDown className="size-3.5" /> DOWNLOAD PACKET
            </Button>
            <Button variant="outline" onClick={saveDraft} className="h-8 text-[0.6875rem] tracking-wider">
              SAVE DRAFT
            </Button>
            <Button onClick={send} disabled={sending || !draftable} className="h-8 text-[0.6875rem] tracking-wider">
              {sending ? "SENDING…" : draftable ? "SUBMIT VIA SAHYOG" : "EXPORT ONLY"}
            </Button>
          </div>
          <p className="text-[0.6875rem] text-muted-foreground">
            SAHYOG submission is only enabled when the verdict is a reachable VASP deposit route and the
            actionable confidence meets the drafting floor ({floor}%). Below-floor or non-VASP cases can be
            exported as drafts for manual review. Nothing here implies a freeze has happened.
          </p>

        </Panel>

        <Panel title="Request preview" action={<Tag tone="primary">{kind}</Tag>} bodyClassName="p-0">
          <pre className="mono max-h-[520px] overflow-auto p-4 text-[0.6875rem] leading-relaxed whitespace-pre-wrap text-foreground/90">
            {body}
          </pre>
        </Panel>
      </div>

      <Panel title="Request history" bodyClassName="p-0">
        {requests.length === 0 ? (
          <p className="p-4 text-xs text-muted-foreground">No requests raised yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                {["Request ID", "Case", "VASP", "Type", "Status", "Officer", "Created", ""].map((h) => (
                  <th key={h} className="label-xs px-4 py-2.5">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id} className="border-b border-border/50 last:border-0 hover:bg-surface/60">
                  <td className="px-4 py-2.5">
                    <Mono className="text-primary">{r.id}</Mono>
                  </td>
                  <td className="px-4 py-2.5">
                    <Mono className="text-muted-foreground">{r.caseId}</Mono>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-vasp">{r.vasp}</td>
                  <td className="px-4 py-2.5 text-xs">{r.kind}</td>
                  <td className="px-4 py-2.5">
                    <select
                      value={r.status}
                      onChange={(e) => updateRequestStatus(r.id, e.target.value as typeof r.status)}
                      className="mono h-7 rounded-sm border border-border bg-surface px-1.5 text-[0.625rem]"
                    >
                      {["DRAFT", "SENT", "ACKNOWLEDGED", "COMPLIED", "REJECTED"].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">{r.officer}</td>
                  <td className="px-4 py-2.5">
                    <Mono className="text-[0.6875rem] text-muted-foreground">{utc(r.created)}</Mono>
                  </td>
                  <td className="px-4 py-2.5">
                    <button
                      onClick={() => {
                        deleteRequest(r.id);
                        toast.success("Request removed");
                      }}
                      className="text-[0.625rem] font-semibold tracking-wider text-muted-foreground hover:text-critical"
                    >
                      DELETE
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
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
