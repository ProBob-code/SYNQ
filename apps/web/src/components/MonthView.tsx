import { addMonths, fmtClock, fmtDay, fmtHours, fmtMonth, monthOf, parseYmd, type DayRow, type MonthResult, type SheetStatus } from "@synq/core";
import { DAY_STATE, DayPill, Pill } from "./ui";
import { DayTimeline } from "./Timeline";

export function MonthPicker({ value, onChange, today, back = 4 }: { value: string; onChange: (m: string) => void; today: string; back?: number }) {
  const cur = monthOf(today);
  const months = Array.from({ length: back + 1 }, (_, i) => addMonths(cur, -i));
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {months.map((m) => <option key={m} value={m}>{fmtMonth(m)}</option>)}
    </select>
  );
}

const STEPS: SheetStatus[] = ["open", "submitted", "approved", "locked", "sent"];
const STEP_LABEL: Record<SheetStatus, string> = { open: "You review", submitted: "Submitted", approved: "Manager approved", locked: "HR locked", sent: "Sent to SAP" };

export function StatusFlow({ status }: { status: SheetStatus }) {
  const at = STEPS.indexOf(status);
  return (
    <div className="flow">
      {STEPS.map((s, i) => (
        <span key={s} className="row gap-4">
          <span className={`step ${i < at ? "done" : i === at ? "on" : ""}`}>{i < at ? "✓ " : ""}{STEP_LABEL[s]}</span>
          {i < STEPS.length - 1 && <span className="arrow">→</span>}
        </span>
      ))}
    </div>
  );
}

export function MonthCalendar({ result, selected, onSelect, sentBack = [] }: { result: MonthResult; selected?: string; onSelect?: (d: string) => void; sentBack?: string[] }) {
  const first = parseYmd(result.days[0].date).getDay();
  const pad = (first + 6) % 7; // Monday first
  return (
    <div className="cal">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="wd" key={d}>{d}</div>)}
      {Array.from({ length: pad }, (_, i) => <div className="day blank" key={`b${i}`} />)}
      {result.days.map((d) => <DayCell key={d.date} d={d} sel={d.date === selected} onClick={() => onSelect?.(d.date)} flagged={sentBack.includes(d.date)} />)}
    </div>
  );
}

function DayCell({ d, sel, onClick, flagged }: { d: DayRow; sel: boolean; onClick: () => void; flagged: boolean }) {
  const off = d.state === "weekend" || d.state === "holiday" || d.state === "future";
  const s = DAY_STATE[d.state];
  return (
    <div className={`day ${off ? "off" : ""} ${sel ? "sel" : ""}`} onClick={onClick} style={{ borderLeft: `3px solid ${s.color}`, ...(flagged ? { outline: "2px dashed var(--warn)" } : {}) }}>
      <div className="n"><span>{parseYmd(d.date).getDate()}</span>{d.noExitScan && <span title="No check-out" style={{ color: "var(--warn)" }}>⚑</span>}</div>
      {d.workedMin > 0 && <span className="h">{fmtHours(d.workedMin)}</span>}
      {d.state === "leave" && <span style={{ color: s.color, fontWeight: 600 }}>{d.leave?.code}</span>}
      {d.state === "holiday" && <span className="tiny">{d.holidayName}</span>}
      {(d.state === "absent" || d.state === "unaccounted" || d.state === "excused") && <span style={{ color: s.color, fontWeight: 600 }}>{s.label}</span>}
      {d.shortMin > 0 && <span className="tiny" style={{ color: "var(--warn)" }}>−{fmtHours(d.shortMin)}</span>}
      {d.extraMin > 0 && <span className="tiny" style={{ color: "var(--good)" }}>+{fmtHours(d.extraMin)}</span>}
      {d.leave?.half && <span className="tiny" style={{ color: "var(--brand-2)" }}>½ {d.leave.code}</span>}
      {d.leave && !d.leave.isLeave && <span className="tiny" style={{ color: "var(--good)" }}>WFH</span>}
    </div>
  );
}

export function DayDetail({ d }: { d: DayRow }) {
  return (
    <div className="col gap-8">
      <div className="row between"><h3>{fmtDay(d.date)}</h3><DayPill state={d.state} /></div>
      <dl className="kv small">
        <dt>Target</dt><dd>{fmtHours(d.targetMin)}</dd>
        <dt>Worked</dt><dd>{fmtHours(d.workedMin)}</dd>
        {d.spanMin > 0 && <><dt>On premises</dt><dd>{fmtHours(d.spanMin)} <span className="muted">(first in → last out)</span></dd></>}
        {d.breaks.length > 0 && <><dt>Breaks</dt><dd>{d.breaks.length} · {fmtHours(d.breakMin)}</dd></>}
        {d.shortMin > 0 && <><dt>Short</dt><dd style={{ color: "var(--warn)" }}>{fmtHours(d.shortMin)}</dd></>}
        {d.extraMin > 0 && <><dt>Extra</dt><dd style={{ color: "var(--good)" }}>+{fmtHours(d.extraMin)}</dd></>}
        <dt>Month balance after</dt><dd>{d.owedAfterMin > 0 ? `${fmtHours(d.owedAfterMin)} owed` : d.owedAfterMin < 0 ? `+${fmtHours(-d.owedAfterMin)} in hand` : "even"}</dd>
        {d.leave && <><dt>Leave</dt><dd>{d.leave.name}{d.leave.half ? " (half day)" : ""}</dd></>}
        {d.holidayName && <><dt>Holiday</dt><dd>{d.holidayName}</dd></>}
      </dl>
      {d.punches.length > 0 && <DayTimeline punches={d.punches} date={d.date} />}
      {d.punches.length > 0 && (
        <div className="row wrap">
          {d.punches.map((p) => (
            <Pill key={p.id} tone={p.kind === "in" ? "good" : p.source === "auto" ? "warn" : ""}>
              {p.kind === "in" ? "In" : "Out"} {fmtClock(p.at)} · {p.source === "auto" ? "no check-out — closed by system" : p.source}
            </Pill>
          ))}
        </div>
      )}
      {d.punches.some((p) => p.reason) && <p className="small muted">Reason: {d.punches.find((p) => p.reason)!.reason}</p>}
      {d.state === "unaccounted" && <p className="small" style={{ color: "var(--warn)" }}>No attendance and no leave. Apply leave, or ask your manager to add your time. After 3 working days it becomes Absent (1 day LOP).</p>}
    </div>
  );
}

export function TotalsRow({ r, lop }: { r: MonthResult; lop: number }) {
  const t = r.totals;
  return (
    <div className="grid g4">
      <div className="card stat"><div className="label">Worked / planned</div><div className="value">{fmtHours(t.workedMin)}</div><div className="sub">of {fmtHours(t.plannedMin)} planned</div></div>
      <div className="card stat warn"><div className="label">Short · extra</div><div className="value">{fmtHours(t.shortMin)}</div><div className="sub">+{fmtHours(t.extraMin)} extra hours worked</div></div>
      <div className={`card stat ${t.owedMin ? "warn" : "good"}`}><div className="label">{t.creditMin ? "Hours in hand" : "Owed"}</div><div className="value">{t.creditMin ? `+${fmtHours(t.creditMin)}` : t.owedMin ? fmtHours(t.owedMin) : "0"}</div><div className="sub">{t.absentDays} absent · {t.unaccountedDays} need action</div></div>
      <div className={`card stat ${lop ? "bad" : "good"}`}><div className="label">LOP</div><div className="value">{lop ? `${lop} d` : "None"}</div><div className="sub">{t.leaveDays} leave day(s) · {t.noExitScans} no exit scan</div></div>
    </div>
  );
}
