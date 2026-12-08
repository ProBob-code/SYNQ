// SYNQ server: `npm start`.
//   SYNQ_MODE=pilot (default) — the real system: passkeys, SQLite, jobs. Needs `npm run setup` first,
//                               and an https:// address with a name (passkeys do not work on bare IPs).
//   SYNQ_MODE=demo            — the demo with fictional shared data; works on http://<ip>:<port>.
// Serves the web app (apps/web/dist) in both modes. See docs/deploy.md.
import { readFileSync, existsSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import type { Hono } from "hono";
import { createSite, mountAt } from "./web";

const mode = process.env.SYNQ_MODE === "demo" ? "demo" : "pilot";
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "0.0.0.0";
const webDist = resolve(process.env.SYNQ_WEB_DIST ?? join(import.meta.dirname, "../../web/dist"));
const tlsCert = process.env.SYNQ_TLS_CERT;
const tlsKey = process.env.SYNQ_TLS_KEY;
// Sites allowed to show SYNQ in an <iframe> (e.g. your product's dashboard).
const embedOrigins = (process.env.SYNQ_EMBED_ORIGINS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean);
let app: Hono;
let basePath = "";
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
  // Working days, 09:00 jobs and displayed times follow the office time zone (SYNQ's own, not the process clock).
  const { setTimeZone } = await import("@synq/core");
  setTimeZone(cfg.timezone);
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
  const { nodeHost } = await import("./node-host");
  app = createApp(cfg, { version: live.version, hub, host: nodeHost(live.storage) });
  basePath = cfg.basePath;
  const stopJobs = startJobs(cfg, live, console.log, hub);
  onShutdown = () => { stopJobs(); hub.stop(); live.storage.close(); };
  if (hub.webhooks.enabled) console.log(`Webhooks → ${hub.webhooks.targets.length} URL(s)`);
  console.log(`SYNQ pilot mode · public URL ${cfg.origin}${cfg.basePath} · data ${cfg.dataDir} · TZ ${cfg.timezone}`);
  if (!cfg.origin.startsWith("https://") && cfg.rpId !== "localhost") console.warn("Phones need HTTPS (and a host name, not an IP) for fingerprint / PIN sign-in. Set SYNQ_ORIGIN to the https:// address.");
}

if (!existsSync(webDist)) console.warn(`Web app not built (${webDist}). Run "npm run build" first.`);
const site = mountAt(basePath, createSite(app, { webDist, embedOrigins }));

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
