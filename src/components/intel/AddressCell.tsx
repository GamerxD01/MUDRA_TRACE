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
}: {
  value: string | null | undefined;
  chain?: Chain | null;
  head?: number;
  tail?: number;
  className?: string;
  label?: string;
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
      />
    </span>
  );
}
