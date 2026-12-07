// /api/v1/integration/* — how a host product embeds SYNQ (server-to-server,
// bearer integration token). Plus the one-time sign-in links (SSO) it hands to
// its users, Prometheus /metrics, and the admin System page's data.
//
// Trust model: the product vouches for who its signed-in user is (SSO), exactly
// as SYNQ's own passkey sign-in does. Clocking in is NOT delegated: a check-in
// still needs that person's approved phone and its unlock.
import { statSync } from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Context, Hono } from "hono";
import {
  attendance, canUseManagerPortal, emp, getDb, listPeople, liveCounts, now, presence, upsertPerson, ApiError,
  type PersonUpsert, type Portal,
} from "@synq/engine";
import type { Config } from "./config";
import type { Hub } from "./hub";

const SSO_TTL_MS = 60_000;
const PATH = /^\/[A-Za-z0-9/_-]{0,80}$/;

export function integrationRoutes(app: Hono, cfg: Config, hub: Hub, deps: {
  startSession: (c: Context, employeeId: string, portal: Portal) => void;
  session: (c: Context) => { id: string; portal: Portal } | null;
  version: () => number;
}) {
  const tokenOk = (c: Context) => {
    const got = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const want = cfg.integrationToken;
    return !!want && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  };
  const sso = new Map<string, { employeeId: string; portal: Portal; path: string; expires: number }>();

  app.use("/api/v1/integration/*", async (c, next) => {
    if (!tokenOk(c)) return c.json({ error: "Missing or wrong integration token (Authorization: Bearer <SYNQ_INTEGRATION_TOKEN>)." }, 401);
    await next();
  });

  const body = async <T,>(c: Context): Promise<T> => {
    try { return await c.req.json<T>(); } catch { throw new ApiError("Send a JSON body."); }
  };

  /** Quick check that the product is talking to the right SYNQ with the right token. */
  app.get("/api/v1/integration/status", (c) => c.json({
    ok: true, app: "synq", version: deps.version(), serverNow: now(), origin: cfg.origin,
    counts: liveCounts(getDb(), now()), webhooks: { enabled: hub.webhooks.enabled, ...hub.webhooks.totals }, lastEventSeq: hub.feed.lastSeq,
  }));

  // ── people (the product's users) ──
  app.get("/api/v1/integration/people", (c) => c.json({ people: listPeople(getDb()) }));
  app.get("/api/v1/integration/people/:code", (c) => {
    const p = listPeople(getDb()).find((x) => x.code.toLowerCase() === c.req.param("code").toLowerCase());
    return p ? c.json(p) : c.json({ error: "No person with that code." }, 404);
  });
  app.put("/api/v1/integration/people/:code", async (c) => {
    const r = upsertPerson(c.req.param("code"), await body<PersonUpsert>(c), now());
    return c.json(r.person, r.created ? 201 : 200);
  });
  /** Bulk upsert, in order (send managers before their people). Stops at the first error. */
  app.post("/api/v1/integration/people/sync", async (c) => {
    const b = await body<{ people?: (PersonUpsert & { code: string })[] }>(c);
    const list = Array.isArray(b.people) ? b.people.slice(0, 2000) : [];
    let created = 0, updated = 0;
    for (const [i, p] of list.entries()) {
      try {
        const r = upsertPerson(p.code, p, now());
        r.created ? created++ : updated++;
      } catch (err) {
        return c.json({ error: `people[${i}] (${p?.code}): ${(err as Error).message}`, created, updated }, 400);
      }
    }
    return c.json({ created, updated });
  });
  app.delete("/api/v1/integration/people/:code", (c) => {
    const r = upsertPerson(c.req.param("code"), { active: false }, now());
    return c.json(r.person);
  });

  // ── sign-in links (SSO) ──
  app.post("/api/v1/integration/sso", async (c) => {
    const b = await body<{ code?: string; portal?: Portal; path?: string }>(c);
    const e = getDb().employees.find((x) => x.code.toLowerCase() === String(b.code ?? "").toLowerCase());
    if (!e) return c.json({ error: "No person with that code. Send them with PUT /people/:code first." }, 404);
    if (!e.active) return c.json({ error: "That person is deactivated." }, 403);
    const portal: Portal = b.portal === "manager" ? "manager" : "employee";
    if (portal === "manager" && !canUseManagerPortal(e.roles)) return c.json({ error: "That person has no manager, HR or admin role." }, 403);
    const path = b.path && PATH.test(b.path) ? b.path : portal === "manager" ? "/team/dashboard" : "/me";
    const token = randomBytes(24).toString("base64url");
    const expires = Date.now() + SSO_TTL_MS;
    sso.set(token, { employeeId: e.id, portal, path, expires });
    if (sso.size > 5000) for (const [k, v] of sso) if (v.expires < Date.now()) sso.delete(k);
    return c.json({ url: `${cfg.origin}/api/sso/${token}`, expiresAt: expires });
  });

  /** The browser follows the link: one use, 60 seconds, then a normal SYNQ session. */
  app.get("/api/sso/:token", (c) => {
    const t = sso.get(c.req.param("token"));
    sso.delete(c.req.param("token"));
    const e = t && t.expires >= Date.now() ? emp(getDb(), t.employeeId) : undefined;
    if (!t || !e?.active || (t.portal === "manager" && !canUseManagerPortal(e.roles))) {
      return c.html(`<!doctype html><meta charset="utf-8"><title>SYNQ</title><p style="font:16px system-ui;margin:3em">This sign-in link has expired or was already used. Go back and open Attendance again.</p>`, 410);
    }
    deps.startSession(c, e.id, t.portal);
    return c.redirect(`../../#${t.path}`, 302);
  });

  // ── reading attendance ──
  app.get("/api/v1/integration/presence", (c) => c.json(presence(getDb(), now())));
  app.get("/api/v1/integration/attendance", (c) => c.json(attendance(getDb(), c.req.query("from") ?? "", c.req.query("to") ?? "", now(), c.req.query("code") || undefined)));

  // ── events ──
  app.get("/api/v1/integration/events", (c) => c.json(hub.feed.after(Number(c.req.query("after") ?? 0) || 0, Number(c.req.query("limit") ?? 100) || 100)));
  app.post("/api/v1/integration/webhooks/test", (c) => {
    const e = hub.emit("ping", { message: "Test event from SYNQ" });
    return c.json({ sent: hub.webhooks.enabled, targets: hub.webhooks.targets.length, event: e });
  });

  // ── monitoring ──
  app.get("/metrics", (c) => {
    if (!cfg.metricsPublic && !tokenOk(c)) return c.text("Missing or wrong token.\n", 401);
    c.header("content-type", "text/plain; version=0.0.4; charset=utf-8");
    return c.body(metricsText(cfg, hub, deps.version()));
  });

  app.get("/api/admin/system", (c) => {
    const s = deps.session(c);
    if (!s) return c.json({ error: "Sign in with your passkey." }, 401);
    const roles = emp(getDb(), s.id)?.roles ?? [];
    if (s.portal !== "manager" || (!roles.includes("admin") && !roles.includes("hr"))) return c.json({ error: "Admins and HR only." }, 403);
    return c.json(systemStatus(cfg, hub, deps.version()));
  });
}

export function systemStatus(cfg: Config, hub: Hub, version: number) {
  let dbBytes = 0;
  try { dbBytes = statSync(cfg.dbFile).size; } catch { /* not created yet */ }
  const mem = process.memoryUsage();
  return {
    mode: "server" as const,
    version, node: process.version, startedAt: hub.startedAt, uptimeSec: Math.round((Date.now() - hub.startedAt) / 1000),
    serverNow: now(), timezone: cfg.timezone, origin: cfg.origin,
    db: { file: cfg.dbFile, bytes: dbBytes }, memoryMb: Math.round(mem.rss / 1048576),
    lastBackup: hub.lastBackup, jobs: hub.jobs,
    counts: liveCounts(getDb(), now()),
    integration: {
      tokenSet: !!cfg.integrationToken, metricsPublic: cfg.metricsPublic, embedOrigins: cfg.embedOrigins,
      lastEventSeq: hub.feed.lastSeq,
      webhooks: { enabled: hub.webhooks.enabled, targets: hub.webhooks.targets.map(redactUrl), inFlight: hub.webhooks.inFlight, ...hub.webhooks.totals, recent: hub.webhooks.log.slice(0, 20).map((l) => ({ ...l, url: redactUrl(l.url) })) },
    },
  };
}

const redactUrl = (u: string) => { try { const x = new URL(u); return `${x.protocol}//${x.host}${x.pathname}`; } catch { return "(invalid url)"; } };

/** Prometheus text format. */
export function metricsText(cfg: Config, hub: Hub, version: number): string {
  const k = liveCounts(getDb(), now());
  let dbBytes = 0;
  try { dbBytes = statSync(cfg.dbFile).size; } catch { /* none yet */ }
  const lines: string[] = [];
  const g = (name: string, help: string, value: number, type = "gauge", labels = "") => {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, `${name}${labels} ${value}`);
  };
  g("synq_up", "1 when SYNQ is serving.", 1);
  g("synq_data_version", "Write counter of the database.", version, "counter");
  g("synq_uptime_seconds", "Seconds since the server started.", Math.round((Date.now() - hub.startedAt) / 1000));
  g("synq_db_bytes", "Size of the SQLite database file.", dbBytes);
  g("synq_people_active", "Active people.", k.peopleActive);
  g("synq_present_now", "People checked in right now.", k.presentNow);
  g("synq_on_break_now", "People out on a break right now.", k.onBreakNow);
  g("synq_checkins_today", "Check-ins and check-outs recorded today.", k.punchesToday);
  g("synq_auto_closed_today", "Forgotten check-outs closed automatically today.", k.autoClosedToday);
  g("synq_devices_approved", "Approved phones and computer keys.", k.devicesApproved);
  g("synq_devices_pending", "Phones waiting for a manager's approval.", k.devicesPending);
  g("synq_leave_pending", "Leave requests waiting for a decision.", k.leavePending);
  g("synq_location_pending", "Taps away from the office waiting for a decision.", k.locationPending);
  g("synq_events_total", "Events emitted since start.", hub.feed.lastSeq, "counter");
  lines.push("# HELP synq_webhook_deliveries_total Webhook delivery attempts by result.", "# TYPE synq_webhook_deliveries_total counter");
  for (const [r, n] of Object.entries(hub.webhooks.totals)) lines.push(`synq_webhook_deliveries_total{result="${r}"} ${n}`);
  g("synq_last_backup_timestamp_seconds", "When the last backup finished (0 = none since start).", hub.lastBackup ? Math.round(hub.lastBackup.at / 1000) : 0);
  lines.push("# HELP synq_job_last_run_timestamp_seconds Last run of each scheduled job.", "# TYPE synq_job_last_run_timestamp_seconds gauge");
  for (const [j, r] of Object.entries(hub.jobs)) lines.push(`synq_job_last_run_timestamp_seconds{job="${j}",ok="${r.ok}"} ${Math.round(r.lastRun / 1000)}`);
  return lines.join("\n") + "\n";
}
