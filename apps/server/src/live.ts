// The live state and its single writer, on any Store. One write runs at a
// time, and each write is a transaction: it runs on a copy and replaces the
// state only if it succeeds (then it is saved before the response is sent).
// Host-neutral: the Node server uses it with the SQLite file (state.ts).
import { bindRuntime, setSapMode, type DB, type Runtime } from "@synq/engine";
import type { Config } from "./config";
import type { Store } from "./host";

export interface Live<S extends Store = Store> {
  db: () => DB;
  storage: S;
  version: () => number;
  /** The engine runtime over this state (already bound, unless `bind` was given). */
  runtime: Runtime;
}

export interface LiveOptions {
  now?: () => number;
  /** Data to start with when the store is empty (saved straight away). */
  initial?: DB;
  onDeliver?: (n: { employeeId: string; title: string; body: string; channel: string }) => void;
  onCommit?: (prev: DB, next: DB) => void;
  /** Instead of binding the runtime for the whole process, hand it to the host (one per organisation). */
  bind?: (r: Runtime) => void;
}

export function startLive<S extends Store>(store: S, cfg: Pick<Config, "sapMode">, opts: LiveOptions = {}): Live<S> {
  const saved = store.load();
  let db = saved ?? opts.initial ?? null;
  if (!db) throw new Error(`No SYNQ data${store.describe ? ` in ${store.describe()}` : ""}. Run "npm run setup" first.`);
  if (!saved) store.save(db);
  let depth = 0;
  let working: DB | null = null;

  const runtime: Runtime = {
    getDb: () => working ?? db!,
    mutate<T>(fn: (d: DB) => T): T {
      if (depth > 0) return fn(working!); // nested inside the same write
      depth++;
      working = structuredClone(db!);
      try {
        const r = fn(working);
        working.version = (db!.version ?? 0) + 1;
        store.save(working);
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
  };
  (opts.bind ?? bindRuntime)(runtime);
  setSapMode(cfg.sapMode);
  return { db: () => db!, storage: store, version: () => db!.version, runtime };
}
