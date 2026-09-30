/**
 * Optional, purely additive attribution layer sourced from the public,
 * MIT-licensed `ImMike/crypto-wallet-address-labels` GitHub repository
 * (https://github.com/ImMike/crypto-wallet-address-labels) — 210,000+
 * community-maintained address labels across Bitcoin, Ethereum, BSC,
 * Bitcoin Cash and Solana, including exchange/DEX labels, contract name
 * tags and — notably — 6,700+ known phishing/scam addresses.
 *
 * This exists as a resilience layer, independent of PublicAML: it has no
 * rate limit, and it covers a different gap PublicAML's entity/VASP-focused
 * dataset does not — individually reported scam wallets that were never a
 * VASP, mixer or bridge. It never replaces or blocks the live chain fetch
 * or PublicAML attribution; a lookup here only fills in an address that
 * nothing else already tagged, and any failure (GitHub unreachable, parse
 * error) just leaves the trace exactly as it would be without this file.
 *
 * The repository's own dataset files have no single fixed shape — some are
 * CSV, some JSON, with varying column/field names per contributor — so
 * parsing here is content-driven (regex-scan every field for an address,
 * classify from whatever text is present) rather than hardcoded to one
 * file's schema. This mirrors the generic approach a comparable open-source
 * SIH26182 submission (github.com/Chirag126/SIH26182) took integrating the
 * very same repository.
 *
 * Currently indexes EVM addresses (0x...) only — Ethereum and BNB Chain in
 * this app's own chain set. The repository's Bitcoin/Solana datasets exist
 * but use address formats this pass doesn't extract yet.
 */

import { categoryBaselineRisk, correctRoleByName, kycForType } from "../custodial";
import type { AddressRole, KnownAddress } from "../known-addresses-types";
import type { EntityType } from "../types";
import type { LiveChain } from "./types";

const REPO = "ImMike/crypto-wallet-address-labels";
const TREE_URL = `https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`;
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/main/`;

const SYNC_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours, same cadence as the reference integration.
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const FIRST_SYNC_BUDGET_MS = 4_000; // Never let a cold cache stall a live trace.
const DATA_EXTENSIONS = [".json", ".csv", ".tsv", ".txt", ".md"];

// Negative lookahead prevents matching the first 40 hex chars of a longer
// hex blob (a transaction hash is "0x" + 64 hex chars, and without the
// lookahead this regex would happily match its first 40 chars as if they
// were a wallet address — a false-positive attribution).
const EVM_RE = /0x[a-fA-F0-9]{40}(?![a-fA-F0-9])/g;
const EVM_FULL_RE = /^0x[a-fA-F0-9]{40}$/;

export interface PublicLabelEntry {
  label: string;
  category: string;
  source: string;
}

interface TreeEntry {
  path: string;
  type: string;
  size?: number;
}

let index: Map<string, PublicLabelEntry[]> = new Map();
let meta: {
  status: "NOT_INITIALIZED" | "READY" | "STALE" | "UNAVAILABLE";
  recordsIndexed: number;
  filesScanned: number;
  lastSync: number;
  error: string | null;
} = {
  status: "NOT_INITIALIZED",
  recordsIndexed: 0,
  filesScanned: 0,
  lastSync: 0,
  error: null,
};

let syncing: Promise<void> | null = null;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function needsSync(): boolean {
  return Date.now() - meta.lastSync >= SYNC_TTL_MS;
}

function norm(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

/** Flatten a JSON-ish record into (path, text) pairs so labels/categories
 *  can be found regardless of what a given dataset calls its columns. */
function flatten(value: unknown, prefix = ""): [string, string][] {
  const pairs: [string, string][] = [];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      pairs.push(...flatten(v, prefix ? `${prefix}.${k}` : k));
    }
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => pairs.push(...flatten(v, `${prefix}[${i}]`)));
  } else if (value !== null && value !== undefined) {
    pairs.push([prefix, String(value)]);
  }
  return pairs;
}

function extractAddresses(record: unknown): string[] {
  const found = new Set<string>();
  for (const [, text] of flatten(record)) {
    const matches = text.match(EVM_RE);
    if (matches) matches.forEach((m) => found.add(m.toLowerCase()));
  }
  return [...found];
}

const PREFERRED_LABEL_KEYS = [
  "label",
  "entity",
  "name",
  "exchange",
  "company",
  "organization",
  "project",
  "protocol",
  "tag",
  "account",
  "owner",
  "cluster",
];

// Returns null when the record has no field that actually names an entity.
// This used to fall back to a name derived from the dataset file's own
// path (e.g. a repo folder like "multi-chain-crypto-address-labels" ->
// "Multi Chain Crypto Address Labels") and use THAT as the address's own
// label — so an address with no real attribution in the dataset came out
// looking exactly like a plausible VASP name, and got shown as the
// "Nearest VASP" for wallets that PublicAML and the curated registry both
// had nothing on. A labelless record isn't an attribution at all and
// should be dropped, not given a name that reads as if it were one.
function bestLabel(record: unknown, path: string): string | null {
  if (record && typeof record === "object" && !Array.isArray(record)) {
    const lowered = new Map(Object.entries(record as Record<string, unknown>).map(([k, v]) => [k.toLowerCase(), v]));
    for (const key of PREFERRED_LABEL_KEYS) {
      const v = lowered.get(key);
      if (typeof v === "string" && v.trim() && !EVM_FULL_RE.test(v.trim())) return v.trim();
    }
    for (const [k, v] of lowered) {
      if (["label", "entity", "name", "exchange", "tag"].some((t) => k.includes(t))) {
        if (typeof v === "string" && v.trim()) return v.trim();
      }
    }
  }
  void path;
  return null;
}

function classify(record: unknown, path: string): string {
  const fieldText = flatten(record)
    .map(([, v]) => v)
    .join(" ")
    .toLowerCase();
  const pathText = path.toLowerCase();

  if (/phishing|scam|fraud|malicious|rug ?pull/.test(fieldText)) return "scam_or_malicious";
  if (/sanction|ofac/.test(fieldText)) return "sanctioned";
  if (/mixer|tornado cash/.test(fieldText)) return "mixer";
  if (/bridge/.test(fieldText)) return "bridge";
  if (/dex|defi|protocol|swap/.test(fieldText)) return "defi_or_dex";
  if (/exchange|cex|centralized[_ ]exchange|custodian|hot wallet|deposit wallet/.test(fieldText)) return "exchange";
  if (/contract|token/.test(fieldText)) return "contract_or_token";
  if (/metamask|phantom|trust wallet|wallet app/.test(fieldText)) return "wallet_software";

  if (/phishing|scam/.test(pathText)) return "scam_or_malicious";
  if (/exchange/.test(pathText) && !/dex/.test(pathText)) return "exchange";
  if (/defi|dex/.test(pathText)) return "defi_or_dex";
  if (/contract|token/.test(pathText)) return "contract_or_token";
  if (/sanction/.test(pathText)) return "sanctioned";
  return "other";
}

function addRecord(into: Map<string, PublicLabelEntry[]>, record: unknown, path: string): number {
  const addresses = extractAddresses(record);
  if (addresses.length === 0) return 0;
  const label = bestLabel(record, path);
  if (label === null) return 0; // no real entity name in this record — don't fabricate one
  const category = classify(record, path);
  let added = 0;
  for (const address of addresses) {
    const bucket = into.get(address) ?? [];
    const dup = bucket.some((e) => e.label.toLowerCase() === label.toLowerCase() && e.category === category && e.source === path);
    if (!dup) {
      bucket.push({ label, category, source: path });
      into.set(address, bucket);
      added++;
    }
  }
  return added;
}

/** Minimal CSV/TSV parser: handles quoted fields (with escaped "") and the
 *  given delimiter. Good enough for the flat, mostly-simple dataset files
 *  here without pulling in a parsing dependency. */
function parseDelimited(text: string, delimiter: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return [];
  const header = rows[0]!.map((h) => h.trim());
  return rows.slice(1).filter((r) => r.length > 1 || r[0]).map((r) => {
    const obj: Record<string, string> = {};
    header.forEach((h, i) => {
      obj[h] = r[i] ?? "";
    });
    return obj;
  });
}

function parseFile(index: Map<string, PublicLabelEntry[]>, path: string, text: string): number {
  const lower = path.toLowerCase();
  let added = 0;

  if (lower.endsWith(".json")) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return 0;
    }
    if (Array.isArray(data)) {
      for (const record of data) added += addRecord(index, record, path);
    } else if (data && typeof data === "object") {
      const entries = Object.entries(data as Record<string, unknown>);
      const looksLikeAddressMap =
        entries.length > 0 &&
        entries.every(([, v]) => typeof v === "string" || typeof v === "number") &&
        entries.some(([k]) => EVM_FULL_RE.test(k));
      if (looksLikeAddressMap) {
        for (const [address, label] of entries) {
          if (EVM_FULL_RE.test(address)) added += addRecord(index, { address, label }, path);
        }
      } else {
        added += addRecord(index, data, path);
      }
    }
    return added;
  }

  if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
    const rows = parseDelimited(text, lower.endsWith(".tsv") ? "\t" : ",");
    for (const row of rows) added += addRecord(index, row, path);
    return added;
  }

  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    for (const line of text.split("\n")) {
      const matches = line.match(EVM_RE);
      if (!matches) continue;
      // Index every address on the line, not just the first — a line can
      // legitimately list several (e.g. "funds moved from 0x.. to 0x..").
      for (const address of new Set(matches.map((m) => m.toLowerCase()))) {
        added += addRecord(index, { address, label: line.slice(0, 300) }, path);
      }
    }
  }
  return added;
}

/**
 * Fetches and parses the whole label repository fresh, independent of the
 * module-level in-memory cache below. Exported so a one-off offline
 * generator script (scripts/generate-known-addresses.ts) can pull the exact
 * same dataset this live layer indexes at request time and bake it into a
 * static known-addresses.generated.ts — giving every *synchronous*
 * lookupKnown() call site (the trace-walk's terminal-node check in
 * chain.functions.ts, Bitcoin cluster propagation, etc.) access to these
 * labels too, not just the async attributeViaPublicLabels() overlay that
 * only runs on the final EVM payload.
 */
export async function fetchAllPublicLabels(): Promise<{ index: Map<string, PublicLabelEntry[]>; filesScanned: number }> {
  const treeRes = await fetch(TREE_URL, {
    headers: { accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!treeRes.ok) throw new Error(`GitHub tree fetch responded ${treeRes.status}`);
  const tree = (await treeRes.json()) as { tree: TreeEntry[] };

  const files = tree.tree.filter(
    (e) =>
      e.type === "blob" &&
      e.path.startsWith("datasets/") &&
      DATA_EXTENSIONS.some((ext) => e.path.toLowerCase().endsWith(ext)) &&
      (e.size ?? 0) <= MAX_FILE_BYTES,
  );

  const newIndex = new Map<string, PublicLabelEntry[]>();
  let filesScanned = 0;

  // Fetch dataset files with light concurrency — this repo has a few
  // dozen files at most, not thousands, so a small pool is plenty.
  const CONCURRENCY = 6;
  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const file = files[cursor++]!;
      try {
        const res = await fetch(`${RAW_BASE}${file.path}`, { signal: AbortSignal.timeout(20_000) });
        if (!res.ok) continue;
        const text = await res.text();
        parseFile(newIndex, file.path, text);
        filesScanned++;
      } catch {
        // Skip a file that fails to fetch/parse; the rest of the sync continues.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker()));

  return { index: newIndex, filesScanned };
}

async function syncLabelRepository(): Promise<void> {
  try {
    const { index: newIndex, filesScanned } = await fetchAllPublicLabels();
    index = newIndex;
    meta = {
      status: "READY",
      recordsIndexed: newIndex.size,
      filesScanned,
      lastSync: Date.now(),
      error: null,
    };
  } catch (e) {
    // Keep whatever was previously indexed (even if empty); the live trace
    // continues either way — this layer is additive, never load-bearing.
    meta = {
      ...meta,
      status: index.size > 0 ? "STALE" : "UNAVAILABLE",
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Kicks off a sync if the index is cold or stale, but never blocks a live
 *  trace for more than a few seconds waiting on it — a slow or failed
 *  GitHub fetch just means this lookup pass contributes nothing this time,
 *  not that the trace stalls. */
export async function ensurePublicLabelsReady(): Promise<void> {
  if (meta.status === "NOT_INITIALIZED" || needsSync()) {
    if (!syncing) {
      syncing = syncLabelRepository().finally(() => {
        syncing = null;
      });
    }
    await Promise.race([syncing, sleep(FIRST_SYNC_BUDGET_MS)]);
  }
}

export function lookupPublicLabels(addresses: string[]): Record<string, PublicLabelEntry[]> {
  const out: Record<string, PublicLabelEntry[]> = {};
  for (const raw of addresses) {
    const key = norm(raw);
    if (!EVM_FULL_RE.test(key)) continue;
    const hits = index.get(key);
    if (hits && hits.length > 0) out[key] = hits;
  }
  return out;
}

export function publicLabelsSummary() {
  return { ...meta, repo: `https://github.com/${REPO}` };
}

export function categoryToRole(category: string): AddressRole {
  switch (category) {
    case "mixer":
      return "mixer";
    case "bridge":
      return "bridge";
    case "defi_or_dex":
      return "defi";
    case "sanctioned":
      return "sanctioned";
    case "scam_or_malicious":
      // Threat label: non-custodial "illicit" role (was "hot", which made a
      // scam address eligible as an exchange disclosure route).
      return "illicit";
    case "exchange":
      return "hot";
    case "contract_or_token":
    case "wallet_software":
      // A contract, token or wallet app is non-custodial — nobody behind it
      // holds KYC for the funds, so it must never read as an exchange.
      return "defi";
    default:
      // "other" / uncategorised: no evidence this is a custodial exchange,
      // so it must not default to "hot".
      return "unknown";
  }
}

export function categoryToEntityType(category: string): EntityType {
  switch (category) {
    case "mixer":
      return "Mixer";
    case "bridge":
      return "Bridge";
    case "sanctioned":
      return "Sanctioned";
    case "scam_or_malicious":
      return "Scam";
    case "defi_or_dex":
      return "DeFi";
    case "exchange":
      return "Exchange";
    case "contract_or_token":
    case "wallet_software":
      return "DeFi";
    default:
      // Uncategorised label — not evidence of a VASP.
      return "Unknown";
  }
}

/** Picks the single most informative label when an address has several
 *  (e.g. flagged by more than one contributor dataset) — prefer scam/mixer/
 *  sanctioned over a generic contract/token tag, and otherwise the first
 *  match. */
export function pickBest(entries: PublicLabelEntry[]): PublicLabelEntry {
  const priority = ["sanctioned", "scam_or_malicious", "mixer", "bridge", "exchange", "defi_or_dex"];
  for (const p of priority) {
    const hit = entries.find((e) => e.category === p);
    if (hit) return hit;
  }
  return entries[0]!;
}

/** Builds a KnownAddress from this repository's own label data, in the same
 *  shape the curated registry and PublicAML both use, so it merges into the
 *  existing attribution/graph/scoring path with no other code change. */
export function toKnownAddressFromPublicLabel(entries: PublicLabelEntry[], chain: LiveChain): KnownAddress {
  const best = pickBest(entries);
  const corrected = correctRoleByName({
    name: best.label,
    type: categoryToEntityType(best.category),
    role: categoryToRole(best.category),
  });
  return {
    name: best.label,
    entityId: `public-label:${best.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)}`,
    type: corrected.type,
    role: corrected.role,
    // Community-contributed label with no aml_score of its own: use the
    // category baseline (not a measurement) rather than a flat 85/55.
    risk: categoryBaselineRisk(corrected.type),
    // Only exchanges/VASPs get PARTIAL KYC; everything else holds none.
    kyc: kycForType(corrected.type),
    source: `Public label repository (${best.source})`,
    confidence: entries.length > 1 ? "high" : "medium",
    chain,
  };
}
