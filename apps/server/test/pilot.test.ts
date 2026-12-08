// End-to-end pilot test: real HTTP API, real WebAuthn verification (software
// passkeys), real SQLite file. Proves the flows and the protections.
import { describe, expect, it, beforeAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPilotDb, jobAutoCheckout, type DB } from "@synq/engine";
import { at, breaksOf, clockChallenge, outKind, workedMinutes, type ClockIntent, type ClockRecord } from "@synq/core";
import { loadConfig, type Config } from "../src/config";
import { startState, type Live } from "../src/state";
import { createApp } from "../src/app";
import { nodeHost } from "../src/node-host";
import { Storage } from "../src/storage";
import { SoftKey } from "./softkey";

const ORIGIN = "http://localhost:8080";
let T = new Date("2026-12-02T09:00:00+05:30").getTime(); // a Wednesday, 09:00 IST
let cfg: Config;
let live: Live;
let app: ReturnType<typeof createApp>;
let adminToken = "";

type Res = { status: number; json: any; cookie?: string };
async function req(method: string, path: string, body?: unknown, cookie?: string, headers: Record<string, string> = {}): Promise<Res> {
  const r = await app.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  const set = r.headers.get("set-cookie");
  const text = await r.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* csv */ }
  return { status: r.status, json, cookie: set ? set.split(";")[0] : undefined };
}

async function registerKey(token: string, key: SoftKey, label: string) {
  const o = await req("GET", `/api/enroll/${token}`);
  expect(o.status).toBe(200);
  const details = { os: "Android 15", browser: "Chrome 131", model: label.split(" · ")[0], userAgent: "test", screen: "412×915", language: "en-IN", evil: "<script>" };
  const r = await req("POST", `/api/enroll/${token}`, { challengeId: o.json.challengeId, response: key.register(o.json.options), label, details, location: { lat: 13.0109, lng: 80.2126, accuracyM: 20 } });
  return r;
}

const call = (cookie: string, name: string, ...args: unknown[]) => req("POST", `/api/call/${name}`, { args }, cookie);

async function signIn(key: SoftKey, code: string, portal: "employee" | "manager") {
  const o = await req("GET", `/api/auth/options?code=${code}&portal=${portal}`);
  if (o.status !== 200) return o;
  return req("POST", "/api/auth/verify", { challengeId: o.json.challengeId, response: key.authenticate(o.json.options) });
}

const AT_OFFICE = { lat: 13.0109, lng: 80.2126, accuracyM: 15 };
/** What the phone does on a tap: build the record, sign it with the passkey, upload it from the queue. */
async function clock(key: SoftKey, intent: ClockIntent, opts: { tamper?: boolean; nonce?: string; at?: number; location?: { lat: number; lng: number; accuracyM: number } | null; locationError?: string; edit?: (r: ClockRecord) => unknown } = {}) {
  const record: ClockRecord = { v: 1, credentialId: key.id, intent, at: opts.at ?? T, clock: "synced", nonce: opts.nonce ?? `n-${Math.random().toString(36).slice(2)}` };
  const loc = opts.location === undefined && !opts.locationError ? AT_OFFICE : opts.location;
  if (loc) record.location = loc;
  if (opts.locationError) record.locationError = opts.locationError as ClockRecord["locationError"];
  const response = key.authenticate({ challenge: clockChallenge(record) }, opts.tamper);
  const res = await req("POST", "/api/clock/sync", { items: [{ record: opts.edit ? opts.edit({ ...record }) : record, response }] });
  return { res, result: res.json.results[0], today: res.json.today, item: { record, response } };
}

const adminKey = new SoftKey(ORIGIN, "localhost");
const anitaPhone = new SoftKey(ORIGIN, "localhost");
const karthikPhone = new SoftKey(ORIGIN, "localhost");
let adminCookie = "";
let anitaCookie = "";
let karthikCookie = "";
let anitaId = "";
let karthikId = "";

beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), "synq-test-"));
  cfg = loadConfig({ dataDir: dir, dbFile: join(dir, "synq.db"), sessionSecret: "s".repeat(32), kioskSecret: "k".repeat(32), skillmapToken: "synq_test_token", origin: ORIGIN, rpId: "localhost", sapMode: "file-only" });
  const { db, enrollment } = createPilotDb({
    offices: [{ id: "chn", name: "Chennai office" }],
    admin: { name: "Arjun Pillai", code: "EMP1201", email: "arjun@example.com" },
  }, T);
  adminToken = enrollment.token;
  live = startState(cfg, { initial: db, now: () => T });
  app = createApp(cfg, { version: live.version, host: nodeHost(live.storage) });
});

describe("SYNQ pilot server", () => {
  it("serves config and refuses the API without a session", async () => {
    expect((await req("GET", "/api/config")).json).toMatchObject({ app: "synq", rpId: "localhost", sapMode: "file-only" });
    expect((await req("GET", "/api/state")).status).toBe(401);
    expect((await call("", "approveMonth", [], "2026-11")).status).toBe(401);
  });

  it("the first admin registers a computer key with the setup link and is signed in", async () => {
    const r = await registerKey(adminToken, adminKey, "Windows PC · Edge");
    expect(r.status).toBe(200);
    expect(r.json.purpose).toBe("computer");
    adminCookie = r.cookie!;
    const s = await req("GET", "/api/state", undefined, adminCookie);
    expect(s.json.user.name).toBe("Arjun Pillai");
    // the setup link is one-use
    expect((await req("GET", `/api/enroll/${adminToken}`)).status).toBe(404);
  });

  it("passkey sign-in works and a forged signature is refused", async () => {
    const o = await req("GET", "/api/auth/options?code=EMP1201&portal=manager");
    const ok = await req("POST", "/api/auth/verify", { challengeId: o.json.challengeId, response: adminKey.authenticate(o.json.options) });
    expect(ok.status).toBe(200);
    expect(ok.json.portal).toBe("manager");
    expect(ok.cookie).toMatch(/^synq_session=/);
    adminCookie = ok.cookie!;
    const o2 = await req("GET", "/api/auth/options?code=EMP1201&portal=manager");
    const bad = await req("POST", "/api/auth/verify", { challengeId: o2.json.challengeId, response: adminKey.authenticate(o2.json.options, true) });
    expect(bad.status).toBe(401);
    // a challenge is one-use
    const again = await req("POST", "/api/auth/verify", { challengeId: o.json.challengeId, response: adminKey.authenticate(o.json.options) });
    expect(again.status).toBe(400);
  });

  it("the admin imports people and issues one-time phone codes", async () => {
    const csv = "name,code,sap_pernr,email,title,office,manager_code,roles\nKarthik Subramanian,EMP1001,50011001,karthik@example.com,Engineering Manager,Chennai,,manager\nAnita Sharma,EMP1041,50011041,anita@example.com,Software Engineer,chn,EMP1001,\n";
    const imp = await call(adminCookie, "importEmployees", csv);
    expect(imp.status).toBe(200);
    expect(imp.json.result).toEqual({ added: 2, problems: [] });
    const s = await req("GET", "/api/state", undefined, adminCookie);
    anitaId = s.json.view.employees.find((e: any) => e.code === "EMP1041").id;
    karthikId = s.json.view.employees.find((e: any) => e.code === "EMP1001").id;
    expect(s.json.view.employees.find((e: any) => e.id === anitaId).managerId).toBe(karthikId);

    const en = await call(adminCookie, "issueEnrollment", anitaId, "phone");
    const reg = await registerKey(en.json.result.token, anitaPhone, "Pixel 8 · Chrome");
    expect(reg.status).toBe(200);
    anitaCookie = reg.cookie!;
    const en2 = await call(adminCookie, "issueEnrollment", karthikId, "phone");
    expect((await registerKey(en2.json.result.token, karthikPhone, "iPhone 15 · Safari")).status).toBe(200);
    // a manager signs in to the manager portal with Employee ID + their phone
    const mk = await signIn(karthikPhone, "EMP1001", "manager");
    expect(mk.status).toBe(200);
    karthikCookie = mk.cookie!;
    // Anita is not a manager: the manager portal refuses her Employee ID
    const no = await req("GET", "/api/auth/options?code=EMP1041&portal=manager");
    expect(no.status).toBe(403);
  });

  it("unlock the phone: check in → start break → back in", async () => {
    const a = await clock(anitaPhone, "in");
    expect(a.result).toMatchObject({ status: "ok", kind: "in", offline: false });

    T += 4 * 3600_000; // 13:00 — out for lunch
    const b = await clock(anitaPhone, "break");
    expect(b.result).toMatchObject({ status: "ok", kind: "out" });
    expect(b.today.workedMin).toBe(240);
    expect(live.db().punches.slice(-1)[0]).toMatchObject({ intent: "break", entranceId: null });

    expect(b.today).toMatchObject({ open: false, lastOutAt: T, lastTapAt: T });

    T += 45 * 60_000; // back at 13:45
    expect((await clock(anitaPhone, "in")).result).toMatchObject({ status: "ok", kind: "in" });

    // A phone opening SYNQ asks where the person stands — only for its own owner, signed in.
    const mine = await req("GET", `/api/clock/today?credentialId=${encodeURIComponent(anitaPhone.id)}`, undefined, anitaCookie);
    expect(mine.status).toBe(200);
    expect(mine.json.today).toMatchObject({ open: true, since: T, lastOutAt: null, lastTapAt: T });
    expect((await req("GET", `/api/clock/today?credentialId=${encodeURIComponent(karthikPhone.id)}`, undefined, anitaCookie)).status).toBe(403);
    expect((await req("GET", `/api/clock/today?credentialId=${encodeURIComponent(anitaPhone.id)}`)).status).toBe(401);
  });

  it("refuses: tapping twice, a forged signature, a record changed after signing; an upload sent twice counts once", async () => {
    T += 60_000;
    expect((await clock(anitaPhone, "in")).result).toMatchObject({ status: "already", title: "You were already checked in." });
    expect((await clock(anitaPhone, "break", { tamper: true })).result.status).toBe("refused");
    // moving the time back an hour after signing breaks the signature
    expect((await clock(anitaPhone, "break", { edit: (r) => ({ ...r, at: r.at - 3600_000 }) })).result.status).toBe("refused");
    const once = await clock(anitaPhone, "break");
    expect(once.result.status).toBe("ok");
    const again = await req("POST", "/api/clock/sync", { items: [once.item] });
    expect(again.json.results[0]).toMatchObject({ status: "already", title: "Already recorded." });
    expect(live.db().punches.filter((p) => p.nonce === once.item.record.nonce)).toHaveLength(1);
    // junk is answered (so the phone can drop it), never crashes the batch
    expect((await req("POST", "/api/clock/sync", { items: [{ record: { v: 9 } }, null] })).json.results.map((r: any) => r.status)).toEqual(["refused", "refused"]);
  });

  it("a computer sign-in key cannot clock anyone in", async () => {
    T += 5 * 60_000;
    expect((await clock(adminKey, "in")).result).toMatchObject({ status: "refused", title: "This key only signs you in." });
  });

  it("who sees what: Anita sees only her own attendance; her manager sees hers; the admin does not see attendance", async () => {
    const mine = (await req("GET", "/api/state", undefined, anitaCookie)).json.view as DB;
    expect(mine.punches.length).toBeGreaterThan(0);
    expect(mine.punches.every((p) => p.employeeId === anitaId)).toBe(true);
    expect(mine.devices.every((d) => d.publicKey === "")).toBe(true);
    expect(mine.audit).toEqual([]);
    const boss = (await req("GET", "/api/state", undefined, karthikCookie)).json.view as DB;
    expect(boss.punches.some((p) => p.employeeId === anitaId)).toBe(true);
    const admin = (await req("GET", "/api/state", undefined, adminCookie)).json.view as DB;
    expect(admin.punches.some((p) => p.employeeId === anitaId)).toBe(false);
    // nor through the audit log: IT sees setup and phones, not who clocked in when
    expect(admin.audit.length).toBeGreaterThan(0);
    expect(admin.audit.some((a) => a.action.startsWith("punch."))).toBe(false);
  });

  it("roles are enforced on the server", async () => {
    const r = await call(anitaCookie, "importEmployees", "name,code,email\nX,X1,x@example.com");
    expect(r.status).toBe(403);
    expect(r.json.error).toMatch(/manager portal/);
    expect((await call(anitaCookie, "lockMonth", "2026-11")).status).toBe(403);
    expect((await call(anitaCookie, "addTime", anitaId, "2026-12-01", "09:00", "17:00", "test")).status).toBe(403);
    // even in the manager portal, actions still check the role
    expect((await call(karthikCookie, "importEmployees", "name,code,email\nX,X1,x@example.com")).json.error).toMatch(/IT admins/);
    // a manager cannot add their own time
    expect((await call(karthikCookie, "addTime", karthikId, "2026-12-01", "09:00", "17:00", "test")).json.error).toMatch(/Your own time/);
    expect((await req("POST", "/api/call/noSuchAction", { args: [] }, anitaCookie)).status).toBe(404);
  });

  it("the manager adds time with a reason, and leave flows through approval", async () => {
    expect((await call(karthikCookie, "addTime", anitaId, "2026-12-01", "09:10", "17:40", "Tablet was down")).status).toBe(200);
    const refused = await call(anitaCookie, "requestLeave", { typeId: "cl", from: "2026-12-04", to: "2026-12-04", halfDay: false });
    expect(refused.json.error).toMatch(/Not enough CL/); // no balance until HR sets the opening balance
    await call(adminCookie, "updateEmployee", (await req("GET", "/api/state", undefined, adminCookie)).json.user.id, { roles: ["admin", "hr"] });
    expect((await call(adminCookie, "setOpeningBalance", anitaId, "cl", 6)).json.result).toBe(6);
    const lr = await call(anitaCookie, "requestLeave", { typeId: "cl", from: "2026-12-04", to: "2026-12-04", halfDay: false });
    expect(lr.status).toBe(200);
    expect((await call(karthikCookie, "decideLeave", lr.json.result.id, true, "")).status).toBe(200);
    // two managers deciding: the second is told it is already decided
    expect((await call(karthikCookie, "decideLeave", lr.json.result.id, true, "")).json.error).toMatch(/already decided/);
  });

  it("writes from another site are refused", async () => {
    const r = await req("POST", "/api/call/markAllRead", { args: [] }, anitaCookie, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });

  it("deactivating someone ends their session and their scans at once", async () => {
    const extra = new SoftKey(ORIGIN, "localhost");
    const imp = await call(adminCookie, "registerEmployee", { name: "Leaver", code: "EMP9999", sapPernr: "", email: "leaver@example.com", title: "", officeId: "chn", managerId: karthikId, roles: [] });
    const id = imp.json.result;
    const en = await call(adminCookie, "issueEnrollment", id, "phone");
    const cookie = (await registerKey(en.json.result.token, extra, "Old phone")).cookie!;
    expect((await req("GET", "/api/state", undefined, cookie)).status).toBe(200);
    await call(adminCookie, "setEmployeeActive", id, false);
    expect((await req("GET", "/api/state", undefined, cookie)).status).toBe(401);
    T += 3 * 60_000;
    expect((await clock(extra, "in")).result.status).toBe("refused");
  });

  it("Skills API needs the token", async () => {
    expect((await req("GET", "/api/v1/skillmap/projects")).status).toBe(401);
    const ok = await req("GET", "/api/v1/skillmap/employees", undefined, undefined, { authorization: "Bearer synq_test_token" });
    expect(ok.status).toBe(200);
    expect(ok.json.data.some((e: any) => e.code === "EMP1041")).toBe(true);
  });

  it("SAP is file-only in the pilot: the send is refused with instructions, the file downloads for HR only", async () => {
    await call(adminCookie, "updateEmployee", anitaId, { roles: ["hr"] });
    expect((await call(anitaCookie, "sendToSap", "2026-11")).status).toBe(403); // still in the employee portal
    const hr = await signIn(anitaPhone, "EMP1041", "manager");
    expect(hr.status).toBe(200);
    anitaCookie = hr.cookie!;
    expect((await call(anitaCookie, "sendToSap", "2026-11")).json.error).toMatch(/upload file/);
    const f = await req("GET", "/api/hr/sap-file/2026-12", undefined, anitaCookie);
    expect(f.status).toBe(200);
    expect(String(f.json)).toMatch(/^PERNR,DATE/);
    expect((await req("GET", "/api/hr/sap-file/2026-12", undefined, karthikCookie)).status).toBe(403);
  });

  it("registration records the device, where it was registered, and that the device verified the person", async () => {
    const d = live.db().devices.find((x) => x.employeeId === anitaId && !x.revokedAt)!;
    expect(d.label).toBe("Pixel 8 · Chrome");
    expect(d.details).toMatchObject({ userVerified: true, authenticator: "Platform authenticator", os: "Android 15", model: "Pixel 8" });
    expect(d.registeredAt?.location).toBeUndefined(); // privacy: no coordinates kept
    expect(d.registeredAt).toMatchObject({ accuracyM: 20 }); // distance appears once the office has a location
  });

  it("location: recorded while the office has no location; away from the office it is kept for the manager", async () => {
    T += 10 * 60_000;
    const before = await clock(anitaPhone, "in", { locationError: "denied" });
    expect(before.result.status).toBe("ok"); // policy "record": allowed, but recorded
    const last = live.db().punches.filter((p) => p.employeeId === anitaId).slice(-1)[0];
    expect(last.location).toMatchObject({ verdict: "not-configured", error: "denied" });

    expect((await call(karthikCookie, "setOfficeLocation", "chn", { lat: 13.0108, lng: 80.2125, radiusM: 200 }, "enforce")).json.error).toMatch(/IT admins or HR/);
    expect((await call(adminCookie, "setOfficeLocation", "chn", { lat: 13.0108, lng: 80.2125, radiusM: 200 }, "enforce")).status).toBe(200);

    T += 3 * 60_000;
    const off = await clock(anitaPhone, "break", { locationError: "denied", location: null });
    expect(off.result).toMatchObject({ status: "held", title: "Location not confirmed — sent to your manager." });

    const away = await clock(anitaPhone, "break", { location: { lat: 13.0398, lng: 80.2335, accuracyM: 12 } });
    expect(away.result).toMatchObject({ status: "held", title: "Not at the office — sent to your manager." });
    expect(away.result.detail).toMatch(/km from Chennai office/);
    const ev = live.db().locationEvents!.find((x) => x.employeeId === anitaId && x.outcome === "refused" && x.location.verdict === "outside");
    expect(ev?.location.distanceM).toBeGreaterThan(3000);
    expect(ev?.intent).toBe("break");
    // the manager sees it (without the phone's nonce); another employee would not
    const boss = (await req("GET", "/api/state", undefined, karthikCookie)).json.view as DB;
    expect(boss.locationEvents!.find((x) => x.id === ev!.id)?.nonce).toBeUndefined();

    const ok = await clock(anitaPhone, "break", { location: AT_OFFICE });
    expect(ok.result.status).toBe("ok");
    expect(live.db().punches.filter((p) => p.employeeId === anitaId).slice(-1)[0].location).toMatchObject({ verdict: "inside" });
  });

  it("employee portal: register with Employee ID → pending → manager approves → can sign in and check in", async () => {
    const imp = await call(adminCookie, "registerEmployee", { name: "Ravi Kumar", code: "EMP1043", sapPernr: "50011043", email: "ravi@example.com", title: "Engineer", officeId: "chn", managerId: karthikId, roles: [] });
    const raviId = imp.json.result;
    const phone = new SoftKey(ORIGIN, "localhost");
    // unknown ID
    expect((await req("POST", "/api/portal/register/options", { employeeCode: "EMP0000" })).status).toBe(404);
    // register from the employee portal
    const o = await req("POST", "/api/portal/register/options", { employeeCode: "emp1043" });
    expect(o.status).toBe(200);
    const reg = await req("POST", "/api/portal/register/verify", { challengeId: o.json.challengeId, response: phone.register(o.json.options), label: "Galaxy S24 · Chrome", details: { model: "Galaxy S24", os: "Android 14" }, location: AT_OFFICE });
    const pairing: string = reg.json.pairingCode;
    expect(pairing).toMatch(/^\d{6}$/);
    expect(reg.json).toMatchObject({ ok: true, pending: true, approver: "Karthik Subramanian" });
    expect(reg.cookie).toBeUndefined(); // no session until approved
    // pending: cannot sign in, cannot scan
    const pend = await req("GET", "/api/auth/options?code=EMP1043&portal=employee");
    expect(pend.status).toBe(403);
    expect(pend.json.pending).toBe(true);
    T += 3 * 60_000;
    expect((await clock(phone, "in")).result).toMatchObject({ status: "refused", title: "Your manager has not approved this phone yet." });
    // the manager sees it waiting; another employee cannot approve
    const boss = (await req("GET", "/api/state", undefined, karthikCookie)).json.view as DB;
    const dev = boss.devices.find((d) => d.employeeId === raviId && !d.approvedAt)!;
    expect(dev.details?.model).toBe("Galaxy S24");
    expect((await call(anitaCookie, "decideDevice", dev.id, true, "")).status).toBe(400); // Anita (HR, manager portal) is not Ravi's manager
    // the pairing code is never on a screen other than the phone's
    expect(JSON.stringify(boss)).not.toContain(live.db().devices.find((d) => d.id === dev.id)!.pairingHash);
    expect(JSON.stringify(boss)).not.toContain(pairing);
    // approving needs the code shown on Ravi's phone
    expect((await call(karthikCookie, "decideDevice", dev.id, true, "")).json.error).toMatch(/6-digit code/);
    const wrong = pairing === "000000" ? "111111" : "000000";
    expect((await call(karthikCookie, "decideDevice", dev.id, true, "", wrong)).json.error).toMatch(/3 tries left/);
    expect((await call(karthikCookie, "decideDevice", dev.id, true, "", pairing)).status).toBe(200);
    // approved: employee portal sign-in works, and the slice is only his own data
    const si = await signIn(phone, "EMP1043", "employee");
    expect(si.status).toBe(200);
    const view = (await req("GET", "/api/state", undefined, si.cookie)).json;
    expect(view.portal).toBe("employee");
    expect((view.view as DB).punches.every((p) => p.employeeId === raviId)).toBe(true);
    T += 3 * 60_000;
    const ok = await clock(phone, "in");
    expect(ok.result).toMatchObject({ status: "ok", kind: "in" });
    expect(ok.result.title).toMatch(/^Ravi — checked in/);
  });

  it("five wrong pairing codes cancel a phone request", async () => {
    const imp = await call(adminCookie, "registerEmployee", { name: "Meera Iyer", code: "EMP1044", sapPernr: "", email: "meera@example.com", title: "Engineer", officeId: "chn", managerId: karthikId, roles: [] });
    const meeraId = imp.json.result;
    const phone = new SoftKey(ORIGIN, "localhost");
    const o = await req("POST", "/api/portal/register/options", { employeeCode: "EMP1044" });
    const reg = await req("POST", "/api/portal/register/verify", { challengeId: o.json.challengeId, response: phone.register(o.json.options), label: "Pixel 9 · Chrome" });
    const dev = live.db().devices.find((d) => d.employeeId === meeraId && !d.revokedAt)!;
    const wrong = reg.json.pairingCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) expect((await call(karthikCookie, "decideDevice", dev.id, true, "", wrong)).json.error).toMatch(/not the code/);
    expect((await call(karthikCookie, "decideDevice", dev.id, true, "", wrong)).json.error).toMatch(/cancelled/);
    expect(live.db().devices.find((d) => d.id === dev.id)!.revokedAt).toBeTruthy();
    // even the right code is too late now
    expect((await call(karthikCookie, "decideDevice", dev.id, true, "", reg.json.pairingCode)).status).toBe(400);
  });

  it("offline: taps queued on the phone upload later, once, at the time they were made; the real check-out replaces the automatic close", async () => {
    const en = await call(adminCookie, "registerEmployee", { name: "Sanjay Rao", code: "EMP1050", sapPernr: "", email: "sanjay@example.com", title: "Engineer", officeId: "chn", managerId: karthikId, roles: [] });
    const sanjayId = en.json.result;
    const phone = new SoftKey(ORIGIN, "localhost");
    await registerKey((await call(adminCookie, "issueEnrollment", sanjayId, "phone")).json.result.token, phone, "Moto G · Chrome");
    const t0 = at("2026-12-07", 9, 0); // a Monday
    T = Math.max(T, t0);
    expect((await clock(phone, "in", { at: t0 })).result.status).toBe("ok"); // online at 09:00, then the network goes down
    // made offline: lunch, back, home time — signed on the phone, waiting in its queue
    const queued = [
      { intent: "break" as const, at: t0 + 4 * 3600_000 },
      { intent: "in" as const, at: t0 + 4 * 3600_000 + 45 * 60_000 },
      { intent: "out" as const, at: t0 + 9 * 3600_000 },
    ].map((q) => {
      const record: ClockRecord = { v: 1, credentialId: phone.id, intent: q.intent, at: q.at, clock: "synced", nonce: `off-${q.at}`, location: AT_OFFICE };
      return { record, response: phone.authenticate({ challenge: clockChallenge(record) }) };
    });
    // 12 h after arriving with no check-out on the server, the day is closed automatically
    T = t0 + 12 * 3600_000 + 60_000;
    jobAutoCheckout(T);
    const auto = live.db().punches.find((p) => p.employeeId === sanjayId && p.source === "auto" && !p.voidedAt);
    expect(auto).toBeTruthy();
    // the network is back: the queue uploads in order
    const up = await req("POST", "/api/clock/sync", { items: queued });
    expect(up.json.results.map((r: any) => [r.status, r.kind, r.offline])).toEqual([["ok", "out", true], ["ok", "in", true], ["ok", "out", true]]);
    expect(live.db().punches.find((p) => p.id === auto!.id)!.voidedAt).toBeTruthy(); // the stand-in is replaced
    const day = live.db().punches.filter((p) => p.employeeId === sanjayId && !p.voidedAt).sort((a, b) => a.at - b.at);
    expect(day.map((p) => [p.kind, p.at - t0])).toEqual([["in", 0], ["out", 4 * 3600_000], ["in", 4 * 3600_000 + 45 * 60_000], ["out", 9 * 3600_000]]);
    expect(day[3]).toMatchObject({ intent: "end", offline: { clock: "synced" } });
    // a retry after a dropped answer changes nothing
    const retry = await req("POST", "/api/clock/sync", { items: queued });
    expect(retry.json.results.every((r: any) => r.status === "already")).toBe(true);
    expect(live.db().punches.filter((p) => p.employeeId === sanjayId && !p.voidedAt)).toHaveLength(4);
  });

  it("one button: tap in, a double tap is ignored, tap out and back in is a break, out for 4 h ends the day; works offline", async () => {
    const en = await call(adminCookie, "registerEmployee", { name: "Leela Das", code: "EMP1060", sapPernr: "", email: "leela@example.com", title: "Engineer", officeId: "chn", managerId: karthikId, roles: [] });
    const leelaId = en.json.result;
    const phone = new SoftKey(ORIGIN, "localhost");
    await registerKey((await call(adminCookie, "issueEnrollment", leelaId, "phone")).json.result.token, phone, "Nokia G42 · Chrome");
    const d = at("2026-12-08", 9, 0); // Tuesday
    const H = 3600_000, M = 60_000;
    const tapAt = async (ms: number) => { T = Math.max(T, ms); return (await clock(phone, "tap", { at: ms })).result; };
    expect(await tapAt(d)).toMatchObject({ status: "ok", kind: "in" });
    expect(await tapAt(d + 2 * M)).toMatchObject({ status: "already", title: expect.stringMatching(/^Already tapped at/) }); // double tap: ignored
    expect(await tapAt(d + 4 * H)).toMatchObject({ status: "ok", kind: "out" }); // lunch
    expect(await tapAt(d + 4 * H + 45 * M)).toMatchObject({ status: "ok", kind: "in" }); // back: the 45 min were a break
    // going home with no network: the tap is signed and waits on the phone
    const record: ClockRecord = { v: 1, credentialId: phone.id, intent: "tap", at: d + 9 * H, clock: "synced", nonce: "leela-home", location: AT_OFFICE };
    const item = { record, response: phone.authenticate({ challenge: clockChallenge(record) }) };
    T = d + 12 * H + M; // the day is closed automatically meanwhile
    jobAutoCheckout(T);
    expect(live.db().punches.some((p) => p.employeeId === leelaId && p.source === "auto" && !p.voidedAt)).toBe(true);
    const up = await req("POST", "/api/clock/sync", { items: [item] });
    expect(up.json.results[0]).toMatchObject({ status: "ok", kind: "out", offline: true }); // replaces the automatic close
    const day1 = live.db().punches.filter((p) => p.employeeId === leelaId && !p.voidedAt).sort((a, b) => a.at - b.at);
    expect(day1.map((p) => [p.kind, p.at - d])).toEqual([["in", 0], ["out", 4 * H], ["in", 4 * H + 45 * M], ["out", 9 * H]]);
    expect(breaksOf(day1).map((b) => b.min)).toEqual([45]);
    expect(workedMinutes(day1)).toBe(8 * 60 + 15);
    // next day: out at 12:00 and back only at 17:00 — 5 h away, so 12:00 was the day's check-out, not a break
    const d2 = at("2026-12-09", 9, 0);
    expect(await tapAt(d2)).toMatchObject({ kind: "in" });
    expect(await tapAt(d2 + 3 * H)).toMatchObject({ kind: "out" });
    expect(await tapAt(d2 + 8 * H)).toMatchObject({ kind: "in" });
    expect(await tapAt(d2 + 10 * H)).toMatchObject({ kind: "out" });
    const day2 = live.db().punches.filter((p) => p.employeeId === leelaId && !p.voidedAt && p.at >= d2).sort((a, b) => a.at - b.at);
    expect(breaksOf(day2)).toEqual([]);
    expect(outKind(day2, day2[1])).toBe("end");
    expect(workedMinutes(day2)).toBe(5 * 60); // the later stretch still counts
  });

  it("privacy and abuse: no names to strangers, no forged leave, no own approvals, guessing codes is stopped, exports are audited", async () => {
    // typing someone's Employee ID does not reveal who they are
    const o = await req("GET", "/api/auth/options?code=EMP1041&portal=employee");
    expect(o.status).toBe(200);
    expect(JSON.stringify(o.json)).not.toMatch(/Anita/);
    // a leave request cannot be filed in someone else's name, nor arrive pre-approved
    T += 60_000;
    const forged = await call(karthikCookie, "requestLeave", { typeId: "wfh", from: "2026-12-30", to: "2026-12-30", halfDay: false, employeeId: anitaId, status: "approved", escalatedTo: karthikId });
    expect(forged.status).toBe(200);
    const lr = live.db().leaveRequests.find((r) => r.id === forged.json.result.id)!;
    expect(lr).toMatchObject({ employeeId: karthikId, status: "pending" });
    expect(lr.escalatedTo).toBeUndefined();
    expect((await call(anitaCookie, "requestLeave", { typeId: "nope", from: "x", to: "y" })).json.error).toMatch(/leave type/);
    // HR cannot approve their own HR-approved leave
    const ml = await call(anitaCookie, "requestLeave", { typeId: "ml", from: "2027-02-01", to: "2027-02-05", halfDay: false });
    expect(ml.status).toBe(200);
    expect((await call(anitaCookie, "decideLeave", ml.json.result.id, true, "")).json.error).toMatch(/your own leave/);
    // a write with no Origin but marked cross-site by the browser is refused
    const r = await app.fetch(new Request(`${ORIGIN}/api/call/markAllRead`, { method: "POST", headers: { "content-type": "application/json", cookie: anitaCookie, "sec-fetch-site": "cross-site" }, body: "{}" }));
    expect(r.status).toBe(403);
    // guessing 6-digit registration codes is cut off; a spoofed X-Forwarded-For does not reset it
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await req("GET", `/api/enroll/${String(100000 + i)}`, undefined, undefined, { "x-forwarded-for": `10.0.0.${i}` })).status;
    expect(last).toBe(429);
    // the full export is audited and carries nothing that signs anyone in
    const ex = await req("GET", "/api/admin/export", undefined, adminCookie);
    expect(ex.status).toBe(200);
    expect((ex.json as DB).enrollments.every((e) => !e.token && !e.code)).toBe(true);
    expect((ex.json as DB).devices.every((d) => !d.publicKey && !d.credentialId)).toBe(true);
    expect(live.db().audit[0].action).toBe("export.full");
    // a normal in-office scan keeps no coordinates
    expect(live.db().punches.filter((p) => p.location?.verdict === "inside").every((p) => p.location!.lat === undefined)).toBe(true);
  });

  it("everything survives a restart (SQLite)", () => {
    const again = new Storage(cfg.dbFile).load()!;
    expect(again.employees.length).toBe(live.db().employees.length);
    expect(again.punches.length).toBe(live.db().punches.length);
    expect(again.devices.find((d) => d.employeeId === anitaId)?.signCount).toBeGreaterThan(0);
  });
});
