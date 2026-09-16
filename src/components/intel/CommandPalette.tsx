import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { shortAddr } from "@/lib/intel/data";
import { AddressCell } from "@/components/intel/AddressCell";
import {
  setActiveCase,
  useAllTransactions,
  useCases,
  useEntities,
  useLiveCases,
} from "@/lib/intel/store";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const cases = useCases();
  const live = useLiveCases();
  const entities = useEntities();
  const transactions = useAllTransactions();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener("mudra:open-palette", handler);
    return () => window.removeEventListener("mudra:open-palette", handler);
  }, []);

  const go = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search traced intelligence — wallet, tx hash, entity, case…" />
      <CommandList>
        <CommandEmpty>Nothing traced yet — run a wallet trace to populate search.</CommandEmpty>
        {cases.length ? (
          <CommandGroup heading="Cases">
            {cases.map((c) => (
              <CommandItem
                key={c.id}
                value={`${c.id} ${c.name} ${c.type} ${c.primaryWallet}`}
                onSelect={() =>
                  go(() => {
                    setActiveCase(c.id);
                    navigate({ to: "/investigations/$caseId", params: { caseId: c.id } });
                  })
                }
              >
                <span className="mono text-xs text-primary">{c.id}</span>
                <span className="truncate text-muted-foreground">{c.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {live.length ? (
          <CommandGroup heading="Wallets">
            {live.map((c) => (
              <CommandItem
                key={c.wallet.address}
                value={`${c.wallet.address} ${c.wallet.label}`}
                onSelect={() =>
                  go(() => {
                    setActiveCase(c.investigation.id);
                    navigate({ to: "/wallet", search: { address: c.wallet.address } });
                  })
                }
              >
                <AddressCell
                  value={c.wallet.address}
                  chain={c.wallet.chain}
                  head={10}
                  tail={6}
                  className="text-xs"
                />
                <span className="text-muted-foreground">
                  {c.wallet.chain} · {c.wallet.label}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {entities.length ? (
          <CommandGroup heading="Entities">
            {entities.slice(0, 8).map((e) => (
              <CommandItem
                key={e.id}
                value={`${e.name} ${e.type}`}
                onSelect={() => go(() => navigate({ to: "/entities", search: { id: e.id } }))}
              >
                <span>{e.name}</span>
                <span className="text-muted-foreground">{e.type}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {transactions.length ? (
          <CommandGroup heading="Recent transactions">
            {transactions.slice(0, 8).map((t) => (
              <CommandItem
                key={t.id}
                value={t.hash}
                onSelect={() =>
                  go(() => {
                    setActiveCase(t.caseId);
                    navigate({ to: "/transactions" });
                  })
                }
              >
                <span className="mono text-xs">TX {shortAddr(t.hash, 12, 8)}</span>
                <span className="text-muted-foreground">{t.chain}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
