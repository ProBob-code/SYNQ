// Where the engine reads and writes. The pilot server binds this to its
// SQLite-backed store; the browser demo binds it to localStorage.
import type { DB } from "./types";

export interface Runtime {
  getDb(): DB;
  /** Apply a write atomically (the server serialises writes; one runs at a time). */
  mutate<T>(fn: (d: DB) => T): T;
  /** Server time. The demo can fast-forward it; the pilot server uses the real clock. */
  now(): number;
  /** Optional delivery of a notification (push / email / Teams). In-app rows are always written. */
  deliver?(n: { employeeId: string; title: string; body: string; channel: "push" | "teams" | "email" }): void;
}

let rt: Runtime | null = null;

export function bindRuntime(r: Runtime) {
  rt = r;
}

function need(): Runtime {
  if (!rt) throw new Error("SYNQ engine runtime not bound");
  return rt;
}

export const getDb = (): DB => need().getDb();
export const mutate = <T,>(fn: (d: DB) => T): T => need().mutate(fn);
export const now = (): number => need().now();
export const deliver = (n: Parameters<NonNullable<Runtime["deliver"]>>[0]) => need().deliver?.(n);
