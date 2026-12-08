// Server configuration. Secrets are generated once by `npm run setup` into
// <DATA_DIR>/config.json (keep that file private and backed up). Everything
// else comes from environment variables so the same build runs on any server.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { assertTimeZone } from "@synq/core";

export interface Secrets {
  sessionSecret: string;
  /** Unused since clock-in moved to the phone (kept so existing config files still load). */
  kioskSecret: string;
  skillmapToken: string;
  /** Bearer token for /api/v1/integration/* and /metrics (the host product's backend). */
  integrationToken: string;
  /** Signs every webhook (X-SYNQ-Signature: sha256=HMAC(secret, body)). */
  webhookSecret: string;
}

export interface Config extends Secrets {
  dataDir: string;
  dbFile: string;
  port: number;
  host: string;
  /** Scheme and host people open, e.g. https://synq.company.local — phones need HTTPS. No path. */
  origin: string;
  /** Path SYNQ is served under ("" at the root; "/synq" inside a product's server). No trailing slash. */
  basePath: string;
  /** Passkey relying-party id = the hostname of `origin`. */
  rpId: string;
  rpName: string;
  timezone: string;
  /** "file-only" until a SAP connector exists (decision 1); "simulated" only for training. */
  sapMode: "file-only" | "simulated";
  /** Optional: serve HTTPS directly. Otherwise put the server behind the company's reverse proxy (IIS / nginx). */
  tlsCert?: string;
  tlsKey?: string;
  /** Optional: allow a skills platform's web origin to call /api/v1/skillmap from a browser. */
  skillmapOrigin: string;
  webDist: string;
  backupDir: string;
  backupKeepDays: number;
  /** Believe X-Forwarded-For (last entry) for rate limits: only when SYNQ sits behind our own reverse proxy. */
  trustProxy: boolean;
  /** Where events are POSTed (comma-separated in SYNQ_WEBHOOK_URL). Empty: webhooks off (the events feed still works). */
  webhookUrls: string[];
  /** Origins allowed to show SYNQ in an <iframe> (SYNQ_EMBED_ORIGINS). Empty: framing refused. */
  embedOrigins: string[];
  /** /metrics without a token (SYNQ_METRICS_PUBLIC=1) — only on a private network. */
  metricsPublic: boolean;
  /** First start with no data: create the organisation from SYNQ_* variables instead of `npm run setup`. */
  autoSetup: boolean;
}

export function dataDir(): string {
  return resolve(process.env.SYNQ_DATA_DIR ?? join(process.cwd(), "data"));
}

export function loadSecrets(dir = dataDir()): Secrets | null {
  const f = join(dir, "config.json");
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, "utf8")) as Secrets;
}

const fresh = (): Secrets => ({
  sessionSecret: randomBytes(32).toString("base64url"),
  kioskSecret: randomBytes(32).toString("base64url"),
  skillmapToken: `synq_${randomBytes(24).toString("base64url")}`,
  integrationToken: `synq_int_${randomBytes(24).toString("base64url")}`,
  webhookSecret: `whsec_${randomBytes(24).toString("base64url")}`,
});

export function createSecrets(dir = dataDir()): Secrets {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s = fresh();
  writeFileSync(join(dir, "config.json"), JSON.stringify(s, null, 2), { mode: 0o600 });
  return s;
}

/** Secrets from SYNQ_* environment variables win over config.json (so a container needs no setup step). */
function fromEnv(): Partial<Secrets> {
  const e = process.env;
  const out: Partial<Secrets> = {};
  if (e.SYNQ_SESSION_SECRET) out.sessionSecret = e.SYNQ_SESSION_SECRET;
  if (e.SYNQ_INTEGRATION_TOKEN) out.integrationToken = e.SYNQ_INTEGRATION_TOKEN;
  if (e.SYNQ_WEBHOOK_SECRET) out.webhookSecret = e.SYNQ_WEBHOOK_SECRET;
  if (e.SYNQ_SKILLS_TOKEN) out.skillmapToken = e.SYNQ_SKILLS_TOKEN;
  return out;
}

/**
 * The secrets to run with: config.json (created on first use, and filled in when an older file lacks
 * a newer secret), then overridden by environment variables.
 */
export function ensureSecrets(dir = dataDir(), env: Partial<Secrets> = fromEnv()): Secrets {
  let s = loadSecrets(dir);
  if (!s) {
    if (env.sessionSecret && env.integrationToken && env.webhookSecret) return { ...fresh(), ...env } as Secrets; // fully from env: write nothing
    s = createSecrets(dir);
  }
  const missing = Object.entries(fresh()).filter(([k]) => !(s as unknown as Record<string, string>)[k]);
  if (missing.length) {
    s = { ...Object.fromEntries(missing), ...s } as Secrets;
    writeFileSync(join(dir, "config.json"), JSON.stringify(s, null, 2), { mode: 0o600 });
  }
  return { ...s, ...env };
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const dir = overrides.dataDir ?? dataDir();
  const autoSetup = /^(1|true|yes)$/i.test(process.env.SYNQ_AUTO_SETUP ?? "");
  const secrets = overrides.sessionSecret
    ? ({ integrationToken: "", webhookSecret: "", ...overrides } as Secrets)
    : (loadSecrets(dir) || autoSetup || process.env.SYNQ_SESSION_SECRET ? ensureSecrets(dir) : null);
  if (!secrets) throw new Error(`No ${join(dir, "config.json")}. Run "npm run setup" first (or set SYNQ_AUTO_SETUP=1).`);
  const port = Number(process.env.PORT ?? 8080);
  // SYNQ_ORIGIN may carry a path (https://app.example.com/synq): the path becomes the base path.
  const u = new URL(process.env.SYNQ_ORIGIN ?? `http://localhost:${port}`);
  const origin = u.origin;
  const basePath = cleanBasePath(process.env.SYNQ_BASE_PATH ?? u.pathname);
  return {
    ...secrets,
    dataDir: dir,
    dbFile: join(dir, "synq.db"),
    port,
    host: process.env.HOST ?? "0.0.0.0",
    origin,
    basePath,
    rpId: process.env.SYNQ_RP_ID ?? new URL(origin).hostname,
    rpName: "SYNQ",
    // The office time zone. SYNQ uses it for days, months and jobs without changing the process clock.
    timezone: assertTimeZone(process.env.SYNQ_TIMEZONE || process.env.TZ || "UTC"),
    sapMode: process.env.SYNQ_SAP_MODE === "simulated" ? "simulated" : "file-only",
    tlsCert: process.env.SYNQ_TLS_CERT,
    tlsKey: process.env.SYNQ_TLS_KEY,
    skillmapOrigin: process.env.SYNQ_SKILLMAP_ORIGIN ?? "",
    webDist: resolve(process.env.SYNQ_WEB_DIST ?? join(import.meta.dirname, "../../web/dist")),
    backupDir: resolve(process.env.SYNQ_BACKUP_DIR ?? join(dir, "backups")),
    backupKeepDays: Number(process.env.SYNQ_BACKUP_KEEP_DAYS ?? 30),
    trustProxy: /^(1|true|yes)$/i.test(process.env.SYNQ_TRUST_PROXY ?? ""),
    webhookUrls: list(process.env.SYNQ_WEBHOOK_URL),
    embedOrigins: list(process.env.SYNQ_EMBED_ORIGINS),
    metricsPublic: /^(1|true|yes)$/i.test(process.env.SYNQ_METRICS_PUBLIC ?? ""),
    autoSetup,
    ...overrides,
  };
}

/** "/synq/" → "/synq", "/" → "". Refuses anything but plain path segments. */
export function cleanBasePath(p: string): string {
  const s = p.trim().replace(/\/+$/, "");
  if (s && !/^(\/[A-Za-z0-9._~-]+)+$/.test(s)) throw new Error(`Base path must look like /synq, not "${p}".`);
  return s;
}

/** The address people open: origin + base path, e.g. https://app.example.com/synq. */
export const publicUrl = (cfg: Pick<Config, "origin" | "basePath">) => `${cfg.origin}${cfg.basePath}`;

const list = (v: string | undefined) => (v ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);
