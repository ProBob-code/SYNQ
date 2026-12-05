// Leave maths: working days via the office holiday calendar, overlap checks,
// and balances as a ledger (the balance is the sum of the lines).
import type { LeaveRequest, LedgerLine, LeaveType } from "./types";
import { addDays, isWorkingDay } from "./time";

export function leaveDates(from: string, to: string, holidays: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d, holidays)) out.push(d);
  return out;
}

export function leaveDays(from: string, to: string, halfDay: boolean, holidays: ReadonlySet<string>): number {
  const n = leaveDates(from, to, holidays).length;
  return halfDay && n === 1 ? 0.5 : n;
}

export function overlaps(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
  return a.from <= b.to && b.from <= a.to;
}

export function findOverlap(req: { from: string; to: string }, existing: readonly LeaveRequest[]): LeaveRequest | undefined {
  return existing.find((r) => (r.status === "pending" || r.status === "approved") && overlaps(req, r));
}

export function balance(ledger: readonly LedgerLine[], employeeId: string, typeId: string): number {
  return round2(ledger.filter((l) => l.employeeId === employeeId && l.typeId === typeId).reduce((s, l) => s + l.days, 0));
}

/** Days held by pending requests — shown as "after approval". */
export function pendingDays(requests: readonly LeaveRequest[], employeeId: string, typeId: string): number {
  return requests.filter((r) => r.employeeId === employeeId && r.typeId === typeId && r.status === "pending").reduce((s, r) => s + r.days, 0);
}

export type LeaveCheck = { ok: true } | { ok: false; reason: string };

/** Type rules · balance · no overlap. `workingDaysFromToday` > 0 means the leave starts in the future. */
export function checkLeaveRequest(args: {
  type: LeaveType;
  from: string;
  to: string;
  halfDay: boolean;
  days: number;
  today: string;
  workingDaysUntilStart: number; // negative when the start is in the past
  available: number;
  existing: readonly LeaveRequest[];
}): LeaveCheck {
  const { type, from, to, halfDay, days, workingDaysUntilStart, available } = args;
  if (to < from) return { ok: false, reason: "The end date is before the start date." };
  if (halfDay && from !== to) return { ok: false, reason: "A half day must be a single date." };
  if (days <= 0) return { ok: false, reason: "Those dates have no working days — they are weekends or holidays." };
  const clash = findOverlap({ from, to }, args.existing);
  if (clash) return { ok: false, reason: `Those dates overlap your ${clash.status} request for ${clash.from === clash.to ? clash.from : `${clash.from} to ${clash.to}`}.` };
  if (workingDaysUntilStart < 0 && type.applyAfterDays === 0)
    return { ok: false, reason: `${type.name} cannot be applied after the day. Ask your manager to add your time instead.` };
  if (workingDaysUntilStart < 0 && -workingDaysUntilStart > type.applyAfterDays)
    return { ok: false, reason: `${type.name} can be applied up to ${type.applyAfterDays} working days after returning.` };
  if (workingDaysUntilStart >= 0 && workingDaysUntilStart < type.applyBeforeDays)
    return { ok: false, reason: `${type.name} needs ${type.applyBeforeDays} working days' notice.` };
  if (type.annualQuota !== null && type.paid && days > available)
    return { ok: false, reason: `Not enough ${type.code} left: ${available} available, ${days} requested.` };
  return { ok: true };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
