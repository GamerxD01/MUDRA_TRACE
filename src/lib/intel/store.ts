import { useSyncExternalStore } from "react";
import {
  demoCase,
  mockCases,
  mockWallets,
  transactionsForCase,
  walletByAddress,
} from "./data";
import type { Investigation, Transaction, Wallet } from "./types";
import type { BuiltLiveCase } from "./live/build";

const STORAGE_KEY = "tracex.live.cases.v1";

let liveCases: BuiltLiveCase[] = [];
let activeCaseId = demoCase.id;
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

function persist() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(liveCases.slice(0, 8)));
  } catch {
    /* storage full or unavailable — live cases stay in memory only */
  }
}

let hydrated = false;
export function hydrateLiveCases() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as BuiltLiveCase[];
    if (Array.isArray(parsed) && parsed.length) {
      liveCases = parsed;
      emit();
    }
  } catch {
    /* ignore malformed cache */
  }
}

export function addLiveCase(built: BuiltLiveCase) {
  liveCases = [built, ...liveCases.filter((c) => c.investigation.id !== built.investigation.id)];
  activeCaseId = built.investigation.id;
  persist();
  emit();
}

export function removeLiveCase(id: string) {
  liveCases = liveCases.filter((c) => c.investigation.id !== id);
  if (activeCaseId === id) activeCaseId = demoCase.id;
  persist();
  emit();
}

export function setActiveCase(id: string) {
  if (id === activeCaseId) return;
  activeCaseId = id;
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function useVersion() {
  // -1 during the hydration render so server and client markup match; the
  // client snapshot (live cases included) takes over immediately after.
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => -1,
  );
}

function useSsr() {
  return useVersion() < 0;
}

/* ---------------- merged registry ---------------- */

export function allCases(): Investigation[] {
  return [...liveCases.map((c) => c.investigation), ...mockCases];
}

export function caseByIdAny(id: string): Investigation | undefined {
  return allCases().find((c) => c.id === id);
}

export function isLiveCase(id: string): boolean {
  return liveCases.some((c) => c.investigation.id === id);
}

export function liveMeta(id: string): BuiltLiveCase | undefined {
  return liveCases.find((c) => c.investigation.id === id);
}

export function txForCase(id: string): Transaction[] {
  const live = liveMeta(id);
  return live ? live.transactions : transactionsForCase(id);
}

export function walletForAddress(address: string): Wallet {
  const live = liveCases.find(
    (c) => c.wallet.address.toLowerCase() === address.toLowerCase(),
  );
  if (live) return live.wallet;
  return walletByAddress(address) ?? mockWallets[0]!;
}

/* ---------------- hooks ---------------- */

export function useCases(): Investigation[] {
  return useSsr() ? mockCases : allCases();
}

export function useActiveCaseId() {
  return useSsr() ? demoCase.id : activeCaseId;
}

export function useActiveCase(): Investigation {
  if (useSsr()) return demoCase;
  return allCases().find((c) => c.id === activeCaseId) ?? demoCase;
}

export function useCaseTransactions(id: string): Transaction[] {
  return useSsr() ? transactionsForCase(id) : txForCase(id);
}

export function useWallet(address: string): Wallet {
  return useSsr() ? walletByAddress(address) ?? mockWallets[0]! : walletForAddress(address);
}

export function useLiveMeta(id: string): BuiltLiveCase | undefined {
  return useSsr() ? undefined : liveMeta(id);
}

/* ---------------- merged registry ---------------- */

export function allCases(): Investigation[] {
  return [...liveCases.map((c) => c.investigation), ...mockCases];
}

export function caseByIdAny(id: string): Investigation | undefined {
  return allCases().find((c) => c.id === id);
}

export function isLiveCase(id: string): boolean {
  return liveCases.some((c) => c.investigation.id === id);
}

export function liveMeta(id: string): BuiltLiveCase | undefined {
  return liveCases.find((c) => c.investigation.id === id);
}

export function txForCase(id: string): Transaction[] {
  const live = liveMeta(id);
  return live ? live.transactions : transactionsForCase(id);
}

export function walletForAddress(address: string): Wallet {
  const live = liveCases.find(
    (c) => c.wallet.address.toLowerCase() === address.toLowerCase(),
  );
  if (live) return live.wallet;
  return walletByAddress(address) ?? mockWallets[0]!;
}

/* ---------------- hooks ---------------- */

export function useCases(): Investigation[] {
  useVersion();
  return allCases();
}

export function useActiveCaseId() {
  useVersion();
  return activeCaseId;
}

export function useActiveCase(): Investigation {
  useVersion();
  return allCases().find((c) => c.id === activeCaseId) ?? demoCase;
}

export function useCaseTransactions(id: string): Transaction[] {
  useVersion();
  return txForCase(id);
}

export function useWallet(address: string): Wallet {
  useVersion();
  return walletForAddress(address);
}

export function useLiveMeta(id: string): BuiltLiveCase | undefined {
  useVersion();
  return liveMeta(id);
}
