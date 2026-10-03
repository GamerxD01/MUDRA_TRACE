export type Chain =
  "Bitcoin" | "Ethereum" | "Tron" | "BNB Chain" | "Solana" | "Polygon" | "Litecoin" | "Avalanche";

export type EntityType =
  | "VASP"
  | "Exchange"
  | "Custodial Wallet"
  | "Mixer"
  | "Bridge"
  | "DeFi"
  | "OTC"
  | "Scam"
  | "Ransomware"
  | "Darknet"
  | "Sanctioned"
  | "Unknown";

export type RiskBand = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export type CaseStatus =
  "NEW" | "ANALYZING" | "ATTRIBUTED" | "UNDER REVIEW" | "REQUEST SENT" | "FROZEN" | "CLOSED";

export interface Wallet {
  address: string;
  chain: Chain;
  label: string;
  type:
    | "Suspect"
    | "Unknown"
    | "Intermediary"
    | "Deposit Address"
    | "Hot Wallet"
    | "Mixer"
    | "Bridge"
    | "VASP"
    | "DeFi"
    | "OTC";
  firstSeen: string;
  lastActive: string;
  totalReceived: number;
  totalSent: number;
  /** USD value received / sent across ALL priced assets (native + canonical
   *  stablecoins). totalReceived/totalSent above are native-asset units only,
   *  so a USDT wallet read ~0 there. */
  totalReceivedUsd?: number;
  totalSentUsd?: number;
  balance: number;
  asset: string;
  txCount: number;
  counterparties: number;
  riskScore: number;
  vaspProximityHops: number | null;
  attributionConfidence: number | null;
  entityId?: string;
  /** Which system produced this wallet's transfer history. */
  dataSource?: "publicaml" | "direct" | "demo";
  /** True when `balance` is 0 because the direct-provider balance lookup
   *  failed or was unconfigured, not because the wallet is actually empty. */
  balanceUnavailable?: boolean;
}

export interface Transaction {
  id: string;
  hash: string;
  caseId: string;
  timestamp: string;
  direction: "IN" | "OUT";
  from: string;
  to: string;
  counterparty: string;
  counterpartyLabel: string;
  amount: number;
  asset: string;
  usd: number;
  block: number;
  chain: Chain;
  risk: number;
  entity: string;
  vasp: string | null;
  /** Stable identity of the resolved counterparty entity, when attributed —
   *  from the SAME resolution (curated registry + Bitcoin cluster fallback +
   *  PublicAML live tags) used to label this transaction and the fund-flow
   *  graph, so Entity Intelligence can be built straight from transactions
   *  instead of re-resolving with a narrower lookup that misses PublicAML-
   *  only attributions. Null when this counterparty is unattributed. */
  entityId: string | null;
  entityType: EntityType | null;
  entityKyc: "STRONG" | "PARTIAL" | "NONE" | null;
  entityRole: string | null;
}

export interface Entity {
  id: string;
  name: string;
  type: EntityType;
  chains: Chain[];
  jurisdiction: string;
  addresses: number;
  hotWallets: number;
  depositWallets: number;
  coldWallets: number;
  incomingUsd: number;
  outgoingUsd: number;
  risk: number;
  firstSeen: string;
  lastSeen: string;
  kyc: "STRONG" | "PARTIAL" | "NONE";
  notes: string;
}

export interface AttributionEvidence {
  label: string;
  weight: number;
  matched: boolean;
  detail: string;
  /** Optional: where this signal's weight comes from (measured / published / provisional). */
  source?: string;
  /** Optional: FATF red-flag category this signal belongs to. */
  fatfCategory?: string;
}

export interface Attribution {
  caseId: string;
  entityId: string;
  entityName: string;
  confidence: number;
  hops: number;
  directDeposit: "YES" | "POSSIBLE" | "NO";
  /** We distinguish "interacts with" (a path exists) from "attributed deposit address"
   *  (structural evidence of VASP control). Default to the weaker claim. */
  claim: "interacts_with" | "attributed_deposit";
  depositAddress: string;
  evidence: AttributionEvidence[];
  narrative: string;
}

export interface VaspCandidate {
  entityName: string;
  depositAddress: string;
  hops: number;
  /** Value-weighted share of traced outbound funds reaching this candidate (0-100). */
  share: number;
  evidenceQuality: number;
  confidence: number;
  claim: Attribution["claim"];
  /** Direction of the observed value flow relative to the subject wallet. */
  direction?: "outbound" | "inbound";
  /** Role of the tagged address (hot, deposit, bridge, swap, otc …). */
  role?: string;
  /** True only when the contact could ground a lawful request (outbound, custodial). */
  servable?: boolean;
  /** Total USD value observed moving between the subject's trace and this
   *  candidate's address (in + out). Optional only so older saved cases
   *  (built before this field existed) still satisfy the type. Used to give
   *  multi-hop-only entities — ones that never appear in the subject
   *  wallet's own direct transfers, so Entity Intelligence can't compute
   *  this from `Transaction[]` — real activity figures instead of 0. */
  usd?: number;
  /** Real transfer count backing `usd`, for the same reason. */
  txCount?: number;
  /** Unix seconds of the most recent transfer backing `usd`. Only the last
   *  transfer is tracked upstream (see Counterparty.lastTs in build.ts), so
   *  this is used as an approximation for both first- and last-seen. */
  lastSeenTs?: number;
  /** The DEEPEST hop count at which this address was ever seen, across every
   *  branch that reached it — as opposed to `hops`, which dedupeCandidates()
   *  deliberately collapses to the SHALLOWEST sighting (correct for "nearest
   *  VASP": you want the earliest point this entity was reached). lastExchange()
   *  needs the opposite — the furthest point traced funds reached — so it
   *  must not reuse `hops` for that: an exchange glimpsed once at hop 1 via a
   *  stray/small branch and again genuinely at hop 7 via the main flow would
   *  otherwise read as "hop 1" and lose "last exchange" to a different entity
   *  honestly sitting at hop 6. Optional so older saved cases default to
   *  `hops` (see lastExchange). */
  maxHops?: number;
}

export interface GraphNode {
  id: string;
  label: string;
  sub: string;
  /** Full address for this node (absent on legacy saved cases). */
  address?: string;
  kind:
    | "suspect"
    | "unknown"
    | "intermediary"
    | "deposit"
    | "hot"
    | "mixer"
    | "bridge"
    | "swap"
    | "defi"
    | "otc"
    | "sanctioned"
    | "vasp";

  chain: Chain;
  risk: number;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  amount: number;
  asset: string;
  usd: number;
  txCount: number;
  /** ISO-8601 timestamp. */
  timestamp: string;
  risk: number;
}

export interface CaseGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  vaspPath: string[];
}

export interface TypologyEvidence {
  signalId: string;
  reason: string;
  fatfCategory: string;
  source: string;
  points: number;
}

export interface Typology {
  id: string;
  name: string;
  confidence: number;
  severity: RiskBand;
  evidence: string;
  detail: string;
  /** Per-signal contributions used for the evidence-basis disclosure. */
  evidenceBasis?: TypologyEvidence[];
}

export interface RiskFactor {
  points: number;
  reason: string;
  category: string;
  /** Optional: source label for the evidence-basis disclosure. */
  source?: string;
  /** Optional: FATF red-flag category for this signal. */
  fatfCategory?: string;
}

export interface RiskProfile {
  score: number;
  band: RiskBand;
  categories: { name: string; score: number }[];
  factors: RiskFactor[];
}

export interface CrossChainHop {
  time: string;
  from: Chain;
  to: Chain;
  bridge: string;
  asset: string;
  amount: number;
  usd: number;
  destination: string;
  risk: number;
}

export interface TimelineEvent {
  time: string;
  date: string;
  title: string;
  detail: string;
  kind: "flow" | "detection" | "system" | "alert";
}

export interface CaseNote {
  id: string;
  author: string;
  time: string;
  body: string;
}

export interface Investigation {
  id: string;
  name: string;
  type: string;
  primaryWallet: string;
  chain: Chain;
  chainPath?: string;
  risk: number;
  vasp: string | null;
  confidence: number | null;
  status: CaseStatus;
  investigator: string;
  updated: string;
  opened: string;
  priority: "P1" | "P2" | "P3";
  fir: string;
  amountUsd: number;
  summary: string;
  notes: CaseNote[];
  typologies: Typology[];
  riskProfile: RiskProfile;
  crossChain: CrossChainHop[];
  timeline: TimelineEvent[];
  graph: CaseGraph;
  attributions: Attribution[];
  vaspCandidates: VaspCandidate[];
  verdictType:
    | "VASP_DEPOSIT"
    | "ISSUER_REACHABLE"
    | "OFF_CHAIN_INTERNAL_TRANSFER"
    | "NO_SERVABLE_ENDPOINT"
    | "INSUFFICIENT_EVIDENCE";
  verdictReason: string;
  /** Which system produced the primary wallet's transfer history for this case. */
  dataSource?: "publicaml" | "direct" | "demo";
  /** True when the primary wallet's balance is 0 because the direct-provider
   *  balance lookup failed or was unconfigured, not because the wallet is
   *  actually empty. */
  balanceUnavailable?: boolean;
  /** True when the trace stopped at the configured hop or total-address
   *  limit while branches remained unexplored. The risk score, typologies
   *  and counterparty list reflect only what was actually visited — a
   *  genuinely riskier contact beyond the cutoff (deeper than the hop
   *  limit, or ranked outside the per-hop slots the walk keeps) would not
   *  have been seen, and nothing here downgrades confidence in the number
   *  shown to account for that gap. Surface this rather than presenting an
   *  incomplete trace's score as if the full neighbourhood were explored. */
  traceIncomplete?: boolean;
  /** Human-readable reason, set whenever traceIncomplete is true. */
  traceIncompleteReason?: string;
  /** Data-quality warnings from the trace (fallback prices, unpriced tokens,
   *  capped history…), saved with the case so every screen can show them. */
  dataWarnings?: string[];
}

export interface Alert {
  id: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  title: string;
  detail: string;
  caseId: string;
  time: string;
  ack: boolean;
}

export interface FeedEvent {
  time: string;
  title: string;
  detail: string;
  confidence?: number;
  caseId: string;
  tone: "info" | "risk" | "success";
}

/**
 * DISCLOSURE  — Sec. 94 BNSS, 2023 summons: a direct ask to the VASP for
 *               subscriber/transaction records. Police may issue this
 *               themselves during investigation.
 * ATTACHMENT  — Sec. 107 BNSS, 2023 application: NOT sent to the VASP.
 *               Courts (Kerala/Bombay/Delhi HC) have held police have no
 *               power to unilaterally debit-freeze under Sec. 106 BNSS —
 *               attachment of proceeds of crime requires a Magistrate's
 *               order under Sec. 107, with an ex-parte route under 107(4)
 *               when notice would defeat the object of attachment. This
 *               generates the application filed before that Magistrate.
 * CERTIFICATE — Sec. 63(4) BSA, 2023 certificate of authenticity for the
 *               trace report itself, so it's admissible as evidence.
 */
export interface VaspRequest {
  id: string;
  caseId: string;
  vasp: string;
  kind: "DISCLOSURE" | "ATTACHMENT" | "CERTIFICATE";
  status: "DRAFT" | "SENT" | "ACKNOWLEDGED" | "COMPLIED" | "REJECTED";
  created: string;
  officer: string;
}
