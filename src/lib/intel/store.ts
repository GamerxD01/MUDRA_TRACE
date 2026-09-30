import { useSyncExternalStore } from "react";
import { isPricedStable } from "./stablecoins";
import { toast } from "sonner";
import type { Alert, Investigation, Transaction, VaspRequest, Wallet } from "./types";
import { buildLiveCase, type BuiltLiveCase } from "./live/build";
import { lookupWallet } from "./live/chain.functions";
import { isLookupError, isLiveChain, type LiveChain } from "./live/types";
import {
  caseExists,
  clearAllCases as dbClearAllCases,
  deleteCase as dbDeleteCase,
  deleteTracked,
  insertNote,
  loadAcks,
  loadCaseSamples,
  loadCaseShells,
  loadCases,
  loadNotes,
  loadRequests,
  loadTracked,
  removeRequest,
  saveAcks,
  saveCase,
  saveRequest,
  setRequestStatus,
  touchTracked,
  updateCaseStatus,
  upsertTracked,
  type TrackedWalletRow,
} from "./db";
import {
  allTransactions,
  deriveAlerts,
  deriveAttributions,
  deriveEntities,
  deriveFeed,
  deriveStats,
} from "./derive";
import {
  SETTINGS_CHANGED_EVENT,
  getAgencyProfile,
  getMaxAddresses,
  getMaxHops,
  type AgencyProfile,
} from "./drafting-floor";

export interface TrackedWallet extends TrackedWalletRow {}

/** A movement picked up by the wallet tracker while the app was open. */
export interface LiveActivity {
  id: string;
  caseId: string;
  address: string;
  direction: "IN" | "OUT";
  counterparty: string;
  amount: number;
  asset: string;
  usd: number;
  hash: string;
  time: string;
  seenAt: string;
  /** True when the token has no known USD price (usd is 0, not "worth $0"). */
  unpriced?: boolean;
}

// Mirrors build.ts's pricing: native asset at spot, stablecoins at face value,
// anything else unpriced (0) rather than silently $1/token.
// (canonical-contract stablecoin check lives in ./stablecoins)

let liveCases: BuiltLiveCase[] = [];
let acks: string[] = [];
let requests: VaspRequest[] = [];
let extraNotes: Record<string, { id: string; author: string; time: string; body: string }[]> = {};
let activeCaseId: string | null = null;
let tracked: TrackedWallet[] = [];
let activity: LiveActivity[] = [];
let tracking = false;
let lastSweep: string | null = null;
let syncState: "idle" | "loading" | "ready" | "error" = "idle";
let syncError: string | null = null;
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

// Settings (alert toggles, large-transfer threshold, drafting floor, agency
// profile) feed derived alerts and letterheads. Bumping the store version on
// change invalidates every memoByVersion cache and re-renders subscribers.
if (typeof window !== "undefined") {
  window.addEventListener(SETTINGS_CHANGED_EVENT, () => emit());
}

let hydrated = false;

/** Loads your saved caseload from the database. */
export function hydrateLiveCases() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  syncState = "loading";
  emit();
  void (async () => {
    try {
      // Case records first so the caseload paints, then the ledger samples.
      const [cases, notes, reqs, ackIds, tw] = await Promise.all([
        loadCaseShells(),
        loadNotes(),
        loadRequests(),
        loadAcks(),
        loadTracked().catch(() => [] as TrackedWallet[]),
      ]);
      liveCases = cases;
      extraNotes = notes;
      requests = reqs;
      acks = ackIds;
      tracked = tw;
      activeCaseId = liveCases[0]?.investigation.id ?? null;
      syncState = "ready";
      syncError = null;
      emit();

      if (cases.length) {
        const samples = await loadCaseSamples(cases.map((c) => c.investigation.id));
        liveCases = liveCases.map((c) => ({
          ...c,
          transactions: samples[c.investigation.id] ?? c.transactions,
        }));
      }
      startTracker();
    } catch (e) {
      syncState = "error";
      syncError = e instanceof Error ? e.message : "Could not reach the case database";
    }
    emit();
  })();
}

/** Re-reads the saved caseload. */
export async function refreshCases() {
  syncState = "loading";
  emit();
  try {
    const [cases, notes, reqs, ackIds, tw] = await Promise.all([
      loadCases(),
      loadNotes(),
      loadRequests(),
      loadAcks(),
      loadTracked().catch(() => [] as TrackedWallet[]),
    ]);
    liveCases = cases;
    extraNotes = notes;
    requests = reqs;
    acks = ackIds;
    tracked = tw;
    if (!liveCases.some((c) => c.investigation.id === activeCaseId)) {
      activeCaseId = liveCases[0]?.investigation.id ?? null;
    }
    syncState = "ready";
    syncError = null;
  } catch (e) {
    syncState = "error";
    syncError = e instanceof Error ? e.message : "Could not reach the case database";
  }
  emit();
}

/* ---------------- mutations ---------------- */

/** Adds a NEWLY traced case. Refuses (returns false) if the id is already
 *  taken locally or in the database, so a new trace can never silently
 *  overwrite a different case. */
export async function addLiveCase(built: BuiltLiveCase): Promise<boolean> {
  const id = built.investigation.id;
  let taken = liveCases.some((c) => c.investigation.id === id);
  if (!taken) {
    try {
      taken = await caseExists(id);
    } catch {
      /* DB unreachable — fall through; saveCase will surface the error */
    }
  }
  if (taken) {
    toast.error(`Case ID ${id} already exists — not saved. Use a different case ID.`);
    return false;
  }
  liveCases = [built, ...liveCases];
  activeCaseId = built.investigation.id;
  emit();
  try {
    await saveCase(built);
    syncError = null;
  } catch (e) {
    syncError = e instanceof Error ? e.message : "Case could not be saved to the database";
  }
  emit();
  return true;
}

export function removeLiveCase(id: string) {
  liveCases = liveCases.filter((c) => c.investigation.id !== id);
  tracked = tracked.filter((t) => t.caseId !== id);
  activity = activity.filter((a) => a.caseId !== id);
  if (activeCaseId === id) activeCaseId = liveCases[0]?.investigation.id ?? null;
  emit();
  // Optimistic delete: the case leaves the UI immediately. If the DB delete
  // actually fails, it still exists server-side and will silently reappear
  // on the next refreshCases()/reload with no explanation unless we say so
  // now, while the id is still in hand.
  void dbDeleteCase(id).catch(() => {
    toast.error("Case removed here, but the delete didn't reach the database — it may reappear on refresh.");
  });
}

/** Wipes the whole caseload — cases, ledgers, notes, requests and alerts. */
export async function clearWorkspace() {
  liveCases = [];
  tracked = [];
  activity = [];
  requests = [];
  extraNotes = {};
  acks = [];
  activeCaseId = null;
  emit();
  await dbClearAllCases();
}

/* ---------------- live wallet tracking ---------------- */

const POLL_MS = 60_000;
let pollTimer: ReturnType<typeof setInterval> | null = null;

function startTracker() {
  if (pollTimer || typeof window === "undefined") return;
  // Skip checks while the tab is in the background — they only cost time and
  // provider quota when nobody is looking. A sweep runs again on focus.
  pollTimer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    void sweepTracked();
  }, POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void sweepTracked();
  });
}

function caseMeta(id: string) {
  return liveCases.find((c) => c.investigation.id === id)?.investigation;
}

/** Starts watching a wallet; existing history is treated as already seen. */
export async function trackWallet(
  caseId: string,
  address: string,
  chain: string,
  label?: string | null,
) {
  if (tracked.some((t) => t.caseId === caseId && t.address.toLowerCase() === address.toLowerCase()))
    return;
  const row: TrackedWallet = {
    caseId,
    address,
    chain,
    label: label ?? null,
    active: true,
    lastChecked: new Date().toISOString(),
  };
  tracked = [row, ...tracked];
  emit();
  try {
    await upsertTracked(row);
  } catch {
    toast.warning(
      "Tracking started, but it could not be saved — it will stop when you close the app",
    );
  }
  void sweepTracked();
}

export async function untrackWallet(caseId: string, address: string) {
  tracked = tracked.filter(
    (t) => !(t.caseId === caseId && t.address.toLowerCase() === address.toLowerCase()),
  );
  emit();
  await deleteTracked(caseId, address).catch(() => undefined);
}

/** Checks every tracked wallet once and folds any new movement into its case. */
export async function sweepTracked(manual = false) {
  if (tracking) return;
  const targets = tracked.filter((t) => t.active && isLiveChain(t.chain));
  if (!targets.length) {
    if (manual) toast.info("No wallets are being tracked yet");
    return;
  }
  tracking = true;
  emit();
  let found = 0;
  const failures: string[] = [];

  for (const t of targets) {
    // Demo cases are fixtures — never re-trace them against live providers.
    if (caseMeta(t.caseId)?.dataSource === "demo") continue;
    try {
      // Full multi-hop re-trace with the officer's configured limits. A
      // 1-hop (expand:false) lookup here used to overwrite the saved
      // multi-hop case with a much thinner view.
      const res = await lookupWallet({
        data: {
          address: t.address,
          chain: t.chain as LiveChain,
          expand: true,
          maxDepth: getMaxHops(),
          maxAddresses: getMaxAddresses(),
        },
      });
      if (isLookupError(res)) {
        failures.push(`${t.address.slice(0, 10)}… — ${res.error}`);
        continue;
      }
      const p = res.primary;
      const cutoff = t.lastChecked ? Date.parse(t.lastChecked) / 1000 : 0;
      const me = t.address.toLowerCase();
      const fresh = p.transfers.filter((tr) => tr.ts > cutoff);
      const latest = p.transfers.reduce((m, tr) => Math.max(m, tr.ts), 0);
      const stamp = new Date(Math.max(latest * 1000, Date.now() - 1000)).toISOString();

      if (fresh.length) {
        found += fresh.length;
        const items: LiveActivity[] = fresh.map((tr) => {
          const outbound = tr.from.toLowerCase() === me;
          const isNative = tr.asset === p.asset;
          const isStable = isPricedStable(tr.asset, tr.contract);
          return {
            id: `${tr.hash}-${tr.ts}-${t.address}`,
            caseId: t.caseId,
            address: t.address,
            direction: outbound ? "OUT" : "IN",
            counterparty: outbound ? tr.to : tr.from,
            amount: tr.value,
            asset: tr.asset,
            usd: isNative ? tr.value * p.nativePriceUsd : isStable ? tr.value : 0,
            unpriced: !isNative && !isStable,
            hash: tr.hash,
            time: new Date(tr.ts * 1000).toISOString(),
            seenAt: new Date().toISOString(),
          };
        });
        const known = new Set(activity.map((a) => a.id));
        activity = [...items.filter((i) => !known.has(i.id)), ...activity].slice(0, 200);

        const meta = caseMeta(t.caseId);
        if (meta && meta.primaryWallet.toLowerCase() === me) {
          // Rebuild the case so totals, risk and the graph pick the movement up.
          const rebuilt = buildLiveCase(res, {
            caseId: meta.id,
            name: meta.name,
            type: meta.type,
            priority: meta.priority,
            fir: meta.fir,
            investigator: meta.investigator,
          });
          // Preserve officer-entered case state across the rebuild.
          rebuilt.investigation.status = meta.status;
          rebuilt.investigation.opened = meta.opened;
          rebuilt.investigation.notes = meta.notes;
          rebuilt.investigation.fir = meta.fir;
          rebuilt.investigation.priority = meta.priority;
          rebuilt.investigation.investigator = meta.investigator;
          liveCases = liveCases.map((c) => (c.investigation.id === meta.id ? rebuilt : c));
          emit();
          // Persist the FULL rebuilt case (saveCase), not just the case
          // record via updateCaseStatus. The stripped-transactions shortcut
          // this used to take ("write only the case record — re-saving the
          // whole ledger on every detection is what made tracking feel
          // heavy") saved the new risk score/verdict/confidence — all
          // derived from the newly-detected transactions — while leaving
          // `case_transactions` in the DB holding the OLD, pre-sweep ledger.
          // After a reload, the case would show updated stats with no
          // transactions in the visible ledger to justify them — an
          // unexplained, unsupported score in a tool meant to produce
          // evidence. This only runs when new movement was actually
          // detected (the `fresh.length` gate above), not on every poll, so
          // the extra write cost is bounded to genuine new activity.
          void saveCase(rebuilt).catch(() => undefined);
        }
        toast.warning(
          `${fresh.length} new movement${fresh.length > 1 ? "s" : ""} on ${t.address.slice(0, 10)}…`,
        );
      }

      tracked = tracked.map((x) =>
        x.caseId === t.caseId && x.address === t.address ? { ...x, lastChecked: stamp } : x,
      );
      void touchTracked(t.caseId, t.address, stamp).catch(() => undefined);
    } catch (err) {
      failures.push(
        `${t.address.slice(0, 10)}… — ${err instanceof Error ? err.message : "check failed"}`,
      );
    }
  }

  lastSweep = new Date().toISOString();
  tracking = false;
  emit();
  if (failures.length && (manual || failures.length === targets.length)) {
    toast.error(`Could not check ${failures.length} wallet(s)`, { description: failures[0] });
  }
  if (manual && !found && !failures.length) toast.success("Checked — no new movement");
}

export function setActiveCase(id: string) {
  if (id === activeCaseId) return;
  activeCaseId = id;
  emit();
}

export function setCaseStatus(id: string, status: Investigation["status"]) {
  liveCases = liveCases.map((c) =>
    c.investigation.id === id
      ? { ...c, investigation: { ...c.investigation, status, updated: new Date().toISOString() } }
      : c,
  );
  emit();
  const updated = liveCases.find((c) => c.investigation.id === id);
  if (updated) {
    const { transactions: _tx, ...payload } = updated;
    void updateCaseStatus(id, status, payload).catch(() => undefined);
  }
}

export function addCaseNote(id: string, author: string, body: string) {
  const note = { id: `N-${Date.now()}`, author, time: new Date().toISOString(), body };
  extraNotes = { ...extraNotes, [id]: [...(extraNotes[id] ?? []), note] };
  emit();
  void insertNote(id, author, body).catch(() => undefined);
}

export function ackAlert(id: string) {
  if (acks.includes(id)) return;
  acks = [...acks, id];
  emit();
  void saveAcks([id]).catch(() => undefined);
}

export function ackAllAlerts() {
  const all = deriveAlerts(liveCases).map((a) => a.id);
  acks = [...new Set([...acks, ...all])];
  emit();
  void saveAcks(all).catch(() => undefined);
}

export function createRequest(input: Omit<VaspRequest, "id" | "created">): VaspRequest {
  const req: VaspRequest = {
    ...input,
    // Random suffix: a length-based counter collided after deletes or across
    // officers/machines sharing the same database (upsert overwrote requests).
    id: `REQ-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    created: new Date().toISOString(),
  };
  requests = [req, ...requests];
  emit();
  void saveRequest(req).catch(() => undefined);
  return req;
}

export function updateRequestStatus(id: string, status: VaspRequest["status"]) {
  requests = requests.map((r) => (r.id === id ? { ...r, status } : r));
  emit();
  void setRequestStatus(id, status).catch(() => undefined);
}

export function deleteRequest(id: string) {
  requests = requests.filter((r) => r.id !== id);
  emit();
  void removeRequest(id).catch(() => undefined);
}

/* ---------------- reads ---------------- */

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function useVersion() {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => -1,
  );
}

/** true during SSR / first hydration render, when no persisted state is loaded */
function useSsr() {
  return useVersion() < 0;
}

export function caseById(id: string): BuiltLiveCase | undefined {
  return liveCases.find((c) => c.investigation.id === id);
}

export function txForCase(id: string): Transaction[] {
  return caseById(id)?.transactions ?? [];
}

export function walletForAddress(address: string): Wallet | undefined {
  return liveCases.find((c) => c.wallet.address.toLowerCase() === address.toLowerCase())?.wallet;
}

/* ---------------- hooks ---------------- */

const EMPTY: never[] = [];

/**
 * Derivations (alerts, entities, stats, feed) are pure functions of the
 * caseload. Cache each against the store version so a re-render — of which
 * there are many, the sidebar alone renders on every page — reuses the last
 * result instead of walking every ledger again.
 */
function memoByVersion<T>(fn: () => T): () => T {
  let seen = -1;
  let value: T;
  return () => {
    if (seen !== version) {
      value = fn();
      seen = version;
    }
    return value;
  };
}

const EMPTY_ENTITIES = deriveEntities([]);
const EMPTY_ATTRIBUTIONS = deriveAttributions([]);
const EMPTY_FEED = deriveFeed([]);
const EMPTY_STATS = deriveStats([], 0);

const memoInvestigations = memoByVersion(() => liveCases.map((c) => c.investigation));
const memoEntities = memoByVersion(() => deriveEntities(liveCases));
const memoAttributions = memoByVersion(() => deriveAttributions(liveCases));
const memoFeed = memoByVersion(() => deriveFeed(liveCases));
const memoAllTx = memoByVersion(() => allTransactions(liveCases));
const memoAlerts = memoByVersion(() => {
  const set = new Set(acks);
  return deriveAlerts(liveCases).map((a) => ({ ...a, ack: set.has(a.id) }));
});

export function useLiveCases(): BuiltLiveCase[] {
  return useSsr() ? EMPTY : liveCases;
}

export function useCases(): Investigation[] {
  return useLiveCases() === EMPTY ? EMPTY : memoInvestigations();
}

export function useActiveCaseId(): string | null {
  return useSsr() ? null : activeCaseId;
}

export function useActiveCase(): Investigation | undefined {
  const cases = useCases();
  const id = useActiveCaseId();
  return cases.find((c) => c.id === id) ?? cases[0];
}

export function useActiveLiveCase(): BuiltLiveCase | undefined {
  const cases = useLiveCases();
  const id = useActiveCaseId();
  return cases.find((c) => c.investigation.id === id) ?? cases[0];
}

export function useCaseTransactions(id: string | null | undefined): Transaction[] {
  const cases = useLiveCases();
  if (!id) return EMPTY;
  return cases.find((c) => c.investigation.id === id)?.transactions ?? EMPTY;
}

export function useAllTransactions(): Transaction[] {
  return useLiveCases() === EMPTY ? EMPTY : memoAllTx();
}

export function useWallet(address: string): Wallet | undefined {
  const cases = useLiveCases();
  return cases.find((c) => c.wallet.address.toLowerCase() === address.toLowerCase())?.wallet;
}

export function useLiveMeta(id: string | null | undefined): BuiltLiveCase | undefined {
  const cases = useLiveCases();
  if (!id) return undefined;
  return cases.find((c) => c.investigation.id === id);
}

export function useCaseNotes(id: string) {
  useVersion();
  const live = useLiveMeta(id);
  return [...(live?.investigation.notes ?? []), ...(useSsr() ? [] : (extraNotes[id] ?? []))];
}

export function useSync() {
  useVersion();
  const ssr = useSsr();
  return {
    state: ssr ? ("loading" as const) : syncState,
    error: ssr ? null : syncError,
  };
}

export function useEntities() {
  const cases = useLiveCases();
  return cases === EMPTY ? EMPTY_ENTITIES : memoEntities();
}

export function useAttributions() {
  const cases = useLiveCases();
  return cases === EMPTY ? EMPTY_ATTRIBUTIONS : memoAttributions();
}

export function useAlerts(): Alert[] {
  const cases = useLiveCases();
  if (cases === EMPTY) return EMPTY;
  return memoAlerts();
}

/** Cheap subscription for the sidebar badge — avoids deriving the full alert list. */
export function useOpenAlertCount(): number {
  return useAlerts().filter((a) => !a.ack).length;
}

export function useFeed() {
  const cases = useLiveCases();
  return cases === EMPTY ? EMPTY_FEED : memoFeed();
}

export function useRequests(): VaspRequest[] {
  return useSsr() ? EMPTY : requests;
}

const memoStats = memoByVersion(() =>
  deriveStats(
    liveCases,
    // "Pending" = sent and awaiting the exchange; unsent drafts are not pending.
    requests.filter((r) => r.status === "SENT" || r.status === "ACKNOWLEDGED").length,
  ),
);

export function useStats() {
  useVersion();
  return useSsr() ? EMPTY_STATS : memoStats();
}

/* ---------------- settings hooks ---------------- */

const EMPTY_PROFILE: AgencyProfile = { agency: "", jurisdiction: "", officer: "", rank: "" };

/** Officer/agency identity from Settings; re-renders on "mudra-settings-changed". */
export function useAgencyProfile(): AgencyProfile {
  useVersion();
  return useSsr() ? EMPTY_PROFILE : getAgencyProfile();
}

/** Subscribe to settings changes (returns the store version). */
export function useSettingsVersion(): number {
  return useVersion();
}

/* ---------------- tracking hooks ---------------- */

export function useTracked(caseId?: string): TrackedWallet[] {
  useVersion();
  if (useSsr()) return EMPTY;
  return caseId ? tracked.filter((t) => t.caseId === caseId) : tracked;
}

export function useIsTracked(caseId: string, address: string): boolean {
  const list = useTracked(caseId);
  return list.some((t) => t.address.toLowerCase() === address.toLowerCase());
}

export function useActivity(caseId?: string): LiveActivity[] {
  useVersion();
  if (useSsr()) return EMPTY;
  return caseId ? activity.filter((a) => a.caseId === caseId) : activity;
}

export function useTracking() {
  useVersion();
  const ssr = useSsr();
  return { busy: ssr ? false : tracking, lastSweep: ssr ? null : lastSweep };
}
