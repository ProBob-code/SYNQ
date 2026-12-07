// The live state and its single writer. Node runs one write at a time, and
// each write is a transaction: it runs on a copy and replaces the state only
// if it succeeds (then it is saved before the response is sent).
import { bindRuntime, setSapMode, type DB } from "@synq/engine";
import type { Config } from "./config";
import { Storage } from "./storage";

export interface Live {
  db: () => DB;
  storage: Storage;
  version: () => number;
}

export function startState(cfg: Config, opts: { now?: () => number; initial?: DB; onDeliver?: (n: { employeeId: string; title: string; body: string; channel: string }) => void; onCommit?: (prev: DB, next: DB) => void } = {}): Live {
  const storage = new Storage(cfg.dbFile);
  let db = storage.load() ?? opts.initial ?? null;
  if (!db) throw new Error(`No SYNQ data in ${cfg.dbFile}. Run "npm run setup" first.`);
  if (opts.initial && !storage.load()) storage.save(db);
  let depth = 0;
  let working: DB | null = null;

  bindRuntime({
    getDb: () => working ?? db!,
    mutate<T>(fn: (d: DB) => T): T {
      if (depth > 0) return fn(working!); // nested inside the same write
      depth++;
      working = structuredClone(db!);
      try {
        const r = fn(working);
        working.version = (db!.version ?? 0) + 1;
        storage.save(working);
        const prev = db!;
        db = working;
        if (opts.onCommit) try { opts.onCommit(prev, db); } catch (err) { console.error("[events]", err); }
        return r;
      } finally {
        working = null;
        depth--;
      }
    },
    now: opts.now ?? (() => Date.now()),
    deliver: opts.onDeliver,
  });
  setSapMode(cfg.sapMode);
  return { db: () => db!, storage, version: () => db!.version };
}
