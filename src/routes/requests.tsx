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
import { getDraftingFloor } from "@/lib/intel/measurement/settings";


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

  const top = c?.attributions[0];
  const floor = getDraftingFloor();
  const draftable =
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
  const [kind, setKind] = useState<"DISCLOSURE" | "FREEZE">("DISCLOSURE");

  const [reason, setReason] = useState("");
  const [legal, setLegal] = useState("Sec. 94 BNSS 2023 r/w Sec. 91 IT Act 2000");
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

  const defaultReason = `Funds traced from the suspect wallet reached a deposit address within the ${top?.entityName ?? "target"} cluster. Account holder details are required to progress the investigation under ${c.fir}.`;
  const reasonText = reason || defaultReason;
  const hashes = caseTx.slice(0, 5).map((t) => t.hash);

  const body = `${kind === "FREEZE" ? "LAWFUL FREEZE REQUEST" : "LAWFUL DISCLOSURE REQUEST"}
Case ID: ${c.id}
Investigating Agency: Cyber Crime Investigation Unit
Wallet Address: ${c.primaryWallet}
Blockchain: ${c.chainPath ?? c.chain}
Transaction Hashes:
${hashes.map((h) => `  - ${h}`).join("\n")}
Traced Value: ${usd(c.amountUsd)}
Primary Respondent VASP: ${top?.entityName ?? "—"} (deposit address ${top?.depositAddress ?? "—"})
Attribution Confidence: ${top ? `${top.confidence}% (Mudra Trace estimate)` : "—"}
Verdict: ${verdictLabel(c.verdictType)} — ${c.verdictReason}
Reason for Request: ${reasonText}
Legal Reference: ${legal}
Requested Information: ${requested}
Requested Action: ${kind === "FREEZE" ? "Preserve records and any remaining balance associated with the identified account pending judicial order." : "Disclose the requested subscriber and transaction records within statutory timelines."}
Officer: ${c.investigator}
Date: ${utc(new Date().toISOString())}`;


  const packetFor = (requestId: string) => ({
    requestId,
    caseId: c.id,
    kind,
    vasp: top?.entityName ?? "Unattributed",
    depositAddress: top?.depositAddress ?? "",
    subjectWallet: c.primaryWallet,
    chain: c.chainPath ?? c.chain,
    amountUsd: c.amountUsd,
    txHashes: hashes,
    legalReference: legal,
    reason: reasonText,
    requestedInformation: requested,
    officer: c.investigator,
    attributionConfidence: top?.confidence ?? null,
  });

  const saveDraft = () => {
    const req = createRequest({
      caseId: c.id,
      vasp: top?.entityName ?? "Unattributed",
      kind,
      status: "DRAFT",
      officer: c.investigator,
    });
    toast.success(`${req.id} saved as draft`);
    return req;
  };

  const send = async () => {
    const req = saveDraft();
    setSending(true);
    try {
      const res = await submit({ data: packetFor(req.id) });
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
            <div className="label-xs">Primary respondent VASP</div>
            <div className="text-2xl font-semibold text-vasp">{top?.entityName ?? "Unattributed"}</div>
            <Mono className="text-xs text-muted-foreground">
              confidence {top ? `${top.confidence}%` : "—"} ·{" "}
              {top?.evidence.filter((e) => e.matched).length ?? 0} indicators · {top?.hops ?? "—"} hops ·{" "}
              {verdictLabel(c.verdictType)}
            </Mono>
            {!draftable ? (
              <div className="mt-2 flex items-center gap-1.5 text-[0.6875rem] text-high">
                <AlertTriangle className="size-3.5" />
                {c.verdictType === "NO_SERVABLE_ENDPOINT"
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
              <Snowflake className="size-3.5" /> PRESERVATION REQUEST
            </Button>
          </div>
        </div>
      </Panel>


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
