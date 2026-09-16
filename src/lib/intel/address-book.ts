import { useMemo } from "react";
import { useAllTransactions, useCases, useTracked } from "./store";

/**
 * Shared address resolution.
 *
 * Graph nodes (and some older saved cases) only keep a shortened form of a
 * wallet address. Every screen resolves those back to the complete address
 * through one book built from everything the app holds, so an address is never
 * displayed without a working copy control.
 */

/** The shortened form stored on graph nodes: first 8 chars … last 4. */
export function graphShort(a: string) {
  return a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-4)}` : a;
}

function index(book: Map<string, string>, a?: string | null) {
  if (!a) return;
  const full = a.trim();
  if (!full || full.includes("…")) return;
  book.set(full.toLowerCase(), full);
  book.set(graphShort(full).toLowerCase(), full);
}

export function useAddressBook(): Map<string, string> {
  const cases = useCases();
  const txs = useAllTransactions();
  const tracked = useTracked();

  return useMemo(() => {
    const book = new Map<string, string>();
    for (const c of cases) {
      index(book, c.primaryWallet);
      for (const cand of c.vaspCandidates ?? []) index(book, cand.depositAddress);
      for (const a of c.attributions ?? []) index(book, a.depositAddress);
      for (const n of c.graph?.nodes ?? []) {
        index(book, n.address);
        index(book, n.id);
      }
    }
    for (const t of txs) {
      index(book, t.from);
      index(book, t.to);
      index(book, t.counterparty);
    }
    for (const w of tracked) index(book, w.address);
    return book;
  }, [cases, txs, tracked]);
}

export interface ResolvedAddress {
  /** Complete address when known. */
  full: string | null;
  /** True when only a shortened form could be recovered. */
  partial: boolean;
}

export function resolveAddress(
  book: Map<string, string>,
  value: string | null | undefined,
): ResolvedAddress {
  if (!value) return { full: null, partial: false };
  const hit = book.get(value.trim().toLowerCase());
  if (hit) return { full: hit, partial: false };
  if (value.includes("…")) return { full: null, partial: true };
  return { full: value, partial: false };
}
