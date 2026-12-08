// The whole SYNQ site around the API: security headers on every response, the web
// app's files, and index.html for every other GET (the app uses #/ routes).
// Host-neutral: where the files come from is the host's business (Node: the web
// folder, web.ts; Cloudflare: files bundled into the Worker, cloudflare.ts).
import { createHash } from "node:crypto";
import { Hono } from "hono";
import { cleanBasePath } from "./base-path";

export { cleanBasePath };

export const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".webp": "image/webp",
  ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8", ".map": "application/json",
};

export const contentType = (path: string) => CONTENT_TYPES[(path.match(/\.[a-z0-9]+$/i)?.[0] ?? "").toLowerCase()] ?? "application/octet-stream";

/** A file of the web app: its bytes and whether its name carries a content hash (cache for good). */
export interface WebFile { body: Uint8Array | string; type: string; immutable: boolean }

export interface SiteSource {
  /** The web app's index.html ("" when it is not built). */
  indexHtml: string;
  /** The file at this URL path ("/assets/x.js"), or null. Must never return a file outside the web app. */
  file(path: string): WebFile | null;
  /** Origins allowed to show SYNQ in an <iframe>. */
  embedOrigins: string[];
  /** Shown when there is no index.html. */
  missingHint?: string;
}

export function createSiteFrom(api: Hono, src: SiteSource): Hono {
  const { indexHtml, embedOrigins } = src;
  // The page's own inline scripts are allowed by hash, nothing else.
  const inlineHashes = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  const csp = [
    "default-src 'self'", `script-src 'self' ${inlineHashes.join(" ")}`.trim(), "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "connect-src 'self'", "font-src 'self' data:", "media-src 'self' blob:", "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'",
    `frame-ancestors ${embedOrigins.length ? ["'self'", ...embedOrigins].join(" ") : "'none'"}`,
  ].join("; ");

  const site = new Hono();
  site.use("*", async (c, next) => {
    await next();
    c.header("content-security-policy", csp);
    c.header("x-content-type-options", "nosniff");
    if (!embedOrigins.length) c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "no-referrer");
    c.header("cross-origin-resource-policy", "same-origin");
    c.header("permissions-policy", "geolocation=(self), camera=(self), microphone=(), payment=(), usb=()");
    if (!embedOrigins.length) c.header("cross-origin-opener-policy", "same-origin");
    if (c.req.url.startsWith("https://") || c.req.header("x-forwarded-proto") === "https") c.header("strict-transport-security", "max-age=31536000");
  });
  site.route("/", api);

  site.get("*", (c) => {
    if (!indexHtml) return c.text(src.missingHint ?? "Web app not built.", 503);
    const f = c.req.path === "/" ? null : src.file(c.req.path);
    if (!f) return c.html(indexHtml); // the app uses #/ routes
    c.header("content-type", f.type);
    // Built assets carry a content hash in their name: cache them for good. Everything else: check each time.
    c.header("cache-control", f.immutable ? "public, max-age=31536000, immutable" : "no-cache");
    return c.body(f.body as never);
  });
  return site;
}


/** `site` served under `basePath` ("/synq"); "/synq" itself redirects to "/synq/" so the app's relative links work. */
export function mountAt(basePath: string, site: Hono): Hono {
  if (!basePath) return site;
  const outer = new Hono();
  outer.get(basePath, (c) => c.redirect(`${basePath}/${new URL(c.req.url).search}`, 301));
  // SYNQ sees the same paths as when it runs on its own: /synq/api/health → /api/health.
  outer.all(`${basePath}/*`, (c) => {
    const url = new URL(c.req.url);
    url.pathname = url.pathname.slice(basePath.length) || "/";
    return site.fetch(new Request(url, c.req.raw), c.env);
  });
  return outer;
}
