import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  Activity,
  AlertTriangle,
  Boxes,
  Building2,
  FileText,
  Gauge,
  LayoutGrid,
  ListPlus,
  Network,
  Plug,
  Search,
  Settings,
  ShieldCheck,
  Share2,
  Table2,
  Wallet,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  hydrateLiveCases,
  sweepTracked,
  useActiveCase,
  useAgencyProfile,
  useCases,
  useOpenAlertCount,
  useTracked,
  useTracking,
} from "@/lib/intel/store";
import { CommandPalette } from "@/components/intel/CommandPalette";
import { NewInvestigation } from "@/components/intel/NewInvestigation";
import { AiChatWidget } from "@/components/intel/AiChatWidget";
import mudraLogo from "@/assets/mudra-logo.png";

const NAV = [
  {
    group: "Investigate",
    items: [
      { to: "/", label: "Command Center", icon: LayoutGrid },
      { to: "/investigations", label: "Investigations", icon: Boxes },
      { to: "/wallet", label: "Wallet Intelligence", icon: Wallet },
      { to: "/transactions", label: "Transaction Explorer", icon: Table2 },
      { to: "/bulk", label: "Bulk Wallet Intake", icon: ListPlus },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { to: "/graph", label: "Fund Flow Graph", icon: Share2 },
      { to: "/attribution", label: "VASP Attribution", icon: ShieldCheck },
      { to: "/entities", label: "Entity Intelligence", icon: Building2 },
      { to: "/risk", label: "Risk & Typology", icon: Gauge },
      { to: "/cross-chain", label: "Cross-Chain Intelligence", icon: Network },
      { to: "/alerts", label: "Alerts", icon: AlertTriangle },
    ],
  },
  {
    group: "Operations",
    items: [
      { to: "/reports", label: "Reports", icon: FileText },
      { to: "/requests", label: "VASP Requests", icon: Activity },
      { to: "/integrations", label: "API / Integrations", icon: Plug },
      { to: "/settings", label: "System Settings", icon: Settings },
    ],
  },

] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const activeCase = useActiveCase();
  useEffect(() => {
    hydrateLiveCases();
  }, []);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const cases = useCases();
  const trackedWallets = useTracked();
  const tracking = useTracking();
  const openAlerts = useOpenAlertCount();
  const profile = useAgencyProfile();
  // Initials from the configured officer name: first + last word.
  const nameWords = profile.officer.replace(/\./g, " ").split(/\s+/).filter(Boolean);
  const initials = nameWords.length
    ? (nameWords[0]![0]! + (nameWords.length > 1 ? nameWords[nameWords.length - 1]![0]! : "")).toUpperCase()
    : "—";
  const unitLine = [profile.agency, profile.jurisdiction].filter(Boolean).join(" · ");
  const openCaseCount = cases.filter((c) => c.status !== "CLOSED").length;
  const isDemo = activeCase?.dataSource === "demo";

  return (
    <div className="flex min-h-screen">
      <CommandPalette />
      <aside className="sticky top-0 flex h-screen w-[248px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
        <div className="flex items-center gap-2.5 border-b border-sidebar-border px-4 py-3.5">
          <div className="grid size-8 place-items-center rounded-sm border border-primary/50 bg-primary/10">
            <img src={mudraLogo} alt="Mudra Trace logo" className="size-5 object-contain" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-[0.18em]">MUDRA TRACE</div>
            <div className="text-[0.5625rem] tracking-[0.12em] text-muted-foreground uppercase">
              VASP Attribution Engine
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
          {NAV.map((section) => (
            <div key={section.group}>
              <div className="px-2.5 pb-1.5 text-[0.5625rem] font-semibold tracking-[0.16em] text-muted-foreground/70 uppercase">
                {section.group}
              </div>
              {section.items.map((item) => {
                const active =
                  item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    preload="intent"
                    className={cn(
                      "group relative mb-0.5 flex items-center gap-2.5 rounded-sm py-2 pr-2.5 pl-3.5 text-[0.8125rem] transition-colors",
                      active
                        ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                        : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full transition-colors",
                        active ? "bg-primary" : "bg-transparent",
                      )}
                    />
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        active ? "text-primary" : "text-muted-foreground/80",
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                    {item.to === "/alerts" && openAlerts > 0 ? (
                      <span className="mono ml-auto rounded-sm bg-critical/15 px-1.5 text-[0.625rem] text-critical">
                        {openAlerts}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="space-y-2 border-t border-sidebar-border p-3">
          <div className="rounded-sm border border-border bg-surface/60 p-2.5">
            <div className="label-xs text-[0.5625rem]">Current case</div>
            {activeCase ? (
              <>
                <Link
                  to="/investigations/$caseId"
                  params={{ caseId: activeCase.id }}
                  className="mono mt-0.5 block text-xs text-primary hover:underline"
                >
                  {activeCase.id}
                </Link>
                <div className="truncate text-[0.6875rem] text-muted-foreground">{activeCase.type}</div>
              </>
            ) : (
              <div className="mt-0.5 text-[0.6875rem] text-muted-foreground">No active trace</div>
            )}
          </div>
          <Link
            to="/investigations"
            className="flex items-center justify-between rounded-sm border border-border bg-surface/60 px-2.5 py-2 text-[0.6875rem] hover:border-primary/40"
          >
            <span className="text-muted-foreground">Open cases</span>
            <span className="mono text-primary">{openCaseCount}</span>
          </Link>
          {/* Officer card — from Settings → Agency profile, never hard-coded. */}
          <Link
            to="/settings"
            className="flex items-center gap-2 rounded-sm border border-border bg-surface/60 px-2.5 py-2 hover:border-primary/40"
          >
            <div className="grid size-7 place-items-center rounded-sm bg-primary/15 text-[0.625rem] font-semibold text-primary">
              {initials}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-xs">
                {profile.officer
                  ? [profile.rank, profile.officer].filter(Boolean).join(" ")
                  : "Officer not configured"}
              </div>
              <div className="truncate text-[0.625rem] text-muted-foreground">
                {unitLine || "Set agency in Settings"}
              </div>
            </div>
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-background/85 px-5 py-2.5 backdrop-blur">
          <button
            onClick={() => window.dispatchEvent(new Event("mudra:open-palette"))}
            className="flex h-8 flex-1 max-w-md items-center gap-2 rounded-sm border border-border bg-surface px-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/40"
          >
            <Search className="size-3.5" />
            Search wallet, tx hash, entity, case…
            <kbd className="mono ml-auto rounded-sm border border-border px-1 text-[0.625rem]">
              CTRL K
            </kbd>
          </button>
          {isDemo ? (
            <span className="hidden items-center gap-1.5 rounded-sm border border-medium/40 bg-medium/10 px-2 py-1 text-[0.625rem] font-semibold tracking-wider text-medium lg:flex">
              DEMO DATA
            </span>
          ) : (
            <span className="hidden items-center gap-1.5 rounded-sm border border-low/40 bg-low/10 px-2 py-1 text-[0.625rem] font-semibold tracking-wider text-low lg:flex">
              LIVE CHAIN DATA
            </span>
          )}
          {trackedWallets.length > 0 ? (
            <button
              onClick={() => void sweepTracked(true)}
              title="Check tracked wallets for new movement now"
              className="hidden items-center gap-1.5 rounded-sm border border-border px-2 py-1 text-[0.6875rem] text-muted-foreground transition-colors hover:border-primary/40 md:flex"
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  tracking.busy ? "animate-pulse bg-medium" : "bg-low",
                )}
              />
              {tracking.busy ? "CHECKING WALLETS" : `TRACKING ${trackedWallets.length}`}
            </button>
          ) : null}

          <AiChatWidget />
          <NewInvestigation />
        </header>
        <main className="mx-auto min-w-0 w-full max-w-[1600px] flex-1 space-y-5 p-5 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
