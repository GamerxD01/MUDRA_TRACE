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
import { mockCases, mockEntities, mockTransactions, mockWallets, shortAddr } from "@/lib/intel/data";
import { setActiveCase } from "@/lib/intel/store";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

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
    window.addEventListener("tracex:open-palette", handler);
    return () => window.removeEventListener("tracex:open-palette", handler);
  }, []);

  const go = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search blockchain intelligence — wallet, tx hash, entity, case…" />
      <CommandList>
        <CommandEmpty>No intelligence records matched.</CommandEmpty>
        <CommandGroup heading="Cases">
          {mockCases.map((c) => (
            <CommandItem
              key={c.id}
              value={`${c.id} ${c.name} ${c.type}`}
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
        <CommandGroup heading="Wallets">
          {mockWallets.map((w) => (
            <CommandItem
              key={w.address}
              value={`${w.address} ${w.label}`}
              onSelect={() => go(() => navigate({ to: "/wallet", search: { address: w.address } }))}
            >
              <span className="mono text-xs">{shortAddr(w.address, 10, 6)}</span>
              <span className="text-muted-foreground">
                {w.chain} · {w.label}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Entities">
          {mockEntities.slice(0, 8).map((e) => (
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
        <CommandGroup heading="Recent transactions">
          {mockTransactions.slice(0, 6).map((t) => (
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
      </CommandList>
    </CommandDialog>
  );
}
