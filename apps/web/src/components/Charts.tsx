// Small SVG charts for the dashboards. Palette validated with the dataviz
// validator (light surface #ffffff): series-1 #257de0, series-2 #f47230 —
// CVD ΔE 26.6, normal ΔE 35.2. Orange is under 3:1 contrast on white, so every
// chart has a legend, a hover tooltip, and a "Show as table" view.
import { useRef, useState, type ReactNode } from "react";

export const SERIES = ["var(--series-1)", "var(--series-2)"] as const;
const GRID = "var(--chart-grid)";
const AXIS_TEXT = "var(--chart-axis)";
export const REF = "var(--chart-ref)";

function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const show = (e: React.MouseEvent, body: ReactNode) => {
    const r = box.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, body });
  };
  const el = tip && (
    <div style={{ position: "absolute", left: Math.min(tip.x + 12, (box.current?.clientWidth ?? 400) - 190), top: tip.y + 12, background: "var(--surface)", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 8, boxShadow: "var(--shadow-lg)", padding: "8px 10px", fontSize: 12, pointerEvents: "none", zIndex: 5, minWidth: 150 }}>
      {tip.body}
    </div>
  );
  return { box, show, hide: () => setTip(null), el };
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="row gap-12 small" style={{ color: "var(--ink-2)" }}>
      {items.map((i) => (
        <span key={i.label} className="row gap-4">
          {i.dashed ? <svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" style={{ stroke: i.color }} strokeWidth="2" strokeDasharray="4 3" /></svg> : <span style={{ width: 10, height: 10, borderRadius: 2, background: i.color, display: "inline-block" }} />}
          {i.label}
        </span>
      ))}
    </div>
  );
}

export function ChartFrame({ title, sub, legend, table, children }: { title: string; sub?: string; legend?: ReactNode; table: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        <button className="btn sm ghost" onClick={() => setAsTable(!asTable)}>{asTable ? "Show chart" : "Show as table"}</button>
      </div>
      <div className="card-body col gap-12">
        {!asTable && legend}
        {asTable ? <div className="table-wrap" style={{ maxHeight: 340, overflow: "auto" }}>{table}</div> : children}
      </div>
    </div>
  );
}

/** Vertical bars, optionally two stacked segments, with a dashed target line. Values in minutes. */
export function StackedBars({ data, seriesNames, targetMin, targetLabel, height = 220, fmt }: {
  data: { key: string; label: string; sub?: string; values: number[]; note?: string; muted?: boolean }[];
  seriesNames: string[];
  targetMin?: number;
  targetLabel?: string;
  height?: number;
  fmt: (min: number) => string;
}) {
  const t = useTip();
  const W = 720, H = height, L = 34, R = 8, T = 10, B = 26;
  const maxV = Math.max(targetMin ?? 0, ...data.map((d) => d.values.reduce((a, b) => a + b, 0)), 60);
  const yMax = Math.ceil(maxV / 120) * 120; // 2-hour steps
  const y = (m: number) => T + (H - T - B) * (1 - m / yMax);
  const slot = (W - L - R) / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(22, slot * 0.62));
  const ticks = Array.from({ length: yMax / 120 + 1 }, (_, i) => i * 120);
  return (
    <div ref={t.box} style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${seriesNames.join(" and ")} per day`}>
        {ticks.map((m) => (
          <g key={m}>
            <line x1={L} x2={W - R} y1={y(m)} y2={y(m)} style={{ stroke: GRID }} strokeWidth="1" />
            <text x={L - 6} y={y(m) + 4} fontSize="10" textAnchor="end" style={{ fill: AXIS_TEXT }}>{m / 60}h</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = L + slot * i + (slot - bw) / 2;
          let base = 0;
          const segs = d.values.map((v, s) => {
            const y0 = y(base), y1 = y(base + v);
            base += v;
            return { s, v, top: y1, h: Math.max(0, y0 - y1 - (s > 0 ? 2 : 0)) }; // 2px surface gap between segments
          });
          const total = d.values.reduce((a, b) => a + b, 0);
          const lastSeg = [...segs].reverse().find((g) => g.v > 0);
          return (
            <g key={d.key} onMouseMove={(e) => t.show(e, (
              <div className="col gap-4">
                <b>{d.label}{d.sub ? ` · ${d.sub}` : ""}</b>
                {d.values.map((v, s) => <span key={s} className="row between gap-12"><span className="row gap-4"><span style={{ width: 8, height: 8, borderRadius: 2, background: SERIES[s] }} />{seriesNames[s]}</span><b>{fmt(v)}</b></span>)}
                {d.values.length > 1 && <span className="row between gap-12 muted"><span>Total</span><span>{fmt(total)}</span></span>}
                {d.note && <span className="muted">{d.note}</span>}
              </div>
            ))} onMouseLeave={t.hide}>
              <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill="transparent" />
              {segs.map((g) => g.h > 0 && (
                g === lastSeg
                  ? <path key={g.s} d={roundedTop(x, g.top, bw, g.h, Math.min(4, bw / 2))} style={{ fill: SERIES[g.s] }} opacity={d.muted ? 0.45 : 1} />
                  : <rect key={g.s} x={x} y={g.top} width={bw} height={g.h} style={{ fill: SERIES[g.s] }} opacity={d.muted ? 0.45 : 1} />
              ))}
              {(i % Math.ceil(data.length / 16) === 0) && <text x={x + bw / 2} y={H - 8} fontSize="10" textAnchor="middle" style={{ fill: AXIS_TEXT }}>{d.label}</text>}
            </g>
          );
        })}
        {targetMin !== undefined && (
          <g>
            <line x1={L} x2={W - R} y1={y(targetMin)} y2={y(targetMin)} style={{ stroke: REF }} strokeWidth="1.5" strokeDasharray="5 4" opacity="0.7" />
            {targetLabel && <text x={W - R} y={y(targetMin) - 4} fontSize="10" textAnchor="end" style={{ fill: AXIS_TEXT }}>{targetLabel}</text>}
          </g>
        )}
      </svg>
      {t.el}
    </div>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** Horizontal bars, one series, with an optional target tick per row. */
export function HBars({ rows, fmt, maxValue, color = SERIES[0], valueLabel, markerLabel }: {
  rows: { key: string; label: string; value: number; marker?: number; badge?: ReactNode; note?: string }[];
  fmt: (v: number) => string;
  maxValue?: number;
  color?: string;
  valueLabel: string;
  markerLabel?: string;
}) {
  const t = useTip();
  const max = maxValue ?? Math.max(1, ...rows.map((r) => Math.max(r.value, r.marker ?? 0)));
  return (
    <div ref={t.box} className="col" style={{ position: "relative", gap: 6 }}>
      {rows.map((r) => {
        const w = (r.value / max) * 100;
        return (
          <div key={r.key} className="row" style={{ gap: 10 }} onMouseMove={(e) => t.show(e, (
            <div className="col gap-4"><b>{r.label}</b><span className="row between gap-12"><span>{valueLabel}</span><b>{fmt(r.value)}</b></span>{r.marker !== undefined && markerLabel && <span className="row between gap-12 muted"><span>{markerLabel}</span><span>{fmt(r.marker)}</span></span>}{r.note && <span className="muted">{r.note}</span>}</div>
          ))} onMouseLeave={t.hide}>
            <span className="small" style={{ width: 150, flex: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
            <div style={{ position: "relative", flex: 1, height: 16 }}>
              <div style={{ position: "absolute", left: 0, top: 3, height: 10, width: `${Math.max(0.5, w)}%`, background: color, borderRadius: "0 4px 4px 0" }} />
              {r.marker !== undefined && <div title={markerLabel} style={{ position: "absolute", left: `calc(${(r.marker / max) * 100}% - 1px)`, top: 0, width: 2, height: 16, background: REF, opacity: 0.75 }} />}
            </div>
            <span className="small num" style={{ width: 92, textAlign: "right", flex: "none" }}>{fmt(r.value)}</span>
            <span style={{ width: 96, flex: "none" }}>{r.badge}</span>
          </div>
        );
      })}
      {t.el}
    </div>
  );
}

/** A thin 100% bar for parts of a whole (e.g. days present / leave / absent), labelled, not colour-only. */
export function PartsBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="col gap-8">
      <div style={{ display: "flex", height: 12, borderRadius: 6, overflow: "hidden", gap: 2, background: "var(--surface)" }}>
        {parts.filter((p) => p.value > 0).map((p) => <div key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
      </div>
      <div className="row wrap gap-12 small">
        {parts.map((p) => <span key={p.label} className="row gap-4"><span style={{ width: 10, height: 10, borderRadius: 2, background: p.color }} />{p.label} <b>{p.value}</b></span>)}
      </div>
    </div>
  );
}
