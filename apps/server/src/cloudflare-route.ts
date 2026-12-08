// Routing to SYNQ on Cloudflare: the helpers your Worker and your backend call. Kept
// apart from the Durable Object (cloudflare.ts) and free of Workers-only imports, so
// code that imports them also loads in Node (Next.js build steps, tests, scripts).
// Built to synq-route.mjs; synq-worker.mjs re-exports everything here.
import { cleanBasePath } from "./base-path";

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

// Options travel from your Worker to the object in this header; synqFetch always overwrites it,
// so a browser cannot set it. Durable Objects are not reachable from the internet directly.
export const OPTIONS_HEADER = "x-synq-route-options";

/** Sends `request` to the organisation's Durable Object when it is under the base path; null otherwise. */
export async function synqFetch(request: Request, ns: SynqNamespace, options: SynqRouteOptions = {}): Promise<Response | null> {
  const url = new URL(request.url);
  checkOrg(options.org);
  const basePath = cleanBasePath(options.basePath ?? "/synq");
  if (basePath && url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`)) return null;
  const headers = new Headers(request.headers);
  headers.set(OPTIONS_HEADER, JSON.stringify({ ...options, basePath, origin: options.origin ?? url.origin }));
  // A URL and plain init rather than a Request object: works from a Worker and from Node tools
  // that reach Durable Objects through a proxy (Miniflare, getPlatformProxy). Bodies are small (2 MB cap).
  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer();
  return stub(ns, options).fetch(request.url, { method: request.method, headers, body, redirect: "manual" });
}

/** The organisation's URL, integration token and webhook secret, for your backend. Creates the organisation if needed. */
export function synqInfo(ns: SynqNamespace, options: SynqRouteOptions & { origin: string }): Promise<SynqOrgInfo> {
  checkOrg(options.org);
  return stub(ns, options).info({ ...options, basePath: cleanBasePath(options.basePath ?? "/synq"), create: true });
}

function checkOrg(org?: string) {
  if (org !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(org)) throw new Error(`SYNQ organisation names are 1-64 letters, digits, "-" or "_", not "${org}".`);
}

/**
 * A fetch for the SYNQ client (createSynq({ url, token, fetch })) that goes straight to the
 * organisation's Durable Object, without leaving Cloudflare or calling your own domain.
 */
export function synqDirectFetch(ns: SynqNamespace, options: SynqRouteOptions & { origin: string }): (input: string | URL | Request, init?: RequestInit) => Promise<Response> {
  return async (input, init) => (await synqFetch(new Request(input, init), ns, options)) ?? new Response(JSON.stringify({ error: "Not a SYNQ address." }), { status: 404 });
}

interface OrgStub { fetch(url: string, init: RequestInit): Promise<Response>; info(options: SynqRouteOptions): Promise<SynqOrgInfo>; runJobs(): Promise<void> }
const stub = (ns: SynqNamespace, o: SynqRouteOptions) => ns.get(ns.idFromName(o.org || "default")) as OrgStub;

