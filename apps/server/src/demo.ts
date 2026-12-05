// SYNQ_MODE=demo — serves the web app with fictional, shared demo data (what
// `npm run dev` does, without the development server). Phones and laptops that
// open it share one copy of the state. Works over plain http on an IP address;
// the fingerprint / PIN prompt is simulated there (passkeys need HTTPS + a name).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { skillmapApi, type DB } from "@synq/engine";

export const DEMO_SKILLMAP_TOKEN = "demo-skillmap-token";

export function createDemoApp(dataDir: string) {
  const app = new Hono();
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, "demo-state.json");
  let rev = 0;
  let state: { db: DB; clock: unknown } | null = null;
  if (existsSync(file)) {
    try { ({ rev, state } = JSON.parse(readFileSync(file, "utf8"))); } catch { /* start fresh */ }
  }
  let saveTimer: NodeJS.Timeout | null = null;
  const save = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; writeFileSync(file, JSON.stringify({ rev, state })); }, 1000);
  };

  app.use("/__demo/*", async (c, next) => { c.header("cache-control", "no-store"); await next(); });
  app.get("/__demo/rev", (c) => c.json({ rev }));
  app.get("/__demo/state", (c) => c.json({ rev, state }));
  app.delete("/__demo/state", (c) => { state = null; rev++; save(); return c.json({ rev }); });
  app.put("/__demo/state", async (c) => {
    const { baseRev, state: next } = await c.req.json<{ baseRev: number; state: typeof state }>();
    if (state !== null && baseRev !== rev) return c.json({ rev, state }, 409);
    state = next;
    rev++;
    save();
    return c.json({ rev });
  });

  // Skills API on the demo data (token: demo-skillmap-token).
  app.use("/api/v1/skillmap/*", async (c, next) => {
    c.header("access-control-allow-origin", "*");
    c.header("access-control-allow-headers", "Authorization, Content-Type");
    if (c.req.method === "OPTIONS") return c.body(null, 204);
    const token = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "") || c.req.query("token");
    if (token !== DEMO_SKILLMAP_TOKEN) return c.json({ error: "Missing or wrong API token." }, 401);
    if (!state) return c.json({ error: "Demo data not loaded yet — open the app once." }, 503);
    await next();
  });
  app.get("/api/v1/skillmap/*", (c) => {
    const r = skillmapApi(state!.db, c.req.path.slice("/api/v1/skillmap".length) || "/", new URL(c.req.url).searchParams);
    return c.json(r.body as object, r.status as 200);
  });
  app.get("/api/health", (c) => c.json({ ok: true, mode: "demo", rev }));
  // No /api/config here: the web app sees it is not a pilot server and runs as the demo.
  app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));
  return app;
}
