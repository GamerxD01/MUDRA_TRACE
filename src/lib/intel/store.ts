import { useSyncExternalStore } from "react";
import { demoCase, mockCases } from "./data";

let activeCaseId = demoCase.id;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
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

export function useActiveCaseId() {
  return useSyncExternalStore(
    subscribe,
    () => activeCaseId,
    () => demoCase.id,
  );
}

export function useActiveCase() {
  const id = useActiveCaseId();
  return mockCases.find((c) => c.id === id) ?? demoCase;
}
