// What SYNQ needs from the server it runs in. SYNQ can run on its own (Node, the
// default: ./node-host.ts) or inside a product's own server, so the HTTP app,
// the live state and the jobs only talk to the host through these interfaces.
// Nothing in this file, live.ts, schedule.ts, app.ts or integration.ts may
// import a Node-only module (node:fs, node:sqlite, @hono/node-server…).
import type { Context } from "hono";
import type { DB } from "@synq/engine";

/** Where the organisation's data is kept. One save is one transaction: all of it or nothing. */
export interface Store {
  /** The saved data, or null when nothing was saved yet. */
  load(): DB | null;
  save(db: DB): void;
  close(): void;
  /** Bytes used, for monitoring (0 when unknown). */
  sizeBytes?(): number;
  /** Where the data lives, shown to admins (a file path, a database name…). */
  describe?(): string;
}

/** Facts about the running host, for rate limits and monitoring. Every member is optional. */
export interface HostInfo {
  /** The caller's network address (rate limits). Without it, X-Forwarded-For (when trusted) or one shared bucket. */
  clientAddress?(c: Context): string | undefined;
  /** e.g. "Node v24.1.0". */
  runtime?(): string;
  /** Memory in use, in MB. */
  memoryMb?(): number;
  /** The store, for its size and description. */
  store?: Pick<Store, "sizeBytes" | "describe">;
}
