import { Radio, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import {
  sweepTracked,
  trackWallet,
  untrackWallet,
  useActivity,
  useTracked,
  useTracking,
} from "@/lib/intel/store";
import type { Investigation } from "@/lib/intel/types";
import { isLiveChain, isValidAddress } from "@/lib/intel/live/types";
import { CopyableAddress, Mono, Panel } from "@/components/intel/primitives";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import { usd, utc } from "@/lib/intel/format";
import { cn } from "@/lib/utils";

/**
 * Live wallet watch for a case. Tracked wallets are re-checked on a timer while
 * the app is open; new movement is folded into the case and listed here.
 */
export function WalletTracking({ c }: { c: Investigation }) {
  const tracked = useTracked(c.id);
  const feed = useActivity(c.id);
  const { busy, lastSweep } = useTracking();
  const chain = c.chain as string;

  const isTracked = (addr: string) =>
    tracked.some((t) => t.address.toLowerCase() === addr.toLowerCase());

  const toggle = (addr: string, label?: string) => {
    if (!isLiveChain(chain)) {
      toast.error(`Tracking is not available for ${chain}`);
      return;
    }
    if (isTracked(addr)) {
      void untrackWallet(c.id, addr);
      toast.info("Stopped tracking");
    } else {
      void trackWallet(c.id, addr, chain, label ?? null);
      toast.success("Tracking started — checking every minute");
    }
  };

  const candidates = [
    { address: c.primaryWallet, label: "Primary suspect wallet" },
    ...c.graph.nodes
      // Full addresses only, validated for the case's chain (the old prefix
      // regex dropped every Solana wallet and accepted truncated labels).
      .filter(
        (n) =>
          !!n.address &&
          isLiveChain(c.chain) &&
          isValidAddress(n.address, c.chain) &&
          n.address !== c.primaryWallet,
      )
      .map((n) => ({ address: n.address as string, label: n.label })),
  ].filter((v, i, arr) => arr.findIndex((x) => x.address === v.address) === i);

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel
        title="Wallets you can watch"
        action={
          <button
            onClick={() => void sweepTracked(true)}
            disabled={busy || tracked.length === 0}
            className="flex items-center gap-1.5 rounded-sm border border-border px-2 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground transition-colors hover:border-primary/40 disabled:opacity-40"
          >
            <RefreshCw className={cn("size-3", busy && "animate-spin")} />
            CHECK NOW
          </button>
        }
        bodyClassName="p-0"
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              {["Wallet", "Role", "Last checked", ""].map((h) => (
                <th key={h} className="label-xs px-4 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {candidates.slice(0, 25).map((w) => {
              const t = tracked.find((x) => x.address.toLowerCase() === w.address.toLowerCase());
              return (
                <tr key={w.address} className="border-b border-border/50 last:border-0">
                  <td className="px-4 py-2.5">
                    <AddressCell full value={w.address} chain={c.chain} head={12} tail={8} className="text-muted-foreground" />
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-2.5 text-xs">{w.label}</td>
                  <td className="px-4 py-2.5">
                    <Mono className="text-[0.6875rem] text-muted-foreground">
                      {t?.lastChecked ? utc(t.lastChecked) : "—"}
                    </Mono>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      onClick={() => toggle(w.address, w.label)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-[0.625rem] font-semibold tracking-wider transition-colors",
                        t
                          ? "border-low/50 bg-low/10 text-low"
                          : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                      )}
                    >
                      {t ? <X className="size-3" /> : <Radio className="size-3" />}
                      {t ? "STOP" : "TRACK"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>

      <Panel
        title="Live activity"
        action={
          <span className="mono text-[0.6875rem] text-muted-foreground">
            {lastSweep ? `checked ${utc(lastSweep)}` : "not checked yet"}
          </span>
        }
        bodyClassName="p-0"
      >
        {feed.length === 0 ? (
          <p className="px-4 py-6 text-xs text-muted-foreground">
            No new movement since tracking started. Tracked wallets are re-checked every minute
            while this app is open.
          </p>
        ) : (
          <ul className="divide-y divide-border/50">
            {feed.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  className={cn(
                    "rounded-sm border px-1.5 py-0.5 text-[0.625rem] font-semibold tracking-wider",
                    a.direction === "IN"
                      ? "border-low/40 bg-low/10 text-low"
                      : "border-high/40 bg-high/10 text-high",
                  )}
                >
                  {a.direction}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="mono truncate text-xs">
                    {a.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })} {a.asset} ·{" "}
                    {/* Non-native, non-stablecoin tokens have no USD price. */}
                    {a.unpriced ? "unpriced" : usd(a.usd)}
                  </div>
                  <div className="mono flex min-w-0 flex-wrap items-center gap-1 text-[0.6875rem] text-muted-foreground">
                    {a.direction === "IN" ? "from" : "to"}{" "}
                    <AddressCell full
                      value={a.counterparty}
                      chain={c.chain}
                      head={10}
                      tail={6}
                      className="text-[0.6875rem] text-muted-foreground"
                    />{" "}
                    · {utc(a.time)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
