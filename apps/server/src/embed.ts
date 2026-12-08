// SYNQ inside a product's own Node server: no second port, container or domain.
//
//   import { createSynqServer, readSynqEnv } from "./synq/server/synq-server.mjs";
//   const synq = await createSynqServer({ ...readSynqEnv("synq/.env"), dataDir: "synq/data" });
//   app.use(synq.basePath, synq.handle);          // Express / Connect / node:http
//   app.route(synq.basePath, ...)                  // or any fetch-style server: synq.fetch(request)
//
// Built into one file with no dependencies by `npm run build:embedded`; `synq init --embedded` copies it.
// One SYNQ per process (one organisation). Node 22.13 or newer (node:sqlite).
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { setTimeZone, assertTimeZone } from "@synq/core";
import { createApp } from "./app";
import { cleanBasePath, ensureSecrets, type Config, type Secrets } from "./config";
import { createHub } from "./hub";
import { startState } from "./state";
import { Storage } from "./storage";
import { createOrg, type OrgInput } from "./bootstrap";
import { runScheduledJobs } from "./schedule";
import { runBackup } from "./backup";
import { nodeHost } from "./node-host";
import { createSite, mountAt } from "./web";
import { now } from "@synq/engine";

export interface SynqFirstStart {
  /** The first office (default "Main office"). */
  officeName?: string;
  /** Its location and radius, for the GPS check at each tap. */
  geo?: { lat: number; lng: number; radiusM: number };
  /** The first admin; give one of your users' ids as `code` so your sync manages them too. */
  admin?: { name?: string; code?: string; email?: string };
}

export interface SynqServerOptions {
  /** Where SYNQ keeps its database, secrets (if not given) and backups. Keep it out of git and back it up. */
  dataDir: string;
  /** Scheme and host people open, e.g. "https://app.example.com". Phones need HTTPS (localhost is fine for testing). */
  origin: string;
  /** Path SYNQ is served under. Default "/synq". */
  basePath?: string;
  /** The office time zone, e.g. "Europe/Madrid". Default "UTC". */
  timezone?: string;
  /** Secrets. Left out: generated once into <dataDir>/config.json. */
  secrets?: { sessionSecret?: string; integrationToken?: string; webhookSecret?: string; skillmapToken?: string };
  /** Where SYNQ POSTs events (signed with the webhook secret). */
  webhookUrls?: string[];
  /** Origins allowed to show SYNQ in an <iframe> (same origin as the product needs nothing). */
  embedOrigins?: string[];
  /** /metrics without a token. Default false. */
  metricsPublic?: boolean;
  /** Believe X-Forwarded-For (last entry): only behind your own reverse proxy. */
  trustProxy?: boolean;
  /** The organisation created on the very first start (later changes: SYNQ → Admin). */
  firstStart?: SynqFirstStart;
  /** Run the scheduled jobs (auto check-out, month close, reminders…) on a one-minute timer. Default true. */
  jobs?: boolean;
  /** Nightly copy of the database in <dataDir>/backups, kept `keepDays` days. false: you back up dataDir yourself. */
  backups?: false | { dir?: string; keepDays?: number };
  /** Built web app. Default: the `web` folder next to this file. */
  webDist?: string;
  /** Where SYNQ writes its few log lines. Default console.log. */
  log?: (msg: string) => void;
}

export interface SynqServer {
  /** e.g. "/synq" */
  basePath: string;
  /** The address people open, e.g. "https://app.example.com/synq". */
  url: string;
  /** For your backend (createSynq({ url, token })) — keep it out of browsers. */
  integrationToken: string;
  /** Checks SYNQ's webhooks (verifyWebhook(body, signature, webhookSecret)). */
  webhookSecret: string;
  /** Fetch-style handler for requests under basePath (Hono, Next.js route handlers, Bun, Deno…). */
  fetch(request: Request): Promise<Response>;
  /** Node handler (node:http, Express, Connect, Fastify's raw request). Calls `next` for paths outside basePath. */
  handle(req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void): void;
  /** Stops the jobs and closes the database. */
  close(): void;
}

let running = false;

export async function createSynqServer(opts: SynqServerOptions): Promise<SynqServer> {
  if (running) throw new Error("SYNQ is already running in this process (one organisation per process).");
  const log = opts.log ?? ((m: string) => console.log(m));
  const dataDir = resolve(opts.dataDir);
  const u = new URL(opts.origin);
  const basePath = cleanBasePath(opts.basePath ?? "/synq");
  const timezone = assertTimeZone(opts.timezone ?? "UTC");
  const given = Object.fromEntries(Object.entries(opts.secrets ?? {}).filter(([, v]) => v)) as Partial<Secrets>;
  const secrets = given.sessionSecret && given.integrationToken && given.webhookSecret
    ? ({ kioskSecret: randomBytes(32).toString("base64url"), skillmapToken: "", ...given } as Secrets) // no Skills token: that API stays off
    : ensureSecrets(dataDir, given); // fills in what is missing, once, in <dataDir>/config.json
  const backupDir = opts.backups === false ? "" : resolve(opts.backups?.dir ?? join(dataDir, "backups"));
  const cfg: Config = {
    ...secrets,
    dataDir, dbFile: join(dataDir, "synq.db"), port: 0, host: "",
    origin: u.origin, basePath, rpId: u.hostname, rpName: "SYNQ", timezone,
    sapMode: "file-only", skillmapOrigin: "",
    webDist: resolve(opts.webDist ?? join(import.meta.dirname, "web")),
    backupDir, backupKeepDays: opts.backups ? opts.backups.keepDays ?? 30 : 30,
    trustProxy: !!opts.trustProxy, webhookUrls: opts.webhookUrls ?? [], embedOrigins: opts.embedOrigins ?? [],
    metricsPublic: !!opts.metricsPublic, autoSetup: true,
  };
  setTimeZone(timezone); // SYNQ's own clock; the process's TZ is left alone

  // First start: create the organisation.
  if (!(existsSync(cfg.dbFile) && new Storage(cfg.dbFile).load())) {
    const f = opts.firstStart ?? {};
    const org: OrgInput = {
      officeName: f.officeName || "Main office",
      geo: f.geo,
      admin: { name: f.admin?.name || "SYNQ admin", code: f.admin?.code || "admin", email: f.admin?.email || "admin@example.com" },
    };
    const { adminLink } = createOrg(cfg, org);
    log(`SYNQ first start: created "${org.officeName}" with admin ${org.admin.name} (code ${org.admin.code}).`);
    log(`  Admin sign-in key, one use within 24 h: ${adminLink}`);
  }

  const hub = createHub(cfg);
  const live = startState(cfg, { onCommit: hub.onCommit });
  const api = createApp(cfg, { version: live.version, hub, host: nodeHost(live.storage) });
  if (!existsSync(join(cfg.webDist, "index.html"))) log(`SYNQ: web app not found in ${cfg.webDist}.`);
  const site = mountAt(basePath, createSite(api, { webDist: cfg.webDist, embedOrigins: cfg.embedOrigins }));

  let timer: ReturnType<typeof setInterval> | null = null;
  if (opts.jobs !== false) {
    const tick = () => runScheduledJobs(now(), { log, hub, backup: backupDir ? () => runBackup(cfg, live) : undefined });
    tick();
    timer = setInterval(tick, 60_000);
    timer.unref?.(); // never keeps the product's process alive on its own
  }

  const listener = getRequestListener(site.fetch);
  const under = (path: string) => path === basePath || path.startsWith(`${basePath}/`) || !basePath;
  running = true;
  log(`SYNQ running at ${cfg.origin}${basePath} · data ${dataDir} · time zone ${timezone}`);

  return {
    basePath,
    url: `${cfg.origin}${basePath}`,
    integrationToken: secrets.integrationToken,
    webhookSecret: secrets.webhookSecret,
    fetch: async (request) => site.fetch(request),
    handle(req, res, next) {
      // Express and Connect strip their mount path from req.url; SYNQ wants the full one.
      const full = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? "/";
      if (!under(full.split("?")[0])) {
        if (next) return next();
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      req.url = full;
      void listener(req, res);
    },
    close() {
      if (timer) clearInterval(timer);
      hub.stop();
      live.storage.close();
      running = false;
    },
  };
}

/**
 * Options from a synq/.env file written by `synq init --embedded` (SYNQ_* keys). Values already
 * in process.env are NOT read: SYNQ inside your server takes only what you hand it.
 */
export function readSynqEnv(file: string): Omit<SynqServerOptions, "dataDir"> & { dataDir?: string } {
  const env: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);
  const url = new URL(env.SYNQ_URL || env.SYNQ_ORIGIN || "http://localhost:3000/synq");
  const lat = Number(env.SYNQ_OFFICE_LAT), lng = Number(env.SYNQ_OFFICE_LNG);
  return {
    origin: url.origin,
    basePath: env.SYNQ_BASE_PATH ?? url.pathname,
    timezone: env.SYNQ_TIMEZONE || env.TZ || undefined,
    ...(env.SYNQ_DATA_DIR ? { dataDir: resolve(join(file, ".."), env.SYNQ_DATA_DIR) } : {}),
    secrets: {
      sessionSecret: env.SYNQ_SESSION_SECRET, integrationToken: env.SYNQ_INTEGRATION_TOKEN,
      webhookSecret: env.SYNQ_WEBHOOK_SECRET, skillmapToken: env.SYNQ_SKILLS_TOKEN,
    },
    webhookUrls: list(env.SYNQ_WEBHOOK_URL),
    embedOrigins: list(env.SYNQ_EMBED_ORIGINS),
    metricsPublic: /^(1|true|yes)$/i.test(env.SYNQ_METRICS_PUBLIC ?? ""),
    firstStart: {
      officeName: env.SYNQ_OFFICE_NAME,
      geo: env.SYNQ_OFFICE_LAT && env.SYNQ_OFFICE_LNG && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, radiusM: Number(env.SYNQ_OFFICE_RADIUS ?? 250) || 250 } : undefined,
      admin: { name: env.SYNQ_ADMIN_NAME ?? "", code: env.SYNQ_ADMIN_CODE ?? "", email: env.SYNQ_ADMIN_EMAIL ?? "" },
    },
  };
}
