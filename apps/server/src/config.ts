// Server configuration. Secrets are generated once by `npm run setup` into
// <DATA_DIR>/config.json (keep that file private and backed up). Everything
// else comes from environment variables so the same build runs on any server.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";

export interface Secrets {
  sessionSecret: string;
  /** Unused since clock-in moved to the phone (kept so existing config files still load). */
  kioskSecret: string;
  skillmapToken: string;
}

export interface Config extends Secrets {
  dataDir: string;
  dbFile: string;
  port: number;
  host: string;
  /** Public URL people open, e.g. https://synq.company.local — phones need HTTPS. */
  origin: string;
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
}

export function dataDir(): string {
  return resolve(process.env.SYNQ_DATA_DIR ?? join(process.cwd(), "data"));
}

export function loadSecrets(dir = dataDir()): Secrets | null {
  const f = join(dir, "config.json");
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, "utf8")) as Secrets;
}

export function createSecrets(dir = dataDir()): Secrets {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s: Secrets = {
    sessionSecret: randomBytes(32).toString("base64url"),
    kioskSecret: randomBytes(32).toString("base64url"),
    skillmapToken: `synq_${randomBytes(24).toString("base64url")}`,
  };
  writeFileSync(join(dir, "config.json"), JSON.stringify(s, null, 2), { mode: 0o600 });
  return s;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const dir = overrides.dataDir ?? dataDir();
  const secrets = overrides.sessionSecret ? (overrides as Secrets) : loadSecrets(dir);
  if (!secrets) throw new Error(`No ${join(dir, "config.json")}. Run "npm run setup" first.`);
  const port = Number(process.env.PORT ?? 8080);
  const origin = (process.env.SYNQ_ORIGIN ?? `http://localhost:${port}`).replace(/\/$/, "");
  return {
    ...secrets,
    dataDir: dir,
    dbFile: join(dir, "synq.db"),
    port,
    host: process.env.HOST ?? "0.0.0.0",
    origin,
    rpId: process.env.SYNQ_RP_ID ?? new URL(origin).hostname,
    rpName: "SYNQ",
    timezone: process.env.TZ ?? "Asia/Kolkata",
    sapMode: process.env.SYNQ_SAP_MODE === "simulated" ? "simulated" : "file-only",
    tlsCert: process.env.SYNQ_TLS_CERT,
    tlsKey: process.env.SYNQ_TLS_KEY,
    skillmapOrigin: process.env.SYNQ_SKILLMAP_ORIGIN ?? "",
    webDist: resolve(process.env.SYNQ_WEB_DIST ?? join(import.meta.dirname, "../../web/dist")),
    backupDir: resolve(process.env.SYNQ_BACKUP_DIR ?? join(dir, "backups")),
    backupKeepDays: Number(process.env.SYNQ_BACKUP_KEEP_DAYS ?? 30),
    trustProxy: /^(1|true|yes)$/i.test(process.env.SYNQ_TRUST_PROXY ?? ""),
    ...overrides,
  };
}
