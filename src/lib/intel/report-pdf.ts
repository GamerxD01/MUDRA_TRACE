import { jsPDF } from "jspdf";
import type { Investigation, Transaction } from "@/lib/intel/types";
import { usd, utc } from "@/lib/intel/format";

/**
 * Builds a real PDF document from the case evidence (not a print of the page).
 * Layout mirrors the on-screen report: cover block plus the twelve numbered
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
  doc.text("TRACE-X · Blockchain Investigation Report", M, 28);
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

/** Rasterises the on-page fund-flow SVG so it can be embedded in the PDF. */
async function svgToPng(svg: SVGSVGElement): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    const w = Math.max(600, Math.round(box.width || 900));
    const h = Math.max(300, Math.round(box.height || 520));
    clone.setAttribute("width", String(w));
    clone.setAttribute("height", String(h));
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const source = new XMLSerializer().serializeToString(clone);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    const img = new Image();
    img.width = w;
    img.height = h;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("svg load failed"));
      img.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = w * scale;
    canvas.height = h * scale;
    const cx = canvas.getContext("2d");
    if (!cx) return null;
    cx.fillStyle = "#0d1117";
    cx.fillRect(0, 0, canvas.width, canvas.height);
    cx.scale(scale, scale);
    cx.drawImage(img, 0, 0, w, h);
    return { data: canvas.toDataURL("image/png"), w, h };
  } catch {
    return null;
  }
}

export async function generateReportPdf(
  c: Investigation,
  txs: Transaction[],
  graphSvg?: SVGSVGElement | null,
): Promise<string> {
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const ctx: Ctx = {
    doc,
    y: M,
    w: doc.internal.pageSize.getWidth(),
    h: doc.internal.pageSize.getHeight(),
  };

  // Cover block
  doc.setFillColor(13, 17, 23).rect(0, 0, ctx.w, 132, "F");
  doc.setTextColor(255).setFont("helvetica", "bold").setFontSize(9);
  doc.text("CYBER CRIME INVESTIGATION UNIT · METRO POLICE", M, 46);
  doc.setFontSize(20).text("Blockchain Investigation Report", M, 76);
  doc.setFont("courier", "normal").setFontSize(9).setTextColor(180);
  doc.text(`${c.id}  ·  ${c.fir}  ·  generated ${utc(new Date().toISOString())}`, M, 98);
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(255);
  doc.text("CLASSIFIED — RESTRICTED   |   LIVE CHAIN DATA", M, 118);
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
        ? `The nearest direct-deposit-accepting VASP is ${top.entityName}, ${top.hops} hops downstream, with ${top.confidence}% attribution confidence.`
        : "No VASP candidate exceeded the attribution threshold."),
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
    const preview = txs.slice(0, 12);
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

  if (graphSvg) {
    const png = await svgToPng(graphSvg);
    if (png) {
      const drawW = ctx.w - M * 2;
      const drawH = (png.h / png.w) * drawW;
      space(ctx, drawH + 10, c.id);
      doc.addImage(png.data, "PNG", M, ctx.y, drawW, drawH);
      ctx.y += drawH + 12;
    }
  }

  heading(ctx, "5. Entity identification", c.id);
  const entities = Array.from(new Set(txs.map((t) => t.entity))).filter(Boolean);
  if (entities.length) bullets(ctx, entities, c.id);
  else para(ctx, "No counterparty entities were resolved from the known-address registry.", c.id);

  heading(ctx, "6. VASP attribution", c.id);
  if (top) {
    table(
      ctx,
      [
        ["Recommended VASP", top.entityName],
        ["Confidence", `${top.confidence}%`],
        ["Hop distance", String(top.hops)],
        ["Direct deposit", top.directDeposit],
        ["Deposit address", top.depositAddress],
      ],
      c.id,
    );
    para(ctx, top.narrative, c.id);
  } else {
    para(ctx, "No attribution above threshold.", c.id);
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
      evidence.map((e) => `${e.matched ? "[MATCH]" : "[NO MATCH]"} ${e.label} (${e.weight}%) — ${e.detail}`),
      c.id,
    );
  else para(ctx, "No attribution evidence recorded.", c.id);

  heading(ctx, "11. Recommended action", c.id);
  para(
    ctx,
    top
      ? `Issue a lawful disclosure request to ${top.entityName} for KYC records, deposit history and linked account information for deposit address ${top.depositAddress}. Consider a parallel freeze request where the balance remains on-platform.`
      : "Continue passive monitoring; re-run attribution after the next intelligence refresh.",
    c.id,
  );

  heading(ctx, "12. Technical appendix", c.id);
  para(
    ctx,
    `Data sources: Etherscan V2 multichain API (Ethereum, BNB Chain, Polygon), TronGrid (Tron), mempool.space (Bitcoin) and Solana JSON-RPC — retrieved ${utc(c.updated)}. Balances, transfers and counterparties are as reported by those sources. Entity attribution is matched against a curated public registry of exchange, mixer and bridge addresses; attribution confidence, risk scores and typology detections are TRACE-X computations over that data, not third-party intelligence feeds. All timestamps UTC.`,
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

  const filename = `TRACE-X_${c.id}_investigation_report.pdf`;
  doc.save(filename);
  return filename;
}
