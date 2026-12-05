// monthSheet(month) — computed from punches + leave + holidays, never stored
// while the month is open. Every working day ends in exactly one state.
import type { MonthTotals, Punch, PunchSource } from "./types";
import { RULES, dayTarget, lopDays, workedMinutes } from "./rules";
import { addDays, daysOfMonth, isWeekend, startOfDay, workingDaysBetween } from "./time";

export interface DayLeave {
  typeId: string;
  code: string;
  name: string;
  half: boolean;
  isLeave: boolean; // false for WFH / On duty — counts as present
  paid: boolean;
}

export type DayState =
  | "weekend"
  | "holiday"
  | "leave"
  | "present"
  | "remote"
  | "absent"
  | "unaccounted"
  | "excused"
  | "today"
  | "future";

export interface DayRow {
  date: string;
  state: DayState;
  targetMin: number;
  workedMin: number;
  shortMin: number;
  extraMin: number;
  caughtUpMin: number;
  /** Month balance before / after this day: + owed, − hours in hand. */
  owedBeforeMin: number;
  owedAfterMin: number;
  firstIn?: number;
  lastOut?: number;
  /** Gaps between an out and the next in: breaks and other time away. */
  breaks: { from: number; to: number; min: number }[];
  breakMin: number;
  /** First in → last out (or now): time between arriving and leaving. */
  spanMin: number;
  noExitScan: boolean;
  autoOut: boolean;
  managerEdited: boolean;
  sources: PunchSource[];
  leave?: DayLeave;
  holidayName?: string;
  punches: Punch[];
}

export interface MonthInput {
  month: string;
  today: string;
  nowMs: number;
  punches: readonly Punch[];
  leaveByDate: ReadonlyMap<string, DayLeave>;
  holidays: ReadonlyMap<string, string>;
  /** Days a manager excused with a reason (no LOP). */
  excused: ReadonlySet<string>;
}

export interface MonthResult {
  days: DayRow[];
  totals: MonthTotals;
  leaveByCode: Record<string, number>;
}

export function computeMonth(input: MonthInput): MonthResult {
  const { month, today, nowMs, leaveByDate, holidays, excused } = input;
  const holidaySet = new Set(holidays.keys());
  const byDate = new Map<string, Punch[]>();
  for (const p of input.punches) {
    if (p.voidedAt) continue;
    const d = dateOfMs(p.at);
    if (d.slice(0, 7) !== month) continue;
    (byDate.get(d) ?? byDate.set(d, []).get(d)!).push(p);
  }

  const days: DayRow[] = [];
  const leaveByCode: Record<string, number> = {};
  let owed = 0;
  const t: MonthTotals = {
    plannedMin: 0, workedMin: 0, shortMin: 0, caughtUpMin: 0, owedMin: 0,
    absentDays: 0, unaccountedDays: 0, noExitScans: 0, leaveDays: 0, lopDays: 0,
    breakMin: 0, breakCount: 0, daysWorked: 0, extraMin: 0, creditMin: 0,
  };

  for (const date of daysOfMonth(month)) {
    const punches = (byDate.get(date) ?? []).sort((a, b) => a.at - b.at);
    const leave = leaveByDate.get(date);
    const holidayName = holidays.get(date);
    const weekend = isWeekend(date);
    const working = !weekend && !holidayName;
    const fullLeave = !!leave && leave.isLeave && !leave.half;
    const halfLeave = !!leave && leave.isLeave && leave.half;
    const targetMin = dayTarget({ working, fullLeave, halfLeave });
    const isToday = date === today;
    const isFuture = date > today;
    const workedMin = isFuture ? 0 : workedMinutes(punches, isToday ? nowMs : undefined);
    const outs = punches.filter((p) => p.kind === "out");
    const autoOuts = outs.filter((p) => p.source === "auto");
    const noExitScan = autoOuts.some((p) => !p.exitConfirmedAt);

    const brk = breaksOf(punches, isToday ? nowMs : undefined);
    const lastAt = punches.length ? punches[punches.length - 1] : undefined;
    const firstInAt = punches.find((p) => p.kind === "in")?.at;
    const spanEnd = lastAt ? (lastAt.kind === "in" && isToday ? nowMs : lastAt.at) : undefined;
    const row: DayRow = {
      date, state: "present", targetMin, workedMin, shortMin: 0, extraMin: 0, caughtUpMin: 0,
      owedBeforeMin: owed, owedAfterMin: owed,
      firstIn: punches.find((p) => p.kind === "in")?.at,
      lastOut: outs[outs.length - 1]?.at,
      breaks: brk, breakMin: brk.reduce((a, b) => a + b.min, 0),
      spanMin: firstInAt && spanEnd ? Math.max(0, Math.floor((spanEnd - firstInAt) / 60_000)) : 0,
      noExitScan, autoOut: autoOuts.length > 0,
      managerEdited: punches.some((p) => p.source === "manager"),
      sources: [...new Set(punches.map((p) => p.source))],
      leave, holidayName, punches,
    };
    t.plannedMin += targetMin;

    if (weekend && workedMin === 0) row.state = "weekend";
    else if (holidayName && workedMin === 0) row.state = "holiday";
    else if (fullLeave) row.state = "leave";
    else if (isFuture) row.state = "future";
    else if (isToday) row.state = "today";
    else if (targetMin > 0 && workedMin === 0) {
      if (excused.has(date)) row.state = "excused";
      else if (workingDaysBetween(date, today, holidaySet) > RULES.absentGraceWorkingDays) row.state = "absent";
      else row.state = "unaccounted";
    } else {
      row.state = leave && !leave.isLeave ? "remote" : "present";
    }

    if (leave?.isLeave && !isFuture) {
      const n = leave.half ? 0.5 : 1;
      leaveByCode[leave.code] = (leaveByCode[leave.code] ?? 0) + (working ? n : 0);
      if (working) t.leaveDays += n;
    }

    // Monthly balance over completed days: short days add to it, extra hours
    // take from it — before or after the short day. A negative balance is
    // hours in hand that cover a later short day.
    if (!isFuture && !isToday && (row.state === "present" || row.state === "remote" || (row.state === "leave" && workedMin > 0) || halfLeave)) {
      const short = Math.max(0, targetMin - workedMin);
      const extra = Math.max(0, workedMin - targetMin);
      const before = owed;
      owed = owed + short - extra;
      row.shortMin = short;
      row.extraMin = extra;
      row.caughtUpMin = Math.max(0, Math.min(extra, before));
      t.shortMin += short;
      t.extraMin += extra;
      t.caughtUpMin += row.caughtUpMin;
    }
    row.owedAfterMin = owed;

    if (row.state === "absent") t.absentDays++;
    if (row.state === "unaccounted") t.unaccountedDays++;
    if (noExitScan && !isFuture) t.noExitScans++;
    t.breakMin += row.breakMin;
    t.breakCount += row.breaks.length;
    if (row.workedMin > 0) t.daysWorked++;
    t.workedMin += workedMin;
    days.push(row);
  }

  t.owedMin = Math.max(0, owed);
  t.creditMin = Math.max(0, -owed);
  t.lopDays = lopDays(t.owedMin, t.absentDays);
  return { days, totals: t, leaveByCode };
}

/** Out → next in gaps. An open break (out, not yet back) runs to `nowMs` when given. */
export function breaksOf(punches: readonly Punch[], nowMs?: number): { from: number; to: number; min: number }[] {
  const live = punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  const out: { from: number; to: number; min: number }[] = [];
  for (let i = 0; i < live.length - 1; i++) {
    // A gap of 4 h or more is not a break: that check-out ended the day.
    if (live[i].kind === "out" && live[i + 1].kind === "in" && live[i + 1].at - live[i].at < RULES.dayEndAfterOutMin * 60_000) {
      out.push({ from: live[i].at, to: live[i + 1].at, min: Math.floor((live[i + 1].at - live[i].at) / 60_000) });
    }
  }
  return out;
}

/** Owed balance at the start of `date` (what the day's limit stretches by). */
export function owedBefore(result: MonthResult, date: string): number {
  return result.days.find((d) => d.date === date)?.owedBeforeMin ?? 0;
}

function dateOfMs(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Monday of the week containing `date`, and the following Sunday. */
export function weekOf(date: string): [string, string] {
  const wd = (new Date(startOfDay(date)).getDay() + 6) % 7;
  return [addDays(date, -wd), addDays(date, 6 - wd)];
}
