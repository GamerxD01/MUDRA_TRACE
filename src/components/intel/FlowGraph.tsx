import { useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Filter,
  Maximize2,
  Minus,
  Plus,
  Route,
  ShieldAlert,
  Waypoints,
} from "lucide-react";
import type { CaseGraph, GraphEdge, GraphNode } from "@/lib/intel/types";
import { cn } from "@/lib/utils";
import { amount, usd, utc } from "@/lib/intel/format";
import { CopyableAddress, Mono, RiskChip, Tag } from "./primitives";
import { addressUrl } from "@/lib/intel/explorer";
import { Button } from "@/components/ui/button";
import { useAllTransactions } from "@/lib/intel/store";

/** Matches the shortened form stored on legacy graph nodes: 8 chars … last 4. */
function shortKey(a: string) {
  return a.length > 16 ? `${a.slice(0, 8)}…${a.slice(-4)}`.toLowerCase() : a.toLowerCase();
}

const KIND_STYLE: Record<
  GraphNode["kind"],
  { stroke: string; fill: string; badge: string }
> = {
  suspect: { stroke: "var(--critical)", fill: "color-mix(in oklch, var(--critical) 16%, var(--card))", badge: "SUSPECT" },
  unknown: { stroke: "var(--muted-foreground)", fill: "var(--surface)", badge: "UNKNOWN" },
  intermediary: { stroke: "var(--high)", fill: "color-mix(in oklch, var(--high) 12%, var(--card))", badge: "INTERMEDIARY" },
  deposit: { stroke: "var(--primary)", fill: "color-mix(in oklch, var(--primary) 12%, var(--card))", badge: "DEPOSIT" },
  hot: { stroke: "var(--info)", fill: "color-mix(in oklch, var(--info) 12%, var(--card))", badge: "HOT WALLET" },
  mixer: { stroke: "var(--critical)", fill: "color-mix(in oklch, var(--critical) 12%, var(--card))", badge: "MIXER" },
  bridge: { stroke: "var(--medium)", fill: "color-mix(in oklch, var(--medium) 12%, var(--card))", badge: "BRIDGE" },
  swap: { stroke: "var(--medium)", fill: "color-mix(in oklch, var(--medium) 12%, var(--card))", badge: "SWAP ROUTER" },
  defi: { stroke: "var(--chart-2)", fill: "color-mix(in oklch, var(--chart-2) 12%, var(--card))", badge: "DEFI" },
  otc: { stroke: "var(--high)", fill: "color-mix(in oklch, var(--high) 12%, var(--card))", badge: "OTC" },
  sanctioned: { stroke: "var(--critical)", fill: "color-mix(in oklch, var(--critical) 16%, var(--card))", badge: "SANCTIONED" },
  vasp: { stroke: "var(--vasp)", fill: "color-mix(in oklch, var(--vasp) 14%, var(--card))", badge: "VASP" },
};


const NODE_W = 168;
const NODE_H = 62;

interface Props {
  graph: CaseGraph;
  height?: number;
  vaspName?: string | null;
}

export function FlowGraph({ graph, height = 560, vaspName }: Props) {
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [tracing, setTracing] = useState(false);
  const [traceStep, setTraceStep] = useState(-1);
  const [hideLowValue, setHideLowValue] = useState(false);
  const [assetFilter, setAssetFilter] = useState<string>("ALL");
  const [minRisk, setMinRisk] = useState(0);
  const [highlightVasp, setHighlightVasp] = useState(true);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const assets = useMemo(
    () => ["ALL", ...Array.from(new Set(graph.edges.map((e) => e.asset)))],
    [graph],
  );

  // Legacy cases stored only the shortened address on graph nodes. Recover the
  // full address by matching that short form against the ledger we already hold.
  const allTx = useAllTransactions();
  const shortToFull = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of allTx) {
      for (const a of [t.from, t.to]) {
        if (!a) continue;
        const k = shortKey(a);
        if (!m.has(k)) m.set(k, a);
      }
    }
    return m;
  }, [allTx]);

  const selectedAddress = selected
    ? selected.address ?? shortToFull.get((selected.sub ?? "").toLowerCase()) ?? null
    : null;

  const visibleEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) =>
          (!hideLowValue || e.usd >= 3000) &&
          (assetFilter === "ALL" || e.asset === assetFilter) &&
          e.risk >= minRisk &&
          !collapsed.has(e.from),
      ),
    [graph, hideLowValue, assetFilter, minRisk, collapsed],
  );

  const nodeById = useMemo(
    () => Object.fromEntries(graph.nodes.map((n) => [n.id, n])) as Record<string, GraphNode>,
    [graph],
  );

  const visibleNodes = useMemo(() => {
    const keep = new Set<string>(graph.nodes.filter((n) => n.kind === "suspect").map((n) => n.id));
    visibleEdges.forEach((e) => {
      keep.add(e.from);
      keep.add(e.to);
    });
    return graph.nodes.filter((n) => keep.has(n.id));
  }, [graph, visibleEdges]);

  const pathSet = useMemo(() => new Set(graph.vaspPath), [graph]);
  const pathEdges = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < graph.vaspPath.length - 1; i++) {
      const a = graph.vaspPath[i];
      const b = graph.vaspPath[i + 1];
      const e = graph.edges.find((x) => x.from === a && x.to === b);
      if (e) set.add(e.id);
    }
    return set;
  }, [graph]);

  useEffect(() => {
    if (!tracing) return;
    if (traceStep >= graph.vaspPath.length) {
      const t = setTimeout(() => setTracing(false), 400);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setTraceStep((s) => s + 1), 620);
    return () => clearTimeout(t);
  }, [tracing, traceStep, graph.vaspPath.length]);

  const fit = () => {
    const el = wrap.current;
    if (!el) return;
    const xs = graph.nodes.map((n) => n.x);
    const ys = graph.nodes.map((n) => n.y);
    const w = Math.max(...xs) + NODE_W + 60 - (Math.min(...xs) - 60);
    const h = Math.max(...ys) + NODE_H + 60 - (Math.min(...ys) - 60);
    const k = Math.min(el.clientWidth / w, el.clientHeight / h, 1.2);
    setView({
      x: -(Math.min(...xs) - 60) * k + (el.clientWidth - w * k) / 2,
      y: -(Math.min(...ys) - 60) * k + (el.clientHeight - h * k) / 2,
      k,
    });
  };

  useEffect(() => {
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph]);

  const startTrace = () => {
    setTraceStep(0);
    setTracing(true);
    setSelected(nodeById[graph.vaspPath[graph.vaspPath.length - 1] ?? ""] ?? null);
  };

  const traceActive = (id: string) =>
    tracing ? graph.vaspPath.slice(0, traceStep + 1).includes(id) : false;

  const edgePath = (e: GraphEdge) => {
    const a = nodeById[e.from];
    const b = nodeById[e.to];
    if (!a || !b) return "";
    const x1 = a.x + NODE_W;
    const y1 = a.y + NODE_H / 2;
    const x2 = b.x;
    const y2 = b.y + NODE_H / 2;
    const mid = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div className="panel relative overflow-hidden" style={{ height }}>
      {/* toolbar */}
      <div className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-2 border-b border-border bg-card/80 px-3 py-2 backdrop-blur">
        <Button size="sm" onClick={startTrace} className="h-7 gap-1.5 text-[0.6875rem] tracking-wider">
          <Route className="size-3.5" /> TRACE TO NEAREST VASP
        </Button>
        <div className="flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5">
          <button
            onClick={() => setView((v) => ({ ...v, k: Math.min(2.4, v.k * 1.2) }))}
            className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            aria-label="Zoom in"
          >
            <Plus className="size-3.5" />
          </button>
          <button
            onClick={() => setView((v) => ({ ...v, k: Math.max(0.3, v.k / 1.2) }))}
            className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            aria-label="Zoom out"
          >
            <Minus className="size-3.5" />
          </button>
          <button
            onClick={fit}
            className="grid size-6 place-items-center rounded-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            aria-label="Fit graph"
          >
            <Maximize2 className="size-3.5" />
          </button>
        </div>

        <label className="flex items-center gap-1.5 text-[0.6875rem] tracking-wider text-muted-foreground">
          <Filter className="size-3.5" />
          <select
            value={assetFilter}
            onChange={(e) => setAssetFilter(e.target.value)}
            className="mono h-7 rounded-sm border border-border bg-surface px-1.5 text-[0.6875rem] text-foreground"
          >
            {assets.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-[0.6875rem] tracking-wider text-muted-foreground">
          MIN RISK
          <input
            type="range"
            min={0}
            max={95}
            step={5}
            value={minRisk}
            onChange={(e) => setMinRisk(Number(e.target.value))}
            className="w-20 accent-[var(--primary)]"
          />
          <span className="mono text-foreground">{minRisk}</span>
        </label>

        <button
          onClick={() => setHideLowValue((v) => !v)}
          className={cn(
            "h-7 rounded-sm border px-2 text-[0.6875rem] font-semibold tracking-wider",
            hideLowValue
              ? "border-primary/50 bg-primary/10 text-primary"
              : "border-border bg-surface text-muted-foreground",
          )}
        >
          HIDE &lt; $3K
        </button>
        <button
          onClick={() => setHighlightVasp((v) => !v)}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-sm border px-2 text-[0.6875rem] font-semibold tracking-wider",
            highlightVasp
              ? "border-vasp/50 bg-vasp/10 text-vasp"
              : "border-border bg-surface text-muted-foreground",
          )}
        >
          <ShieldAlert className="size-3.5" /> HIGHLIGHT VASPs
        </button>
      </div>

      {/* canvas */}
      <div
        ref={wrap}
        className="absolute inset-0 top-[42px] cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
        }}
        onMouseMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
        }}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => (drag.current = null)}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1 / 1.08 : 1.08;
          setView((v) => ({ ...v, k: Math.min(2.4, Math.max(0.3, v.k * factor)) }));
        }}
      >
        <svg className="size-full">
          <defs>
            <marker id="arrow" markerWidth="9" markerHeight="9" refX="8" refY="3" orient="auto">
              <path d="M0,0 L0,6 L8,3 z" fill="var(--muted-foreground)" />
            </marker>
            <marker id="arrow-hot" markerWidth="9" markerHeight="9" refX="8" refY="3" orient="auto">
              <path d="M0,0 L0,6 L8,3 z" fill="var(--primary)" />
            </marker>
          </defs>
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            {visibleEdges.map((e) => {
              const hot = tracing
                ? pathEdges.has(e.id) &&
                  graph.vaspPath.indexOf(e.to) <= traceStep &&
                  traceStep >= 0
                : false;
              const a = nodeById[e.from];
              const b = nodeById[e.to];
              if (!a || !b) return null;
              const mx = (a.x + NODE_W + b.x) / 2;
              const my = (a.y + b.y) / 2 + NODE_H / 2;
              return (
                <g key={e.id}>
                  <path
                    d={edgePath(e)}
                    fill="none"
                    stroke={hot ? "var(--primary)" : "var(--border)"}
                    strokeWidth={hot ? 2.4 : 1.4}
                    markerEnd={hot ? "url(#arrow-hot)" : "url(#arrow)"}
                    strokeDasharray={hot ? "8 6" : undefined}
                    style={hot ? { animation: "trace-dash 1s linear infinite" } : undefined}
                  />
                  <g transform={`translate(${mx - 46}, ${my - 26})`}>
                    <rect
                      width="92"
                      height="34"
                      rx="3"
                      fill="var(--card)"
                      stroke={hot ? "var(--primary)" : "var(--border)"}
                    />
                    <text x="8" y="14" className="mono" fontSize="10" fill="var(--foreground)">
                      {amount(e.amount, e.asset)}
                    </text>
                    <text x="8" y="26" className="mono" fontSize="9" fill="var(--muted-foreground)">
                      {usd(e.usd)} · {e.txCount} tx
                    </text>
                  </g>
                </g>
              );
            })}

            {visibleNodes.map((n) => {
              const s = KIND_STYLE[n.kind];
              const onPath = pathSet.has(n.id);
              const active = traceActive(n.id);
              const isSel = selected?.id === n.id;
              const glow = active || isSel || (highlightVasp && n.kind === "vasp");
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x},${n.y})`}
                  onClick={() => setSelected(n)}
                  onDoubleClick={() =>
                    setCollapsed((c) => {
                      const next = new Set(c);
                      if (next.has(n.id)) next.delete(n.id);
                      else next.add(n.id);
                      return next;
                    })
                  }
                  className="cursor-pointer"
                >
                  {active ? (
                    <rect
                      width={NODE_W}
                      height={NODE_H}
                      rx="4"
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="2"
                      style={{ animation: "pulse-ring 1.2s ease-out infinite", transformOrigin: "center" }}
                    />
                  ) : null}
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx="4"
                    fill={s.fill}
                    stroke={glow ? "var(--primary)" : s.stroke}
                    strokeWidth={glow ? 2 : 1.2}
                    opacity={tracing && !active && onPath ? 0.5 : 1}
                  />
                  <rect width="3" height={NODE_H} rx="1.5" fill={s.stroke} />
                  <text x="12" y="19" fontSize="10" fill="var(--muted-foreground)" letterSpacing="1">
                    {s.badge}
                  </text>
                  <text x="12" y="36" fontSize="12" fontWeight="600" fill="var(--foreground)">
                    {n.label.length > 20 ? `${n.label.slice(0, 19)}…` : n.label}
                  </text>
                  <text x="12" y="51" className="mono" fontSize="10" fill="var(--muted-foreground)">
                    {n.sub}
                  </text>
                  <circle cx={NODE_W - 14} cy="16" r="5" fill={s.stroke} opacity="0.9" />
                  {collapsed.has(n.id) ? (
                    <text x={NODE_W - 42} y="52" fontSize="9" fill="var(--medium)">
                      COLLAPSED
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* legend */}
      <div className="absolute bottom-3 left-3 z-10 flex flex-wrap gap-1.5">
        {(["suspect", "intermediary", "deposit", "mixer", "bridge", "vasp"] as GraphNode["kind"][]).map(
          (k) => (
            <span
              key={k}
              className="flex items-center gap-1.5 rounded-sm border border-border bg-card/80 px-2 py-0.5 text-[0.625rem] tracking-wider text-muted-foreground backdrop-blur"
            >
              <span className="size-2 rounded-full" style={{ background: KIND_STYLE[k].stroke }} />
              {KIND_STYLE[k].badge}
            </span>
          ),
        )}
      </div>

      {/* inspector */}
      <div className="absolute right-3 top-14 z-10 w-64 rounded-sm border border-border bg-card/92 p-3 backdrop-blur">
        {selected ? (
          <>
            <div className="flex items-center justify-between">
              <Tag tone={selected.kind === "vasp" ? "vasp" : "primary"}>
                {KIND_STYLE[selected.kind].badge}
              </Tag>
              <RiskChip score={selected.risk} />
            </div>
            <div className="mt-2 text-sm font-semibold">{selected.label}</div>
            {selected.address ? (
              <CopyableAddress
                value={selected.address}
                head={12}
                tail={10}
                href={addressUrl(selected.chain, selected.address)}
                label="Graph address"
                className="text-muted-foreground"
              />
            ) : (
              <Mono className="text-muted-foreground">{selected.sub || "—"}</Mono>
            )}
            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
              <div className="flex justify-between">
                <span>Network</span>
                <span className="text-foreground">{selected.chain}</span>
              </div>
              <div className="flex justify-between">
                <span>Inbound edges</span>
                <span className="text-foreground">
                  {graph.edges.filter((e) => e.to === selected.id).length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Outbound edges</span>
                <span className="text-foreground">
                  {graph.edges.filter((e) => e.from === selected.id).length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>On VASP path</span>
                <span className={pathSet.has(selected.id) ? "text-primary" : "text-foreground"}>
                  {pathSet.has(selected.id) ? "YES" : "NO"}
                </span>
              </div>
            </div>
            <div className="mt-3 flex gap-1.5">
              <button
                onClick={() =>
                  setCollapsed((c) => {
                    const n = new Set(c);
                    if (n.has(selected.id)) n.delete(selected.id);
                    else n.add(selected.id);
                    return n;
                  })
                }
                className="flex-1 rounded-sm border border-border bg-surface px-2 py-1 text-[0.625rem] font-semibold tracking-wider text-muted-foreground hover:text-foreground"
              >
                {collapsed.has(selected.id) ? "EXPAND" : "COLLAPSE"}
              </button>
              <button
                onClick={startTrace}
                className="flex-1 rounded-sm border border-primary/40 bg-primary/10 px-2 py-1 text-[0.625rem] font-semibold tracking-wider text-primary"
              >
                TRACE
              </button>
            </div>
          </>
        ) : (
          <div className="text-xs text-muted-foreground">
            <div className="label-xs mb-1 flex items-center gap-1.5">
              <Crosshair className="size-3.5" /> Node inspector
            </div>
            Click a node to inspect. Double-click to collapse its downstream branch. Drag to pan,
            scroll to zoom.
          </div>
        )}
      </div>

      {/* trace explanation */}
      {tracing || traceStep >= 0 ? (
        <div className="absolute bottom-3 right-3 z-10 w-80 rounded-sm border border-primary/40 bg-card/92 p-3 backdrop-blur">
          <div className="label-xs flex items-center gap-1.5 text-primary">
            <Waypoints className="size-3.5" /> Shortest path to VASP
          </div>
          <div className="mono mt-2 text-[0.6875rem] leading-relaxed text-foreground">
            {graph.vaspPath
              .map((id) => nodeById[id]?.label ?? id)
              .join("  →  ")}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {graph.vaspPath.length - 1} hops to{" "}
            <span className="text-vasp">{vaspName ?? "terminal cluster"}</span>. The terminal
            deposit address forwards exclusively to the exchange hot wallet, with no intermediary
            after deposit.
          </p>
          <div className="mt-2 text-[0.625rem] text-muted-foreground">
            Last edge observed{" "}
            {utc(graph.edges[graph.edges.length - 1]?.timestamp ?? new Date().toISOString())}
          </div>
        </div>
      ) : null}
    </div>
  );
}
