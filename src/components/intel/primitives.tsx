import { useState, type MouseEvent, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { shortAddr } from "@/lib/intel/data";
import { riskBg, riskBand } from "@/lib/intel/format";

export function Panel({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("panel flex flex-col", className)}>
      {title ? (
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
          <h2 className="label-xs text-foreground/80">{title}</h2>
          {action}
        </header>
      ) : null}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
      <div>
        {eyebrow ? <div className="label-xs mb-1">{eyebrow}</div> : null}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Mono({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <span className={cn("mono text-[0.8125rem]", className)}>{children}</span>;
}

export function RiskChip({ score, label }: { score: number; label?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[0.6875rem] font-semibold tracking-wider",
        riskBg(score),
      )}
    >
      {label ?? riskBand(score)} {score}
    </span>
  );
}

export function Tag({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "primary" | "vasp" | "info" | "success" | "warning" | "critical";
  className?: string;
}) {
  const tones = {
    neutral: "border-border bg-surface text-muted-foreground",
    primary: "border-primary/40 bg-primary/10 text-primary",
    vasp: "border-vasp/40 bg-vasp/10 text-vasp",
    info: "border-info/40 bg-info/10 text-info",
    success: "border-success/40 bg-success/10 text-success",
    warning: "border-warning/40 bg-warning/10 text-warning",
    critical: "border-critical/40 bg-critical/10 text-critical",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-sm border px-2 py-0.5 text-[0.6875rem] font-semibold tracking-wider uppercase",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatTile({
  label,
  value,
  delta,
  tone,
}: {
  label: string;
  value: string;
  delta?: string;
  tone?: "critical" | "primary";
}) {
  return (
    <div className="panel relative flex h-[92px] flex-col justify-between overflow-hidden px-4 py-3 transition-colors hover:border-primary/30">
      <div className="scanline absolute inset-x-0 top-0 h-px opacity-40" />
      <div
        className="truncate text-[0.625rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
        title={label}
      >
        {label}
      </div>
      <div>
        <div
          className={cn(
            "mono text-2xl leading-none font-semibold tracking-tight",
            tone === "critical" ? "text-critical" : tone === "primary" ? "text-primary" : "",
          )}
        >
          {value}
        </div>
        {delta ? (
          <div className="mt-1 truncate text-[0.6875rem] text-muted-foreground" title={delta}>
            {delta}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function Meter({
  value,
  tone = "primary",
}: {
  value: number;
  tone?: "primary" | "risk";
}) {
  // Kept in lockstep with riskBand() in lib/intel/format.ts (85/65/40) — this
  // used to hardcode a different 90/70/40 ladder, which is exactly the kind
  // of independent threshold that let a meter and a RiskChip disagree about
  // the same score. Route through riskBand() rather than inlining numbers.
  const color =
    tone === "risk"
      ? riskBand(value) === "CRITICAL"
        ? "bg-critical"
        : riskBand(value) === "HIGH"
          ? "bg-high"
          : riskBand(value) === "MEDIUM"
            ? "bg-medium"
            : "bg-low"
      : "bg-primary";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div
        className={cn("h-full rounded-full transition-all duration-700", color)}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function KeyValue({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-2 last:border-0">
      <span className="label-xs">{k}</span>
      <span className="text-right text-sm">{v}</span>
    </div>
  );
}

export function RiskGauge({ score }: { score: number }) {
  const r = 54;
  const c = Math.PI * r;
  const band = riskBand(score);
  const stroke =
    band === "CRITICAL"
      ? "var(--critical)"
      : band === "HIGH"
        ? "var(--high)"
        : band === "MEDIUM"
          ? "var(--medium)"
          : "var(--low)";
  return (
    <div className="relative w-[160px]">
      <svg viewBox="0 0 140 80" className="w-full">
        <path
          d="M 16 74 A 54 54 0 0 1 124 74"
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M 16 74 A 54 54 0 0 1 124 74"
          fill="none"
          stroke={stroke}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          className="transition-all duration-1000"
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="mono text-3xl font-semibold leading-none" style={{ color: stroke }}>
          {score}
        </div>
        <div className="label-xs mt-1">{band} RISK</div>
      </div>
    </div>
  );
}

export function CopyableAddress({
  value,
  head = 10,
  tail = 6,
  className,
  href,
  label,
  full = false,
}: {
  value: string;
  head?: number;
  tail?: number;
  className?: string;
  /** Optional explorer link for the value. */
  href?: string;
  /** Accessible noun used in the copy confirmation. */
  label?: string;
  /** Show the complete value inside a bordered box that scrolls horizontally
   *  instead of shortening it with an ellipsis. */
  full?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  if (!value) return <Mono className={className ?? ""}>—</Mono>;

  const copy = async (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement("textarea");
      el.value = value;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand("copy");
      } catch {
        toast.error("Could not copy — select the text manually");
        document.body.removeChild(el);
        return;
      }
      document.body.removeChild(el);
    }
    setCopied(true);
    toast.success(`${label ?? "Address"} copied`);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const text = full ? value : shortAddr(value, head, tail);
  const copyButton = (
    <button
      type="button"
      onClick={copy}
      title={`Copy ${value}`}
      aria-label={`Copy ${label ?? "address"} ${value}`}
      className="shrink-0 rounded-sm border border-border p-0.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
    </button>
  );

  if (full) {
    return (
      <span className="inline-flex max-w-full items-center gap-1 align-middle">
        <span
          className="block min-w-0 max-w-[22rem] overflow-x-auto whitespace-nowrap rounded-sm border border-border bg-surface/60 px-2 py-1 [scrollbar-width:thin]"
          title={value}
        >
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              onClick={(e) => e.stopPropagation()}
            >
              <Mono className={cn("select-all hover:underline", className)}>{text}</Mono>
            </a>
          ) : (
            <Mono className={cn("select-all", className)}>{text}</Mono>
          )}
        </span>
        {copyButton}
      </span>
    );
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1 align-middle">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          title={value}
          onClick={(e) => e.stopPropagation()}
          className="min-w-0"
        >
          <Mono className={cn("select-all break-all hover:underline", className)}>
            {shortAddr(value, head, tail)}
          </Mono>
        </a>
      ) : (
        <Mono className={cn("select-all break-all", className)} >
          <span title={value}>{shortAddr(value, head, tail)}</span>
        </Mono>
      )}
      <button
        type="button"
        onClick={copy}
        title={`Copy ${value}`}
        aria-label={`Copy ${label ?? "address"} ${value}`}
        className="shrink-0 rounded-sm border border-border p-0.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
      >
        {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      </button>
    </span>
  );
}
