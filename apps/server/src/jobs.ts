// Scheduled jobs ("[JOB]" in the plan), run inside the server process.
// Daily jobs are recorded when they run, so a restart never runs them twice.
import {
  closeMonth, getDb, jobAutoCheckout, jobAutoSubmit, jobEscalate, jobMonthlyAccrual, jobNoShowCheck, jobWeeklyNudge, now, onceFor,
} from "@synq/engine";
import { RULES, ymd } from "@synq/core";
import type { Live } from "./state";
import type { Config } from "./config";
import { runBackup } from "./backup";
import type { Hub } from "./hub";

export function startJobs(cfg: Config, live: Live, log: (msg: string) => void = console.log, hub?: Hub) {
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

  const tick = () => {
    const t = now();
    const d = new Date(t);
    const h = d.getHours();
    const today = ymd(t);
    // Every minute: forgotten scan-out safety close + "8 h done" notifications.
    safe("auto-checkout", () => jobAutoCheckout(t));
    // 1st of the month, from 06:00: leave accrual (once per month).
    if (d.getDate() === 1 && h >= 6) safe("accrual", () => jobMonthlyAccrual(t));
    // 09:00: no-show check for yesterday and before.
    if (h >= 9) safe("no-show", () => onceFor("noshow", today, () => jobNoShowCheck(t)));
    // Hourly: leave pending > 48 h goes to the manager's manager.
    safe("escalate", () => onceFor("escalate", `${today}T${h}`, () => jobEscalate(t)));
    // End of working day 3 (18:00): unsubmitted months submit themselves.
    const { month, workingDay } = closeMonth(getDb(), t);
    if (workingDay >= RULES.autoSubmitWorkingDay && h >= 18) safe("auto-submit", () => onceFor("autosubmit", month, () => jobAutoSubmit(t)));
    // Monday 09:00: weekly nudge.
    if (d.getDay() === 1 && h >= 9) safe("nudge", () => onceFor("nudge", today, () => jobWeeklyNudge(t)));
    // 02:00: backup of the database file.
    if (h >= 2) safe("backup", () => onceFor("backup", today, () => {
      const file = runBackup(cfg, live);
      if (hub) hub.lastBackup = { at: Date.now(), file };
    }));
  };

  tick();
  const timer = setInterval(tick, 60_000);
  return () => clearInterval(timer);
}
