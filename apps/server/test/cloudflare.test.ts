// SYNQ inside a product's Cloudflare Worker, run in Cloudflare's own runtime (workerd,
// through Miniflare): one Durable Object per organisation, real passkey signatures,
// the data kept across a restart, and two organisations in one isolate that never
// see each other's data or clock.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Miniflare } from "miniflare";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clockChallenge, type ClockRecord } from "@synq/core";
import { SoftKey } from "./softkey";
// @ts-expect-error plain .mjs build script, no types
import { buildWorker } from "../build-cloudflare.mjs";

const ORIGIN = "http://localhost";
// 25 hours apart: their "today" is never the same date.
const ZONES = { acme: "Pacific/Kiritimati", beta: "Pacific/Pago_Pago", nobody: "UTC" } as const;

// The product's Worker: its own pages, plus SYNQ for each customer under /synq/<customer>.
const HOST_WORKER = `
import { SynqOrg, synqFetch, synqInfo, synqDirectFetch } from "./synq-worker.mjs";
import { createSynq } from "./synq.mjs";
export { SynqOrg };
const ZONES = ${JSON.stringify(ZONES)};
// The backend sets the organisation up (time zone, first admin) through synqInfo; the router
// only says which organisation and where: SYNQ remembers the rest.
const opts = (org, origin) => ({ org, basePath: "/synq/" + org, origin, timezone: ZONES[org],
  firstStart: { officeName: org.toUpperCase() + " HQ", admin: { name: "Ada Admin", code: "ada", email: "ada@example.com" } } });
const route = (org, origin) => ({ org, basePath: "/synq/" + org, origin });
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/") return new Response("product home");
    if (url.pathname === "/host/info") return Response.json(await synqInfo(env.SYNQ, opts(url.searchParams.get("org"), url.origin)));
    if (url.pathname === "/host/presence") {
      // The product's backend, using the SYNQ client without leaving Cloudflare.
      const o = opts(url.searchParams.get("org"), url.origin);
      const info = await synqInfo(env.SYNQ, o);
      const synq = createSynq({ url: info.url, token: info.integrationToken, fetch: synqDirectFetch(env.SYNQ, o) });
      return Response.json(await synq.presence());
    }
    if (url.pathname === "/host/jobs") { await env.SYNQ.get(env.SYNQ.idFromName(url.searchParams.get("org"))).runJobs(); return new Response("ok"); }
    const org = url.pathname.split("/")[2];
    if (ZONES[org]) return (await synqFetch(request, env.SYNQ, route(org, url.origin))) ?? new Response("product 404", { status: 404 });
    return new Response("product 404", { status: 404 });
  },
};`;

let dir: string;
let persist: string;
let mf: Miniflare;
const start = () => new Miniflare({
  modules: true,
  modulesRoot: dir,
  scriptPath: join(dir, "host.mjs"),
  compatibilityDate: "2026-08-01",
  compatibilityFlags: ["nodejs_compat"],
  durableObjects: { SYNQ: { className: "SynqOrg", useSQLite: true } },
  durableObjectsPersist: persist,
});

type Res = { status: number; json: any; text: string; headers: Headers; cookie?: string };
async function req(method: string, path: string, body?: unknown, h: Record<string, string> = {}): Promise<Res> {
  const r = await mf.dispatchFetch(`${ORIGIN}${path}`, {
    method, redirect: "manual",
    headers: { "content-type": "application/json", origin: ORIGIN, ...h },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* text */ }
  const set = r.headers.get("set-cookie");
  return { status: r.status, json, text, headers: r.headers as unknown as Headers, cookie: set ? set.split(";")[0] : undefined };
}
const info = async (org: string) => (await req("GET", `/host/info?org=${org}`)).json as { url: string; integrationToken: string; webhookSecret: string; firstAdminLink: string };
const api = async (org: string, method: string, path: string, body?: unknown) =>
  req(method, `/synq/${org}${path}`, body, { authorization: `Bearer ${(await info(org)).integrationToken}` });
const todayIn = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "synq-cf-"));
  persist = join(dir, "do-data");
  // A stand-in web app, so the test needs no `npm run build` first.
  const web = join(dir, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), '<!doctype html><html><head><script type="module" src="./assets/index-test.js"></script></head><body><div id="root"></div></body></html>');
  writeFileSync(join(web, "assets", "index-test.js"), "console.log('synq');");
  writeFileSync(join(web, "favicon.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await buildWorker(web, join(dir, "synq-worker.mjs"));
  writeFileSync(join(dir, "host.mjs"), HOST_WORKER);
  copyFileSync(join(import.meta.dirname, "../../../sdk/js/synq.mjs"), join(dir, "synq.mjs"));
  mf = start();
}, 60_000);
afterAll(async () => { await mf?.dispose(); });

describe("SYNQ inside a product's Cloudflare Worker", () => {
  it("a visitor cannot create an organisation; the product's backend does", async () => {
    expect((await req("GET", "/synq/nobody/")).status).toBe(404);
    expect((await req("GET", "/synq/nobody/api/health")).status).toBe(404);
    await info("acme");
    await info("beta");
  }, 30_000); // includes starting the Workers runtime

  it("serves each organisation under its own path, next to the product's pages", async () => {
    expect((await req("GET", "/")).text).toBe("product home");
    const redirect = await req("GET", "/synq/acme");
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get("location")).toBe("/synq/acme/");
    const page = await req("GET", "/synq/acme/");
    expect(page.status).toBe(200);
    expect(page.text).toContain('<div id="root">');
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const js = await req("GET", "/synq/acme/assets/index-test.js");
    expect(js.headers.get("content-type")).toMatch(/javascript/);
    expect(js.headers.get("cache-control")).toContain("immutable");
    expect((await req("GET", "/synq/acme/favicon.png")).headers.get("content-type")).toBe("image/png");
    expect((await req("GET", "/synq/acme/api/health")).json.ok).toBe(true);
  });

  it("creates each organisation on first use, with its own secrets and first-admin link", async () => {
    const a = await info("acme");
    const b = await info("beta");
    expect(a.url).toBe(`${ORIGIN}/synq/acme`);
    expect(a.integrationToken).toMatch(/^synq_int_/);
    expect(a.integrationToken).not.toBe(b.integrationToken);
    expect(a.firstAdminLink).toMatch(new RegExp(`^${ORIGIN}/synq/acme/#/enroll/`));
    expect((await info("acme")).integrationToken).toBe(a.integrationToken); // kept, not regenerated
  });

  it("keeps organisations apart: data, tokens and clock", async () => {
    expect((await api("acme", "PUT", "/api/v1/integration/people/u-1", { name: "Lin Lee", manager: "ada" })).status).toBe(201);
    const acmePeople = (await api("acme", "GET", "/api/v1/integration/people")).json.people.map((p: any) => p.code);
    const betaPeople = (await api("beta", "GET", "/api/v1/integration/people")).json.people.map((p: any) => p.code);
    expect(acmePeople).toEqual(["ada", "u-1"]);
    expect(betaPeople).toEqual(["ada"]);
    // acme's token does not open beta.
    const wrong = await req("GET", "/synq/beta/api/v1/integration/people", undefined, { authorization: `Bearer ${(await info("acme")).integrationToken}` });
    expect(wrong.status).toBe(401);
    // Asked at the same moment, each answers with its own office's date.
    const [pa, pb] = await Promise.all([api("acme", "GET", "/api/v1/integration/presence"), api("beta", "GET", "/api/v1/integration/presence")]);
    expect(pa.json.date).toBe(todayIn(ZONES.acme));
    expect(pb.json.date).toBe(todayIn(ZONES.beta));
    expect(pa.json.date).not.toBe(pb.json.date);
  });

  it("the product's backend uses the SYNQ client straight through the Durable Object", async () => {
    const p = await req("GET", "/host/presence?org=acme");
    expect(p.status).toBe(200);
    expect(p.json.date).toBe(todayIn(ZONES.acme));
    expect(p.json.people.map((x: any) => x.code).sort()).toEqual(["ada", "u-1"]);
  });

  let phone: SoftKey;
  it("registers a phone with a real passkey, the manager approves it, and a signed check-in is recorded", async () => {
    phone = new SoftKey(ORIGIN, "localhost");
    const o = await req("POST", "/synq/acme/api/portal/register/options", { employeeCode: "u-1" });
    expect(o.status).toBe(200);
    const reg = await req("POST", "/synq/acme/api/portal/register/verify", { challengeId: o.json.challengeId, response: phone.register(o.json.options), label: "Pixel 9" });
    expect(reg.json.pending).toBe(true);

    const sso = await api("acme", "POST", "/api/v1/integration/sso", { code: "ada", portal: "manager" });
    expect(sso.json.url.startsWith(`${ORIGIN}/synq/acme/api/sso/`)).toBe(true);
    const hop = await req("GET", new URL(sso.json.url).pathname);
    expect(hop.status).toBe(302);
    expect(hop.headers.get("set-cookie")).toContain("Path=/synq/acme");
    const admin = hop.cookie!;
    const state = await req("GET", "/synq/acme/api/state", undefined, { cookie: admin });
    const dev = state.json.view.devices.find((d: any) => !d.approvedAt);
    expect((await req("POST", "/synq/acme/api/call/decideDevice", { args: [dev.id, true, "", reg.json.pairingCode] }, { cookie: admin })).status).toBe(200);

    const record: ClockRecord = { v: 1, credentialId: phone.id, intent: "in", at: Date.now(), clock: "synced", nonce: `n-${Math.random().toString(36).slice(2)}`, location: { lat: 0, lng: 0, accuracyM: 15 } };
    const sync = await req("POST", "/synq/acme/api/clock/sync", { items: [{ record, response: phone.authenticate({ challenge: clockChallenge(record) }) }] });
    expect(sync.status).toBe(200);
    expect(["ok", "held"]).toContain(sync.json.results[0].status); // held: the office has no location set, so a manager confirms it
    // The same signed record sent again is not counted twice.
    const again = await req("POST", "/synq/acme/api/clock/sync", { items: [{ record, response: phone.authenticate({ challenge: clockChallenge(record) }) }] });
    expect(again.json.results[0].status).toBe("already");
  });

  it("runs the scheduled jobs and reports the Workers host on the System page", async () => {
    expect((await req("GET", "/host/jobs?org=acme")).text).toBe("ok");
    const sso = await api("acme", "POST", "/api/v1/integration/sso", { code: "ada", portal: "manager" });
    const admin = (await req("GET", new URL(sso.json.url).pathname)).cookie!;
    const sys = await req("GET", "/synq/acme/api/admin/system", undefined, { cookie: admin });
    expect(sys.status).toBe(200);
    expect(sys.json.node).toMatch(/Cloudflare Workers/);
    expect(sys.json.timezone).toBe(ZONES.acme);
    expect(sys.json.db.file).toMatch(/Durable Object/);
    expect(Object.keys(sys.json.jobs).length).toBeGreaterThan(0);
  });

  it("keeps the data when the Worker restarts", async () => {
    const before = await info("acme");
    await mf.dispose();
    mf = start();
    const after = await info("acme");
    expect(after.integrationToken).toBe(before.integrationToken);
    expect((await api("acme", "GET", "/api/v1/integration/people")).json.people.map((p: any) => p.code)).toEqual(["ada", "u-1"]);
    expect((await api("acme", "GET", "/api/v1/integration/people/u-1")).json.phone).toBe("approved");
  }, 30_000);

  it("ignores route options a browser tries to send", async () => {
    const r = await req("GET", "/synq/acme/api/health", undefined, { "x-synq-route-options": JSON.stringify({ origin: "https://evil.example", basePath: "/synq/acme" }) });
    expect(r.status).toBe(200);
    const sso = await api("acme", "POST", "/api/v1/integration/sso", { code: "ada" });
    expect(sso.json.url.startsWith(`${ORIGIN}/synq/acme/`)).toBe(true);
  });
});
