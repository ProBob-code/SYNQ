// SYNQ on Cloudflare Workers: one Durable Object per organisation (for a product
// with many customers, one per customer). The object holds the organisation's
// data in its own SQLite storage, is the single writer, and runs the scheduled
// jobs on an alarm every minute. Your Worker routes requests to it:
//
//   import { SynqOrg, synqFetch, synqInfo } from "./synq/synq-worker.mjs";
//   export { SynqOrg };                                   // + a durable_objects binding "SYNQ" in wrangler
//   export default { async fetch(request, env) {
//     return (await synqFetch(request, env.SYNQ, { org: "acme", timezone: "Europe/Madrid" })) ?? yourApp(request, env);
//   } };
//
// Built into one file (web app included) by `npm run build:cloudflare`.
// Needs the nodejs_compat compatibility flag.
import { DurableObject, type DurableObjectState, type DurableObjectStorage } from "cloudflare:workers";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { setRuntimeResolver, type Runtime } from "@synq/engine";
import { assertTimeZone, setTimeZoneResolver } from "@synq/core";
import type { Hono } from "hono";
import webFiles from "synq:web-files";
import { createApp } from "./app";
import type { Config, Secrets } from "./config";
import { createHub, type Hub } from "./hub";
import { startLive, type Live } from "./live";
import { runScheduledJobs } from "./schedule";
import { contentType, createSiteFrom, mountAt, type WebFile } from "./site";
import { cleanBasePath } from "./base-path";
import { OPTIONS_HEADER, synqFetch, type SynqOrgInfo, type SynqRouteOptions, type SynqNamespace } from "./cloudflare-route";

export * from "./cloudflare-route";
import { enrollLink, newOrgDb } from "./org";
import { ChunkedState, SCHEMA } from "./chunked";
import type { HostInfo, Store } from "./host";

// Several organisations can share one isolate: the engine and the clock look up the
// organisation of the request in progress, never a process-wide global.
interface OrgScope { runtime: Runtime; timezone: string }
const scope = new AsyncLocalStorage<OrgScope>();
setRuntimeResolver(() => scope.getStore()?.runtime);
setTimeZoneResolver(() => scope.getStore()?.timezone);

/** Durable Object storage as a SYNQ Store (same tables as the Node server's SQLite file). */
class DurableStore implements Store {
  readonly state: ChunkedState;
  constructor(private storage: DurableObjectStorage) {
    for (const s of SCHEMA) storage.sql.exec(s);
    this.state = new ChunkedState({
      query: <T,>(q: string, ...params: (string | number)[]) => storage.sql.exec<T>(q, ...params).toArray(),
      transaction: (fn) => storage.transactionSync(fn),
    });
  }
  load() { return this.state.load(); }
  save(db: Parameters<ChunkedState["save"]>[0]) { this.state.save(db); }
  close() {}
  sizeBytes() { return this.storage.sql.databaseSize; }
  describe() { return "Cloudflare Durable Object storage"; }
}

// The web app, decoded once per isolate.
const FILES = new Map<string, WebFile>();
for (const [path, f] of Object.entries(webFiles)) {
  const body = f.text ?? Uint8Array.from(atob(f.base64 ?? ""), (ch) => ch.charCodeAt(0));
  FILES.set(path, { body, type: contentType(path), immutable: path.startsWith("/assets/") });
}

interface Booted { key: string; cfg: Config; live: Live; hub: Hub; site: Hono; scope: OrgScope }

export class SynqOrg extends DurableObject {
  private store: DurableStore;
  private booted: Booted | null = null;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.store = new DurableStore(ctx.storage);
  }

  async fetch(request: Request): Promise<Response> {
    const raw = request.headers.get(OPTIONS_HEADER);
    if (!raw) return new Response("Route requests with synqFetch().", { status: 400 });
    const o = JSON.parse(raw) as SynqRouteOptions;
    if (!o.create && !this.booted && !this.store.load()) {
      return Response.json({ error: "No such SYNQ organisation." }, { status: 404, headers: { "cache-control": "no-store" } });
    }
    const b = this.boot(o);
    await this.ensureAlarm();
    return scope.run(b.scope, () => b.site.fetch(request));
  }

  /** For your backend: URL, integration token and webhook secret. */
  async info(options: SynqRouteOptions): Promise<SynqOrgInfo> {
    const b = this.boot(options);
    await this.ensureAlarm();
    const url = `${b.cfg.origin}${b.cfg.basePath}`;
    return { url, integrationToken: b.cfg.integrationToken, webhookSecret: b.cfg.webhookSecret, firstAdminLink: this.store.state.getMeta("firstAdminLink") ?? "" };
  }

  /** Run whatever scheduled job is due now (the alarm does this every minute). */
  async runJobs(): Promise<void> {
    const b = this.booted ?? this.bootFromSaved();
    if (!b) return;
    scope.run(b.scope, () => runScheduledJobs(Date.now(), { hub: b.hub, log: (m) => console.log(`[synq ${b.cfg.basePath || "/"}] ${m}`) }));
  }

  async alarm(): Promise<void> {
    try { await this.runJobs(); } finally { await this.ctx.storage.setAlarm(Date.now() + 60_000); }
  }

  private async ensureAlarm() {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 60_000);
  }

  private bootFromSaved(): Booted | null {
    const saved = this.store.state.getMeta("routeOptions");
    return saved ? this.boot(JSON.parse(saved) as SynqRouteOptions) : null;
  }

  private boot(given: SynqRouteOptions): Booted {
    // What is left out falls back to what the organisation was last given (time zone, webhooks…),
    // so your router only needs org, basePath and origin; your backend sets the rest through synqInfo.
    const saved = JSON.parse(this.store.state.getMeta("routeOptions") ?? "{}") as SynqRouteOptions;
    const o: SynqRouteOptions = { ...saved, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)) };
    const key = JSON.stringify({ ...o, create: undefined });
    if (this.booted?.key === key) return this.booted;
    if (!o.origin) throw new Error("SYNQ needs an origin (https://…).");
    const meta = this.store.state;
    const u = new URL(o.origin);
    const basePath = cleanBasePath(o.basePath ?? "/synq");
    const timezone = assertTimeZone(o.timezone || "UTC");

    // Secrets: what the Worker pins wins; the rest is generated once and kept in this object.
    // Kept together, so the jobs (run by the alarm, with no request) sign webhooks with the same secret.
    const kept = JSON.parse(meta.getMeta("secrets") ?? "{}") as Partial<Secrets>;
    const pinned = Object.fromEntries(Object.entries(o.secrets ?? {}).filter(([, v]) => v)) as Partial<Secrets>;
    const gen = (prefix: string, n = 24) => `${prefix}${randomBytes(n).toString("base64url")}`;
    const secrets: Secrets = {
      sessionSecret: pinned.sessionSecret || kept.sessionSecret || gen("", 32),
      kioskSecret: kept.kioskSecret || gen("", 32),
      integrationToken: pinned.integrationToken || kept.integrationToken || gen("synq_int_"),
      webhookSecret: pinned.webhookSecret || kept.webhookSecret || gen("whsec_"),
      skillmapToken: pinned.skillmapToken || kept.skillmapToken || "", // Skills API off unless pinned
    };
    if (JSON.stringify(secrets) !== JSON.stringify(kept)) meta.setMeta("secrets", JSON.stringify(secrets));

    const cfg: Config = {
      ...secrets,
      dataDir: "", dbFile: "", port: 0, host: "", webDist: "", backupDir: "", backupKeepDays: 0,
      origin: u.origin, basePath, rpId: u.hostname, rpName: "SYNQ", timezone,
      sapMode: "file-only", skillmapOrigin: "", trustProxy: false,
      webhookUrls: o.webhookUrls ?? [], embedOrigins: o.embedOrigins ?? [], metricsPublic: !!o.metricsPublic, autoSetup: true,
    };

    // First request: create the organisation.
    if (!this.store.load()) {
      const f = o.firstStart ?? {};
      const { db, enrollToken } = newOrgDb({
        officeName: f.officeName || "Main office", geo: f.geo,
        admin: { name: f.admin?.name || "SYNQ admin", code: f.admin?.code || "admin", email: f.admin?.email || "admin@example.com" },
      }, timezone);
      this.store.save(db);
      const link = enrollLink(`${cfg.origin}${basePath}`, enrollToken);
      meta.setMeta("firstAdminLink", link);
      console.log(`[synq] created organisation "${f.officeName || "Main office"}". First admin's one-time sign-in key (24 h): ${link}`);
    }
    meta.setMeta("routeOptions", JSON.stringify({ ...o, secrets: undefined, create: undefined })); // for the alarm after a restart (secrets are kept above)

    this.booted?.hub.stop();
    const hub = createHub(cfg);
    const orgScope = { timezone } as OrgScope;
    const live = startLive(this.store, cfg, { onCommit: hub.onCommit, bind: (r) => { orgScope.runtime = r; } });
    const host: HostInfo = {
      clientAddress: (c) => c.req.header("cf-connecting-ip") ?? undefined,
      runtime: () => "Cloudflare Workers (Durable Object)",
      store: this.store,
    };
    const api = createApp(cfg, { version: live.version, hub, host });
    const index = FILES.get("/index.html");
    const site = mountAt(basePath, createSiteFrom(api, {
      indexHtml: typeof index?.body === "string" ? index.body : "",
      embedOrigins: cfg.embedOrigins,
      file: (path) => (path === "/index.html" ? null : FILES.get(path) ?? null),
    }));
    this.booted = { key, cfg, live, hub, site, scope: orgScope };
    return this.booted;
  }
}

/** Env of the ready-made Worker (wrangler.jsonc next to the bundle). */
interface StandaloneEnv {
  SYNQ: SynqNamespace;
  SYNQ_ORIGIN?: string; SYNQ_TIMEZONE?: string; SYNQ_WEBHOOK_URL?: string; SYNQ_EMBED_ORIGINS?: string; SYNQ_METRICS_PUBLIC?: string;
  SYNQ_SESSION_SECRET?: string; SYNQ_INTEGRATION_TOKEN?: string; SYNQ_WEBHOOK_SECRET?: string; SYNQ_SKILLS_TOKEN?: string;
  SYNQ_OFFICE_NAME?: string; SYNQ_ADMIN_NAME?: string; SYNQ_ADMIN_CODE?: string; SYNQ_ADMIN_EMAIL?: string;
}

const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);

/** SYNQ on its own Worker, one organisation at the root of its domain. */
export default {
  async fetch(request: Request, env: StandaloneEnv): Promise<Response> {
    const r = await synqFetch(request, env.SYNQ, {
      basePath: "", create: true, origin: env.SYNQ_ORIGIN || undefined, timezone: env.SYNQ_TIMEZONE,
      webhookUrls: list(env.SYNQ_WEBHOOK_URL), embedOrigins: list(env.SYNQ_EMBED_ORIGINS), metricsPublic: /^(1|true|yes)$/i.test(env.SYNQ_METRICS_PUBLIC ?? ""),
      secrets: { sessionSecret: env.SYNQ_SESSION_SECRET, integrationToken: env.SYNQ_INTEGRATION_TOKEN, webhookSecret: env.SYNQ_WEBHOOK_SECRET, skillmapToken: env.SYNQ_SKILLS_TOKEN },
      firstStart: { officeName: env.SYNQ_OFFICE_NAME, admin: { name: env.SYNQ_ADMIN_NAME, code: env.SYNQ_ADMIN_CODE, email: env.SYNQ_ADMIN_EMAIL } },
    });
    return r ?? new Response("Not found", { status: 404 });
  },
};
