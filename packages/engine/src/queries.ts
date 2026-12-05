// Read-side helpers: everything here is computed from rows, never stored.
import {
  addDays, addMonths, balance, computeMonth, dayTarget, isWorkingDay, leaveDates, monthOf,
  openShiftSince, pendingDays, RULES, workedMinutes, workingDayIndex, ymd, MIN,
  type DayLeave, type Employee, type LeaveType, type MonthResult, type MonthSheet, type Punch, type SplitPart,
} from "@synq/core";
import type { DB } from "./types";

export const emp = (db: DB, id: string | null | undefined) => db.employees.find((e) => e.id === id);
export const empName = (db: DB, id: string | null | undefined) => emp(db, id)?.name ?? "—";
export const firstName = (db: DB, id: string | null | undefined) => empName(db, id).split(" ")[0];
export const leaveType = (db: DB, id: string) => db.leaveTypes.find((t) => t.id === id)!;
export const project = (db: DB, id: string) => db.projects.find((p) => p.id === id);

export function holidayMap(db: DB, officeId: string): Map<string, string> {
  return new Map(db.holidays.filter((h) => h.officeId === officeId).map((h) => [h.date, h.name]));
}

export function holidaySet(db: DB, officeId: string): Set<string> {
  return new Set(db.holidays.filter((h) => h.officeId === officeId).map((h) => h.date));
}

export function livePunches(db: DB, employeeId: string): Punch[] {
  return db.punches.filter((p) => p.employeeId === employeeId && !p.voidedAt);
}

export function punchesOn(db: DB, employeeId: string, date: string): Punch[] {
  return livePunches(db, employeeId).filter((p) => ymd(p.at) === date).sort((a, b) => a.at - b.at);
}

export function approvedLeaveByDate(db: DB, employeeId: string): Map<string, DayLeave> {
  const e = emp(db, employeeId)!;
  const hol = holidaySet(db, e.officeId);
  const m = new Map<string, DayLeave>();
  for (const r of db.leaveRequests) {
    if (r.employeeId !== employeeId || r.status !== "approved") continue;
    const t = leaveType(db, r.typeId);
    for (const d of leaveDates(r.from, r.to, hol)) {
      m.set(d, { typeId: t.id, code: t.code, name: t.name, half: r.halfDay, isLeave: t.isLeave, paid: t.paid });
    }
  }
  return m;
}

export function excusedDates(db: DB, employeeId: string): Set<string> {
  return new Set(db.dayFlags.filter((f) => f.employeeId === employeeId && f.kind === "excused").map((f) => f.date));
}

export function monthFor(db: DB, employeeId: string, month: string, nowMs: number): MonthResult {
  const e = emp(db, employeeId)!;
  return computeMonth({
    month,
    today: ymd(nowMs),
    nowMs,
    punches: livePunches(db, employeeId),
    leaveByDate: approvedLeaveByDate(db, employeeId),
    holidays: holidayMap(db, e.officeId),
    excused: excusedDates(db, employeeId),
  });
}

export function sheetRecord(db: DB, employeeId: string, month: string): MonthSheet {
  return db.monthSheets.find((s) => s.employeeId === employeeId && s.month === month) ?? { employeeId, month, status: "open", sentBack: [] };
}

export function effectiveLop(sheet: MonthSheet, result: MonthResult): number {
  return sheet.lopOverride ? sheet.lopOverride.days : (sheet.snapshot?.lopDays ?? result.totals.lopDays);
}

export interface TodayStatus {
  date: string;
  working: boolean;
  open: boolean;
  since: number | null;
  workedMin: number;
  targetMin: number;
  /** Month balance before today: + owed, − hours in hand. */
  owedBeforeMin: number;
  /** When today's 8 h (or 4 h) target is reached at the current pace. */
  targetAt: number | null;
  /** Safety check-out if the person forgets to scan out (not a cap). */
  safetyOutAt: number | null;
  punches: Punch[];
  leave?: DayLeave;
  holidayName?: string;
}

export function todayStatus(db: DB, employeeId: string, nowMs: number): TodayStatus {
  const e = emp(db, employeeId)!;
  const date = ymd(nowMs);
  const hol = holidayMap(db, e.officeId);
  const leave = approvedLeaveByDate(db, employeeId).get(date);
  const working = isWorkingDay(date, new Set(hol.keys()));
  const targetMin = dayTarget({ working, fullLeave: !!leave && leave.isLeave && !leave.half, halfLeave: !!leave && leave.isLeave && leave.half });
  const month = monthFor(db, employeeId, monthOf(date), nowMs);
  const owedBeforeMin = month.days.find((d) => d.date === date)?.owedBeforeMin ?? 0;
  const punches = punchesOn(db, employeeId, date);
  const since = openShiftSince(punches);
  const workedMin = workedMinutes(punches, nowMs);
  const firstIn = punches.find((p) => p.kind === "in")?.at ?? null;
  return {
    date, working, open: since !== null, since, workedMin, targetMin, owedBeforeMin,
    targetAt: since !== null && workedMin < targetMin ? nowMs + (targetMin - workedMin) * MIN : null,
    safetyOutAt: since !== null && firstIn !== null ? firstIn + RULES.forgotScanOutAfterMin * MIN : null,
    punches, leave, holidayName: hol.get(date),
  };
}

export function team(db: DB, managerId: string): Employee[] {
  return db.employees.filter((e) => e.managerId === managerId && e.active);
}

export function canManage(db: DB, managerId: string, employeeId: string): boolean {
  const e = emp(db, employeeId);
  if (!e) return false;
  if (e.managerId === managerId) return true;
  // manager's manager (escalations) and stand-ins
  const m = emp(db, e.managerId);
  return m?.managerId === managerId;
}

export interface LeaveBalanceRow {
  type: LeaveType;
  balance: number;
  pending: number;
  usedThisYear: number;
}

export function leaveBalances(db: DB, employeeId: string): LeaveBalanceRow[] {
  return db.leaveTypes
    .filter((t) => t.isLeave && t.annualQuota !== null)
    .map((t) => ({
      type: t,
      balance: balance(db.ledger, employeeId, t.id),
      pending: pendingDays(db.leaveRequests, employeeId, t.id),
      usedThisYear: -db.ledger.filter((l) => l.employeeId === employeeId && l.typeId === t.id && l.reason === "used").reduce((s, l) => s + l.days, 0),
    }));
}

export function usualSplit(db: DB, employeeId: string): SplitPart[] {
  return db.allocations.find((a) => a.employeeId === employeeId)?.split ?? [];
}

export function splitFor(db: DB, employeeId: string, date: string): { split: SplitPart[]; changed: boolean } {
  const o = db.daySplits.find((s) => s.employeeId === employeeId && s.date === date);
  return o ? { split: o.split, changed: true } : { split: usualSplit(db, employeeId), changed: false };
}

/** Worked minutes × each day's project split, for a month. */
export function projectMinutes(db: DB, employeeId: string, result: MonthResult): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of result.days) {
    if (d.workedMin <= 0) continue;
    for (const part of splitFor(db, employeeId, d.date).split) {
      out[part.projectId] = (out[part.projectId] ?? 0) + Math.round((d.workedMin * part.pct) / 100);
    }
  }
  return out;
}

export interface SkillEvidence {
  skill: string;
  selfRating: number;
  totalMin: number;
  rows: { projectId: string; minutes: number; from: string; to: string; status: "pending" | "confirmed" | "declined" }[];
}

/** Approved project hours × skills confirmed by the project lead. */
export function skillEvidence(db: DB, employeeId: string, sinceMonth?: string): SkillEvidence[] {
  return db.skills
    .filter((s) => s.employeeId === employeeId)
    .map((s) => {
      const rows = s.projects.map((p) => {
        const hrs = db.projectHours.filter((h) => h.employeeId === employeeId && h.projectId === p.projectId && (!sinceMonth || h.month >= sinceMonth)).sort((a, b) => a.month.localeCompare(b.month));
        return {
          projectId: p.projectId,
          minutes: hrs.reduce((t, h) => t + h.minutes, 0),
          from: hrs[0]?.month ?? "",
          to: hrs[hrs.length - 1]?.month ?? "",
          status: p.status,
        };
      });
      const totalMin = rows.filter((r) => r.status === "confirmed").reduce((t, r) => t + r.minutes, 0);
      return { skill: s.skill, selfRating: s.selfRating, totalMin, rows };
    })
    .sort((a, b) => b.totalMin - a.totalMin);
}

/** Which month is in its close window (working days 1–6 of the next month)? */
export function closeMonth(db: DB, nowMs: number, officeId?: string): { month: string; workingDay: number } {
  const today = ymd(nowMs);
  const hol = holidaySet(db, officeId ?? db.offices[0]?.id ?? "");
  let wd = workingDayIndex(today, hol);
  if (wd === 0) {
    // weekend/holiday: count working days so far this month
    wd = 0;
    for (let d = `${monthOf(today)}-01`; d <= today; d = addDays(d, 1)) if (isWorkingDay(d, hol)) wd++;
  }
  return { month: addMonths(monthOf(today), -1), workingDay: wd };
}

export function whoIsOff(db: DB, employeeIds: string[], from: string, to: string, excludeRequestId?: string) {
  return db.leaveRequests.filter(
    (r) => employeeIds.includes(r.employeeId) && r.id !== excludeRequestId && (r.status === "approved" || r.status === "pending") && r.from <= to && from <= r.to,
  );
}

/** What a person's phone needs to show the right button: today's state and their last real tap. */
export interface ClockToday { open: boolean; since: number | null; workedMin: number; date: string; lastOutAt: number | null; lastTapAt: number | null }
export function clockToday(db: DB, employeeId: string, nowMs: number): ClockToday {
  const t = todayStatus(db, employeeId, nowMs);
  const ps = livePunches(db, employeeId).filter((p) => p.at <= nowMs).sort((a, b) => a.at - b.at);
  const last = ps[ps.length - 1];
  const lastTap = [...ps].reverse().find((p) => p.source === "scan" || p.source === "remote");
  return { open: t.open, since: t.since, workedMin: t.workedMin, date: t.date, lastOutAt: last && last.kind === "out" && last.source !== "auto" ? last.at : null, lastTapAt: lastTap?.at ?? null };
}
