// SYNQ HTTP API. Every request is checked here before it writes:
// who you are comes from the passkey-signed session, never from the body;
// every role is checked inside the action; the screen is never trusted.
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  emp, enrollmentInfo, enrollPhone, getDb, isCallName, mutate, now, recordClock, runCall,
  sapFile, scopedView, skillmapApi, clockToday, ApiError, type DB,
  canUseManagerPortal, EMPLOYEE_PORTAL_CALLS, findEmployeeByCode, requestDeviceRegistration, recordAudit, type Portal,
} from "@synq/engine";
import { clockChallenge, parseClockRecord, ymd } from "@synq/core";
import type { Config } from "./config";
import { authenticatorName, cleanClientDetails, cleanGeoError, cleanLocation } from "./device";
import { createHub, type Hub } from "./hub";
import { integrationRoutes } from "./integration";
import type { HostInfo } from "./host";

const SESSION_COOKIE = "synq_session";
const SESSION_HOURS = 12;
/** Largest request body SYNQ reads (a bulk people sync of a few thousand people fits). */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

type Challenge = { challenge: string; purpose: "signin" | "register" | "portal-register"; expires: number; token?: string; employeeId?: string; portal?: Portal };

/** The SYNQ HTTP app. `host` tells it what the server it runs in can report (Node: nodeHost()). */
export function createApp(cfg: Config, opts: { version: () => number; hub?: Hub; host?: HostInfo }) {
  const host = opts.host ?? {};
  const app = new Hono();
  const hub = opts.hub ?? createHub(cfg);
  const challenges = new Map<string, Challenge>();
  const secure = cfg.origin.startsWith("https://");
  // Shown inside another site's <iframe>: the session cookie must be sent cross-site (HTTPS only).
  const sameSite = secure && cfg.embedOrigins.length ? "None" : "Lax";
  // Inside a product's server, the session cookie stays on SYNQ's own path.
  const cookiePath = cfg.basePath || "/";

  // ───── client address & rate limits ─────
  // X-Forwarded-For is typed by the client unless our own proxy sets it, so it is only believed when
  // SYNQ_TRUST_PROXY is on (and then only its last entry, the one the proxy added).
  const clientIp = (c: Context): string => {
    if (cfg.trustProxy) {
      const xff = c.req.header("x-forwarded-for");
      if (xff) return xff.split(",").pop()!.trim();
    }
    return host.clientAddress?.(c) ?? "local";
  };
  const buckets = new Map<string, number[]>();
  /** Sliding-window counter. Returns true when `key` is over `max` hits in `windowMs` (and records the hit). */
  const over = (key: string, max: number, windowMs: number, record = true) => {
    const t = Date.now();
    const hits = (buckets.get(key) ?? []).filter((x) => t - x < windowMs);
    if (record) hits.push(t);
    buckets.set(key, hits);
    if (buckets.size > 20_000) for (const [k, v] of buckets) if (!v.length || t - v[v.length - 1] > 3600_000) buckets.delete(k);
    return hits.length > max;
  };
  const tooMany = (c: Context) => c.json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);

  const putChallenge = (c: Omit<Challenge, "expires">, ttlMs: number) => {
    const id = randomBytes(16).toString("base64url");
    challenges.set(id, { ...c, expires: Date.now() + ttlMs });
    if (challenges.size > 5000) for (const [k, v] of challenges) if (v.expires < Date.now()) challenges.delete(k);
    return id;
  };
  const takeChallenge = (id: string, purpose: Challenge["purpose"]) => {
    const c = challenges.get(id);
    challenges.delete(id); // one use
    if (!c || c.purpose !== purpose || c.expires < Date.now()) return null;
    return c;
  };

  // ───── sessions ─────
  const sign = (v: string) => createHmac("sha256", cfg.sessionSecret).update(v).digest("base64url");
  // A session made with a passkey names that device: revoking it (lost phone, left the company)
  // ends the session at once. Sessions from the product's sign-in links carry no device.
  const startSession = (c: Context, employeeId: string, portal: Portal, deviceId = "") => {
    const exp = Date.now() + SESSION_HOURS * 3600_000;
    const v = `${employeeId}.${portal}.${exp}.${deviceId}`;
    setCookie(c, SESSION_COOKIE, `${v}.${sign(v)}`, { httpOnly: true, secure, sameSite, path: cookiePath, maxAge: SESSION_HOURS * 3600 });
  };
  const session = (c: Context): { id: string; portal: Portal } | null => {
    const raw = getCookie(c, SESSION_COOKIE);
    if (!raw) return null;
    const i = raw.lastIndexOf(".");
    const v = raw.slice(0, i);
    const mac = raw.slice(i + 1);
    const want = sign(v);
    if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    const [id, portal, exp, deviceId] = v.split(".");
    if (Number(exp) < Date.now() || (portal !== "employee" && portal !== "manager")) return null;
    if (deviceId) { const d = getDb().devices.find((x) => x.id === deviceId); if (!d || d.revokedAt) return null; } // device revoked since sign-in
    const e = emp(getDb(), id);
    if (!e || !e.active) return null; // someone deactivated loses access at once
    if (portal === "manager" && !canUseManagerPortal(e.roles)) return null; // role removed since sign-in
    return { id, portal };
  };
  const sessionUser = (c: Context): string | null => session(c)?.id ?? null;

  // ───── guards ─────
  app.use("/api/*", async (c, next) => {
    c.header("cache-control", "no-store");
    // Writes must come from our own pages (on top of SameSite cookies). /api/v1 uses bearer tokens instead.
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) && !c.req.path.startsWith("/api/v1/")) {
      const o = c.req.header("origin");
      const site = c.req.header("sec-fetch-site");
      if ((o && o !== cfg.origin) || (!o && site && site !== "same-origin" && site !== "none")) return c.json({ error: "Request from another site refused." }, 403);
    }
    await next();
  });
  // A huge body is refused before it is read, so nobody can fill the server's memory.
  app.use("/api/*", bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: "Request too large." }, 413) }));
  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.message }, 400);
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 401);
    console.error(err);
    return c.json({ error: "Something went wrong on the server. Try again." }, 500);
  });

  // ───── public ─────
  app.get("/api/config", (c) => c.json({ app: "synq", rpId: cfg.rpId, sapMode: cfg.sapMode, serverNow: Date.now() }));
  app.get("/api/version", (c) => c.json({ version: opts.version() }));
  app.get("/api/health", (c) => {
    let dbOk = true;
    try { getDb(); } catch { dbOk = false; }
    return c.json({ ok: dbOk, version: opts.version(), time: new Date().toISOString(), uptimeSec: Math.round((Date.now() - hub.startedAt) / 1000) }, dbOk ? 200 : 503);
  });

  // ───── passkey sign-in ─────
  /** Sign in to a portal with an Employee ID and the device's passkey. */
  app.get("/api/auth/options", async (c) => {
    const portal: Portal = c.req.query("portal") === "manager" ? "manager" : "employee";
    const code = (c.req.query("code") ?? "").trim();
    if (!code) return c.json({ error: "Enter your Employee ID." }, 400);
    if (over(`signin:${clientIp(c)}`, 30, 15 * 60_000)) return tooMany(c);
    const e = findEmployeeByCode(getDb(), code);
    if (!e || !e.active) return c.json({ error: "That Employee ID is not in SYNQ. Check it, or ask HR / IT." }, 404);
    if (portal === "manager" && !canUseManagerPortal(e.roles)) return c.json({ error: "This Employee ID cannot use the manager portal. Use the employee portal." }, 403);
    const devices = getDb().devices.filter((d) => d.employeeId === e.id && !d.revokedAt);
    const approved = devices.filter((d) => d.approvedAt);
    if (!approved.length) {
      return devices.length
        ? c.json({ error: "Your manager has not approved this phone yet. Ask them to approve it in the manager portal.", pending: true }, 403)
        : c.json({ error: "No device registered for this Employee ID yet. Register this phone first.", notRegistered: true }, 404);
    }
    const options = await generateAuthenticationOptions({ rpID: cfg.rpId, userVerification: "required", allowCredentials: approved.map((d) => ({ id: d.credentialId })) });
    // No name in the answer: anyone can type an Employee ID here, so it must not reveal who that is.
    return c.json({ challengeId: putChallenge({ challenge: options.challenge, purpose: "signin", employeeId: e.id, portal }, 5 * 60_000), options });
  });

  app.post("/api/auth/verify", async (c) => {
    const { challengeId, response } = await c.req.json<{ challengeId: string; response: AuthenticationResponseJSON }>();
    const ch = takeChallenge(challengeId, "signin");
    if (!ch) return c.json({ error: "Sign-in took too long. Try again." }, 400);
    const ok = await verifyKey(response, ch.challenge);
    if (!ok.ok) return c.json({ error: ok.error }, 401);
    if (ch.employeeId && ok.employeeId !== ch.employeeId) return c.json({ error: "That key belongs to someone else." }, 401);
    startSession(c, ok.employeeId, ch.portal ?? "employee", ok.deviceId);
    return c.json({ ok: true, portal: ch.portal ?? "employee" });
  });

  app.post("/api/auth/signout", (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: cookiePath });
    return c.json({ ok: true });
  });

  /** Checks a passkey assertion against the stored public key and bumps its counter. */
  async function verifyKey(response: AuthenticationResponseJSON, expectedChallenge: string): Promise<{ ok: true; employeeId: string; deviceId: string } | { ok: false; error: string }> {
    const d = getDb().devices.find((x) => x.credentialId === response?.id);
    if (!d) return { ok: false, error: "This key is not registered with SYNQ. Ask the IT admin to register you." };
    if (d.revokedAt) return { ok: false, error: `This key was removed: ${d.revokeReason ?? ""}. Register your current phone from the employee portal.` };
    if (!d.approvedAt) return { ok: false, error: "Your manager has not approved this phone yet. Ask them to approve it in the SYNQ manager portal." };
    const e = emp(getDb(), d.employeeId);
    if (!e?.active) return { ok: false, error: "Your account is not active." };
    try {
      const v = await verifyAuthenticationResponse({
        response, expectedChallenge, expectedOrigin: cfg.origin, expectedRPID: cfg.rpId, requireUserVerification: true,
        credential: { id: d.credentialId, publicKey: Buffer.from(d.publicKey, "base64url"), counter: d.signCount ?? 0 },
      });
      if (!v.verified) return { ok: false, error: "The key's signature did not check out." };
      mutate((db) => { const x = db.devices.find((y) => y.id === d.id); if (x) x.signCount = v.authenticationInfo.newCounter; });
      return { ok: true, employeeId: d.employeeId, deviceId: d.id };
    } catch (err) {
      console.warn(`[auth] passkey check failed: ${(err as Error).message}`);
      return { ok: false, error: "The key could not be verified. Try again." };
    }
  }

  // ───── registration with the admin's one-time code ─────
  // The 6-digit registration code can be guessed (900 000 values), so failed lookups are limited per
  // address and across the whole server; the long link token is not guessable and is never limited.
  const enrollGuard = (c: Context, tokenOrCode: string): Response | null => {
    const isCode = /^\d{1,8}$/.test(tokenOrCode);
    if (!isCode) return null;
    if (over(`enroll:${clientIp(c)}`, 10, 15 * 60_000, false) || over("enroll:all", 100, 15 * 60_000, false)) return tooMany(c);
    return null;
  };
  const enrollFailed = (c: Context, tokenOrCode: string) => {
    if (!/^\d{1,8}$/.test(tokenOrCode)) return;
    over(`enroll:${clientIp(c)}`, 10, 15 * 60_000);
    over("enroll:all", 100, 15 * 60_000);
  };

  app.get("/api/enroll/:token", async (c) => {
    const blocked = enrollGuard(c, c.req.param("token"));
    if (blocked) return blocked;
    const info = enrollmentInfo(c.req.param("token"), now());
    if (!info.ok) { enrollFailed(c, c.req.param("token")); return c.json({ error: info.message }, 404); }
    const existing = getDb().devices.filter((d) => d.employeeId === info.employeeId && !d.revokedAt).map((d) => ({ id: d.credentialId }));
    const options = await generateRegistrationOptions({
      rpName: cfg.rpName, rpID: cfg.rpId,
      userName: info.code, userDisplayName: info.name, userID: new TextEncoder().encode(info.employeeId),
      attestationType: "none", excludeCredentials: existing,
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const challengeId = putChallenge({ challenge: options.challenge, purpose: "register", token: info.token }, 10 * 60_000);
    return c.json({ name: info.name, code: info.code, purpose: info.purpose, expiresAt: info.expiresAt, challengeId, options });
  });

  app.post("/api/enroll/:token", async (c) => {
    const { challengeId, response, label, details, location, locationError } = await c.req.json<{ challengeId: string; response: RegistrationResponseJSON; label: string; details?: unknown; location?: unknown; locationError?: unknown }>();
    const ch = takeChallenge(challengeId, "register");
    if (!ch || ch.token !== c.req.param("token")) return c.json({ error: "Registration took too long. Scan the admin's code again." }, 400);
    let v;
    try {
      v = await verifyRegistrationResponse({ response, expectedChallenge: ch.challenge, expectedOrigin: cfg.origin, expectedRPID: cfg.rpId, requireUserVerification: true });
    } catch (err) {
      console.warn(`[enroll] registration check failed: ${(err as Error).message}`);
      return c.json({ error: "This device's key could not be verified. Try again." }, 400);
    }
    if (!v.verified) return c.json({ error: "This device's key could not be verified." }, 400);
    const { credential, aaguid, userVerified, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
    const info = enrollmentInfo(ch.token!, now());
    // Recorded with the person's employee ID and name: the device, where it was registered, and proof
    // that the device verified the person (its biometric or PIN). No biometric data is ever received.
    const deviceDetails = {
      ...cleanClientDetails(details),
      aaguid, authenticator: authenticatorName(aaguid), userVerified,
      credentialDeviceType, backedUp: credentialBackedUp, transports: credential.transports ?? response.response?.transports,
    };
    enrollPhone(ch.token!, String(label ?? "Device").slice(0, 60), credential.id, now(), Buffer.from(credential.publicKey).toString("base64url"), credential.counter, {
      details: deviceDetails, location: cleanLocation(location, now()), locationError: cleanGeoError(locationError),
    });
    const enrolled = getDb().devices.find((d) => d.credentialId === credential.id && !d.revokedAt);
    if (info.ok) { const who = emp(getDb(), info.employeeId); startSession(c, info.employeeId, who && canUseManagerPortal(who.roles) && info.purpose === "computer" ? "manager" : "employee", enrolled?.id); } // registering also signs you in
    return c.json({ ok: true, purpose: info.ok ? info.purpose : "phone", credentialId: credential.id });
  });

  // ───── employee portal: register this phone (pending until the manager approves) ─────
  app.post("/api/portal/register/options", async (c) => {
    if (over(`register:${clientIp(c)}`, 15, 15 * 60_000)) return c.json({ error: "Too many tries from this network. Try again later." }, 429);
    const { employeeCode } = await c.req.json<{ employeeCode: string }>();
    const e = findEmployeeByCode(getDb(), String(employeeCode ?? ""));
    if (!e || !e.active) return c.json({ error: "That Employee ID is not in SYNQ yet. Ask HR or IT to add you." }, 404);
    const existing = getDb().devices.filter((d) => d.employeeId === e.id && !d.revokedAt).map((d) => ({ id: d.credentialId }));
    const options = await generateRegistrationOptions({
      rpName: cfg.rpName, rpID: cfg.rpId, userName: e.code, userDisplayName: e.name, userID: new TextEncoder().encode(e.id),
      attestationType: "none", excludeCredentials: existing, authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    return c.json({ challengeId: putChallenge({ challenge: options.challenge, purpose: "portal-register", employeeId: e.id }, 10 * 60_000), options });
  });

  app.post("/api/portal/register/verify", async (c) => {
    const { challengeId, response, label, details, location, locationError } = await c.req.json<{ challengeId: string; response: RegistrationResponseJSON; label: string; details?: unknown; location?: unknown; locationError?: unknown }>();
    const ch = takeChallenge(challengeId, "portal-register");
    if (!ch) return c.json({ error: "Registration took too long. Start again." }, 400);
    let v;
    try {
      v = await verifyRegistrationResponse({ response, expectedChallenge: ch.challenge, expectedOrigin: cfg.origin, expectedRPID: cfg.rpId, requireUserVerification: true });
    } catch (err) {
      console.warn(`[register] registration check failed: ${(err as Error).message}`);
      return c.json({ error: "This phone's key could not be verified. Try again." }, 400);
    }
    if (!v.verified) return c.json({ error: "This phone's key could not be verified." }, 400);
    const { credential, aaguid, userVerified, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
    const e = emp(getDb(), ch.employeeId!)!;
    const r = requestDeviceRegistration(e.code, String(label ?? "Phone").slice(0, 60), credential.id, now(), Buffer.from(credential.publicKey).toString("base64url"), credential.counter, {
      details: { ...cleanClientDetails(details), aaguid, authenticator: authenticatorName(aaguid), userVerified, credentialDeviceType, backedUp: credentialBackedUp, transports: credential.transports ?? response.response?.transports },
      location: cleanLocation(location, now()), locationError: cleanGeoError(locationError),
    });
    // The pairing code goes only to this phone, once; the server keeps just its hash.
    return c.json({ ok: true, pending: true, credentialId: credential.id, approver: r.approver, name: r.name.split(" ")[0], pairingCode: r.pairingCode });
  });

  // ───── check in / out: signed clock records from the phone's queue ─────
  // The phone signs each tap with its passkey (works offline) and keeps it in a queue until this
  // endpoint confirms it. No session is needed: the signature says which phone, and so who.
  // Every item gets a final answer (ok / already / held / refused) so the phone can drop it;
  // only a network or server failure leaves it in the queue to try again.
  app.post("/api/clock/sync", async (c) => {
    if (over(`clock:${clientIp(c)}`, 300, 15 * 60_000)) return tooMany(c);
    const body = await c.req.json<{ items?: unknown }>().catch(() => ({ items: undefined }));
    const items = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
    const results: { nonce: string; status: string; title: string; detail: string; kind?: string; at?: number; offline?: boolean }[] = [];
    let who: string | undefined;
    for (const raw of items) {
      const it = (raw && typeof raw === "object" ? raw : {}) as { record?: unknown; response?: AuthenticationResponseJSON };
      const record = parseClockRecord(it.record);
      const nonce = typeof (it.record as { nonce?: unknown })?.nonce === "string" ? String((it.record as { nonce: string }).nonce).slice(0, 64) : "";
      if (!record || !it.response || it.response.id !== record.credentialId) {
        results.push({ nonce, status: "refused", title: "Not accepted.", detail: "This record was damaged. Check in again, or ask your manager to add the time." });
        continue;
      }
      const d = getDb().devices.find((x) => x.credentialId === record.credentialId);
      if (!d) { results.push({ nonce, status: "refused", title: "This phone is not registered.", detail: "Register it from the employee portal." }); continue; }
      try {
        // The challenge is rebuilt from the record: any change after signing breaks the signature.
        // Counter 0: queued records can arrive out of the order they were signed; replays are stopped by the nonce.
        const v = await verifyAuthenticationResponse({
          response: it.response, expectedChallenge: clockChallenge(record), expectedOrigin: cfg.origin, expectedRPID: cfg.rpId, requireUserVerification: true,
          credential: { id: d.credentialId, publicKey: Buffer.from(d.publicKey, "base64url"), counter: 0 },
        });
        if (!v.verified) throw new Error("not verified");
        if (v.authenticationInfo.newCounter > (d.signCount ?? 0)) mutate((db) => { const x = db.devices.find((y) => y.id === d.id); if (x) x.signCount = v.authenticationInfo.newCounter; });
      } catch (err) {
        console.warn(`[clock] signature check failed: ${(err as Error).message}`);
        results.push({ nonce, status: "refused", title: "Not accepted.", detail: "The phone's signature did not check out. Nothing was recorded." });
        continue;
      }
      const r = recordClock(record, now());
      if (r.employeeId) who = r.employeeId;
      results.push({ nonce: record.nonce, status: r.status, title: r.title, detail: r.detail, ...(r.status === "ok" ? { kind: r.kind, at: r.at, offline: r.offline } : {}) });
    }
    return c.json({ results, serverNow: Date.now(), today: who ? clockToday(getDb(), who, now()) : null });
  });

  // The phone asks for today's state when it opens (a new phone, or one whose app data was
  // cleared, would otherwise guess). Only for the signed-in person's own phone.
  app.get("/api/clock/today", (c) => {
    const s = session(c);
    if (!s) return c.json({ error: "Sign in with your passkey." }, 401);
    const d = getDb().devices.find((x) => x.credentialId === c.req.query("credentialId") && !x.revokedAt);
    if (!d || d.employeeId !== s.id) return c.json({ error: "This phone is not yours." }, 403);
    return c.json({ serverNow: Date.now(), today: clockToday(getDb(), s.id, now()) });
  });

  // ───── signed-in ─────
  const signedIn = (c: Context) => {
    const id = sessionUser(c);
    if (!id) throw new HttpError(401, "Sign in with your passkey.");
    return id;
  };

  app.get("/api/state", (c) => {
    const s = session(c);
    if (!s) return c.json({ error: "Sign in with your passkey." }, 401);
    const db = getDb();
    const user = emp(db, s.id)!;
    const manager = s.portal === "manager";
    return c.json({ view: scopedView(db, s.id, { employeeOnly: !manager }), user, portal: s.portal, serverNow: Date.now(), config: { rpId: cfg.rpId, sapMode: cfg.sapMode } });
  });

  app.post("/api/call/:name", async (c) => {
    const s = session(c);
    if (!s) return c.json({ error: "Sign in with your passkey." }, 401);
    const actorId = s.id;
    const name = c.req.param("name");
    if (!isCallName(name)) return c.json({ error: "Unknown action." }, 404);
    if (s.portal === "employee" && !(EMPLOYEE_PORTAL_CALLS as readonly string[]).includes(name)) return c.json({ error: "Use the manager portal for this." }, 403);
    const body = await c.req.json<{ args?: unknown[] }>().catch(() => ({ args: [] }));
    const args = Array.isArray(body.args) ? body.args : [];
    const result = runCall(name, { actorId, now: now() }, args as never);
    return c.json({ result: result ?? null });
  });

  app.get("/api/hr/sap-file/:month", (c) => {
    const actorId = signedIn(c);
    if (session(c)?.portal !== "manager") return c.json({ error: "Use the manager portal." }, 403);
    if (!emp(getDb(), actorId)?.roles.includes("hr")) return c.json({ error: "HR only." }, 403);
    const month = c.req.param("month");
    if (!/^\d{4}-\d{2}$/.test(month)) return c.json({ error: "Bad month." }, 400);
    recordAudit(actorId, "export.sap_file", `Downloaded the SAP upload file for ${month}`);
    c.header("content-type", "text/csv; charset=utf-8");
    c.header("content-disposition", `attachment; filename="synq-sap-attendance-${month}.csv"`);
    return c.body(sapFile(month, now()));
  });

  /** Full JSON export for HR / IT (an extra backup in a format anyone can read). */
  app.get("/api/admin/export", (c) => {
    const actorId = signedIn(c);
    if (session(c)?.portal !== "manager") return c.json({ error: "Use the manager portal." }, 403);
    const r = emp(getDb(), actorId)?.roles ?? [];
    if (!r.includes("admin") && !r.includes("hr")) return c.json({ error: "Admins and HR only." }, 403);
    recordAudit(actorId, "export.full", "Downloaded the full data export (personal data of every employee)");
    const db = getDb();
    // Never in an export: anything that would let the holder sign in or register as someone else.
    const safe = {
      ...db,
      devices: db.devices.map((d) => ({ ...d, publicKey: "", credentialId: "", pairingHash: undefined })),
      enrollments: db.enrollments.map((e) => ({ ...e, token: "", code: "" })),
      punches: db.punches.map((p) => ({ ...p, nonce: undefined })),
      digitTries: [],
    };
    c.header("content-disposition", `attachment; filename="synq-export-${ymd(Date.now())}.json"`);
    return c.json(safe);
  });

  // ───── Skills API (read-only, bearer token) ─────
  app.use("/api/v1/skillmap/*", async (c, next) => {
    if (cfg.skillmapOrigin) {
      c.header("access-control-allow-origin", cfg.skillmapOrigin);
      c.header("access-control-allow-headers", "Authorization, Content-Type");
      c.header("access-control-allow-methods", "GET, OPTIONS");
    }
    if (c.req.method === "OPTIONS") return c.body(null, 204);
    const token = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const want = cfg.skillmapToken;
    // No token configured means the Skills API is off, never open.
    if (!want || token.length !== want.length || !timingSafeEqual(Buffer.from(token), Buffer.from(want))) return c.json({ error: "Missing or wrong API token." }, 401);
    await next();
  });
  app.get("/api/v1/skillmap/*", (c) => {
    const path = c.req.path.slice("/api/v1/skillmap".length) || "/";
    const r = skillmapApi(getDb(), path, new URL(c.req.url).searchParams);
    return c.json(r.body as object, r.status as 200);
  });

  // ───── host-product integration, SSO links, monitoring ─────
  integrationRoutes(app, cfg, hub, { startSession, session, version: opts.version, host });

  app.all("/api/*", (c) => c.json({ error: "Not found." }, 404));
  return app;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type { DB };
