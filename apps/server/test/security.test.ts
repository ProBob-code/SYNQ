// Security edges of the HTTP API: a Skills API with no token is off (not open), huge bodies are
// refused, every cross-site write is refused, and revoking a device ends its sessions at once.
import { beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPilotDb, type DB } from "@synq/engine";
import { loadConfig } from "../src/config";
import { startState } from "../src/state";
import { createApp } from "../src/app";
import { nodeHost } from "../src/node-host";
import { createHub } from "../src/hub";
import { SoftKey } from "./softkey";

const ORIGIN = "http://localhost:8080";
const TOKEN = "synq_int_security_token_0123456789";
const T = new Date("2026-12-02T09:00:00+05:30").getTime();
let app: ReturnType<typeof createApp>;

type Res = { status: number; json: any; cookie?: string };
async function req(method: string, path: string, body?: unknown, h: Record<string, string> = {}): Promise<Res> {
  const r = await app.fetch(new Request(`${ORIGIN}${path}`, {
    method, headers: { "content-type": "application/json", origin: ORIGIN, ...h },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }));
  const text = await r.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* text */ }
  const set = r.headers.get("set-cookie");
  return { status: r.status, json, cookie: set ? set.split(";")[0] : undefined };
}
const bearer = { authorization: `Bearer ${TOKEN}` };

beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), "synq-sec-"));
  const cfg = loadConfig({
    dataDir: dir, dbFile: join(dir, "synq.db"), sessionSecret: "s".repeat(32), kioskSecret: "k".repeat(32),
    skillmapToken: "", // Skills API not configured
    integrationToken: TOKEN, webhookSecret: "whsec_x", webhookUrls: [],
    origin: ORIGIN, rpId: "localhost", sapMode: "file-only", embedOrigins: [], metricsPublic: false, autoSetup: false,
  });
  const { db } = createPilotDb({ offices: [{ id: "hq", name: "Head office" }], admin: { name: "Ada Admin", code: "admin", email: "ada@example.com" } }, T);
  const hub = createHub(cfg, { now: () => T });
  const live = startState(cfg, { initial: db, now: () => T, onCommit: hub.onCommit });
  app = createApp(cfg, { version: live.version, hub, host: nodeHost(live.storage) });
});

describe("API security", () => {
  it("keeps the Skills API off when no token is configured, even for an empty Bearer", async () => {
    expect((await req("GET", "/api/v1/skillmap/people")).status).toBe(401);
    expect((await req("GET", "/api/v1/skillmap/people", undefined, { authorization: "Bearer " })).status).toBe(401);
    expect((await req("GET", "/api/v1/skillmap/people", undefined, { authorization: "Bearer" })).status).toBe(401);
  });

  it("refuses request bodies over 2 MB before reading them", async () => {
    const big = JSON.stringify({ people: [{ code: "x", name: "y".repeat(3 * 1024 * 1024) }] });
    expect((await req("POST", "/api/v1/integration/people/sync", big, bearer)).status).toBe(413);
    expect((await req("POST", "/api/clock/sync", big)).status).toBe(413);
  });

  it("refuses writes from another site, whatever the method", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const r = await req(method, "/api/call/decideDevice", { args: [] }, { origin: "https://evil.example" });
      expect(r.status, method).toBe(403);
    }
    expect((await req("PUT", "/api/auth/signout", {}, { origin: "", "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("ends a passkey session as soon as that phone is revoked", async () => {
    // A person from the product, with a phone their manager (the admin) approves.
    expect((await req("PUT", "/api/v1/integration/people/u-1", { name: "Lin Lee", manager: "admin" }, bearer)).status).toBe(201);
    const phone = new SoftKey(ORIGIN, "localhost");
    const o = await req("POST", "/api/portal/register/options", { employeeCode: "u-1" });
    const reg = await req("POST", "/api/portal/register/verify", { challengeId: o.json.challengeId, response: phone.register(o.json.options), label: "Phone" });
    const admin = (await req("GET", new URL((await req("POST", "/api/v1/integration/sso", { code: "admin", portal: "manager" }, bearer)).json.url).pathname)).cookie!;
    const dev = ((await req("GET", "/api/state", undefined, { cookie: admin })).json.view as DB).devices.find((d) => d.employeeId !== "admin" && !d.approvedAt)!;
    expect((await req("POST", "/api/call/decideDevice", { args: [dev.id, true, "", reg.json.pairingCode] }, { cookie: admin })).status).toBe(200);

    // Lin signs in with the phone's passkey.
    const opts = await req("GET", "/api/auth/options?code=u-1");
    const signin = await req("POST", "/api/auth/verify", { challengeId: opts.json.challengeId, response: phone.authenticate(opts.json.options) });
    expect(signin.status).toBe(200);
    const lin = signin.cookie!;
    expect((await req("GET", "/api/state", undefined, { cookie: lin })).status).toBe(200);

    // The phone is reported lost: the session made with it stops working at once.
    expect((await req("POST", "/api/call/revokePhone", { args: [dev.id, "Lost"] }, { cookie: admin })).status).toBe(200);
    expect((await req("GET", "/api/state", undefined, { cookie: lin })).status).toBe(401);
    // The admin's own session (from a sign-in link, no device) is unaffected.
    expect((await req("GET", "/api/state", undefined, { cookie: admin })).status).toBe(200);
  });

  it("rejects a session cookie that was edited to drop its device", async () => {
    const opts = await req("GET", "/api/auth/options?code=u-1");
    expect(opts.status).toBe(404); // the revoked phone was the only one: it can no longer sign in
    const admin = (await req("GET", new URL((await req("POST", "/api/v1/integration/sso", { code: "admin", portal: "manager" }, bearer)).json.url).pathname)).cookie!;
    const [name, value] = admin.split("=");
    const [, portal, exp, , mac] = decodeURIComponent(value).split(".");
    const forged = `${name}=${encodeURIComponent(`u-1.${portal}.${exp}..${mac}`)}`; // someone else's id, same signature
    expect((await req("GET", "/api/state", undefined, { cookie: forged })).status).toBe(401);
  });
});
