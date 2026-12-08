// Types for synq-route.mjs: routing to SYNQ on Cloudflare. Runs anywhere (no Workers-only
// imports), so your backend code can import it. Checked against cloudflare-route.ts by test/cloudflare-types.ts.

export interface SynqFirstStart {
  /** The first office (default "Main office"). */
  officeName?: string;
  /** Its location and radius, for the GPS check at each tap. */
  geo?: { lat: number; lng: number; radiusM: number };
  /** The first admin; give one of your users' ids as `code` so your sync manages them too. */
  admin?: { name?: string; code?: string; email?: string };
}

export interface SynqRouteOptions {
  /** Which organisation (Durable Object name), e.g. your customer's id. Default "default". */
  org?: string;
  /** Path SYNQ is served under. Default "/synq". With several organisations on one domain, give each its own, e.g. `/synq/${org}`. */
  basePath?: string;
  /** Scheme and host people open. Default: the request's own origin. Phones need HTTPS. */
  origin?: string;
  /** The office time zone, e.g. "Europe/Madrid". Default "UTC". Like every option here, once given it is remembered. */
  timezone?: string;
  /** Where SYNQ POSTs events (signed with the webhook secret). */
  webhookUrls?: string[];
  /** Origins allowed to show SYNQ in an <iframe>. */
  embedOrigins?: string[];
  /** /metrics without a token. Default false. */
  metricsPublic?: boolean;
  /** Pin secrets (e.g. from `wrangler secret put`); anything left out is generated once and kept in the object. */
  secrets?: { sessionSecret?: string; integrationToken?: string; webhookSecret?: string; skillmapToken?: string };
  /** The organisation created on its very first request (later changes: SYNQ → Admin). */
  firstStart?: SynqFirstStart;
  /**
   * Create the organisation if it does not exist yet. Default false for synqFetch, so a visitor
   * cannot create organisations by inventing names; synqInfo (your backend) always creates.
   */
  create?: boolean;
}

export interface SynqOrgInfo {
  /** The address people open, e.g. "https://app.example.com/synq". */
  url: string;
  /** For your backend (createSynq({ url, token })); keep it out of browsers. */
  integrationToken: string;
  /** Checks SYNQ's webhooks (verifyWebhook(body, signature, webhookSecret)). */
  webhookSecret: string;
  /** One-time sign-in key for the first admin (valid 24 h after the organisation was created, one use). */
  firstAdminLink: string;
}

/**
 * The Durable Object binding, as your Worker's `env.SYNQ` gives it. Loosely typed on purpose, so
 * `DurableObjectNamespace<SynqOrg>` from Cloudflare's generated types fits whatever their version.
 */
export interface SynqNamespace {
  idFromName(name: string): unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(id: any): object;
}

/** Sends `request` to the organisation's Durable Object when it is under the base path; null otherwise. */
export function synqFetch(request: Request, ns: SynqNamespace, options?: SynqRouteOptions): Promise<Response | null>;

/** The organisation's URL, integration token and webhook secret, for your backend. Creates the organisation if needed. */
export function synqInfo(ns: SynqNamespace, options: SynqRouteOptions & { origin: string }): Promise<SynqOrgInfo>;

/**
 * A fetch for the SYNQ client (createSynq({ url, token, fetch })) that goes straight to the
 * organisation's Durable Object, without leaving Cloudflare or calling your own domain.
 */
export function synqDirectFetch(ns: SynqNamespace, options: SynqRouteOptions & { origin: string }): (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
