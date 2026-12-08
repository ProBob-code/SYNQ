// SYNQ must be able to run inside a product's own server, not only as its own
// Node process. These tests hold that boundary: the host-neutral modules use no
// Node-only API, the live state runs on any Store, and the jobs follow the
// office's clock rather than the process's.
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPilotDb, type DB } from "@synq/engine";
import { setTimeZone } from "@synq/core";
import { startLive } from "../src/live";
import { runScheduledJobs } from "../src/schedule";
import { createHub } from "../src/hub";
import type { Store } from "../src/host";

const SRC = join(import.meta.dirname, "../src");
// node:crypto is allowed: Cloudflare Workers (nodejs_compat), Bun and Deno provide it.
const PORTABLE = ["host.ts", "live.ts", "schedule.ts", "app.ts", "integration.ts", "hub.ts", "events.ts", "webhooks.ts", "device.ts", "site.ts", "org.ts", "chunked.ts", "base-path.ts", "cloudflare-route.ts"];

class MemoryStore implements Store {
  saved: DB | null = null;
  saves = 0;
  load() { return this.saved ? structuredClone(this.saved) : null; }
  save(db: DB) { this.saved = structuredClone(db); this.saves++; }
  close() {}
  sizeBytes() { return this.saved ? JSON.stringify(this.saved).length : 0; }
}

const T = Date.UTC(2026, 11, 7, 21, 0); // Monday 7 Dec 2026, 21:00 UTC
const freshDb = () => createPilotDb({ offices: [{ id: "hq", name: "Head office" }], admin: { name: "Ada Admin", code: "admin", email: "ada@example.com" } }, T - 7 * 86_400_000).db;

afterEach(() => setTimeZone(undefined));

describe("running inside another server", () => {
  it("the host-neutral modules import nothing Node-only", () => {
    for (const f of PORTABLE) {
      const src = readFileSync(join(SRC, f), "utf8");
      // Value imports only: `import type` is erased at build time. ./config and ./storage are the Node side.
      const bad = [...src.matchAll(/^import (?!type )[^;]*?from "([^"]+)"/gms)].map((m) => m[1])
        .filter((m) => (m.startsWith("node:") && m !== "node:crypto") || m.startsWith("@hono/node-server") || m === "./config" || m === "./storage" || m === "./node-host");
      expect(bad, f).toEqual([]);
      expect(/\bprocess\./.test(src), `${f} reads process.*`).toBe(false);
    }
  });

  it("the live state runs on any store, one transaction per write", async () => {
    const store = new MemoryStore();
    const live = startLive(store, { sapMode: "file-only" }, { initial: freshDb(), now: () => T });
    expect(store.saves).toBe(1); // an empty store gets the initial data
    const v = live.version();
    const { onceFor } = await import("@synq/engine");
    onceFor("test", "a", () => 1);
    expect(live.version()).toBe(v + 1);
    expect(store.saves).toBe(2);
    expect(store.saved?.jobRuns).toContain("test|a");
    expect(() => startLive(new MemoryStore(), { sapMode: "file-only" })).toThrow(/No SYNQ data/);
  });

  it("jobs follow the office's clock, not the process's", () => {
    const ranAt = (tz: string) => {
      setTimeZone(tz);
      startLive(new MemoryStore(), { sapMode: "file-only" }, { initial: freshDb(), now: () => T });
      const hub = createHub({ webhookUrls: [], webhookSecret: "" });
      runScheduledJobs(T, { hub, log: () => {} });
      return Object.keys(hub.jobs).sort();
    };
    // 21:00 UTC is 13:00 in Los Angeles (Monday: the 09:00 jobs are due) and 02:30 Tuesday in Kolkata (not yet).
    expect(ranAt("America/Los_Angeles")).toEqual(["auto-checkout", "escalate", "no-show", "nudge"]);
    expect(ranAt("Asia/Kolkata")).toEqual(["auto-checkout", "escalate"]);
  });

  it("no backup job when the host keeps its own backups", () => {
    setTimeZone("UTC");
    startLive(new MemoryStore(), { sapMode: "file-only" }, { initial: freshDb(), now: () => T });
    const hub = createHub({ webhookUrls: [], webhookSecret: "" });
    runScheduledJobs(T, { hub, log: () => {} });
    expect(hub.jobs.backup).toBeUndefined();
    let backups = 0;
    runScheduledJobs(T, { hub, log: () => {}, backup: () => { backups++; return "mem"; } });
    expect(backups).toBe(1);
    expect(hub.lastBackup?.file).toBe("mem");
  });
});
