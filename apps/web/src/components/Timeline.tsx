// One day as a bar: green while checked in, amber while out on a break.
// This is the "actual truth" a manager sees next to the 8-hour total.
import { fmtClock, fmtHours, startOfDay, HOUR, type Punch } from "@synq/core";

export function DayTimeline({ punches, date, nowMs, compact }: { punches: Punch[]; date: string; nowMs?: number; compact?: boolean }) {
  const live = punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  const day0 = startOfDay(date);
  const firstH = Math.min(8, ...live.map((p) => Math.floor((p.at - day0) / HOUR)));
  const lastH = Math.max(20, ...live.map((p) => Math.ceil((p.at - day0) / HOUR)));
  const from = day0 + firstH * HOUR;
  const to = day0 + lastH * HOUR;
  const pct = (t: number) => `${((Math.min(Math.max(t, from), to) - from) / (to - from)) * 100}%`;
  const w = (a: number, b: number) => `${((Math.min(b, to) - Math.max(a, from)) / (to - from)) * 100}%`;

  const segs: { a: number; b: number; kind: "in" | "break"; open?: boolean }[] = [];
  for (let i = 0; i < live.length; i++) {
    const p = live[i];
    const n = live[i + 1];
    if (p.kind === "in") {
      const end = n ? n.at : nowMs && nowMs > p.at && nowMs - p.at < 16 * HOUR ? nowMs : p.at;
      segs.push({ a: p.at, b: end, kind: "in", open: !n });
    } else if (n && n.kind === "in") segs.push({ a: p.at, b: n.at, kind: "break" });
  }
  const height = compact ? 14 : 22;
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ position: "relative", height, background: "var(--grey-soft)", borderRadius: 6, overflow: "hidden" }}>
        {segs.map((s, i) => (
          <div key={i} title={`${s.kind === "in" ? "In" : "Break"} ${fmtClock(s.a)}–${s.open ? "now" : fmtClock(s.b)} · ${fmtHours((s.b - s.a) / 60000)}`}
            style={{ position: "absolute", top: 0, bottom: 0, left: pct(s.a), width: w(s.a, s.b), background: s.kind === "in" ? "var(--timeline-in)" : "var(--timeline-break)", opacity: s.open ? 0.7 : 1, backgroundImage: s.open ? "repeating-linear-gradient(45deg, rgba(255,255,255,.25) 0 6px, transparent 6px 12px)" : undefined }} />
        ))}
        {nowMs && nowMs > from && nowMs < to && date === localYmd(nowMs) && <div style={{ position: "absolute", top: 0, bottom: 0, left: pct(nowMs), width: 2, background: "var(--brand-2)" }} />}
      </div>
      {!compact && (
        <div style={{ position: "relative", height: 14, marginTop: 3 }}>
          {Array.from({ length: lastH - firstH + 1 }, (_, i) => firstH + i).filter((h) => h % 2 === 0).map((h) => (
            <span key={h} className="tiny muted" style={{ position: "absolute", left: pct(day0 + h * HOUR), transform: "translateX(-50%)" }}>{String(h).padStart(2, "0")}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function localYmd(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function TimelineLegend() {
  return (
    <div className="row gap-12 tiny muted">
      <span className="row gap-4"><span className="dot" style={{ background: "var(--timeline-in)" }} /> Checked in (counts)</span>
      <span className="row gap-4"><span className="dot" style={{ background: "var(--timeline-break)" }} /> Out — break / away (does not count)</span>
    </div>
  );
}
