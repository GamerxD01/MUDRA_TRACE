import { useSyncExternalStore } from "react";
import type { Alert, Investigation, Transaction, VaspRequest, Wallet } from "./types";
import type { BuiltLiveCase } from "./live/build";
import {
  allTransactions,
  deriveAlerts,
  deriveAttributions,
  deriveEntities,
  deriveFeed,
  deriveStats,
} from "./derive";

const CASE_KEY = "tracex.live.cases.v2";
const ACK_KEY = "tracex.alert.acks.v1";
const REQ_KEY = "tracex.requests.v1";
const NOTE_KEY = "tracex.notes.v1";

let liveCases: BuiltLiveCase[] = [];
let acks: string[] = [];
let requests: VaspRequest[] = [];
let extraNotes: Record<string, { id: string; author: string; time: string; body: string }[]> = {};
let activeCaseId: string | null = null;
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

function save(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — state stays in memory for this session */
  }
}

function load<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

let hydrated = false;
export function hydrateLiveCases() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  liveCases = load<BuiltLiveCase[]>(CASE_KEY, []);
  acks = load<string[]>(ACK_KEY, []);
  requests = load<VaspRequest[]>(REQ_KEY, []);
  extraNotes = load<typeof extraNotes>(NOTE_KEY, {});
  activeCaseId = liveCases[0]?.investigation.id ?? null;
  emit();
}

/* ---------------- mutations ---------------- */

export function addLiveCase(built: BuiltLiveCase) {
  liveCases = [built, ...liveCases.filter((c) => c.investigation.id !== built.investigation.id)].slice(
    0,
    12,
  );
  activeCaseId = built.investigation.id;
  save(CASE_KEY, liveCases);
  emit();
}

export function removeLiveCase(id: string) {
  liveCases = liveCases.filter((c) => c.investigation.id !== id);
  if (activeCaseId === id) activeCaseId = liveCases[0]?.investigation.id ?? null;
  save(CASE_KEY, liveCases);
  emit();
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
  save(CASE_KEY, liveCases);
  emit();
}

export function addCaseNote(id: string, author: string, body: string) {
  const note = { id: `N-${Date.now()}`, author, time: new Date().toISOString(), body };
  extraNotes = { ...extraNotes, [id]: [...(extraNotes[id] ?? []), note] };
  save(NOTE_KEY, extraNotes);
  emit();
}

export function ackAlert(id: string) {
  if (acks.includes(id)) return;
  acks = [...acks, id];
  save(ACK_KEY, acks);
  emit();
}

export function ackAllAlerts() {
  acks = [...new Set([...acks, ...deriveAlerts(liveCases).map((a) => a.id)])];
  save(ACK_KEY, acks);
  emit();
}

export function createRequest(input: Omit<VaspRequest, "id" | "created">): VaspRequest {
  const req: VaspRequest = {
    ...input,
    id: `REQ-${new Date().getFullYear()}-${String(requests.length + 1).padStart(4, "0")}`,
    created: new Date().toISOString(),
  };
  requests = [req, ...requests];
  save(REQ_KEY, requests);
  emit();
  return req;
}

export function updateRequestStatus(id: string, status: VaspRequest["status"]) {
  requests = requests.map((r) => (r.id === id ? { ...r, status } : r));
  save(REQ_KEY, requests);
  emit();
}

export function deleteRequest(id: string) {
  requests = requests.filter((r) => r.id !== id);
  save(REQ_KEY, requests);
  emit();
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

export function useLiveCases(): BuiltLiveCase[] {
  return useSsr() ? EMPTY : liveCases;
}

export function useCases(): Investigation[] {
  return useLiveCases().map((c) => c.investigation);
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
  return allTransactions(useLiveCases());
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

export function useEntities() {
  return deriveEntities(useLiveCases());
}

export function useAttributions() {
  return deriveAttributions(useLiveCases());
}

export function useAlerts(): Alert[] {
  const cases = useLiveCases();
  const ssr = useSsr();
  const set = new Set(ssr ? [] : acks);
  return deriveAlerts(cases).map((a) => ({ ...a, ack: set.has(a.id) }));
}

export function useFeed() {
  return deriveFeed(useLiveCases());
}

export function useRequests(): VaspRequest[] {
  return useSsr() ? EMPTY : requests;
}

export function useStats() {
  const cases = useLiveCases();
  const reqs = useRequests();
  return deriveStats(cases, reqs.filter((r) => r.status === "SENT" || r.status === "DRAFT").length);
}
