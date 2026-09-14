const FLOOR_KEY = "mudra-attribution-floor";
const HOPS_KEY = "mudra-max-hops";
const ADDRESSES_KEY = "mudra-max-addresses";

export function getDraftingFloor(defaultValue = 60): number {
  if (typeof window === "undefined") return defaultValue;
  const v = window.localStorage.getItem(FLOOR_KEY);
  return v ? Math.min(95, Math.max(30, Number(v) || defaultValue)) : defaultValue;
}

export function getMaxHops(defaultValue = 6): number {
  if (typeof window === "undefined") return defaultValue;
  const v = window.localStorage.getItem(HOPS_KEY);
  return v ? Math.min(20, Math.max(2, Number(v) || defaultValue)) : defaultValue;
}

export function getMaxAddresses(defaultValue = 30): number {
  if (typeof window === "undefined") return defaultValue;
  const v = window.localStorage.getItem(ADDRESSES_KEY);
  return v ? Math.min(100, Math.max(5, Number(v) || defaultValue)) : defaultValue;
}

export function setDraftingFloor(value: number): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(FLOOR_KEY, String(Math.min(95, Math.max(30, value))));
}

export function setMaxHops(value: number): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(HOPS_KEY, String(Math.min(20, Math.max(2, value))));
}

export function setMaxAddresses(value: number): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ADDRESSES_KEY, String(Math.min(100, Math.max(5, value))));
}
