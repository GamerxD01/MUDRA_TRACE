const FLOOR_KEY = "mudra-attribution-floor";

export function getDraftingFloor(defaultValue = 60): number {
  if (typeof window === "undefined") return defaultValue;
  const v = window.localStorage.getItem(FLOOR_KEY);
  return v ? Math.min(95, Math.max(30, Number(v) || defaultValue)) : defaultValue;
}
