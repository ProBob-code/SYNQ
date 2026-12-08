// Types for synq-server.mjs — SYNQ inside your own Node server.
// Kept in step with apps/server/src/embed.ts (apps/server/test/embed-types.ts checks it).
import type { IncomingMessage, ServerResponse } from "node:http";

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
  /** Origins allowed to show SYNQ in an <iframe> (the product's own origin needs nothing). */
  embedOrigins?: string[];
  /** /metrics without a token. Default false. */
  metricsPublic?: boolean;
  /** Believe X-Forwarded-For (last entry): only behind your own reverse proxy. */
  trustProxy?: boolean;
  /** The organisation created on the very first start (later changes: SYNQ → Admin). */
  firstStart?: SynqFirstStart;
  /** Run the scheduled jobs (auto check-out, month close, reminders…) on a one-minute timer. Default true. */
  jobs?: boolean;
  /** Nightly copy of the database in <dataDir>/backups. false: you back up dataDir yourself. */
  backups?: false | { dir?: string; keepDays?: number };
  /** Built web app. Default: the `web` folder next to synq-server.mjs. */
  webDist?: string;
  /** Where SYNQ writes its few log lines. Default console.log. */
  log?: (msg: string) => void;
}

export interface SynqServer {
  /** e.g. "/synq" */
  readonly basePath: string;
  /** The address people open, e.g. "https://app.example.com/synq". */
  readonly url: string;
  /** For your backend: createSynq({ url, token: integrationToken }). Never send it to a browser. */
  readonly integrationToken: string;
  /** Checks SYNQ's webhooks: verifyWebhook(body, signature, webhookSecret). */
  readonly webhookSecret: string;
  /** Fetch-style handler for requests under basePath (Hono, Next.js route handlers, Bun, Deno…). */
  fetch(request: Request): Promise<Response>;
  /** Node handler (node:http, Express, Connect). Calls `next` for paths outside basePath. */
  handle(req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void): void;
  /** Stops the jobs and closes the database. */
  close(): void;
}

/** Start SYNQ inside this process (one per process). Creates the organisation on the first start. */
export function createSynqServer(options: SynqServerOptions): Promise<SynqServer>;

/** Options from a synq/.env written by `synq init --embedded`. process.env is not read. */
export function readSynqEnv(file: string): Omit<SynqServerOptions, "dataDir"> & { dataDir?: string };
