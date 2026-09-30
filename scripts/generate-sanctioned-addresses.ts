#!/usr/bin/env bun
/**
 * Syncs OFAC/EU/Israel/Japan/France-sanctioned crypto-wallet addresses from
 * OpenSanctions' bulk data delivery service into
 * src/lib/intel/sanctioned-addresses.generated.ts, which known-addresses.ts
 * loads as the independent "curated registry" layer that hardRegistryHits()
 * (build.ts) checks regardless of what PublicAML's own coverage does or
 * doesn't include — see the doc comment on hardRegistryHits() for why that
 * independence matters.
 *
 * Run:
 *   OPENSANCTIONS_BULK_TOKEN=your_token bun run scripts/generate-sanctioned-addresses.ts
 *
 * Requires a bulk data delivery token (not the 50/month matching-API key) —
 * see https://www.opensanctions.org/docs/bulk/delivery-service/. Free for
 * non-commercial use; OpenSanctions asks that commercial use get a data
 * license (see their bulk-data docs) — worth keeping in mind if this project
 * goes past the hackathon.
 *
 * Deliberately pulls from a short list of SMALL, crypto-wallet-focused
 * OpenSanctions datasets rather than their full multi-hundred-thousand-entity
 * "default" collection — verified against
 * https://www.opensanctions.org/search/?scope=default&schema=CryptoWallet
 * on 2026-09-21. Re-check that page occasionally in case they add/rename a
 * crypto-wallet dataset.
 */

const TOKEN = process.env["OPENSANCTIONS_BULK_TOKEN"];
if (!TOKEN) {
  console.error("Set OPENSANCTIONS_BULK_TOKEN before running this script.");
  console.error("Example: OPENSANCTIONS_BULK_TOKEN=bulk_xxx bun run scripts/generate-sanctioned-addresses.ts");
  process.exit(1);
}

const DATASETS = [
  "ransomwhere", // ransomwhe.re ransomware payment addresses
  "il_mod_crypto", // Israel Ministry of Defence sanctioned crypto wallets
  "us_ofac_sdn", // US OFAC Specially Designated Nationals list
  "us_fbi_lazarus_crypto", // US FBI Lazarus Group (DPRK) crypto wallets
  "jp_mof_sanctions", // Japan Ministry of Finance sanctions list
  "fr_tresor_gels_avoir", // French Trésor asset-freeze list
];

/**
 * Every entry used to get a flat risk of 95 regardless of dataset — a
 * ransomware payment address and a DPRK state-sponsored hacking group wallet
 * scored identically, which discards real severity information the dataset
 * choice itself already encodes. This grades risk per dataset instead:
 *
 *  - us_fbi_lazarus_crypto: DPRK state-sponsored APT with a WMD-proliferation
 *    financing nexus (Lazarus Group) — the most severe designation here.
 *  - il_mod_crypto / fr_tresor_gels_avoir: government terrorism-financing
 *    asset-freeze designations.
 *  - us_ofac_sdn: OFAC's SDN list spans many program types (terrorism,
 *    proliferation, narcotics, cybercrime, etc. all mixed together) — kept at
 *    the level the whole registry used to sit at, since it's not reliably
 *    separable by program from the bulk feed alone.
 *  - jp_mof_sanctions: state-level economic sanctions, generally a narrower
 *    financial-conduct nexus than a terrorism/proliferation designation.
 *  - ransomwhere: a crowd-sourced ransomware-payment tracker, not a
 *    government designation — still severe financial crime, scored a step
 *    below the government-designated datasets to reflect that difference in
 *    evidentiary authority.
 *
 * This is a per-dataset starting heuristic, not a claim that every address
 * within a dataset carries identical severity — OpenSanctions doesn't expose
 * a reliable per-entity program/topic breakdown in this bulk feed to grade
 * more finely than that.
 */
const DATASET_RISK: Record<string, number> = {
  us_fbi_lazarus_crypto: 99,
  il_mod_crypto: 97,
  fr_tresor_gels_avoir: 96,
  us_ofac_sdn: 95,
  jp_mof_sanctions: 93,
  ransomwhere: 90,
};

// OpenSanctions' CryptoWallet.currency values -> this app's Chain names
// (only chains MUDRA_TRACE actually traces; anything else is skipped rather
// than mis-tagged onto the wrong chain). Verified against real API output —
// values are capitalized English names ("Bitcoin", "Ethereum", "BSC", ...),
// not lowercase tickers, so this maps on the exact strings, not substrings.
const CURRENCY_TO_CHAIN: Record<string, string> = {
  // Full-name form — confirmed against us_fbi_lazarus_crypto's real output.
  Bitcoin: "Bitcoin",
  Ethereum: "Ethereum",
  BSC: "BNB Chain",
  Polygon: "Polygon",
  Tron: "Tron",
  Solana: "Solana",
  // Ticker-symbol form — every OTHER dataset (ransomwhere, il_mod_crypto,
  // us_ofac_sdn, jp_mof_sanctions, fr_tresor_gels_avoir) uses these instead,
  // confirmed against a real run's "unmapped currency" tally. `bitcoin`
  // (lowercase) shows up as its own distinct value from ransomwhere, not a
  // casing accident to normalise away — kept as a literal key rather than
  // lowercasing currencyRaw, so a currency value this table doesn't expect
  // fails safe (counted as unmapped) instead of silently matching something
  // it wasn't verified against.
  bitcoin: "Bitcoin",
  BTC: "Bitcoin",
  XBT: "Bitcoin", // ISO 4217-style ticker for Bitcoin, used by a few sources
  ETH: "Ethereum",
  TRX: "Tron",
  SOL: "Solana",
  BNB: "BNB Chain",
  // Deliberately NOT mapped: USDT/USDC (a stablecoin ticker alone doesn't
  // say which chain it was issued on — could be ERC20/TRC20/BEP20/SPL — so
  // guessing would risk tagging an address on the wrong chain, which is
  // worse than leaving it unattributed). Also not mapped: every ticker for
  // a chain MUDRA_TRACE doesn't trace at all (LTC, XMR, DOGE, BCH, ZEC,
  // DASH, XRP, ADA, ARB, etc.) — correctly skipped, not a bug.
};

interface FtmEntity {
  id: string;
  caption?: string;
  schema: string;
  properties?: Record<string, string[]>;
}

interface Group {
  name: string;
  risk: number;
  /** Every dataset this holder's addresses were found in, in first-seen order. */
  datasets: Set<string>;
  addresses: Set<string>;
}

async function fetchDataset(name: string): Promise<FtmEntity[]> {
  const url = `https://delivery.opensanctions.com/datasets/latest/${name}/entities.ftm.json`;
  const res = await fetch(url, { headers: { Authorization: `Token ${TOKEN}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const out: FtmEntity[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as FtmEntity);
    } catch {
      // skip a malformed line rather than aborting the whole dataset
    }
  }
  return out;
}

async function main() {
  // Keyed by holder name only — SanctionedAddressGroup has no chain field
  // (known-addresses.ts loads it into one chain-agnostic address->KnownAddress
  // map), so a holder's BTC + ETH + BSC wallets all merge into one group.
  const groups = new Map<string, Group>();
  let totalWallets = 0;
  let skippedNoChain = 0;
  let skippedNoAddress = 0;
  // DIAGNOSTIC: see the comment where this is populated below.
  const unmappedCurrencies = new Map<string, number>();

  for (const dataset of DATASETS) {
    process.stdout.write(`Fetching ${dataset}... `);
    let entities: FtmEntity[];
    try {
      entities = await fetchDataset(dataset);
    } catch (e) {
      console.log(`FAILED (${e instanceof Error ? e.message : e})`);
      continue;
    }

    // First pass: every entity's own caption, by id — a CryptoWallet's
    // `holder` property points at one of these ids (usually the Person /
    // Organization / Sanction entity that actually has a human name; the
    // wallet's own caption is just its address, not a name).
    const captionById = new Map<string, string>();
    for (const e of entities) {
      if (e.caption) captionById.set(e.id, e.caption);
    }

    let datasetWallets = 0;
    for (const e of entities) {
      if (e.schema !== "CryptoWallet") continue;
      datasetWallets += 1;

      const address = e.properties?.["publicKey"]?.[0];
      if (!address) {
        skippedNoAddress += 1;
        continue;
      }
      const currencyRaw = e.properties?.["currency"]?.[0];
      const chain = currencyRaw ? CURRENCY_TO_CHAIN[currencyRaw] : undefined;
      if (!chain) {
        skippedNoChain += 1;
        // DIAGNOSTIC: tally the actual currency values we're failing to map,
        // so a single run tells us what CURRENCY_TO_CHAIN is missing instead
        // of guessing blind. Remove this block once the mapping is complete.
        const key = currencyRaw ?? "(missing currency property)";
        unmappedCurrencies.set(key, (unmappedCurrencies.get(key) ?? 0) + 1);
        continue; // a chain we don't trace, or a currency label we don't recognise
      }

      const holderId = e.properties?.["holder"]?.[0];
      const holderName = (holderId && captionById.get(holderId)) || e.caption || dataset;

      const datasetRisk = DATASET_RISK[dataset] ?? 95;
      let g = groups.get(holderName);
      if (!g) {
        g = {
          name: holderName,
          risk: datasetRisk,
          datasets: new Set([dataset]),
          addresses: new Set(),
        };
        groups.set(holderName, g);
      } else {
        // Same holder designated in more than one dataset (e.g. both a
        // generic OFAC SDN entry and a Lazarus-specific listing) — take the
        // more severe rating across every dataset that named them, and keep
        // a record of all of them rather than silently keeping whichever
        // dataset happened to be processed first.
        g.datasets.add(dataset);
        g.risk = Math.max(g.risk, datasetRisk);
      }
      g.addresses.add(address);
      totalWallets += 1;
    }
    console.log(`${datasetWallets} wallet entities (${entities.length} total)`);
  }

  console.log(
    `\n${totalWallets} sanctioned wallet addresses across ${groups.size} named entities.` +
      (skippedNoChain ? ` ${skippedNoChain} skipped (unsupported/unrecognised chain).` : "") +
      (skippedNoAddress ? ` ${skippedNoAddress} skipped (no address).` : ""),
  );

  if (unmappedCurrencies.size) {
    console.log("\nUnmapped currency values (add these to CURRENCY_TO_CHAIN), by frequency:");
    for (const [cur, count] of [...unmappedCurrencies.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${count}\t${JSON.stringify(cur)}`);
    }
  }

  if (totalWallets === 0) {
    console.error("Zero addresses collected — refusing to overwrite the existing generated file with an empty one.");
    process.exit(1);
  }

  const lines: string[] = [];
  lines.push("// AUTO-GENERATED by scripts/generate-sanctioned-addresses.ts — do not hand-edit.");
  lines.push("// Source: OpenSanctions bulk data (https://www.opensanctions.org), datasets:");
  lines.push(`// ${DATASETS.join(", ")}`);
  lines.push(`// Regenerated: ${new Date().toISOString().slice(0, 10)}`);
  // The output file lives at src/lib/intel/sanctioned-addresses.generated.ts
  // — a plain "./known-addresses-types" import, NOT a path relative to this
  // script's own location in scripts/. (The first generated version of this
  // file shipped with the wrong path and would have broken the whole app's
  // build — caught by inspecting the generated output, not by this script's
  // own compile check, since a string literal written into a template isn't
  // type-checked by tsc here.)
  lines.push('import type { SanctionedAddressGroup } from "./known-addresses-types";');
  lines.push("");
  lines.push("export const SANCTIONED_GROUPS: SanctionedAddressGroup[] = [");
  for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const note = `OpenSanctions bulk data (${[...g.datasets].join(", ")})`;
    lines.push("  {");
    lines.push(
      `    info: { name: ${JSON.stringify(g.name)}, type: "Sanctioned", risk: ${g.risk}, note: ${JSON.stringify(note)} },`,
    );
    lines.push(`    addresses: [${[...g.addresses].map((a) => JSON.stringify(a)).join(", ")}],`);
    lines.push("  },");
  }
  lines.push("];");

  const outPath = new URL("../src/lib/intel/sanctioned-addresses.generated.ts", import.meta.url);
  await Bun.write(outPath, lines.join("\n") + "\n");
  console.log(`Wrote ${outPath.pathname}`);
}

main();
