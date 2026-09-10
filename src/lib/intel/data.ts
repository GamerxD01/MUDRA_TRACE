import type {
  Alert,
  Attribution,
  CaseGraph,
  Chain,
  Entity,
  FeedEvent,
  Investigation,
  Transaction,
  VaspRequest,
  Wallet,
} from "./types";

export const CHAINS: Chain[] = [
  "Bitcoin",
  "Ethereum",
  "Tron",
  "BNB Chain",
  "Solana",
  "Polygon",
];

export const CHAIN_ASSET: Record<Chain, string> = {
  Bitcoin: "BTC",
  Ethereum: "ETH",
  Tron: "TRX",
  "BNB Chain": "BNB",
  Solana: "SOL",
  Polygon: "MATIC",
};

/* ------------------------------------------------------------------ */
/* Entities                                                            */
/* ------------------------------------------------------------------ */

export const mockEntities: Entity[] = [
  {
    id: "binance",
    name: "Binance",
    type: "VASP",
    chains: ["Ethereum", "BNB Chain", "Tron", "Bitcoin", "Polygon"],
    jurisdiction: "Global / MiCA registered",
    addresses: 41283,
    hotWallets: 24,
    depositWallets: 40917,
    coldWallets: 12,
    incomingUsd: 184_200_000,
    outgoingUsd: 176_400_000,
    risk: 21,
    firstSeen: "2017-07-14",
    lastSeen: "2026-09-10",
    kyc: "STRONG",
    notes:
      "Responsive to lawful requests via dedicated LEA portal. Median disclosure turnaround 4 days.",
  },
  {
    id: "okx",
    name: "OKX",
    type: "VASP",
    chains: ["Ethereum", "Tron", "Bitcoin", "Solana"],
    jurisdiction: "Seychelles / EU branch",
    addresses: 22740,
    hotWallets: 18,
    depositWallets: 22610,
    coldWallets: 9,
    incomingUsd: 92_100_000,
    outgoingUsd: 88_800_000,
    risk: 28,
    firstSeen: "2018-02-02",
    lastSeen: "2026-09-10",
    kyc: "STRONG",
    notes: "Requires MLAT for non-emergency disclosure in some jurisdictions.",
  },
  {
    id: "kraken",
    name: "Kraken",
    type: "VASP",
    chains: ["Bitcoin", "Ethereum", "Polygon"],
    jurisdiction: "United States (FinCEN MSB)",
    addresses: 15920,
    hotWallets: 11,
    depositWallets: 15870,
    coldWallets: 8,
    incomingUsd: 61_500_000,
    outgoingUsd: 58_200_000,
    risk: 18,
    firstSeen: "2015-05-20",
    lastSeen: "2026-09-09",
    kyc: "STRONG",
    notes: "Strong KYC posture, maintains 7-year record retention.",
  },
  {
    id: "huobi",
    name: "HTX",
    type: "Exchange",
    chains: ["Tron", "Ethereum", "BNB Chain"],
    jurisdiction: "Seychelles",
    addresses: 9840,
    hotWallets: 9,
    depositWallets: 9800,
    coldWallets: 5,
    incomingUsd: 34_800_000,
    outgoingUsd: 33_100_000,
    risk: 44,
    firstSeen: "2016-11-03",
    lastSeen: "2026-09-08",
    kyc: "PARTIAL",
    notes: "Historic exposure to high-risk OTC desks.",
  },
  {
    id: "tornado",
    name: "Anonymity Pool T-100",
    type: "Mixer",
    chains: ["Ethereum", "Polygon"],
    jurisdiction: "Non-custodial / sanctioned analogue",
    addresses: 640,
    hotWallets: 0,
    depositWallets: 0,
    coldWallets: 0,
    incomingUsd: 12_400_000,
    outgoingUsd: 12_100_000,
    risk: 97,
    firstSeen: "2020-01-11",
    lastSeen: "2026-09-10",
    kyc: "NONE",
    notes: "Fixed-denomination mixing pool. Interaction is a hard risk signal.",
  },
  {
    id: "chainbridge",
    name: "OrbitBridge",
    type: "Bridge",
    chains: ["Ethereum", "BNB Chain", "Tron", "Polygon"],
    jurisdiction: "Protocol / unincorporated",
    addresses: 74,
    hotWallets: 6,
    depositWallets: 0,
    coldWallets: 0,
    incomingUsd: 55_600_000,
    outgoingUsd: 54_900_000,
    risk: 63,
    firstSeen: "2021-06-30",
    lastSeen: "2026-09-10",
    kyc: "NONE",
    notes: "Frequently used for chain-hopping after theft events.",
  },
  {
    id: "otc-nexus",
    name: "Nexus OTC Desk",
    type: "OTC",
    chains: ["Tron", "Ethereum"],
    jurisdiction: "Unknown",
    addresses: 212,
    hotWallets: 4,
    depositWallets: 30,
    coldWallets: 2,
    incomingUsd: 7_900_000,
    outgoingUsd: 7_400_000,
    risk: 81,
    firstSeen: "2022-04-18",
    lastSeen: "2026-09-07",
    kyc: "NONE",
    notes: "Suspected settlement layer for investment fraud proceeds.",
  },
  {
    id: "lockbit-affil",
    name: "Ransom Affiliate Cluster R-19",
    type: "Ransomware",
    chains: ["Bitcoin"],
    jurisdiction: "Attributed: Eastern Europe",
    addresses: 138,
    hotWallets: 0,
    depositWallets: 0,
    coldWallets: 0,
    incomingUsd: 4_600_000,
    outgoingUsd: 4_300_000,
    risk: 99,
    firstSeen: "2023-02-09",
    lastSeen: "2026-09-05",
    kyc: "NONE",
    notes: "Payment addresses rotate per victim; consolidation within 72h.",
  },
  {
    id: "darknet-agora",
    name: "Agora II Marketplace",
    type: "Darknet",
    chains: ["Bitcoin"],
    jurisdiction: "Tor hidden service",
    addresses: 3120,
    hotWallets: 2,
    depositWallets: 0,
    coldWallets: 1,
    incomingUsd: 9_200_000,
    outgoingUsd: 8_800_000,
    risk: 96,
    firstSeen: "2024-01-22",
    lastSeen: "2026-09-06",
    kyc: "NONE",
    notes: "Escrow wallets cash out via Eastern European OTC brokers.",
  },
  {
    id: "unknown",
    name: "Unattributed Cluster",
    type: "Unknown",
    chains: ["Ethereum", "Tron", "Bitcoin"],
    jurisdiction: "Unknown",
    addresses: 1,
    hotWallets: 0,
    depositWallets: 0,
    coldWallets: 0,
    incomingUsd: 0,
    outgoingUsd: 0,
    risk: 55,
    firstSeen: "2026-08-01",
    lastSeen: "2026-09-10",
    kyc: "NONE",
    notes: "No attribution signals above threshold.",
  },
];

export const entityById = (id: string) =>
  mockEntities.find((e) => e.id === id) ?? mockEntities[mockEntities.length - 1]!;

/* ------------------------------------------------------------------ */
/* Deterministic pseudo-random helpers for synthetic ledger data       */
/* ------------------------------------------------------------------ */

function seeded(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const HEX = "0123456789abcdef";
function hexAddr(rand: () => number, len = 40, prefix = "0x") {
  let out = prefix;
  for (let i = 0; i < len; i++) out += HEX[Math.floor(rand() * 16)]!;
  return out;
}

export function shortAddr(a: string, head = 6, tail = 4) {
  if (!a) return "";
  if (a.length <= head + tail + 3) return a;
  return `${a.slice(0, head)}…${a.slice(-tail)}`;
}

/* ------------------------------------------------------------------ */
/* Graphs                                                              */
/* ------------------------------------------------------------------ */

const graph0142: CaseGraph = {
  nodes: [
    { id: "n0", label: "SUSPECT WALLET", sub: "0x28c6c062…1d60", kind: "suspect", chain: "Ethereum", risk: 87, x: 80, y: 260 },
    { id: "n1", label: "VICTIM INFLOW", sub: "0x7f19ab34…44e1", kind: "unknown", chain: "Ethereum", risk: 22, x: 80, y: 80 },
    { id: "n2", label: "INTERMEDIARY A", sub: "0x91b4de07…8a2c", kind: "intermediary", chain: "Ethereum", risk: 71, x: 320, y: 140 },
    { id: "n3", label: "INTERMEDIARY B", sub: "0x4d02ff9a…c710", kind: "intermediary", chain: "Ethereum", risk: 68, x: 320, y: 300 },
    { id: "n4", label: "INTERMEDIARY C", sub: "0xa17c5b20…3f8d", kind: "intermediary", chain: "Ethereum", risk: 64, x: 320, y: 450 },
    { id: "n5", label: "ANONYMITY POOL", sub: "T-100 pool", kind: "mixer", chain: "Ethereum", risk: 97, x: 560, y: 470 },
    { id: "n6", label: "DEPOSIT WALLET", sub: "0xd8f4a1c9…9b03", kind: "deposit", chain: "Ethereum", risk: 46, x: 600, y: 200 },
    { id: "n7", label: "ORBITBRIDGE", sub: "bridge router", kind: "bridge", chain: "Ethereum", risk: 63, x: 560, y: 340 },
    { id: "n8", label: "BINANCE", sub: "VASP hot wallet", kind: "vasp", chain: "Ethereum", risk: 21, x: 860, y: 200 },
    { id: "n9", label: "HTX", sub: "exchange deposit", kind: "vasp", chain: "Tron", risk: 44, x: 860, y: 400 },
  ],
  edges: [
    { id: "e0", from: "n1", to: "n0", amount: 4.2, asset: "ETH", usd: 14_720, txCount: 6, timestamp: "2026-09-10T09:12:00Z", risk: 30 },
    { id: "e1", from: "n0", to: "n2", amount: 2.4, asset: "ETH", usd: 8_430, txCount: 14, timestamp: "2026-09-10T09:18:00Z", risk: 62 },
    { id: "e2", from: "n0", to: "n3", amount: 1.1, asset: "ETH", usd: 3_860, txCount: 9, timestamp: "2026-09-10T09:19:00Z", risk: 58 },
    { id: "e3", from: "n0", to: "n4", amount: 0.7, asset: "ETH", usd: 2_450, txCount: 4, timestamp: "2026-09-10T09:21:00Z", risk: 55 },
    { id: "e4", from: "n2", to: "n6", amount: 2.35, asset: "ETH", usd: 8_240, txCount: 11, timestamp: "2026-09-10T09:41:00Z", risk: 44 },
    { id: "e5", from: "n3", to: "n6", amount: 1.02, asset: "ETH", usd: 3_570, txCount: 5, timestamp: "2026-09-10T09:44:00Z", risk: 41 },
    { id: "e6", from: "n3", to: "n7", amount: 0.6, asset: "ETH", usd: 2_100, txCount: 2, timestamp: "2026-09-10T09:31:00Z", risk: 66 },
    { id: "e7", from: "n4", to: "n5", amount: 0.65, asset: "ETH", usd: 2_280, txCount: 3, timestamp: "2026-09-10T09:36:00Z", risk: 94 },
    { id: "e8", from: "n6", to: "n8", amount: 3.37, asset: "ETH", usd: 11_810, txCount: 18, timestamp: "2026-09-10T10:03:00Z", risk: 24 },
    { id: "e9", from: "n7", to: "n9", amount: 2_060, asset: "USDT", usd: 2_060, txCount: 3, timestamp: "2026-09-10T09:47:00Z", risk: 58 },
  ],
  vaspPath: ["n0", "n2", "n6", "n8"],
};

const graph0137: CaseGraph = {
  nodes: [
    { id: "n0", label: "RANSOM ADDRESS", sub: "bc1q7x9…4kd2", kind: "suspect", chain: "Bitcoin", risk: 97, x: 80, y: 240 },
    { id: "n1", label: "PEEL HOP 1", sub: "bc1qa02…9911", kind: "intermediary", chain: "Bitcoin", risk: 82, x: 300, y: 140 },
    { id: "n2", label: "PEEL HOP 2", sub: "bc1qf7c…0d3a", kind: "intermediary", chain: "Bitcoin", risk: 80, x: 300, y: 340 },
    { id: "n3", label: "CONSOLIDATION", sub: "bc1qzz4…77b1", kind: "intermediary", chain: "Bitcoin", risk: 86, x: 540, y: 240 },
    { id: "n4", label: "DEPOSIT WALLET", sub: "bc1qk9m…5c40", kind: "deposit", chain: "Bitcoin", risk: 52, x: 760, y: 160 },
    { id: "n5", label: "OKX", sub: "VASP cluster", kind: "vasp", chain: "Bitcoin", risk: 28, x: 980, y: 160 },
    { id: "n6", label: "NEXUS OTC", sub: "broker wallet", kind: "otc", chain: "Bitcoin", risk: 81, x: 760, y: 360 },
  ],
  edges: [
    { id: "e0", from: "n0", to: "n1", amount: 1.85, asset: "BTC", usd: 118_400, txCount: 4, timestamp: "2026-09-04T21:10:00Z", risk: 88 },
    { id: "e1", from: "n0", to: "n2", amount: 0.94, asset: "BTC", usd: 60_100, txCount: 7, timestamp: "2026-09-04T21:48:00Z", risk: 84 },
    { id: "e2", from: "n1", to: "n3", amount: 1.8, asset: "BTC", usd: 115_200, txCount: 3, timestamp: "2026-09-05T02:04:00Z", risk: 79 },
    { id: "e3", from: "n2", to: "n3", amount: 0.9, asset: "BTC", usd: 57_600, txCount: 5, timestamp: "2026-09-05T02:31:00Z", risk: 77 },
    { id: "e4", from: "n3", to: "n4", amount: 2.4, asset: "BTC", usd: 153_600, txCount: 9, timestamp: "2026-09-05T06:12:00Z", risk: 55 },
    { id: "e5", from: "n3", to: "n6", amount: 0.28, asset: "BTC", usd: 17_900, txCount: 2, timestamp: "2026-09-05T06:44:00Z", risk: 83 },
    { id: "e6", from: "n4", to: "n5", amount: 2.4, asset: "BTC", usd: 153_600, txCount: 9, timestamp: "2026-09-05T07:02:00Z", risk: 30 },
  ],
  vaspPath: ["n0", "n1", "n3", "n4", "n5"],
};

const graph0129: CaseGraph = {
  nodes: [
    { id: "n0", label: "MARKET ESCROW", sub: "bc1qd44…21ff", kind: "suspect", chain: "Bitcoin", risk: 94, x: 80, y: 220 },
    { id: "n1", label: "VENDOR PAYOUT", sub: "bc1qmm3…8ac0", kind: "intermediary", chain: "Bitcoin", risk: 78, x: 320, y: 120 },
    { id: "n2", label: "VENDOR PAYOUT", sub: "bc1q1kd…b7e5", kind: "intermediary", chain: "Bitcoin", risk: 74, x: 320, y: 320 },
    { id: "n3", label: "DEPOSIT WALLET", sub: "bc1qpp8…41c9", kind: "deposit", chain: "Bitcoin", risk: 49, x: 600, y: 220 },
    { id: "n4", label: "KRAKEN", sub: "VASP cluster", kind: "vasp", chain: "Bitcoin", risk: 18, x: 860, y: 220 },
  ],
  edges: [
    { id: "e0", from: "n0", to: "n1", amount: 0.72, asset: "BTC", usd: 46_100, txCount: 12, timestamp: "2026-09-02T11:20:00Z", risk: 80 },
    { id: "e1", from: "n0", to: "n2", amount: 0.51, asset: "BTC", usd: 32_600, txCount: 8, timestamp: "2026-09-02T13:02:00Z", risk: 76 },
    { id: "e2", from: "n1", to: "n3", amount: 0.7, asset: "BTC", usd: 44_800, txCount: 6, timestamp: "2026-09-03T09:15:00Z", risk: 52 },
    { id: "e3", from: "n2", to: "n3", amount: 0.49, asset: "BTC", usd: 31_300, txCount: 4, timestamp: "2026-09-03T10:41:00Z", risk: 50 },
    { id: "e4", from: "n3", to: "n4", amount: 1.19, asset: "BTC", usd: 76_100, txCount: 10, timestamp: "2026-09-03T12:08:00Z", risk: 26 },
  ],
  vaspPath: ["n0", "n1", "n3", "n4"],
};

const graph0118: CaseGraph = {
  nodes: [
    { id: "n0", label: "SUSPECT WALLET", sub: "0x6b3e91aa…07c4", kind: "suspect", chain: "Ethereum", risk: 89, x: 70, y: 240 },
    { id: "n1", label: "ORBITBRIDGE", sub: "ETH → BNB", kind: "bridge", chain: "Ethereum", risk: 63, x: 300, y: 140 },
    { id: "n2", label: "BNB RELAY", sub: "0xbb27f1c0…5512", kind: "intermediary", chain: "BNB Chain", risk: 72, x: 520, y: 140 },
    { id: "n3", label: "DEX SWAP", sub: "BNB → USDT", kind: "defi", chain: "BNB Chain", risk: 58, x: 520, y: 330 },
    { id: "n4", label: "TRON RELAY", sub: "TQ8dR2…9nLp", kind: "intermediary", chain: "Tron", risk: 75, x: 760, y: 240 },
    { id: "n5", label: "DEPOSIT WALLET", sub: "TWc4Zp…1kQ7", kind: "deposit", chain: "Tron", risk: 51, x: 980, y: 160 },
    { id: "n6", label: "HTX", sub: "exchange", kind: "vasp", chain: "Tron", risk: 44, x: 1180, y: 160 },
  ],
  edges: [
    { id: "e0", from: "n0", to: "n1", amount: 18.4, asset: "ETH", usd: 64_400, txCount: 3, timestamp: "2026-08-28T14:02:00Z", risk: 70 },
    { id: "e1", from: "n1", to: "n2", amount: 112, asset: "BNB", usd: 63_800, txCount: 3, timestamp: "2026-08-28T14:07:00Z", risk: 68 },
    { id: "e2", from: "n2", to: "n3", amount: 112, asset: "BNB", usd: 63_500, txCount: 5, timestamp: "2026-08-28T14:13:00Z", risk: 60 },
    { id: "e3", from: "n3", to: "n4", amount: 63_200, asset: "USDT", usd: 63_200, txCount: 4, timestamp: "2026-08-28T14:20:00Z", risk: 74 },
    { id: "e4", from: "n4", to: "n5", amount: 62_900, asset: "USDT", usd: 62_900, txCount: 6, timestamp: "2026-08-28T14:27:00Z", risk: 55 },
    { id: "e5", from: "n5", to: "n6", amount: 62_900, asset: "USDT", usd: 62_900, txCount: 6, timestamp: "2026-08-28T14:33:00Z", risk: 40 },
  ],
  vaspPath: ["n0", "n1", "n2", "n4", "n5", "n6"],
};

const graph0104: CaseGraph = {
  nodes: [
    { id: "n0", label: "SUSPECT WALLET", sub: "TJ4cVb…7yQm", kind: "suspect", chain: "Tron", risk: 76, x: 90, y: 220 },
    { id: "n1", label: "UNKNOWN", sub: "TRf90k…2plX", kind: "unknown", chain: "Tron", risk: 61, x: 340, y: 130 },
    { id: "n2", label: "UNKNOWN", sub: "TKm11z…4cVe", kind: "unknown", chain: "Tron", risk: 59, x: 340, y: 320 },
    { id: "n3", label: "NEXUS OTC", sub: "broker", kind: "otc", chain: "Tron", risk: 81, x: 600, y: 220 },
    { id: "n4", label: "UNRESOLVED", sub: "no cluster match", kind: "unknown", chain: "Tron", risk: 55, x: 860, y: 220 },
  ],
  edges: [
    { id: "e0", from: "n0", to: "n1", amount: 41_200, asset: "USDT", usd: 41_200, txCount: 9, timestamp: "2026-08-14T08:12:00Z", risk: 62 },
    { id: "e1", from: "n0", to: "n2", amount: 22_800, asset: "USDT", usd: 22_800, txCount: 6, timestamp: "2026-08-14T08:44:00Z", risk: 58 },
    { id: "e2", from: "n1", to: "n3", amount: 40_900, asset: "USDT", usd: 40_900, txCount: 4, timestamp: "2026-08-14T11:02:00Z", risk: 79 },
    { id: "e3", from: "n2", to: "n3", amount: 22_500, asset: "USDT", usd: 22_500, txCount: 3, timestamp: "2026-08-14T11:35:00Z", risk: 77 },
    { id: "e4", from: "n3", to: "n4", amount: 60_100, asset: "USDT", usd: 60_100, txCount: 5, timestamp: "2026-08-15T04:10:00Z", risk: 66 },
  ],
  vaspPath: ["n0", "n1", "n3"],
};

/* ------------------------------------------------------------------ */
/* Investigations                                                      */
/* ------------------------------------------------------------------ */

export const mockCases: Investigation[] = [
  {
    id: "CASE-2026-0142",
    name: "Investment Fraud — Metro Cyber Cell",
    type: "Investment Fraud",
    primaryWallet: "0x28c6c06298d514db089934071355e5743bf21d60",
    chain: "Ethereum",
    risk: 91,
    vasp: "Binance",
    confidence: 94.7,
    status: "ATTRIBUTED",
    investigator: "Insp. R. Chandrasekhar",
    updated: "2026-09-10T12:43:08Z",
    opened: "2026-09-08T10:02:00Z",
    priority: "P1",
    fir: "FIR 214/2026",
    amountUsd: 128_400,
    summary:
      "Complainants transferred funds to a fraudulent trading platform. Proceeds were split across three intermediary wallets, partially routed through an anonymity pool, and consolidated into a deposit address belonging to a known VASP cluster.",
    notes: [
      {
        id: "n1",
        author: "Insp. R. Chandrasekhar",
        time: "2026-09-09T16:20:00Z",
        body: "Wallet appears connected to a fraudulent investment scheme reported under FIR 214/2026. Six complainants identified so far.",
      },
      {
        id: "n2",
        author: "SI A. Menon",
        time: "2026-09-10T11:05:00Z",
        body: "Deposit address 0xd8f4a1c9…9b03 shows exclusive forwarding to a single hot wallet — consistent with exchange deposit behaviour.",
      },
    ],
    typologies: [
      { id: "t1", name: "Layering", confidence: 96, severity: "HIGH", evidence: "3 intermediary wallets in 24 minutes", detail: "Outgoing value split immediately after receipt, then reconsolidated at a single deposit address." },
      { id: "t2", name: "Mixer Interaction", confidence: 91, severity: "CRITICAL", evidence: "0.65 ETH → Anonymity Pool T-100", detail: "Fixed-denomination deposit into a mixing pool at 09:36." },
      { id: "t3", name: "Structuring", confidence: 78, severity: "MEDIUM", evidence: "Transfers of 2.4 / 1.1 / 0.7 ETH", detail: "Value divided below typical monitoring thresholds before forwarding." },
      { id: "t4", name: "Bridge Obfuscation", confidence: 66, severity: "MEDIUM", evidence: "0.6 ETH → OrbitBridge → HTX", detail: "Partial cross-chain leg used to fragment the trail." },
    ],
    riskProfile: {
      score: 87,
      band: "HIGH",
      categories: [
        { name: "Transaction Risk", score: 82 },
        { name: "Entity Risk", score: 91 },
        { name: "Behavioural Risk", score: 78 },
        { name: "Network Risk", score: 74 },
        { name: "Counterparty Risk", score: 88 },
        { name: "Laundering Risk", score: 93 },
        { name: "Cross-Chain Risk", score: 61 },
      ],
      factors: [
        { points: 25, reason: "Mixer interaction", category: "Laundering Risk" },
        { points: 18, reason: "Rapid cross-chain movement", category: "Cross-Chain Risk" },
        { points: 15, reason: "High-risk counterparty", category: "Counterparty Risk" },
        { points: 12, reason: "Structuring pattern", category: "Behavioural Risk" },
        { points: 10, reason: "Unknown intermediary wallets", category: "Network Risk" },
        { points: 7, reason: "High-value transfers", category: "Transaction Risk" },
      ],
    },
    crossChain: [
      { time: "2026-09-10T09:31:00Z", from: "Ethereum", to: "BNB Chain", bridge: "OrbitBridge", asset: "ETH → BNB", amount: 0.6, usd: 2_100, destination: "0xbb27f1c0…5512", risk: 66 },
      { time: "2026-09-10T09:44:00Z", from: "BNB Chain", to: "Tron", bridge: "OrbitBridge", asset: "BNB → USDT", amount: 2_060, usd: 2_060, destination: "TWc4Zp…1kQ7", risk: 58 },
    ],
    timeline: [
      { date: "10 SEP 2026", time: "09:12", title: "Suspect wallet receives 4.2 ETH", detail: "Inflow from complainant-linked address 0x7f19ab34…44e1", kind: "flow" },
      { date: "10 SEP 2026", time: "09:18", title: "Funds split into 3 intermediary wallets", detail: "2.4 / 1.1 / 0.7 ETH", kind: "flow" },
      { date: "10 SEP 2026", time: "09:31", title: "Bridge interaction detected", detail: "0.6 ETH routed to OrbitBridge", kind: "detection" },
      { date: "10 SEP 2026", time: "09:36", title: "Mixer deposit detected", detail: "0.65 ETH into Anonymity Pool T-100", kind: "alert" },
      { date: "10 SEP 2026", time: "09:42", title: "Funds converted to USDT", detail: "DEX swap on BNB Chain", kind: "flow" },
      { date: "10 SEP 2026", time: "09:47", title: "USDT moved to TRON", detail: "Destination TWc4Zp…1kQ7", kind: "flow" },
      { date: "10 SEP 2026", time: "10:03", title: "Funds reach exchange deposit cluster", detail: "3.37 ETH → Binance deposit address", kind: "detection" },
      { date: "10 SEP 2026", time: "10:04", title: "VASP attribution generated", detail: "Binance @ 94.7% confidence, 2 hops", kind: "system" },
      { date: "10 SEP 2026", time: "10:05", title: "Investigator notified", detail: "Case escalated to P1", kind: "system" },
    ],
    graph: graph0142,
    attributions: [],
  },
  {
    id: "CASE-2026-0137",
    name: "Ransomware Payment — District Hospital",
    type: "Ransomware Payment",
    primaryWallet: "bc1q7x9m4d0saq2yvhrpz08tq5w3ncr6ljv94kd2",
    chain: "Bitcoin",
    risk: 97,
    vasp: "OKX",
    confidence: 88.4,
    status: "REQUEST SENT",
    investigator: "DSP K. Iyer",
    updated: "2026-09-09T18:12:00Z",
    opened: "2026-09-05T07:40:00Z",
    priority: "P1",
    fir: "FIR 198/2026",
    amountUsd: 178_500,
    summary:
      "Ransom payment of 2.79 BTC traced through a peel chain and rapid consolidation into an OKX deposit cluster within nine hours of payment.",
    notes: [
      { id: "n1", author: "DSP K. Iyer", time: "2026-09-06T09:11:00Z", body: "Victim confirmed single payment on 04 Sep at 21:04 IST. Negotiation transcript preserved." },
    ],
    typologies: [
      { id: "t1", name: "Peel Chain", confidence: 94, severity: "HIGH", evidence: "7 partial transfers of decreasing value", detail: "Classic peel behaviour with change outputs retained by the actor." },
      { id: "t2", name: "Rapid Consolidation", confidence: 89, severity: "HIGH", evidence: "2 branches merged in 27 minutes", detail: "Both peel branches converge at bc1qzz4…77b1." },
      { id: "t3", name: "Exchange Hopping", confidence: 61, severity: "MEDIUM", evidence: "Secondary flow to OTC broker", detail: "0.28 BTC diverted to Nexus OTC Desk." },
    ],
    riskProfile: {
      score: 97,
      band: "CRITICAL",
      categories: [
        { name: "Transaction Risk", score: 92 },
        { name: "Entity Risk", score: 99 },
        { name: "Behavioural Risk", score: 94 },
        { name: "Network Risk", score: 81 },
        { name: "Counterparty Risk", score: 96 },
        { name: "Laundering Risk", score: 90 },
        { name: "Cross-Chain Risk", score: 24 },
      ],
      factors: [
        { points: 30, reason: "Ransomware affiliate cluster match", category: "Entity Risk" },
        { points: 22, reason: "Peel chain structuring", category: "Behavioural Risk" },
        { points: 18, reason: "High-value single transfer", category: "Transaction Risk" },
        { points: 15, reason: "OTC broker exposure", category: "Counterparty Risk" },
        { points: 12, reason: "Consolidation within 12 hours", category: "Laundering Risk" },
      ],
    },
    crossChain: [],
    timeline: [
      { date: "04 SEP 2026", time: "21:04", title: "Ransom payment received", detail: "2.79 BTC to bc1q7x9m…4kd2", kind: "flow" },
      { date: "04 SEP 2026", time: "21:10", title: "Peel chain initiated", detail: "1.85 BTC forwarded, change retained", kind: "flow" },
      { date: "05 SEP 2026", time: "02:31", title: "Branches consolidated", detail: "2.70 BTC at bc1qzz4…77b1", kind: "detection" },
      { date: "05 SEP 2026", time: "07:02", title: "Deposit into OKX cluster", detail: "2.40 BTC across 9 transactions", kind: "detection" },
      { date: "09 SEP 2026", time: "18:12", title: "Disclosure request dispatched", detail: "Request REQ-2026-0091 sent to OKX", kind: "system" },
    ],
    graph: graph0137,
    attributions: [],
  },
  {
    id: "CASE-2026-0129",
    name: "Darknet Proceeds — Narcotics Wing",
    type: "Darknet Proceeds",
    primaryWallet: "bc1qd44xkl0zqt7mv9r2yy3psn8fh6ea0cw21ff",
    chain: "Bitcoin",
    risk: 94,
    vasp: "Kraken",
    confidence: 81.2,
    status: "UNDER REVIEW",
    investigator: "Insp. S. Devi",
    updated: "2026-09-08T15:22:00Z",
    opened: "2026-09-02T09:30:00Z",
    priority: "P2",
    fir: "FIR 176/2026",
    amountUsd: 78_700,
    summary:
      "Marketplace escrow wallet paying two vendor addresses that cash out through a single Kraken deposit address with strong cluster co-spend evidence.",
    notes: [
      { id: "n1", author: "Insp. S. Devi", time: "2026-09-07T12:00:00Z", body: "Vendor payout timing correlates with marketplace order dispatch logs seized on 02 Sep." },
    ],
    typologies: [
      { id: "t1", name: "Layering", confidence: 84, severity: "HIGH", evidence: "Two vendor hops before cash-out", detail: "Short but consistent layering pattern across 20 transactions." },
      { id: "t2", name: "Rapid Consolidation", confidence: 72, severity: "MEDIUM", evidence: "1.19 BTC merged at one deposit address", detail: "Both vendor branches converge within 90 minutes." },
    ],
    riskProfile: {
      score: 94,
      band: "CRITICAL",
      categories: [
        { name: "Transaction Risk", score: 76 },
        { name: "Entity Risk", score: 96 },
        { name: "Behavioural Risk", score: 82 },
        { name: "Network Risk", score: 70 },
        { name: "Counterparty Risk", score: 91 },
        { name: "Laundering Risk", score: 79 },
        { name: "Cross-Chain Risk", score: 12 },
      ],
      factors: [
        { points: 32, reason: "Darknet marketplace escrow match", category: "Entity Risk" },
        { points: 20, reason: "Vendor payout pattern", category: "Behavioural Risk" },
        { points: 18, reason: "High-risk counterparties", category: "Counterparty Risk" },
        { points: 14, reason: "Repeated deposit reuse", category: "Network Risk" },
        { points: 10, reason: "Consistent value bands", category: "Transaction Risk" },
      ],
    },
    crossChain: [],
    timeline: [
      { date: "02 SEP 2026", time: "11:20", title: "Escrow release to vendor A", detail: "0.72 BTC across 12 transactions", kind: "flow" },
      { date: "02 SEP 2026", time: "13:02", title: "Escrow release to vendor B", detail: "0.51 BTC across 8 transactions", kind: "flow" },
      { date: "03 SEP 2026", time: "12:08", title: "Cash-out to Kraken deposit", detail: "1.19 BTC", kind: "detection" },
      { date: "08 SEP 2026", time: "15:22", title: "Attribution under supervisory review", detail: "Confidence 81.2%", kind: "system" },
    ],
    graph: graph0129,
    attributions: [],
  },
  {
    id: "CASE-2026-0118",
    name: "Cross-Chain Laundering — Economic Offences",
    type: "Cross-Chain Laundering",
    primaryWallet: "0x6b3e91aa5f0c27dd1e40b9c82a4fd7350be207c4",
    chain: "Ethereum",
    chainPath: "Ethereum → BNB Chain → Tron",
    risk: 89,
    vasp: "HTX",
    confidence: 69.5,
    status: "ANALYZING",
    investigator: "SI A. Menon",
    updated: "2026-09-07T10:44:00Z",
    opened: "2026-08-28T14:00:00Z",
    priority: "P2",
    fir: "FIR 151/2026",
    amountUsd: 64_400,
    summary:
      "18.4 ETH moved through a bridge to BNB Chain, swapped to USDT, hopped to Tron and deposited at HTX in 31 minutes — textbook chain hopping.",
    notes: [
      { id: "n1", author: "SI A. Menon", time: "2026-09-01T08:15:00Z", body: "Entire laundering sequence completed in 31 minutes, indicating automated scripting." },
    ],
    typologies: [
      { id: "t1", name: "Chain Hopping", confidence: 92, severity: "HIGH", evidence: "ETH → BNB → TRON", detail: "Three networks traversed in under 25 minutes." },
      { id: "t2", name: "Bridge Obfuscation", confidence: 87, severity: "HIGH", evidence: "OrbitBridge router used twice", detail: "Bridge hides one-to-one value correspondence across chains." },
      { id: "t3", name: "Exchange Hopping", confidence: 58, severity: "MEDIUM", evidence: "Deposit at HTX after DEX swap", detail: "Partial-KYC venue selected as exit point." },
    ],
    riskProfile: {
      score: 89,
      band: "HIGH",
      categories: [
        { name: "Transaction Risk", score: 74 },
        { name: "Entity Risk", score: 66 },
        { name: "Behavioural Risk", score: 88 },
        { name: "Network Risk", score: 79 },
        { name: "Counterparty Risk", score: 71 },
        { name: "Laundering Risk", score: 86 },
        { name: "Cross-Chain Risk", score: 97 },
      ],
      factors: [
        { points: 28, reason: "Three-chain hop in 31 minutes", category: "Cross-Chain Risk" },
        { points: 22, reason: "Bridge obfuscation", category: "Laundering Risk" },
        { points: 16, reason: "Automated transfer cadence", category: "Behavioural Risk" },
        { points: 13, reason: "Partial-KYC exit venue", category: "Counterparty Risk" },
        { points: 10, reason: "Unknown relay wallets", category: "Network Risk" },
      ],
    },
    crossChain: [
      { time: "2026-08-28T14:02:00Z", from: "Ethereum", to: "BNB Chain", bridge: "OrbitBridge", asset: "ETH → BNB", amount: 18.4, usd: 64_400, destination: "0xbb27f1c0…5512", risk: 70 },
      { time: "2026-08-28T14:13:00Z", from: "BNB Chain", to: "BNB Chain", bridge: "DEX Router", asset: "BNB → USDT", amount: 112, usd: 63_500, destination: "0xbb27f1c0…5512", risk: 60 },
      { time: "2026-08-28T14:20:00Z", from: "BNB Chain", to: "Tron", bridge: "OrbitBridge", asset: "USDT", amount: 63_200, usd: 63_200, destination: "TQ8dR2…9nLp", risk: 74 },
      { time: "2026-08-28T14:27:00Z", from: "Tron", to: "Tron", bridge: "Direct", asset: "USDT", amount: 62_900, usd: 62_900, destination: "TWc4Zp…1kQ7", risk: 55 },
    ],
    timeline: [
      { date: "28 AUG 2026", time: "14:02", title: "18.4 ETH sent to OrbitBridge", detail: "Source wallet 0x6b3e91aa…07c4", kind: "flow" },
      { date: "28 AUG 2026", time: "14:07", title: "112 BNB received on BNB Chain", detail: "Relay wallet 0xbb27f1c0…5512", kind: "flow" },
      { date: "28 AUG 2026", time: "14:13", title: "Swapped to USDT on DEX", detail: "Value preserved at ~$63.5K", kind: "flow" },
      { date: "28 AUG 2026", time: "14:20", title: "Bridged to Tron", detail: "63,200 USDT (TRC20)", kind: "detection" },
      { date: "28 AUG 2026", time: "14:33", title: "Deposited at HTX", detail: "Deposit wallet TWc4Zp…1kQ7", kind: "detection" },
    ],
    graph: graph0118,
    attributions: [],
  },
  {
    id: "CASE-2026-0104",
    name: "Unattributed Wallet — Mule Network Probe",
    type: "Unknown Wallet",
    primaryWallet: "TJ4cVb8nQx2ZmR7pKd3sYt5wLg9hFu7yQm",
    chain: "Tron",
    risk: 76,
    vasp: null,
    confidence: null,
    status: "NEW",
    investigator: "SI P. Rao",
    updated: "2026-09-06T08:05:00Z",
    opened: "2026-08-15T05:20:00Z",
    priority: "P3",
    fir: "FIR 133/2026",
    amountUsd: 64_000,
    summary:
      "USDT flows split to two unattributed wallets and settled through a suspected OTC broker. No exchange deposit cluster identified above the attribution threshold.",
    notes: [
      { id: "n1", author: "SI P. Rao", time: "2026-09-06T08:05:00Z", body: "No VASP proximity within 5 hops. Recommend continued monitoring and re-run after next data refresh." },
    ],
    typologies: [
      { id: "t1", name: "Structuring", confidence: 71, severity: "MEDIUM", evidence: "41.2K / 22.8K USDT split", detail: "Round-value splits below reporting thresholds." },
      { id: "t2", name: "Dormant Wallet Activation", confidence: 64, severity: "MEDIUM", evidence: "Inactive 14 months before 14 Aug", detail: "Wallet reactivated with a large inbound transfer." },
    ],
    riskProfile: {
      score: 76,
      band: "HIGH",
      categories: [
        { name: "Transaction Risk", score: 68 },
        { name: "Entity Risk", score: 58 },
        { name: "Behavioural Risk", score: 74 },
        { name: "Network Risk", score: 66 },
        { name: "Counterparty Risk", score: 84 },
        { name: "Laundering Risk", score: 70 },
        { name: "Cross-Chain Risk", score: 18 },
      ],
      factors: [
        { points: 24, reason: "Suspected OTC broker exposure", category: "Counterparty Risk" },
        { points: 18, reason: "Dormant wallet activation", category: "Behavioural Risk" },
        { points: 16, reason: "Unattributed downstream cluster", category: "Network Risk" },
        { points: 12, reason: "Round-value structuring", category: "Transaction Risk" },
      ],
    },
    crossChain: [],
    timeline: [
      { date: "14 AUG 2026", time: "08:12", title: "41,200 USDT forwarded", detail: "To unattributed wallet TRf90k…2plX", kind: "flow" },
      { date: "14 AUG 2026", time: "11:02", title: "OTC broker interaction", detail: "Nexus OTC Desk", kind: "detection" },
      { date: "15 AUG 2026", time: "04:10", title: "Trail ends at unresolved cluster", detail: "No VASP match above threshold", kind: "system" },
    ],
    graph: graph0104,
    attributions: [],
  },
];

/* ------------------------------------------------------------------ */
/* Attributions                                                        */
/* ------------------------------------------------------------------ */

export const mockAttributions: Attribution[] = [
  {
    caseId: "CASE-2026-0142",
    entityId: "binance",
    entityName: "Binance",
    confidence: 94.7,
    hops: 2,
    directDeposit: "YES",
    depositAddress: "0xd8f4a1c9c37e0b64a5f8d2e19b1740ac2f4a9b03",
    narrative:
      "3.37 ETH (72% of traced outflow) reached a single address that forwards exclusively to a Binance hot wallet within minutes of each receipt. The address participates in a 40,917-address deposit cluster observed since 2019 and shows no onward transfer to any non-Binance destination.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: true, detail: "Downstream hot wallet matches a verified Binance address set." },
      { label: "Graph Proximity", weight: 20, matched: true, detail: "Two hops from suspect wallet to deposit address." },
      { label: "Transaction Behavior", weight: 15, matched: true, detail: "Sweep-on-receipt pattern typical of exchange deposit addresses." },
      { label: "Address Cluster", weight: 15, matched: true, detail: "Co-spend clustering places the address inside a known deposit cluster." },
      { label: "Temporal Correlation", weight: 10, matched: true, detail: "Forwarding delay of 45–120 s matches Binance sweep cadence." },
      { label: "Historical Interaction", weight: 5, matched: true, detail: "Suspect wallet previously funded from the same VASP in March 2026." },
    ],
  },
  {
    caseId: "CASE-2026-0142",
    entityId: "okx",
    entityName: "OKX",
    confidence: 72.1,
    hops: 3,
    directDeposit: "POSSIBLE",
    depositAddress: "0x3ab90f1e7742cc85b0d914ee0f7a63c8be51d720",
    narrative:
      "A secondary branch reaches an address with partial OKX cluster overlap after three hops. Sweep behaviour is present but forwarding also occurs to two non-OKX destinations, weakening the deposit-address hypothesis.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: false, detail: "No verified OKX hot wallet immediately downstream." },
      { label: "Graph Proximity", weight: 20, matched: true, detail: "Three hops from suspect wallet." },
      { label: "Transaction Behavior", weight: 15, matched: true, detail: "Partial sweep pattern observed." },
      { label: "Address Cluster", weight: 15, matched: true, detail: "Weak co-spend link to an OKX-labelled cluster." },
      { label: "Temporal Correlation", weight: 10, matched: true, detail: "Forwarding timing consistent but noisier." },
      { label: "Historical Interaction", weight: 5, matched: false, detail: "No prior interaction on record." },
    ],
  },
  {
    caseId: "CASE-2026-0142",
    entityId: "kraken",
    entityName: "Kraken",
    confidence: 41.8,
    hops: 4,
    directDeposit: "NO",
    depositAddress: "0x9c41b6ef0a7d5f2384c1b70e5aa9d3f6721e0055",
    narrative:
      "Only a distant, low-value path reaches a Kraken-labelled address after four hops with an intermediary present after the candidate deposit address, which is inconsistent with direct-deposit behaviour.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: false, detail: "Address label is inherited, not directly verified." },
      { label: "Graph Proximity", weight: 20, matched: false, detail: "Four hops, below proximity threshold." },
      { label: "Transaction Behavior", weight: 15, matched: false, detail: "No sweep-on-receipt behaviour." },
      { label: "Address Cluster", weight: 15, matched: true, detail: "Loose cluster association only." },
      { label: "Temporal Correlation", weight: 10, matched: true, detail: "Weak timing correlation." },
      { label: "Historical Interaction", weight: 5, matched: false, detail: "None." },
    ],
  },
  {
    caseId: "CASE-2026-0137",
    entityId: "okx",
    entityName: "OKX",
    confidence: 88.4,
    hops: 3,
    directDeposit: "YES",
    depositAddress: "bc1qk9m2q0zz5t7dvxne80wa9r3lhcp2yfu5c40",
    narrative:
      "2.40 BTC consolidated at a single address that sweeps to a verified OKX hot wallet. Co-spend clustering places the address within OKX's deposit cluster with 9 matching transactions.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: true, detail: "Verified OKX hot wallet downstream." },
      { label: "Graph Proximity", weight: 20, matched: true, detail: "Three hops from the ransom address." },
      { label: "Transaction Behavior", weight: 15, matched: true, detail: "Immediate sweep after each deposit." },
      { label: "Address Cluster", weight: 15, matched: true, detail: "Co-spend cluster match confirmed." },
      { label: "Temporal Correlation", weight: 10, matched: false, detail: "Irregular sweep intervals." },
      { label: "Historical Interaction", weight: 5, matched: true, detail: "Affiliate cluster previously cashed out at OKX." },
    ],
  },
  {
    caseId: "CASE-2026-0129",
    entityId: "kraken",
    entityName: "Kraken",
    confidence: 81.2,
    hops: 2,
    directDeposit: "YES",
    depositAddress: "bc1qpp8v3nzk0lf7yq2xr49saw6ecm10tu41c9",
    narrative:
      "Both vendor branches deposit into one address that sweeps to a verified Kraken hot wallet. Deposit reuse across 10 transactions strengthens the cluster hypothesis.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: true, detail: "Kraken hot wallet verified downstream." },
      { label: "Graph Proximity", weight: 20, matched: true, detail: "Two hops from escrow wallet." },
      { label: "Transaction Behavior", weight: 15, matched: true, detail: "Deposit reuse across 10 transactions." },
      { label: "Address Cluster", weight: 15, matched: false, detail: "Cluster membership inferred, not confirmed." },
      { label: "Temporal Correlation", weight: 10, matched: true, detail: "Sweeps within 20 minutes of receipt." },
      { label: "Historical Interaction", weight: 5, matched: false, detail: "No prior interaction." },
    ],
  },
  {
    caseId: "CASE-2026-0118",
    entityId: "huobi",
    entityName: "HTX",
    confidence: 69.5,
    hops: 5,
    directDeposit: "POSSIBLE",
    depositAddress: "TWc4ZpR8kv3Xn0quE7saLd91mBj4t1kQ7",
    narrative:
      "Value equivalence across the bridge legs is strong, but the five-hop distance and cross-chain conversions reduce confidence. The terminal Tron address shows exchange deposit behaviour consistent with HTX.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: true, detail: "Terminal address forwards to an HTX-labelled wallet." },
      { label: "Graph Proximity", weight: 20, matched: false, detail: "Five hops across three chains." },
      { label: "Transaction Behavior", weight: 15, matched: true, detail: "Sweep-on-receipt observed on Tron leg." },
      { label: "Address Cluster", weight: 15, matched: true, detail: "Cluster overlap with HTX deposit set." },
      { label: "Temporal Correlation", weight: 10, matched: true, detail: "Bridge timings align within 7 minutes." },
      { label: "Historical Interaction", weight: 5, matched: false, detail: "None." },
    ],
  },
  {
    caseId: "CASE-2026-0104",
    entityId: "otc-nexus",
    entityName: "Nexus OTC Desk",
    confidence: 38.6,
    hops: 2,
    directDeposit: "NO",
    depositAddress: "TRf90kQ2b8xVn4mLd7suEc31paZ9t2plX",
    narrative:
      "Flows settle at a suspected OTC broker rather than a regulated VASP. No exchange deposit cluster was identified within five hops, so no lawful disclosure target can be recommended yet.",
    evidence: [
      { label: "Entity Match", weight: 35, matched: false, detail: "No regulated VASP downstream." },
      { label: "Graph Proximity", weight: 20, matched: true, detail: "Two hops to broker wallet." },
      { label: "Transaction Behavior", weight: 15, matched: false, detail: "No sweep behaviour." },
      { label: "Address Cluster", weight: 15, matched: true, detail: "Broker cluster association." },
      { label: "Temporal Correlation", weight: 10, matched: false, detail: "Irregular." },
      { label: "Historical Interaction", weight: 5, matched: false, detail: "None." },
    ],
  },
];

for (const c of mockCases) {
  c.attributions = mockAttributions
    .filter((a) => a.caseId === c.id)
    .sort((a, b) => b.confidence - a.confidence);
}

export const caseById = (id: string) => mockCases.find((c) => c.id === id);
export const demoCase = mockCases[0]!;

/* ------------------------------------------------------------------ */
/* Wallets                                                             */
/* ------------------------------------------------------------------ */

export const mockWallets: Wallet[] = [
  {
    address: demoCase.primaryWallet,
    chain: "Ethereum",
    label: "UNKNOWN WALLET",
    type: "Suspect",
    firstSeen: "2026-03-14T07:22:00Z",
    lastActive: "2026-09-10T10:03:00Z",
    totalReceived: 41.86,
    totalSent: 39.4,
    balance: 2.46,
    asset: "ETH",
    txCount: 1247,
    counterparties: 86,
    riskScore: 87,
    vaspProximityHops: 2,
    attributionConfidence: 94.7,
    entityId: "unknown",
  },
  {
    address: "0x91b4de07f5a1c2036ee8d4210b7ac9e5ad3c8a2c",
    chain: "Ethereum",
    label: "INTERMEDIARY A",
    type: "Intermediary",
    firstSeen: "2026-06-02T11:00:00Z",
    lastActive: "2026-09-10T09:41:00Z",
    totalReceived: 12.4,
    totalSent: 12.3,
    balance: 0.1,
    asset: "ETH",
    txCount: 214,
    counterparties: 19,
    riskScore: 71,
    vaspProximityHops: 1,
    attributionConfidence: 90.2,
    entityId: "unknown",
  },
  {
    address: "0xd8f4a1c9c37e0b64a5f8d2e19b1740ac2f4a9b03",
    chain: "Ethereum",
    label: "BINANCE DEPOSIT ADDRESS",
    type: "Deposit Address",
    firstSeen: "2025-11-19T09:40:00Z",
    lastActive: "2026-09-10T10:03:00Z",
    totalReceived: 318.2,
    totalSent: 318.2,
    balance: 0,
    asset: "ETH",
    txCount: 892,
    counterparties: 47,
    riskScore: 46,
    vaspProximityHops: 0,
    attributionConfidence: 99.1,
    entityId: "binance",
  },
  {
    address: "bc1q7x9m4d0saq2yvhrpz08tq5w3ncr6ljv94kd2",
    chain: "Bitcoin",
    label: "RANSOM PAYMENT ADDRESS",
    type: "Suspect",
    firstSeen: "2026-09-04T20:58:00Z",
    lastActive: "2026-09-05T02:31:00Z",
    totalReceived: 2.79,
    totalSent: 2.79,
    balance: 0,
    asset: "BTC",
    txCount: 18,
    counterparties: 6,
    riskScore: 97,
    vaspProximityHops: 3,
    attributionConfidence: 88.4,
    entityId: "lockbit-affil",
  },
  {
    address: "TJ4cVb8nQx2ZmR7pKd3sYt5wLg9hFu7yQm",
    chain: "Tron",
    label: "UNKNOWN WALLET",
    type: "Suspect",
    firstSeen: "2025-06-10T05:00:00Z",
    lastActive: "2026-08-15T04:10:00Z",
    totalReceived: 64_000,
    totalSent: 64_000,
    balance: 0,
    asset: "USDT",
    txCount: 96,
    counterparties: 11,
    riskScore: 76,
    vaspProximityHops: null,
    attributionConfidence: null,
    entityId: "unknown",
  },
];

export const walletByAddress = (a: string) =>
  mockWallets.find((w) => w.address.toLowerCase() === a.toLowerCase());

/* ------------------------------------------------------------------ */
/* Transactions (generated deterministically per case)                 */
/* ------------------------------------------------------------------ */

const COUNTERPARTY_POOL: {
  label: string;
  entity: string;
  vasp: string | null;
  risk: number;
}[] = [
  { label: "Binance deposit", entity: "Binance", vasp: "Binance", risk: 22 },
  { label: "Intermediary A", entity: "Unattributed Cluster", vasp: null, risk: 71 },
  { label: "Intermediary B", entity: "Unattributed Cluster", vasp: null, risk: 68 },
  { label: "Anonymity Pool T-100", entity: "Anonymity Pool T-100", vasp: null, risk: 97 },
  { label: "OrbitBridge router", entity: "OrbitBridge", vasp: null, risk: 63 },
  { label: "OKX deposit", entity: "OKX", vasp: "OKX", risk: 26 },
  { label: "Kraken deposit", entity: "Kraken", vasp: "Kraken", risk: 18 },
  { label: "Nexus OTC Desk", entity: "Nexus OTC Desk", vasp: null, risk: 81 },
  { label: "Unknown wallet", entity: "Unattributed Cluster", vasp: null, risk: 55 },
  { label: "HTX deposit", entity: "HTX", vasp: "HTX", risk: 44 },
];

function buildTransactions(c: Investigation, count: number): Transaction[] {
  const rand = seeded(
    c.id.split("").reduce((a, ch) => a + ch.charCodeAt(0), 7) * 31,
  );
  const asset = CHAIN_ASSET[c.chain];
  const isBtc = c.chain === "Bitcoin";
  const base = Date.parse(c.opened);
  const out: Transaction[] = [];
  for (let i = 0; i < count; i++) {
    const cp = COUNTERPARTY_POOL[Math.floor(rand() * COUNTERPARTY_POOL.length)]!;
    const direction = rand() > 0.55 ? "OUT" : "IN";
    const useStable = c.chain === "Tron" || (c.chain !== "Bitcoin" && rand() > 0.75);
    const amount = useStable
      ? Math.round(rand() * 42_000 + 500)
      : Number((rand() * (isBtc ? 1.6 : 3.4) + 0.01).toFixed(4));
    const price = useStable ? 1 : isBtc ? 64_000 : c.chain === "Ethereum" ? 3_500 : 610;
    const ts = new Date(base + i * (1000 * 60 * (12 + Math.floor(rand() * 90))));
    const addr = isBtc
      ? hexAddr(rand, 32, "bc1q")
      : c.chain === "Tron"
        ? hexAddr(rand, 32, "T")
        : hexAddr(rand, 40, "0x");
    out.push({
      id: `${c.id}-tx-${i}`,
      hash: hexAddr(rand, 64, "0x"),
      caseId: c.id,
      timestamp: ts.toISOString(),
      direction,
      from: direction === "IN" ? addr : c.primaryWallet,
      to: direction === "IN" ? c.primaryWallet : addr,
      counterparty: addr,
      counterpartyLabel: cp.label,
      amount,
      asset: useStable ? "USDT" : asset,
      usd: Math.round(amount * price),
      block: 21_400_000 + Math.floor(rand() * 90_000),
      chain: c.chain,
      risk: Math.max(4, Math.min(99, Math.round(cp.risk + (rand() - 0.5) * 18))),
      entity: cp.entity,
      vasp: cp.vasp,
    });
  }
  return out.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export const mockTransactions: Transaction[] = mockCases.flatMap((c) =>
  buildTransactions(c, 64),
);

export const transactionsForCase = (caseId: string) =>
  mockTransactions.filter((t) => t.caseId === caseId);

/* ------------------------------------------------------------------ */
/* Alerts, feed, requests                                              */
/* ------------------------------------------------------------------ */

export const mockAlerts: Alert[] = [
  { id: "ALT-8841", severity: "CRITICAL", title: "High-risk wallet", detail: "Wallet 0x28c6c062…1d60 interacted with a known mixing pool.", caseId: "CASE-2026-0142", time: "2026-09-10T09:36:00Z", ack: false },
  { id: "ALT-8840", severity: "HIGH", title: "VASP proximity reached", detail: "Traced funds reached a Binance deposit cluster at 2 hops.", caseId: "CASE-2026-0142", time: "2026-09-10T10:03:00Z", ack: false },
  { id: "ALT-8839", severity: "HIGH", title: "Cross-chain movement", detail: "ETH → TRON detected via OrbitBridge.", caseId: "CASE-2026-0118", time: "2026-09-10T09:47:00Z", ack: false },
  { id: "ALT-8838", severity: "CRITICAL", title: "Large transfer", detail: "$142,500 transferred in a single transaction.", caseId: "CASE-2026-0137", time: "2026-09-09T18:02:00Z", ack: true },
  { id: "ALT-8837", severity: "MEDIUM", title: "Rapid movement", detail: "Funds moved through 7 wallets in 11 minutes.", caseId: "CASE-2026-0118", time: "2026-09-07T10:41:00Z", ack: false },
  { id: "ALT-8836", severity: "MEDIUM", title: "Dormant wallet activation", detail: "Wallet inactive for 14 months received 41,200 USDT.", caseId: "CASE-2026-0104", time: "2026-09-06T08:02:00Z", ack: true },
  { id: "ALT-8835", severity: "LOW", title: "New deposit cluster member", detail: "17 addresses associated with Kraken cluster.", caseId: "CASE-2026-0129", time: "2026-09-05T12:38:00Z", ack: true },
  { id: "ALT-8834", severity: "HIGH", title: "OTC broker exposure", detail: "0.28 BTC diverted to Nexus OTC Desk.", caseId: "CASE-2026-0137", time: "2026-09-05T06:44:00Z", ack: false },
];

export const mockFeed: FeedEvent[] = [
  { time: "12:43:08", title: "Wallet attribution completed", detail: "Ethereum wallet → Binance", confidence: 94.7, caseId: "CASE-2026-0142", tone: "success" },
  { time: "12:41:22", title: "High-risk transaction detected", detail: "Tron → Mixer → Ethereum Bridge", caseId: "CASE-2026-0118", tone: "risk" },
  { time: "12:38:09", title: "New VASP cluster discovered", detail: "17 deposit addresses associated with Kraken", caseId: "CASE-2026-0129", tone: "info" },
  { time: "12:31:45", title: "Cross-chain movement detected", detail: "ETH → USDT (TRC20)", caseId: "CASE-2026-0118", tone: "risk" },
  { time: "12:24:11", title: "Peel chain identified", detail: "7 partial transfers on Bitcoin", confidence: 94, caseId: "CASE-2026-0137", tone: "risk" },
  { time: "12:19:57", title: "Disclosure request acknowledged", detail: "OKX compliance reference OKX-LE-77120", caseId: "CASE-2026-0137", tone: "success" },
  { time: "12:12:03", title: "Dormant wallet reactivated", detail: "Tron wallet TJ4cVb…7yQm", caseId: "CASE-2026-0104", tone: "info" },
  { time: "12:04:36", title: "Risk recalculated", detail: "CASE-2026-0129 risk raised to 94", caseId: "CASE-2026-0129", tone: "risk" },
];

export const mockRequests: VaspRequest[] = [
  { id: "REQ-2026-0091", caseId: "CASE-2026-0137", vasp: "OKX", kind: "DISCLOSURE", status: "ACKNOWLEDGED", created: "2026-09-09T18:12:00Z", officer: "DSP K. Iyer" },
  { id: "REQ-2026-0090", caseId: "CASE-2026-0137", vasp: "OKX", kind: "FREEZE", status: "SENT", created: "2026-09-09T18:20:00Z", officer: "DSP K. Iyer" },
  { id: "REQ-2026-0088", caseId: "CASE-2026-0129", vasp: "Kraken", kind: "DISCLOSURE", status: "COMPLIED", created: "2026-09-04T10:02:00Z", officer: "Insp. S. Devi" },
  { id: "REQ-2026-0084", caseId: "CASE-2026-0142", vasp: "Binance", kind: "DISCLOSURE", status: "DRAFT", created: "2026-09-10T10:20:00Z", officer: "Insp. R. Chandrasekhar" },
];

export const networkStatus: {
  chain: Chain;
  status: "CONNECTED" | "DEGRADED" | "OFFLINE";
  latency: number;
  provider: string;
  height: number;
}[] = [
  { chain: "Bitcoin", status: "CONNECTED", latency: 82, provider: "btc-node-01", height: 903_412 },
  { chain: "Ethereum", status: "CONNECTED", latency: 46, provider: "evm-archive-02", height: 21_486_920 },
  { chain: "Tron", status: "DEGRADED", latency: 412, provider: "tron-grid-01", height: 68_112_004 },
  { chain: "BNB Chain", status: "CONNECTED", latency: 61, provider: "evm-archive-02", height: 48_120_774 },
  { chain: "Solana", status: "OFFLINE", latency: 0, provider: "sol-rpc-03", height: 0 },
  { chain: "Polygon", status: "CONNECTED", latency: 58, provider: "evm-archive-02", height: 71_004_338 },
];

export const commandCenterStats = [
  { label: "Active Cases", value: "27", delta: "+3 today" },
  { label: "Wallets Analyzed", value: "1,842", delta: "+128 (24h)" },
  { label: "VASPs Identified", value: "316", delta: "+4 (24h)" },
  { label: "High Risk Wallets", value: "89", delta: "+11 (24h)" },
  { label: "Funds Traced", value: "₹18.7 Cr", delta: "+₹1.2 Cr" },
  { label: "Cross-Chain Events", value: "427", delta: "+37 (24h)" },
  { label: "Pending Requests", value: "9", delta: "3 overdue" },
];

export const ANALYSIS_STAGES = [
  "Wallet address validated",
  "Blockchain network identified",
  "Transaction history retrieved",
  "1,247 transactions indexed",
  "Transaction graph constructed",
  "Known entities matched",
  "Exchange clusters identified",
  "Deposit wallets detected",
  "Cross-chain bridges analyzed",
  "Laundering typologies evaluated",
  "Risk indicators calculated",
  "VASP attribution completed",
];
