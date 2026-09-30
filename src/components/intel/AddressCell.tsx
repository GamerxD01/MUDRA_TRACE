import { resolveAddress, useAddressBook } from "@/lib/intel/address-book";
import { addressUrl } from "@/lib/intel/explorer";
import type { Chain } from "@/lib/intel/types";
import { CopyableAddress, Mono } from "./primitives";

/**
 * Every wallet address in the product renders through this component so it is
 * always copyable. Shortened values saved on older cases are resolved back to
 * the complete address where possible; where they cannot be, the shortened text
 * stays copyable and is labelled as partial.
 */
export function AddressCell({
  value,
  chain,
  head = 10,
  tail = 6,
  className,
  label,
  full: showFull,
}: {
  value: string | null | undefined;
  chain?: Chain | null;
  head?: number;
  tail?: number;
  className?: string;
  label?: string;
  /** Render the complete address in a horizontally scrollable box. */
  full?: boolean;
}) {
  const book = useAddressBook();
  const { full, partial } = resolveAddress(book, value);

  if (!value) return <Mono className={className ?? ""}>—</Mono>;

  if (full) {
    const href = chain ? addressUrl(chain, full) : undefined;
    return (
      <CopyableAddress
        value={full}
        head={head}
        tail={tail}
        {...(className ? { className } : {})}
        {...(href ? { href } : {})}
        {...(label ? { label } : {})}
        {...(showFull ? { full: true } : {})}
      />
    );
  }

  return (
    <span
      title={
        partial
          ? "Partial address — this case was saved before full addresses were stored. Re-run the trace to restore it."
          : value
      }
      className="inline-flex max-w-full items-center"
    >
      <CopyableAddress
        value={value}
        head={head}
        tail={tail}
        {...(className ? { className } : {})}
        label="Partial address"
        {...(showFull ? { full: true } : {})}
      />
    </span>
  );
}

/**
 * Counterparty labels for unknown wallets are stored as
 * "Unattributed <shortened address>". Tables show the full address in its own
 * box, so strip the shortened copy from the label.
 */
export function counterpartyName(label: string | null | undefined): string {
  if (!label) return "Unattributed";
  return label.startsWith("Unattributed ") ? "Unattributed" : label;
}

/** Counterparty name above its complete, scrollable, copyable address. */
export function CounterpartyCell({
  label,
  address,
  chain,
}: {
  label: string | null | undefined;
  address: string | null | undefined;
  chain?: Chain | null;
}) {
  const name = counterpartyName(label);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={name === "Unattributed" ? "text-xs text-muted-foreground" : "text-xs font-medium"}>{name}</span>
      {address ? <AddressCell value={address} chain={chain ?? null} full className="text-[0.6875rem]" /> : null}
    </div>
  );
}

/** "Last exchange reached" line shown under the nearest VASP. With no
 *  `name`, states that the nearest VASP is also the last exchange reached. */
export function LastExchangeLine({
  name,
  address,
  hops,
  chain,
}: {
  name?: string | null;
  address?: string | null;
  hops?: number | null;
  chain?: Chain | null;
}) {
  if (!name || !address) {
    return (
      <div className="mt-2 border-t border-border pt-2">
        <div className="label-xs">Last exchange reached</div>
        <div className="mono mt-0.5 text-xs text-muted-foreground">Same as nearest VASP — no further exchange on the traced path</div>
      </div>
    );
  }
  return (
    <div className="mt-2 border-t border-border pt-2">
      <div className="label-xs">Last exchange reached</div>
      <div className="mt-0.5 text-sm leading-tight font-semibold break-words text-vasp">{name}</div>
      <div className="mt-1">
        <AddressCell full value={address} chain={chain ?? null} label="Deposit address" />
      </div>
      <div className="mono text-xs text-muted-foreground">
        {hops ?? "—"} hop{hops === 1 ? "" : "s"} · where the funds may sit now
      </div>
    </div>
  );
}
