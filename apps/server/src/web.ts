// The whole SYNQ site on Node: the API (app.ts) plus the web app's files, with
// security headers on every response. Used by SYNQ's own server (main.ts) and
// when SYNQ runs inside a product's server (embed.ts), where the headers apply
// to SYNQ's pages only, never to the product's.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname, join, normalize, sep } from "node:path";
import { Hono } from "hono";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".webp": "image/webp",
  ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8", ".map": "application/json",
};

export interface SiteOptions {
  /** Folder of the built web app (apps/web/dist). */
  webDist: string;
  /** Origins allowed to show SYNQ in an <iframe>. */
  embedOrigins: string[];
}

/** `api` wrapped with security headers, the web app's files, and index.html for every other GET (#/ routes). */
export function createSite(api: Hono, opts: SiteOptions): Hono {
  const { webDist, embedOrigins } = opts;
  const indexFile = join(webDist, "index.html");
  const indexHtml = existsSync(indexFile) ? readFileSync(indexFile, "utf8") : "";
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

  const root = normalize(webDist + sep);
  const file = (path: string) => {
    let rel: string;
    try { rel = decodeURIComponent(path); } catch { return null; }
    const full = normalize(join(webDist, rel));
    if (!full.startsWith(root)) return null; // no ../ out of the web folder
    try { return statSync(full).isFile() ? full : null; } catch { return null; }
  };
  site.get("*", (c) => {
    if (!indexHtml) return c.text(`Web app not built (${webDist}). Run "npm run build" first.`, 503);
    const f = c.req.path === "/" ? null : file(c.req.path);
    if (!f) return c.html(indexHtml); // the app uses #/ routes
    c.header("content-type", TYPES[extname(f).toLowerCase()] ?? "application/octet-stream");
    // Built assets carry a content hash in their name: cache them for good. Everything else: check each time.
    c.header("cache-control", /[\\/]assets[\\/]/.test(f) ? "public, max-age=31536000, immutable" : "no-cache");
    return c.body(readFileSync(f));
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
