// The monthly hours rule, LOP and nudges. Each working day has an 8-hour
// target, but there is no 8-hour cut-off: every hour checked in counts, so
// extra hours on one day cover a short day anywhere in the same month. Every number here is a proposal
// default (see "Decisions needed before we build"); HR can change them.
import type { Punch } from "./types";
import { MIN, fmtHours } from "./time";

export const RULES = {
  dayTargetMin: 8 * 60,
  halfDayTargetMin: 4 * 60,
  /**
   * Safety check-out for a forgotten check-out: still "in" this long after the
   * shift started → the day is closed, credited with the day's target only and
   * flagged "no check-out". It is not a cap on genuine extra hours.
   */
  forgotScanOutAfterMin: 12 * 60,
  /** A second tap within 3 minutes of the last one does nothing (a double tap never checks you out). */
  doubleScanMs: 3 * MIN,
  /**
   * Out this long or more: that check-out was the day's check-out, not a break. A shorter gap
   * between a check-out and the next check-in is a break.
   */
  dayEndAfterOutMin: 4 * 60,
  /** Decision 4: every full 4 hours owed = half a day of LOP; under 4 h is written off. */
  lopBlockMin: 4 * 60,
  lopPerBlockDays: 0.5,
  /** Working days to sort out an unaccounted day before it becomes Absent. */
  absentGraceWorkingDays: 3,
  /** More than this many no-exit-scan days in a month flags the person to their manager. */
  noExitScanFlagAfter: 3,
  /** Leave requests unanswered this long go to the manager's manager. */
  escalateAfterMs: 48 * 60 * MIN,
  /** Six-digit fallback: tries per window. */
  digitTriesPer15Min: 5,
  /** Employees review days 1–3, managers 4–5, HR locks on day 6. */
  autoSubmitWorkingDay: 3,
  lockWorkingDay: 6,
} as const;

export interface DayTargetInput {
  working: boolean;
  fullLeave: boolean;
  halfLeave: boolean;
}

/** Full-day leave or holiday → 0, half-day leave → 4 h, otherwise 8 h. */
export function dayTarget({ working, fullLeave, halfLeave }: DayTargetInput): number {
  if (!working || fullLeave) return 0;
  return halfLeave ? RULES.halfDayTargetMin : RULES.dayTargetMin;
}

/**
 * Minutes still needed this month to meet the planned hours so far: the month
 * balance (planned − worked) over completed days. Negative = hours in hand.
 */
export function monthBalance(plannedSoFarMin: number, workedSoFarMin: number): number {
  return plannedSoFarMin - workedSoFarMin;
}

type P = Pick<Punch, "kind" | "at" | "voidedAt">;

/** Sum of every in→out pair. An open pair counts up to `nowMs` when given. */
export function workedMinutes(punches: readonly P[], nowMs?: number): number {
  const live = punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  let total = 0;
  let open: number | null = null;
  for (const p of live) {
    if (p.kind === "in") {
      if (open === null) open = p.at;
    } else if (open !== null) {
      total += p.at - open;
      open = null;
    }
  }
  if (open !== null && nowMs !== undefined && nowMs > open) total += nowMs - open;
  return Math.floor(total / MIN);
}

export function openShiftSince(punches: readonly P[]): number | null {
  const live = punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  const last = live[live.length - 1];
  return last && last.kind === "in" ? last.at : null;
}

/** LOP = floor(owed / 4 h) × 0.5 day + absent days. */
export function lopDays(owedMin: number, absentDays: number): number {
  return Math.floor(owedMin / RULES.lopBlockMin) * RULES.lopPerBlockDays + absentDays;
}

/** Minutes owed that will be written off at month end (the remainder under 4 h). */
export function writtenOffMin(owedMin: number): number {
  return owedMin % RULES.lopBlockMin;
}

/** "You are 3 h 20 min short this month. 9 working days left — about 22 extra minutes a day clears it." */
export function nudgeText(owedMin: number, workingDaysLeft: number): string {
  if (owedMin <= 0) return "You are on track this month — nothing owed.";
  if (workingDaysLeft <= 0) return `You are ${fmtHours(owedMin)} short this month, and no working days are left.`;
  const perDay = Math.max(1, Math.round(owedMin / workingDaysLeft));
  const days = `${workingDaysLeft} working day${workingDaysLeft === 1 ? "" : "s"} left`;
  const each = perDay < 60 ? `${perDay} extra minutes` : `${fmtHours(perDay)} extra`;
  return `You are ${fmtHours(owedMin)} short this month. ${days} — about ${each} a day clears it.`;
}

type PO = Pick<Punch, "kind" | "at" | "voidedAt" | "source">;

/**
 * What a check-out turned out to be:
 * - "break": the person checked in again less than 4 h later;
 * - "end": the day's check-out (out 4 h or more, or closed automatically);
 * - "out": checked out less than 4 h ago and not back yet — a break if they return in time.
 */
export function outKind(punches: readonly PO[], out: PO, nowMs?: number): "break" | "end" | "out" {
  if (out.source === "auto") return "end";
  const limit = RULES.dayEndAfterOutMin * MIN;
  const next = punches.filter((p) => !p.voidedAt && p.at > out.at).sort((a, b) => a.at - b.at)[0];
  if (next) return next.kind === "in" && next.at - out.at < limit ? "break" : "end";
  return nowMs !== undefined && nowMs - out.at < limit ? "out" : "end";
}

/** Out less than 4 h ago after working earlier: counts as on a break right now. */
export function onBreakNow(punches: readonly PO[], nowMs: number): boolean {
  const live = punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  const last = live[live.length - 1];
  return !!last && last.kind === "out" && outKind(live, last, nowMs) === "out";
}

/** Start of the current stretch of work: the first check-in after the last gap of 4 h or more. */
export function stretchStart(punches: readonly P[]): number | null {
  const live = punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  let start: number | null = null;
  let lastOut: number | null = null;
  for (const p of live) {
    if (p.kind === "in") {
      if (start === null || (lastOut !== null && p.at - lastOut >= RULES.dayEndAfterOutMin * MIN)) start = p.at;
      lastOut = null;
    } else lastOut = p.at;
  }
  return start;
}
