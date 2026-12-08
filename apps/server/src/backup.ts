// Daily backup: a consistent copy of the SQLite file, kept for N days.
// Run on demand with `npm run backup` (works while the server is running).
import { mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config";
import type { Live } from "./state";
import { Storage } from "./storage";

export function runBackup(cfg: Config, live?: Pick<Live<Storage>, "storage">): string {
  mkdirSync(cfg.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = join(cfg.backupDir, `synq-${stamp}.db`);
  const storage = live?.storage ?? new Storage(cfg.dbFile);
  storage.backupTo(file);
  if (!live) storage.close();
  const cutoff = Date.now() - cfg.backupKeepDays * 86_400_000;
  for (const f of readdirSync(cfg.backupDir)) {
    const p = join(cfg.backupDir, f);
    if (/^synq-.*\.db$/.test(f) && statSync(p).mtimeMs < cutoff) unlinkSync(p);
  }
  return file;
}

// CLI
if (process.argv[1]?.endsWith("backup.ts")) {
  const { loadConfig } = await import("./config");
  const file = runBackup(loadConfig());
  console.log(`Backup written: ${file}`);
}
