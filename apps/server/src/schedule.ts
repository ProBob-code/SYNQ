// The scheduled jobs ("[JOB]" in the plan): what runs when, on the office's clock.
// Host-neutral: the host calls runScheduledJobs() about once a minute (Node: a
// timer in jobs.ts; another host: its own scheduler). Daily jobs are recorded
// when they run, so a restart or an extra call never runs them twice.
import {
  closeMonth, getDb, jobAutoCheckout, jobAutoSubmit, jobEscalate, jobMonthlyAccrual, jobNoShowCheck, jobWeeklyNudge, onceFor,
} from "@synq/engine";
import { RULES, wallClock, ymd } from "@synq/core";
import type { Hub } from "./hub";

export interface ScheduleContext {
  log?: (msg: string) => void;
  hub?: Hub;
  /** Back up the data; returns where it went. Leave out when the host backs up its own storage. */
  backup?: () => string;
}

/** Run whatever is due at instant `t`. Call it every minute or so. */
export function runScheduledJobs(t: number, ctx: ScheduleContext = {}) {
  const log = ctx.log ?? console.log;
  const { hub } = ctx;
  const safe = (name: string, fn: () => unknown) => {
    try {
      const r = fn();
      if (r) log(`[job] ${name}: ${typeof r === "number" ? r : "done"}`);
      if (hub) hub.jobs[name] = { lastRun: Date.now(), ok: true, result: r === true ? "ran" : r ? String(r) : "nothing to do" };
    } catch (e) {
      log(`[job] ${name} failed: ${(e as Error).message}`);
      if (hub) hub.jobs[name] = { lastRun: Date.now(), ok: false, result: (e as Error).message };
    }
  };

  const w = wallClock(t); // the office's clock, whatever the server's is
  const h = w.hour;
  const today = ymd(t);
  // Every minute: forgotten scan-out safety close + "8 h done" notifications.
  safe("auto-checkout", () => jobAutoCheckout(t));
  // 1st of the month, from 06:00: leave accrual (once per month).
  if (w.day === 1 && h >= 6) safe("accrual", () => jobMonthlyAccrual(t));
  // 09:00: no-show check for yesterday and before.
  if (h >= 9) safe("no-show", () => onceFor("noshow", today, () => jobNoShowCheck(t)));
  // Hourly: leave pending > 48 h goes to the manager's manager.
  safe("escalate", () => onceFor("escalate", `${today}T${h}`, () => jobEscalate(t)));
  // End of working day 3 (18:00): unsubmitted months submit themselves.
  const { month, workingDay } = closeMonth(getDb(), t);
  if (workingDay >= RULES.autoSubmitWorkingDay && h >= 18) safe("auto-submit", () => onceFor("autosubmit", month, () => jobAutoSubmit(t)));
  // Monday 09:00: weekly nudge.
  if (w.weekday === 1 && h >= 9) safe("nudge", () => onceFor("nudge", today, () => jobWeeklyNudge(t)));
  // 02:00: backup.
  const { backup } = ctx;
  if (backup && h >= 2) safe("backup", () => onceFor("backup", today, () => {
    const file = backup();
    if (hub) hub.lastBackup = { at: Date.now(), file };
  }));
}
