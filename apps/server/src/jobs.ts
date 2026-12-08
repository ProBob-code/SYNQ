// Scheduled jobs on SYNQ's own server: a one-minute timer around runScheduledJobs()
// (schedule.ts), plus the SQLite file backup.
import { now } from "@synq/engine";
import type { Live } from "./state";
import type { Config } from "./config";
import type { Storage } from "./storage";
import { runBackup } from "./backup";
import type { Hub } from "./hub";
import { runScheduledJobs } from "./schedule";

export function startJobs(cfg: Config, live: Live<Storage>, log: (msg: string) => void = console.log, hub?: Hub) {
  const tick = () => runScheduledJobs(now(), { log, hub, backup: () => runBackup(cfg, live) });
  tick();
  const timer = setInterval(tick, 60_000);
  return () => clearInterval(timer);
}
