import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Copy, FileDown, Snowflake, Send } from "lucide-react";
import { toast } from "sonner";
import { mockRequests } from "@/lib/intel/data";
import { setActiveCase, useActiveCase, useCases, txForCase } from "@/lib/intel/store";
import { Mono, PageHeader, Panel, Tag } from "@/components/intel/primitives";
import { Button } from "@/components/ui/button";
import { utc, usd } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/requests")({
  head: () => ({
    meta: [
      { title: "VASP Request Center — TRACE-X" },
      {
        name: "description",
        content:
          "Draft, preview and track lawful disclosure and freeze requests to attributed virtual asset service providers.",
      },
      { property: "og:title", content: "TRACE-X VASP Request Center" },
      { property: "og:description", content: "Lawful disclosure and freeze request generator for LEAs." },
    ],
  }),
  component: Requests,
});

function Requests() {
  const c = useActiveCase();
  const cases = useCases();
  const top = c.attributions[0];
  const [kind, setKind] = useState<"DISCLOSURE" | "FREEZE">("DISCLOSURE");
  const [reason, setReason] = useState(
    `Funds traced from the suspect wallet reached a deposit address within the ${top?.entityName ?? "target"} cluster. Account holder details are required to progress the investigation under ${c.fir}.`,
  );
  const [legal, setLegal] = useState("Sec. 94 BNSS 2023 r/w Sec. 91 IT Act 2000");
  const [requested, setRequested] = useState(
    "KYC records, registered email and mobile, deposit and withdrawal history (90 days), linked bank accounts, device/IP logs at account creation and last login.",
  );
  const hashes = txForCase(c.id)
    .slice(0, 3)
    .map((t) => t.hash);

  const body = `${kind === "FREEZE" ? "LAWFUL FREEZE REQUEST" : "LAWFUL DISCLOSURE REQUEST"}
Case ID: ${c.id}
Investigating Agency: Cyber Crime Investigation Unit, Metro Police
Wallet Address: ${c.primaryWallet}
Blockchain: ${c.chainPath ?? c.chain}
Transaction Hashes:
${hashes.map((h) => `  - ${h}`).join("\n")}
Suspected Amount: ${usd(c.amountUsd)}
VASP: ${top?.entityName ?? "—"} (deposit address ${top?.depositAddress ?? "—"})
Attribution Confidence: ${top ? `${top.confidence}%` : "—"}
Reason for Request: ${reason}
Legal Reference: ${legal}
Requested Information: ${requested}
Requested Action: ${kind === "FREEZE" ? "Immediately freeze the identified account and preserve balances pending judicial order." : "Disclose the requested subscriber and transaction records within statutory timelines."}
Officer: ${c.investigator}
Date: ${utc(new Date().toISOString())}`;

  return (
    <>
      <PageHeader
        eyebrow="Law enforcement module"
        title="VASP Request Center"
        description="Generates a request preview only — nothing is transmitted from this prototype."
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
            <div className="label-xs">Recommended VASP</div>
            <div className="text-2xl font-semibold text-vasp">{top?.entityName ?? "Unattributed"}</div>
            <Mono className="text-xs text-muted-foreground">
              confidence {top ? `${top.confidence}%` : "—"} ·{" "}
              {top?.evidence.filter((e) => e.matched).length ?? 0} indicators · {top?.hops ?? "—"} hops
            </Mono>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => setKind("DISCLOSURE")}
              className={cn("h-9 gap-2 text-[0.6875rem] tracking-wider", kind !== "DISCLOSURE" && "opacity-70")}
            >
              <Send className="size-3.5" /> GENERATE DISCLOSURE REQUEST
            </Button>
            <Button
              variant="outline"
              onClick={() => setKind("FREEZE")}
              className={cn("h-9 gap-2 text-[0.6875rem] tracking-wider", kind === "FREEZE" && "border-primary/50 text-primary")}
            >
              <Snowflake className="size-3.5" /> GENERATE FREEZE REQUEST
            </Button>
          </div>
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Request fields" bodyClassName="space-y-3">
          <Field label="Reason for request">
            <textarea
              value={reason}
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
          <div className="flex gap-2">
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
            <Button
              variant="outline"
              onClick={() => window.print()}
              className="h-8 gap-2 text-[0.6875rem] tracking-wider"
            >
              <FileDown className="size-3.5" /> EXPORT PDF
            </Button>
            <Button
              onClick={() => toast.success(`${kind} request saved to ${c.id}`)}
              className="h-8 text-[0.6875rem] tracking-wider"
            >
              SAVE TO CASE
            </Button>
          </div>
        </Panel>

        <Panel
          title="Request preview"
          action={<Tag tone="primary">{kind}</Tag>}
          bodyClassName="p-0"
        >
          <pre className="mono max-h-[520px] overflow-auto p-4 text-[0.6875rem] leading-relaxed whitespace-pre-wrap text-foreground/90">
            {body}
          </pre>
        </Panel>
      </div>

      <Panel title="Request history" bodyClassName="p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              {["Request ID", "Case", "VASP", "Type", "Status", "Officer", "Created"].map((h) => (
                <th key={h} className="label-xs px-4 py-2.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mockRequests.map((r) => (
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
                  <Tag tone={r.status === "COMPLIED" ? "primary" : "neutral"}>{r.status}</Tag>
                </td>
                <td className="px-4 py-2.5 text-xs text-muted-foreground">{r.officer}</td>
                <td className="px-4 py-2.5">
                  <Mono className="text-[0.6875rem] text-muted-foreground">{utc(r.created)}</Mono>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
