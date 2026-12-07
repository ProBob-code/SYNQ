// SYNQ server: `npm start`.
//   SYNQ_MODE=pilot (default) — the real system: passkeys, SQLite, jobs. Needs `npm run setup` first,
//                               and an https:// address with a name (passkeys do not work on bare IPs).
//   SYNQ_MODE=demo            — the demo with fictional shared data; works on http://<ip>:<port>.
// Serves the web app (apps/web/dist) in both modes. See docs/deploy.md.
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer as createHttpsServer } from "node:https";
import { join, relative, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

const mode = process.env.SYNQ_MODE === "demo" ? "demo" : "pilot";
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "0.0.0.0";
const webDist = resolve(process.env.SYNQ_WEB_DIST ?? join(import.meta.dirname, "../../web/dist"));
const tlsCert = process.env.SYNQ_TLS_CERT;
const tlsKey = process.env.SYNQ_TLS_KEY;
// Sites allowed to show SYNQ in an <iframe> (e.g. your product's dashboard).
const embedOrigins = (process.env.SYNQ_EMBED_ORIGINS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);
let app: Hono;
let onShutdown = () => {};

if (mode === "demo") {
  process.env.TZ ??= "Asia/Kolkata";
  const { createDemoApp } = await import("./demo");
  const { dataDir } = await import("./config");
  app = createDemoApp(dataDir());
  console.log(`SYNQ demo mode · shared demo data in ${dataDir()}`);
} else {
  // Personal data: everything SYNQ writes (database, WAL, backups, secrets) is readable by its own user only.
  process.umask(0o077);
  const { loadConfig } = await import("./config");
  const cfg = loadConfig();
  process.env.TZ = cfg.timezone; // working days, 09:00 jobs and displayed times follow the office timezone
  const { startState } = await import("./state");
  const { createApp } = await import("./app");
  const { startJobs } = await import("./jobs");
  const { createHub } = await import("./hub");
  const { Storage } = await import("./storage");
  // First start of a container / host product: create the organisation from SYNQ_* variables.
  if (cfg.autoSetup && !(existsSync(cfg.dbFile) && new Storage(cfg.dbFile).load())) {
    const { createOrg, orgFromEnv } = await import("./bootstrap");
    const org = orgFromEnv();
    const { adminLink } = createOrg(cfg, org);
    console.log(`SYNQ first start: created "${org.officeName}" with admin ${org.admin.name} (code ${org.admin.code}).`);
    console.log(`  Admin sign-in key, one use within 24 h: ${adminLink}`);
    console.log(`  Or sign the admin in from your product: POST /api/v1/integration/sso {"code":"${org.admin.code}","portal":"manager"}`);
  }
  const hub = createHub(cfg);
  const live = startState(cfg, {
    // In-app notifications are always written. Hook company email / Teams here when IT provides them.
    onDeliver: (n) => { if (process.env.SYNQ_LOG_NOTIFICATIONS) console.log(`[notify] ${n.channel} → ${n.employeeId}: ${n.title}`); },
    onCommit: hub.onCommit,
  });
  app = createApp(cfg, { version: live.version, hub });
  const stopJobs = startJobs(cfg, live, console.log, hub);
  onShutdown = () => { stopJobs(); hub.stop(); live.storage.close(); };
  if (hub.webhooks.enabled) console.log(`Webhooks → ${hub.webhooks.targets.length} URL(s)`);
  console.log(`SYNQ pilot mode · public URL ${cfg.origin} · data ${cfg.dataDir} · TZ ${cfg.timezone}`);
  if (!cfg.origin.startsWith("https://") && cfg.rpId !== "localhost") console.warn("Phones need HTTPS (and a host name, not an IP) for fingerprint / PIN sign-in. Set SYNQ_ORIGIN to the https:// address.");
}

if (!existsSync(webDist)) console.warn(`Web app not built (${webDist}). Run "npm run build" first.`);
const root = relative(process.cwd(), webDist) || ".";
app.use("/*", serveStatic({ root }));
app.get("*", serveStatic({ root, path: "index.html" })); // the app uses #/ routes

// Security headers on every response. The page's own inline scripts are allowed by hash, nothing else.
const indexHtml = existsSync(join(webDist, "index.html")) ? readFileSync(join(webDist, "index.html"), "utf8") : "";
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
  c.header("permissions-policy", "geolocation=(self), camera=(self), microphone=(), payment=(), usb=()");
  if (!embedOrigins.length) c.header("cross-origin-opener-policy", "same-origin");
  if (c.req.url.startsWith("https://") || c.req.header("x-forwarded-proto") === "https") c.header("strict-transport-security", "max-age=31536000");
});
site.route("/", app);

const server = serve({
  fetch: site.fetch,
  port,
  hostname: host,
  ...(tlsCert && tlsKey ? { createServer: createHttpsServer, serverOptions: { cert: readFileSync(tlsCert), key: readFileSync(tlsKey) } } : {}),
});
console.log(`SYNQ listening on ${tlsCert ? "https" : "http"}://${host}:${port}`);

// Optional extra HTTPS listener next to plain http (same app, same data) — e.g. a
// self-signed certificate so phones get real GPS in the demo on an IP address.
const httpsPort = Number(process.env.SYNQ_HTTPS_PORT ?? 0);
const extra = httpsPort && !tlsCert && process.env.SYNQ_HTTPS_CERT && process.env.SYNQ_HTTPS_KEY && existsSync(process.env.SYNQ_HTTPS_CERT)
  ? serve({ fetch: site.fetch, port: httpsPort, hostname: host, createServer: createHttpsServer, serverOptions: { cert: readFileSync(process.env.SYNQ_HTTPS_CERT), key: readFileSync(process.env.SYNQ_HTTPS_KEY) } })
  : null;
if (extra) console.log(`SYNQ also listening on https://${host}:${httpsPort}`);

const shutdown = () => { extra?.close(); server.close(() => { onShutdown(); process.exit(0); }); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
