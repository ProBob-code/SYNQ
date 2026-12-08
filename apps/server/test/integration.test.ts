// End-to-end test of embedding SYNQ in a host product: the product syncs its
// users, signs them in with one-time links, reads presence and attendance,
// receives signed webhooks (with retries) and scrapes /metrics. Real HTTP for
// webhooks, real WebAuthn signatures (software passkeys), real SQLite.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPilotDb, type DB } from "@synq/engine";
import { clockChallenge, type ClockIntent, type ClockRecord } from "@synq/core";
import { loadConfig, type Config } from "../src/config";
import { startState, type Live } from "../src/state";
import { createApp } from "../src/app";
import { nodeHost } from "../src/node-host";
import { createHub, type Hub } from "../src/hub";
import { verifySignature } from "../src/webhooks";
import { EVENT_TYPES } from "../src/events";
import { SoftKey } from "./softkey";

const ORIGIN = "http://localhost:8080";
const TOKEN = "synq_int_test_token_0123456789";
const SECRET = "whsec_test_secret";
let T = new Date("2026-12-02T09:00:00+05:30").getTime();
let cfg: Config;
let live: Live;
let hub: Hub;
let app: ReturnType<typeof createApp>;

// The host product's webhook endpoint: records what arrives; can be told to fail.
type Received = { type: string; delivery: string; body: string; signature: string; json: any };
const received: Received[] = [];
let failPings = 0; // the receiver answers 500 to this many "ping" deliveries
let receiver: Server;

type Res = { status: number; json: any; text: string; cookie?: string; location?: string | null };
async function req(method: string, path: string, body?: unknown, opts: { cookie?: string; token?: string | null } = {}): Promise<Res> {
  const token = opts.token === undefined ? TOKEN : opts.token;
  const r = await app.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(opts.cookie ? { cookie: opts.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  const text = await r.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* text */ }
  const set = r.headers.get("set-cookie");
  return { status: r.status, json, text, cookie: set ? set.split(";")[0] : undefined, location: r.headers.get("location") };
}
const call = (cookie: string, name: string, ...args: unknown[]) => req("POST", `/api/call/${name}`, { args }, { cookie, token: null });

/** What the product's backend does when a user clicks "Attendance": ask SYNQ for a link, send the browser there. */
async function ssoSignIn(code: string, portal: "employee" | "manager" = "employee", path?: string) {
  const link = await req("POST", "/api/v1/integration/sso", { code, portal, path });
  if (link.status !== 200) return { link, follow: null as Res | null };
  const follow = await req("GET", new URL(link.json.url).pathname, undefined, { token: null });
  return { link, follow };
}

const AT_OFFICE = { lat: 13.0109, lng: 80.2126, accuracyM: 15 };
async function clock(key: SoftKey, intent: ClockIntent) {
  const record: ClockRecord = { v: 1, credentialId: key.id, intent, at: T, clock: "synced", nonce: `n-${Math.random().toString(36).slice(2)}`, location: AT_OFFICE };
  const res = await req("POST", "/api/clock/sync", { items: [{ record, response: key.authenticate({ challenge: clockChallenge(record) }) }] }, { token: null });
  return res.json.results[0];
}

async function waitFor<T>(fn: () => T | undefined | false, ms = 3000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > until) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 20));
  }
}

beforeAll(async () => {
  receiver = createServer((rq, rs) => {
    let body = "";
    rq.on("data", (d) => (body += d));
    rq.on("end", () => {
      if (rq.headers["x-synq-event"] === "ping" && failPings > 0) { failPings--; rs.writeHead(500).end("down"); return; }
      received.push({ type: String(rq.headers["x-synq-event"]), delivery: String(rq.headers["x-synq-delivery"]), body, signature: String(rq.headers["x-synq-signature"]), json: JSON.parse(body) });
      rs.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => receiver.listen(0, "127.0.0.1", () => r()));
  const port = (receiver.address() as { port: number }).port;

  const dir = mkdtempSync(join(tmpdir(), "synq-int-"));
  cfg = loadConfig({
    dataDir: dir, dbFile: join(dir, "synq.db"), sessionSecret: "s".repeat(32), kioskSecret: "k".repeat(32), skillmapToken: "synq_test_token",
    integrationToken: TOKEN, webhookSecret: SECRET, webhookUrls: [`http://127.0.0.1:${port}/hooks/synq`],
    origin: ORIGIN, rpId: "localhost", sapMode: "file-only", embedOrigins: [], metricsPublic: false, autoSetup: false,
  });
  const { db } = createPilotDb({ offices: [{ id: "hq", name: "Head office" }], admin: { name: "Ada Admin", code: "admin", email: "ada@example.com" } }, T);
  hub = createHub(cfg, { now: () => T, retryDelaysMs: [30, 30, 30] });
  live = startState(cfg, { initial: db, now: () => T, onCommit: hub.onCommit });
  app = createApp(cfg, { version: live.version, hub, host: nodeHost(live.storage) });
});

afterAll(() => { hub.stop(); receiver.close(); });

describe("host-product integration", () => {
  it("refuses the integration API, SSO and metrics without the token", async () => {
    expect((await req("GET", "/api/v1/integration/status", undefined, { token: null })).status).toBe(401);
    expect((await req("GET", "/api/v1/integration/people", undefined, { token: "synq_int_wrong_token_0123456789" })).status).toBe(401);
    expect((await req("POST", "/api/v1/integration/sso", { code: "admin" }, { token: null })).status).toBe(401);
    expect((await req("GET", "/metrics", undefined, { token: null })).status).toBe(401);
    const s = await req("GET", "/api/v1/integration/status");
    expect(s.status).toBe(200);
    expect(s.json).toMatchObject({ ok: true, app: "synq", webhooks: { enabled: true } });
  });

  it("syncs the product's users: create, update, managers, offices, validation", async () => {
    const boss = await req("PUT", "/api/v1/integration/people/u-100", { name: "Grace Hopper", email: "Grace@Example.com", roles: ["manager"], office: "Head office" });
    expect(boss.status).toBe(201);
    expect(boss.json).toMatchObject({ code: "u-100", email: "grace@example.com", roles: ["employee", "manager"], office: "hq", phone: "none" });
    const dev = await req("PUT", "/api/v1/integration/people/u-200", { name: "Linus Dev", manager: "u-100", title: "Engineer" });
    expect(dev.status).toBe(201);
    expect(dev.json.manager).toBe("u-100");
    // update is idempotent and partial
    const again = await req("PUT", "/api/v1/integration/people/u-200", { title: "Senior engineer" });
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ name: "Linus Dev", title: "Senior engineer", manager: "u-100" });
    // bulk, in order
    const bulk = await req("POST", "/api/v1/integration/people/sync", { people: [{ code: "u-300", name: "Margaret H", manager: "u-100" }, { code: "u-200", title: "Staff engineer" }] });
    expect(bulk.json).toEqual({ created: 1, updated: 1 });
    // what is refused
    expect((await req("PUT", "/api/v1/integration/people/u-400", { title: "No name" })).json.error).toMatch(/needs a name/);
    expect((await req("PUT", "/api/v1/integration/people/u-400", { name: "X", manager: "nobody" })).json.error).toMatch(/No person with code "nobody"/);
    expect((await req("PUT", "/api/v1/integration/people/u-400", { name: "X", office: "Mars" })).json.error).toMatch(/No office "Mars"/);
    expect((await req("PUT", "/api/v1/integration/people/u-100", { manager: "u-100" })).json.error).toMatch(/own manager/);
    expect((await req("PUT", `/api/v1/integration/people/${encodeURIComponent("bad code!")}`, { name: "X" })).status).toBe(400);
    const list = await req("GET", "/api/v1/integration/people");
    expect(list.json.people.map((p: any) => p.code)).toEqual(["admin", "u-100", "u-200", "u-300"]);
    // The setup admin was made inside SYNQ; everyone the product sent is marked as the product's.
    expect(list.json.people.map((p: any) => p.managedBy)).toEqual(["synq", "integration", "integration", "integration"]);
    expect(JSON.stringify(list.json)).not.toMatch(/publicKey|credentialId|pairing/);
  });

  it("signs a product user in with a one-time link (employee and manager portals)", async () => {
    const { link, follow } = await ssoSignIn("u-200");
    expect(link.json.url).toMatch(/^http:\/\/localhost:8080\/api\/sso\/[\w-]{20,}$/);
    expect(follow!.status).toBe(302);
    expect(follow!.location).toBe("../../#/me");
    const state = await req("GET", "/api/state", undefined, { cookie: follow!.cookie, token: null });
    expect(state.json).toMatchObject({ portal: "employee", user: { code: "u-200" } });
    // the link works once
    const reuse = await req("GET", new URL(link.json.url).pathname, undefined, { token: null });
    expect(reuse.status).toBe(410);
    // the manager portal only for people with a manager, HR or admin role
    expect((await req("POST", "/api/v1/integration/sso", { code: "u-200", portal: "manager" })).status).toBe(403);
    const mgr = await ssoSignIn("u-100", "manager", "/team/today");
    expect(mgr.follow!.location).toBe("../../#/team/today");
    expect((await req("GET", "/api/state", undefined, { cookie: mgr.follow!.cookie, token: null })).json.portal).toBe("manager");
    // a path that is not a plain app route falls back to the default
    const odd = await req("POST", "/api/v1/integration/sso", { code: "u-200", path: "//evil.example/x" });
    expect((await req("GET", new URL(odd.json.url).pathname, undefined, { token: null })).location).toBe("../../#/me");
    expect((await req("POST", "/api/v1/integration/sso", { code: "nobody" })).status).toBe(404);
  });

  it("expires a sign-in link after 60 seconds", async () => {
    const link = await req("POST", "/api/v1/integration/sso", { code: "u-200" });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
    try {
      expect((await req("GET", new URL(link.json.url).pathname, undefined, { token: null })).status).toBe(410);
    } finally { vi.useRealTimers(); }
  });

  let linusPhone: SoftKey;
  it("a synced user registers a phone, the manager (signed in through the product) approves it, and check-ins work", async () => {
    linusPhone = new SoftKey(ORIGIN, "localhost");
    const o = await req("POST", "/api/portal/register/options", { employeeCode: "u-200" }, { token: null });
    const reg = await req("POST", "/api/portal/register/verify", { challengeId: o.json.challengeId, response: linusPhone.register(o.json.options), label: "Pixel 9 · Chrome", location: AT_OFFICE }, { token: null });
    expect(reg.json.pending).toBe(true);
    expect((await req("GET", "/api/v1/integration/people/u-200")).json.phone).toBe("pending");

    const mgr = (await ssoSignIn("u-100", "manager")).follow!.cookie!;
    const view = (await req("GET", "/api/state", undefined, { cookie: mgr, token: null })).json.view as DB;
    const dev = view.devices.find((d) => !d.approvedAt)!;
    expect((await call(mgr, "decideDevice", dev.id, true, "", reg.json.pairingCode)).status).toBe(200);
    expect((await req("GET", "/api/v1/integration/people/u-200")).json.phone).toBe("approved");

    T += 5 * 60_000;
    expect(await clock(linusPhone, "in")).toMatchObject({ status: "ok", kind: "in" });
  });

  it("reports presence and attendance to the product", async () => {
    T += 2 * 3600_000; // 11:05
    const p = await req("GET", "/api/v1/integration/presence");
    const linus = p.json.people.find((x: any) => x.code === "u-200");
    expect(linus).toMatchObject({ state: "in", workedMin: 120 });
    expect(p.json.counts.in).toBe(1);
    expect(p.json.people.find((x: any) => x.code === "u-300").state).toBe("not-in");

    T += 30 * 60_000;
    expect(await clock(linusPhone, "break")).toMatchObject({ status: "ok", kind: "out" });
    T += 20 * 60_000;
    expect((await req("GET", "/api/v1/integration/presence")).json.people.find((x: any) => x.code === "u-200").state).toBe("on-break");
    expect(await clock(linusPhone, "in")).toMatchObject({ status: "ok" });

    const a = await req("GET", "/api/v1/integration/attendance?from=2026-12-01&to=2026-12-02&code=u-200");
    expect(a.status).toBe(200);
    const today = a.json.rows.find((r: any) => r.date === "2026-12-02");
    expect(today).toMatchObject({ code: "u-200", workedMin: 150, breakMin: 20 });
    expect(a.json.rows).toHaveLength(2);
    expect((await req("GET", "/api/v1/integration/attendance?from=2026-12-02&to=2026-01-01")).status).toBe(400);
  });

  it("sends signed webhooks for each change, and the events feed has the same", async () => {
    const types = await waitFor(() => { const t = received.map((r) => r.type); return t.includes("attendance.checked_in") && t.filter((x) => x === "attendance.checked_out").length >= 1 && t; });
    expect(types).toEqual(expect.arrayContaining(["person.created", "person.updated", "device.pending", "device.approved", "attendance.checked_in", "attendance.checked_out"]));
    for (const r of received) {
      expect(verifySignature(SECRET, r.body, r.signature)).toBe(true);
      expect(verifySignature("wrong-secret", r.body, r.signature)).toBe(false);
      expect(verifySignature(SECRET, r.body.replace("u-", "x-"), r.signature)).toBe(false);
      expect(r.delivery).toBe(r.json.id);
      expect(EVENT_TYPES).toContain(r.type);
    }
    const checkIn = received.find((r) => r.type === "attendance.checked_in")!.json;
    expect(checkIn.data).toMatchObject({ code: "u-200", kind: "in", source: "scan" });
    expect(JSON.stringify(received.map((r) => r.json))).not.toMatch(/"lat"|"lng"|publicKey|pairing/);

    const feed = await req("GET", "/api/v1/integration/events?after=0&limit=500");
    expect(feed.json.events.map((e: any) => e.type)).toEqual(expect.arrayContaining(["person.created", "attendance.checked_in"]));
    const next = feed.json.next;
    expect((await req("GET", `/api/v1/integration/events?after=${next}`)).json.events).toEqual([]);
  });

  it("retries a webhook the product failed to accept", async () => {
    failPings = 2;
    const retriedBefore = hub.webhooks.totals.retried;
    const ping = await req("POST", "/api/v1/integration/webhooks/test");
    expect(ping.json).toMatchObject({ sent: true, targets: 1 });
    const log = await waitFor(() => hub.webhooks.log.find((l) => l.eventId === ping.json.event.id && l.status === "delivered"));
    expect(log.attempts).toBe(3);
    expect(hub.webhooks.totals.retried - retriedBefore).toBe(2);
    const got = received.filter((r) => r.type === "ping");
    expect(got).toHaveLength(1); // delivered once, after two failures
    expect(got[0].json.data.message).toMatch(/Test event/);
  });

  it("exposes Prometheus metrics with live numbers", async () => {
    const m = await req("GET", "/metrics");
    expect(m.status).toBe(200);
    expect(m.text).toMatch(/^synq_up 1$/m);
    expect(m.text).toMatch(/^synq_present_now 1$/m);
    expect(m.text).toMatch(/^synq_people_active 4$/m);
    expect(m.text).toMatch(/^synq_checkins_today 3$/m);
    expect(m.text).toMatch(/^synq_webhook_deliveries_total\{result="delivered"\} \d+$/m);
    expect(m.text).toMatch(/# TYPE synq_events_total counter/);
  });

  it("shows the System page data to admins only", async () => {
    const emp = (await ssoSignIn("u-200")).follow!.cookie!;
    expect((await req("GET", "/api/admin/system", undefined, { cookie: emp, token: null })).status).toBe(403);
    const mgr = (await ssoSignIn("u-100", "manager")).follow!.cookie!;
    expect((await req("GET", "/api/admin/system", undefined, { cookie: mgr, token: null })).status).toBe(403); // manager, not admin
    const admin = (await ssoSignIn("admin", "manager")).follow!.cookie!;
    const s = await req("GET", "/api/admin/system", undefined, { cookie: admin, token: null });
    expect(s.status).toBe(200);
    expect(s.json).toMatchObject({ mode: "server", counts: { presentNow: 1, peopleActive: 4 }, integration: { tokenSet: true, webhooks: { enabled: true } } });
    expect(s.json.integration.webhooks.targets[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/hooks\/synq$/);
    expect(JSON.stringify(s.json)).not.toContain(TOKEN);
    expect(JSON.stringify(s.json)).not.toContain(SECRET);
  });

  it("deactivating a user in the product removes their access and their phone at once", async () => {
    const before = (await ssoSignIn("u-200")).follow!.cookie!;
    const d = await req("DELETE", "/api/v1/integration/people/u-200");
    expect(d.json).toMatchObject({ active: false, phone: "none" });
    expect((await req("GET", "/api/state", undefined, { cookie: before, token: null })).status).toBe(401);
    expect((await req("POST", "/api/v1/integration/sso", { code: "u-200" })).status).toBe(403);
    T += 10 * 60_000;
    expect((await clock(linusPhone, "out")).status).toBe("refused");
    await waitFor(() => received.find((r) => r.type === "person.deactivated") && received.find((r) => r.type === "device.revoked"));
    // and back
    expect((await req("PUT", "/api/v1/integration/people/u-200", { active: true })).json.active).toBe(true);
    await waitFor(() => received.find((r) => r.type === "person.reactivated"));
  });

  it("the product can take over the setup admin (synq init --admin-code <your owner's id>)", async () => {
    expect((await req("GET", "/api/v1/integration/people/admin")).json.managedBy).toBe("synq");
    expect((await req("PUT", "/api/v1/integration/people/admin", { name: "Ada Admin" })).json.managedBy).toBe("integration");
  });
});
