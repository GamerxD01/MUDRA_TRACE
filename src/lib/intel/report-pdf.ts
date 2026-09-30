import type { jsPDF } from "jspdf";
import type { Investigation, Transaction } from "@/lib/intel/types";
import { DATA_SOURCES_TEXT, pts, usd, utc } from "@/lib/intel/format";
import { getAgencyProfile } from "@/lib/intel/drafting-floor";
import { isCaseDraftable } from "@/lib/intel/derive";

/**
 * Builds a real PDF document from the case evidence (not a print of the page).
 * Layout mirrors the on-screen report: cover block plus the fourteen numbered
 * sections, with page breaks, page numbers and monospace address blocks.
 */

const M = 48; // page margin
const LINE = 14;

type Ctx = {
  doc: jsPDF;
  y: number;
  w: number;
  h: number;
};

function newPage(ctx: Ctx, caseId: string) {
  ctx.doc.addPage();
  ctx.y = M;
  header(ctx, caseId);
}

function header(ctx: Ctx, caseId: string) {
  const { doc, w } = ctx;
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(120);
  doc.text("Mudra Trace · Blockchain Investigation Report", M, 28);
  doc.text(caseId, w - M, 28, { align: "right" });
  doc.setDrawColor(200).line(M, 34, w - M, 34);
  doc.setTextColor(20);
  ctx.y = Math.max(ctx.y, 52);
}

function space(ctx: Ctx, need: number, caseId: string) {
  if (ctx.y + need > ctx.h - 48) newPage(ctx, caseId);
}

function heading(ctx: Ctx, text: string, caseId: string) {
  space(ctx, 40, caseId);
  ctx.y += 10;
  ctx.doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(20);
  ctx.doc.text(text, M, ctx.y);
  ctx.y += 6;
  ctx.doc.setDrawColor(220).line(M, ctx.y, ctx.w - M, ctx.y);
  ctx.y += 12;
}

function para(ctx: Ctx, text: string, caseId: string, mono = false) {
  const { doc, w } = ctx;
  doc.setFont(mono ? "courier" : "helvetica", "normal").setFontSize(9.5).setTextColor(40);
  const lines = doc.splitTextToSize(text, w - M * 2) as string[];
  for (const line of lines) {
    space(ctx, LINE, caseId);
    doc.text(line, M, ctx.y);
    ctx.y += LINE;
  }
  ctx.y += 4;
}

function bullets(ctx: Ctx, items: string[], caseId: string) {
  for (const item of items) {
    const lines = ctx.doc
      .setFont("helvetica", "normal")
      .setFontSize(9.5)
      .splitTextToSize(item, ctx.w - M * 2 - 14) as string[];
    lines.forEach((line, i) => {
      space(ctx, LINE, caseId);
      ctx.doc.setTextColor(40);
      if (i === 0) ctx.doc.text("•", M, ctx.y);
      ctx.doc.text(line, M + 14, ctx.y);
      ctx.y += LINE;
    });
  }
  ctx.y += 4;
}

function table(ctx: Ctx, rows: [string, string][], caseId: string) {
  const { doc, w } = ctx;
  const colX = M + 170;
  for (const [k, v] of rows) {
    const valueLines = doc
      .setFont("courier", "normal")
      .setFontSize(9)
      .splitTextToSize(v || "—", w - M - colX) as string[];
    space(ctx, LINE * valueLines.length + 4, caseId);
    doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(90);
    doc.text(k, M, ctx.y);
    doc.setFont("courier", "normal").setFontSize(9).setTextColor(20);
    valueLines.forEach((line, i) => {
      doc.text(line, colX, ctx.y + i * LINE);
    });
    ctx.y += LINE * valueLines.length;
    doc.setDrawColor(235).line(M, ctx.y - 9, w - M, ctx.y - 9);
    ctx.y += 3;
  }
  ctx.y += 4;
}

/** Draws a simple vector fund-flow diagram straight into the PDF. */
function drawGraph(ctx: Ctx, c: Investigation) {
  const { doc } = ctx;
  const nodes = c.graph.nodes;
  if (!nodes.length) return;
  const boxW = ctx.w - M * 2;
  const boxH = 210;
  space(ctx, boxH + 12, c.id);
  const x0 = M;
  const y0 = ctx.y;
  doc.setFillColor(248, 249, 251).setDrawColor(225).rect(x0, y0, boxW, boxH, "FD");

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = 34;
  const px = (v: number) => x0 + pad + ((v - minX) / Math.max(1, maxX - minX)) * (boxW - pad * 2);
  const py = (v: number) => y0 + pad + ((v - minY) / Math.max(1, maxY - minY)) * (boxH - pad * 2);

  doc.setDrawColor(170);
  for (const e of c.graph.edges) {
    const a = nodes.find((n) => n.id === e.from);
    const b = nodes.find((n) => n.id === e.to);
    if (!a || !b) continue;
    doc.line(px(a.x), py(a.y), px(b.x), py(b.y));
  }
  for (const n of nodes) {
    const x = px(n.x);
    const y = py(n.y);
    if (n.kind === "vasp") doc.setFillColor(126, 87, 194);
    else if (n.kind === "suspect") doc.setFillColor(214, 69, 65);
    else if (n.kind === "mixer") doc.setFillColor(230, 126, 34);
    else doc.setFillColor(90, 130, 160);
    doc.circle(x, y, 4.5, "F");
    const keyNode = n.kind === "suspect" || n.kind === "vasp" || n.kind === "mixer" || n.kind === "bridge";
    if (keyNode || nodes.length <= 10) {
      doc.setFont("helvetica", "normal").setFontSize(6.5).setTextColor(60);
      doc.text(String(n.label).slice(0, 22), x, y - 8, { align: "center" });
    }
  }
  doc.setTextColor(20);
  ctx.y = y0 + boxH + 12;
}

export async function generateReportPdf(
  c: Investigation,
  txs: Transaction[],
): Promise<string> {
  // Loaded on demand so the PDF engine never ships with the Reports page.
  const { jsPDF: JsPdf } = await import("jspdf");
  const doc = new JsPdf({ unit: "pt", format: "a4", compress: true });
  const ctx: Ctx = {
    doc,
    y: M,
    w: doc.internal.pageSize.getWidth(),
    h: doc.internal.pageSize.getHeight(),
  };

  // Cover block
  doc.setFillColor(13, 17, 23).rect(0, 0, ctx.w, 132, "F");
  doc.setTextColor(255).setFont("helvetica", "bold").setFontSize(9);
  // Letterhead from Settings → Agency profile; never a hard-coded unit.
  const profile = getAgencyProfile();
  const letterhead = [profile.agency, profile.jurisdiction].filter(Boolean).join(" · ");
  doc.text((letterhead || "Agency not configured").toUpperCase(), M, 46);
  doc.setFontSize(20).text("Blockchain Investigation Report", M, 76);
  doc.setFont("courier", "normal").setFontSize(9).setTextColor(180);
  doc.text(`${c.id}  ·  ${c.fir}  ·  generated ${utc(new Date().toISOString())}`, M, 98);
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(255);
  doc.text(
    c.dataSource === "demo" ? "CLASSIFIED — RESTRICTED   |   DEMO DATA" : "CLASSIFIED — RESTRICTED   |   LIVE CHAIN DATA",
    M,
    118,
  );
  ctx.y = 164;
  doc.setTextColor(20);

  const top = c.attributions[0];
  const maxUsd = txs.length ? Math.max(...txs.map((t) => t.usd)) : 0;

  heading(ctx, "1. Executive summary", c.id);
  para(ctx, c.summary, c.id);
  para(
    ctx,
    `Composite risk is ${c.riskProfile.score}/100 (${c.riskProfile.band}). ` +
      (top
        ? `The nearest ${top.claim === "attributed_deposit" ? "direct-deposit-accepting" : "interacting"} VASP is ${top.entityName}, ${top.hops} hops downstream, with ${top.confidence}% attribution confidence.`
        : "No VASP candidate was identified on the traced path."),
    c.id,
  );

  heading(ctx, "2. Suspect wallet information", c.id);
  table(
    ctx,
    [
      ["Primary wallet", c.primaryWallet],
      ["Blockchain", c.chainPath ?? c.chain],
      ["Case opened", utc(c.opened)],
      ["Investigator", c.investigator],
      ["Priority", c.priority],
      ["Traced value", usd(c.amountUsd)],
      ["Status", c.status],
      [
        "Data provenance",
        c.dataSource === "publicaml"
          ? "Transfers, balance and counterparties from the direct chain provider; entity attribution and AML risk score enriched from PublicAML's live dataset"
          : c.dataSource === "demo"
            ? "SEEDED DEMO DATA — no live source is wired for this chain; figures are synthetic"
            : "Direct chain provider (Etherscan V2 / TronGrid / mempool.space / Solana RPC)",
      ],
    ],
    c.id,
  );

  heading(ctx, "3. Blockchain activity & transaction analysis", c.id);
  para(
    ctx,
    `${txs.length} transactions were indexed for this case across ${new Set(txs.map((t) => t.counterparty)).size} counterparties. The highest-value single movement was ${usd(maxUsd)}.`,
    c.id,
  );
  if (txs.length) {
    const preview = [...txs].sort((a, b) => b.usd - a.usd).slice(0, 12);
    heading(ctx, "3.1 Highest-value movements", c.id);
    table(
      ctx,
      preview.map(
        (t) =>
          [
            `${t.direction} · ${utc(t.timestamp)}`,
            `${t.amount} ${t.asset} (${usd(t.usd)}) · ${t.counterpartyLabel || t.counterparty}`,
          ] as [string, string],
      ),
      c.id,
    );
  }

  heading(ctx, "4. Fund flow", c.id);
  para(
    ctx,
    c.graph.vaspPath.map((id) => c.graph.nodes.find((n) => n.id === id)?.label ?? id).join("  ->  "),
    c.id,
    true,
  );
  para(
    ctx,
    `${c.graph.nodes.length} nodes and ${c.graph.edges.length} directed value flows were reconstructed from the normalised ledger.`,
    c.id,
  );

  drawGraph(ctx, c);

  heading(ctx, "5. Entity identification", c.id);
  // Placeholder labels for unattributed counterparties are not entities.
  const entities = Array.from(new Set(txs.map((t) => t.entity))).filter(
    (e) => !!e && !/^unattributed/i.test(e),
  );
  if (entities.length) bullets(ctx, entities, c.id);
  else para(ctx, "No counterparty entities were resolved from the known-address registry.", c.id);

  heading(ctx, "6. Primary respondent VASP", c.id);
  if (top) {
    table(
      ctx,
      [
        ["Primary respondent VASP", top.entityName],
        ["Confidence", `${top.confidence}%`],
        ["Hop distance", String(top.hops)],
        ["Direct deposit", top.directDeposit],
        ["Claim", (top.claim ?? "interacts_with").replace("_", " ")],
        ["Deposit address", top.depositAddress],
      ],
      c.id,
    );
    para(ctx, top.narrative, c.id);
  } else {
    para(ctx, "No candidate VASP was identified on the traced path.", c.id);
  }


  heading(ctx, "7. Risk assessment", c.id);
  table(
    ctx,
    c.riskProfile.categories.map((x) => [x.name, `${x.score}/100`] as [string, string]),
    c.id,
  );

  heading(ctx, "8. Laundering typologies", c.id);
  if (c.typologies.length)
    bullets(
      ctx,
      c.typologies.map((t) => `${t.name} — ${t.confidence}% (${t.severity}): ${t.evidence}`),
      c.id,
    );
  else para(ctx, "No laundering typology matched the observed transaction behaviour.", c.id);

  heading(ctx, "9. Cross-chain activity", c.id);
  if (c.crossChain.length)
    table(
      ctx,
      c.crossChain.map(
        (h) => [`${h.from} -> ${h.to}`, `${h.bridge} · ${h.asset} · ${usd(h.usd)}`] as [string, string],
      ),
      c.id,
    );
  else para(ctx, "None observed.", c.id);

  heading(ctx, "10. Evidence summary", c.id);
  const evidence = top?.evidence ?? [];
  if (evidence.length)
    bullets(
      ctx,
      // Weights are log-odds points, not percentages.
      evidence.map((e) => `${e.matched ? "[MATCH]" : "[NOT OBSERVED]"} ${e.label} (${pts(e.weight)}) — ${e.detail}`),
      c.id,
    );
  else para(ctx, "No attribution evidence recorded.", c.id);

  heading(ctx, "11. Facts vs inference", c.id);
  bullets(ctx, [
    "FACTS — wallet address, balance, transfers, counterparties and transaction hashes are retrieved from live chain providers and public explorers.",
    "FACTS — public entity tags come from PublicAML labels, the OpenSanctions sanctions list and a curated address registry with noted provenance.",
    "INFERENCE — attribution confidence, VASP ranking, claim strength, risk score, typologies and the drafting verdict are computed by summing per-signal log-likelihood ratios and applying a logistic transform.",
    "EVIDENCE BASIS — each signal declares whether it is a Published prior (FATF/OFAC guidance or open academic work such as Meiklejohn et al. 2013) or Provisional (a capped heuristic weight not yet calibrated against reviewed cases). Where PublicAML supplies an AML score it is blended with the local behavioural detectors.",
  ], c.id);

  heading(ctx, "12. Recommended action", c.id);
  para(
    ctx,
    // Same gate as the Requests page: verdict + officer's drafting floor.
    top && isCaseDraftable(c)
      ? `Prepare a lawful disclosure request to ${top.entityName} for KYC records, deposit history and linked account information for deposit address ${top.depositAddress}. Where the balance remains on-platform, prepare a parallel preservation request. Neither step has been executed automatically.`
      : "Continue passive monitoring; re-run attribution after the next intelligence refresh.",
    c.id,
  );

  heading(ctx, "13. Legal basis for follow-on action", c.id);
  bullets(ctx, [
    "Bharatiya Nagarik Suraksha Sanhita (BNSS), 2023, Section 94 — a written notice may require a Virtual Asset Service Provider to produce documents or records (KYC, deposit history, linked accounts); this supersedes the erstwhile Code of Criminal Procedure (CrPC) Section 91, which no longer applies to matters filed after 1 July 2024.",
    "Bharatiya Sakshya Adhiniyam (BSA), 2023, Section 63 — a certificate under this section is required for the electronic records in this report (blockchain data, exported logs, screenshots) to be admissible; this supersedes the erstwhile Indian Evidence Act Section 65B.",
    "Information Technology Act, 2000, Sections 69 / 69A / 70B — govern interception, blocking directions and CERT-In coordination where applicable; these provisions are unaffected by the 2023 criminal-law re-enactments.",
    "Prevention of Money-Laundering Act (PMLA), 2002 — governs attachment and freezing of proceeds of crime where the predicate offence is a scheduled offence under the Act.",
    "This section is informational, not legal advice. Confirm current section numbers, jurisdiction and procedure with the Investigating Officer or Public Prosecutor before filing any request.",
  ], c.id);

  heading(ctx, "14. Technical appendix", c.id);
  para(
    ctx,
    `${DATA_SOURCES_TEXT} Retrieved ${utc(c.updated)}. Balances, transfers and counterparties are as reported by those sources. For Bitcoin, common-input-ownership clustering (Meiklejohn et al. 2013) is applied to the fetched transaction set to group co-spent addresses. All timestamps UTC.`,
    c.id,
  );


  // Page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(140);
    doc.text(`Page ${i} of ${pages}`, ctx.w - M, ctx.h - 24, { align: "right" });
    doc.text("CLASSIFIED — RESTRICTED", M, ctx.h - 24);
  }

  const filename = `MudraTrace_${c.id}_investigation_report.pdf`;
  doc.save(filename);
  return filename;
}
