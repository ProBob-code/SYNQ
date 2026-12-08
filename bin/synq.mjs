#!/usr/bin/env node
// synq — one command for running, deploying and extending SYNQ.
// No dependencies: only Node's standard library, so it works before `npm ci`.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WIN = process.platform === "win32";
const COMPOSE = ["compose", "-p", "synq", "-f", join(HOME, "deploy", "docker-compose.yml")];
const MIN_NODE = [22, 13];

const [cmd0 = "help", ...args] = process.argv.slice(2);
// `synq <anything> --help` prints the help instead of running the command.
const cmd = args.includes("--help") || args.includes("-h") ? "help" : cmd0;
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

// Options that take a value; everything else starting with -- is a switch.
const VALUE_OPTS = new Set(["host", "port", "url", "lang", "name", "timezone", "source", "webhook", "embed", "office", "admin-code", "admin-name", "admin-email", "env", "path"]);
const positional = () => args.filter((a, i) => !a.startsWith("--") && !(i > 0 && VALUE_OPTS.has(args[i - 1].slice(2))));

const c = (n) => (s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s);
const bold = c(1), green = c(32), yellow = c(33), red = c(31), dim = c(2);

// On Windows, npm/docker/git are often .cmd shims that need a shell; pass one quoted
// command line instead of an argv array (Node refuses or warns on .cmd + argv).
const quote = (s) => (/^[\w@%+=:,./\\-]+$/.test(s) ? s : `"${String(s).replace(/"/g, '\\"')}"`);
const spawn = (bin, argv, o) => (WIN ? spawnSync([bin, ...argv].map(quote).join(" "), { ...o, shell: true }) : spawnSync(bin, argv, o));

function run(bin, argv, { allowFail = false, env } = {}) {
  const r = spawn(bin, argv, { cwd: HOME, stdio: "inherit", ...(env ? { env } : {}) });
  if (r.status !== 0 && !allowFail) process.exit(r.status ?? 1);
  return r.status === 0;
}
const npm = (...a) => run("npm", a);
const has = (bin, a = ["--version"]) => spawn(bin, a, { stdio: "ignore" }).status === 0;

// ───────────── agent skill install ─────────────
const HOSTS = {
  claude: { label: "Claude Code", root: join(homedir(), ".claude"), dir: join(homedir(), ".claude", "skills", "synq"), how: "type /synq" },
  codex: { label: "Codex", root: join(homedir(), ".codex"), dir: join(homedir(), ".codex", "skills", "synq"), how: "type $synq or pick it from /skills" },
  agents: { label: "Agent Skills (shared ~/.agents)", root: join(homedir(), ".agents"), dir: join(homedir(), ".agents", "skills", "synq"), how: "use the synq skill" },
};

function pickHosts() {
  const h = opt("host");
  if (h === "all") return Object.keys(HOSTS);
  if (h) return h.split(",").filter((x) => HOSTS[x] || (console.error(red(`Unknown host "${x}". Use: ${Object.keys(HOSTS).join(", ")}, all`)), process.exit(1)));
  // Default: Claude Code always; Codex when it is installed on this machine.
  // (~/.agents is opt-in: tools that read both it and their own folder would list the skill twice.)
  return ["claude", ...(existsSync(HOSTS.codex.root) ? ["codex"] : [])];
}

function skillInstall() {
  const src = join(HOME, "skills", "synq");
  const done = [];
  for (const k of pickHosts()) {
    const { dir, label, how } = HOSTS[k];
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dirname(dir), { recursive: true });
    cpSync(src, dir, { recursive: true });
    writeFileSync(join(dir, "synq-home.txt"), HOME + "\n");
    done.push(`${green("✓")} ${label.padEnd(32)} ${dim(dir)}  → ${how}`);
  }
  console.log(`\n${bold("SYNQ skill installed")}\n${done.join("\n")}\n`);
}

function skillUninstall() {
  for (const k of pickHosts()) if (existsSync(HOSTS[k].dir)) { rmSync(HOSTS[k].dir, { recursive: true, force: true }); console.log(`removed ${HOSTS[k].dir}`); }
}

// ───────────── doctor ─────────────
function doctor() {
  const ci = flag("ci");
  let bad = 0;
  const ok = (m) => console.log(`${green("✓")} ${m}`);
  const warn = (m) => console.log(`${yellow("!")} ${m}`);
  const fail = (m) => { bad++; console.log(`${red("✗")} ${m}`); };

  const [maj, min] = process.versions.node.split(".").map(Number);
  (maj > MIN_NODE[0] || (maj === MIN_NODE[0] && min >= MIN_NODE[1])) ? ok(`Node ${process.versions.node}`) : fail(`Node ${process.versions.node} — SYNQ needs ${MIN_NODE.join(".")} or newer (https://nodejs.org)`);
  existsSync(join(HOME, "node_modules")) ? ok("dependencies installed") : fail("dependencies missing — run: npm ci");
  existsSync(join(HOME, "apps", "web", "dist", "index.html")) ? ok("web app built") : warn("web app not built yet — run: npm run build (needed for the server and Docker demo, not for `synq demo`)");
  has("git") ? ok("git") : warn("git not found — `synq update` needs it");
  has("docker") ? ok("docker (optional)") : warn("docker not found (optional — only for `synq docker`)");
  if (!ci) {
    const installed = Object.values(HOSTS).filter((h) => existsSync(join(h.dir, "SKILL.md")));
    installed.length ? ok(`/synq skill: ${installed.map((h) => h.label).join(", ")}`) : warn("/synq skill not installed — run: node bin/synq.mjs skill install");
  }
  console.log(dim(`SYNQ home: ${HOME}`));
  if (bad) process.exit(1);
}

// ───────────── add SYNQ to an existing product ─────────────
const secret = (prefix, n = 24) => `${prefix}${randomBytes(n).toString("base64url")}`;

function detectLang(dir) {
  const f = (x) => existsSync(join(dir, x));
  if (f("package.json") || f("deno.json") || f("bun.lockb")) return "js";
  if (f("pyproject.toml") || f("requirements.txt") || f("manage.py") || f("Pipfile")) return "python";
  return "both";
}

function parseEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return env;
}

function init() {
  const target = resolve(positional()[0] ?? process.cwd());
  if (!existsSync(target)) { console.error(red(`No such folder: ${target}`)); process.exit(1); }
  if (resolve(target) === resolve(HOME)) {
    console.error(red("Run `synq init` in YOUR product's folder (or pass it: synq init ../my-product), not inside the SYNQ checkout."));
    process.exit(1);
  }
  const out = join(target, "synq");
  if (existsSync(join(out, ".env")) && !flag("force")) {
    console.error(red(`${out} already has a SYNQ setup. Use --force to overwrite it (this replaces its secrets).`));
    process.exit(1);
  }
  if (flag("embedded")) return initEmbedded(target, out);
  if (flag("cloudflare")) return initCloudflare(target, out);
  const port = Number(opt("port") ?? 8090);
  const url = (opt("url") ?? `http://localhost:${port}`).replace(/\/$/, "");
  const lang = opt("lang") ?? detectLang(target);
  let pkgName;
  try { pkgName = JSON.parse(readFileSync(join(target, "package.json"), "utf8")).name; } catch { /* not a Node project */ }
  const product = opt("name") ?? pkgName ?? basename(target);
  const tz = opt("timezone") ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  const source = opt("source") ?? "local";
  const token = secret("synq_int_");
  const whsec = secret("whsec_");
  mkdirSync(out, { recursive: true });

  const env = [
    `# SYNQ for ${product} — generated by \`synq init\`. Keep this file secret; it is git-ignored.`,
    `# Your product's backend needs SYNQ_URL + SYNQ_INTEGRATION_TOKEN (and SYNQ_WEBHOOK_SECRET to check webhooks).`,
    `SYNQ_URL=${url}`,
    `SYNQ_PORT=${port}`,
    `SYNQ_ORIGIN=${url}`,
    `SYNQ_MODE=pilot`,
    `SYNQ_AUTO_SETUP=1`,
    `TZ=${tz}`,
    `SYNQ_SESSION_SECRET=${secret("", 32)}`,
    `SYNQ_INTEGRATION_TOKEN=${token}`,
    `SYNQ_WEBHOOK_SECRET=${whsec}`,
    `SYNQ_SKILLS_TOKEN=${secret("synq_")}`,
    `# Where SYNQ POSTs events (comma-separated). Leave empty to poll /api/v1/integration/events instead.`,
    `# SYNQ in Docker reaching your app on this machine: use http://host.docker.internal:<port>/… instead of localhost.`,
    `SYNQ_WEBHOOK_URL=${opt("webhook") ?? ""}`,
    `# Your product's web origin, to show SYNQ screens in an <iframe> (needs HTTPS for cross-site).`,
    `SYNQ_EMBED_ORIGINS=${opt("embed") ?? ""}`,
    `# Created on first start (change later in SYNQ → Admin):`,
    `SYNQ_OFFICE_NAME=${opt("office") ?? "Main office"}`,
    `SYNQ_ADMIN_CODE=${opt("admin-code") ?? "admin"}`,
    `SYNQ_ADMIN_NAME=${opt("admin-name") ?? `${product} admin`}`,
    `SYNQ_ADMIN_EMAIL=${opt("admin-email") ?? "admin@example.com"}`,
    "",
  ].join("\n");
  writeFileSync(join(out, ".env"), env, { mode: 0o600 });

  const context = source === "git" ? "https://github.com/ProBob-code/SYNQ.git#main" : HOME.replace(/\\/g, "/");
  writeFileSync(join(out, "docker-compose.yml"), [
    `# SYNQ next to ${product}. Start: docker compose -f synq/docker-compose.yml up -d --build`,
    `# Settings and secrets: synq/.env (generated by \`synq init\`).`,
    `name: synq-${product.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "app"}`,
    `services:`,
    `  synq:`,
    `    build:`,
    `      context: ${JSON.stringify(context)}`,
    `      dockerfile: deploy/Dockerfile`,
    `    env_file: .env`,
    `    environment:`,
    `      SYNQ_DATA_DIR: /data`,
    `      PORT: "8080"`,
    `    ports:`,
    `      - "\${SYNQ_PORT:-8090}:8080"`,
    `    volumes:`,
    `      - synq-data:/data`,
    `    extra_hosts:`,
    `      - "host.docker.internal:host-gateway"   # lets SYNQ's webhooks reach your app on the host`,
    `    restart: unless-stopped`,
    `    healthcheck:`,
    `      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]`,
    `      interval: 30s`,
    `      timeout: 5s`,
    `      retries: 3`,
    `volumes:`,
    `  synq-data:`,
    "",
  ].join("\n"));
  writeFileSync(join(out, ".gitignore"), ".env\ndata/\n");

  const copied = [];
  if (lang === "js" || lang === "both") {
    cpSync(join(HOME, "sdk", "js", "synq.mjs"), join(out, "synq.mjs"));
    cpSync(join(HOME, "sdk", "js", "synq.d.mts"), join(out, "synq.d.mts")); // TypeScript types, picked up automatically
    copied.push("synq/synq.mjs + .d.mts");
  }
  if (lang === "python" || lang === "both") { cpSync(join(HOME, "sdk", "python", "synq_client.py"), join(out, "synq_client.py")); copied.push("synq/synq_client.py"); }

  // Make sure the product's own .gitignore never picks up the secrets either.
  const gi = join(target, ".gitignore");
  const lines = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  if (!/^synq\/\.env$/m.test(lines)) appendFileSync(gi, `${lines && !lines.endsWith("\n") ? "\n" : ""}# SYNQ secrets and data\nsynq/.env\nsynq/data/\n`);

  writeFileSync(join(out, "README.md"), readmeFor({ product, url, lang, port }));
  console.log(`
${bold(`SYNQ added to ${product}`)}  ${dim(out)}
  ${green("✓")} synq/.env               secrets + settings ${dim("(git-ignored)")}
  ${green("✓")} synq/docker-compose.yml SYNQ as a service next to your app
${copied.map((f) => `  ${green("✓")} ${f.padEnd(23)} client for your backend`).join("\n")}
  ${green("✓")} synq/README.md          the next steps, for your stack

${bold("Start SYNQ")} (either one):
  docker compose -f synq/docker-compose.yml up -d --build
  node "${join(HOME, "bin", "synq.mjs")}" serve          ${dim("(no Docker: runs from your SYNQ checkout)")}

Then open ${url} — and follow synq/README.md to sync users and add an "Attendance" link.
`);
}

// ── synq init --embedded: SYNQ inside the product's own Node server (one port, under /synq) ──
function initEmbedded(target, out) {
  const bundle = join(HOME, "apps", "server", "dist", "embedded");
  if (!existsSync(join(bundle, "synq-server.mjs")) || flag("rebuild")) {
    if (!existsSync(join(HOME, "node_modules"))) npm("ci", "--no-audit", "--no-fund");
    npm("run", "build:embedded");
  }
  const port = Number(opt("port") ?? 3000);
  const origin = new URL(opt("url") ?? `http://localhost:${port}`).origin;
  const basePath = (opt("path") ?? "/synq").replace(/\/+$/, "");
  const url = `${origin}${basePath}`;
  let pkgName;
  try { pkgName = JSON.parse(readFileSync(join(target, "package.json"), "utf8")).name; } catch { /* not a Node project */ }
  const product = opt("name") ?? pkgName ?? basename(target);
  const tz = opt("timezone") ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  mkdirSync(out, { recursive: true });
  rmSync(join(out, "server"), { recursive: true, force: true });
  cpSync(bundle, join(out, "server"), { recursive: true });
  cpSync(join(HOME, "sdk", "js", "synq.mjs"), join(out, "synq.mjs"));
  cpSync(join(HOME, "sdk", "js", "synq.d.mts"), join(out, "synq.d.mts"));
  // Updating (--force): keep the secrets and settings; only synq/server/ and the client are replaced.
  const keepEnv = existsSync(join(out, ".env"));
  if (!keepEnv) writeFileSync(join(out, ".env"), [
    `# SYNQ inside ${product} — generated by \`synq init --embedded\`. Keep this file secret; it is git-ignored.`,
    `# Read by readSynqEnv("synq/.env") in your server. Your process environment is not read.`,
    `SYNQ_URL=${url}`,
    `SYNQ_DATA_DIR=data`,
    `SYNQ_TIMEZONE=${tz}`,
    `SYNQ_SESSION_SECRET=${secret("", 32)}`,
    `SYNQ_INTEGRATION_TOKEN=${secret("synq_int_")}`,
    `SYNQ_WEBHOOK_SECRET=${secret("whsec_")}`,
    `SYNQ_SKILLS_TOKEN=${secret("synq_")}`,
    `# Where SYNQ POSTs events (comma-separated). Your own server is fine: ${origin}/hooks/synq`,
    `SYNQ_WEBHOOK_URL=${opt("webhook") ?? ""}`,
    `# Created on first start (change later in SYNQ → Admin):`,
    `SYNQ_OFFICE_NAME=${opt("office") ?? "Main office"}`,
    `SYNQ_ADMIN_CODE=${opt("admin-code") ?? "admin"}`,
    `SYNQ_ADMIN_NAME=${opt("admin-name") ?? `${product} admin`}`,
    `SYNQ_ADMIN_EMAIL=${opt("admin-email") ?? "admin@example.com"}`,
    "",
  ].join("\n"), { mode: 0o600 });
  writeFileSync(join(out, ".gitignore"), ".env\ndata/\n");
  const gi = join(target, ".gitignore");
  const lines = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  if (!/^synq\/\.env$/m.test(lines)) appendFileSync(gi, `${lines && !lines.endsWith("\n") ? "\n" : ""}# SYNQ secrets and data\nsynq/.env\nsynq/data/\n`);
  writeFileSync(join(out, "README.md"), readmeEmbedded({ product, url, basePath }));
  console.log(`
${bold(`SYNQ added to ${product}`)} ${dim("(inside your server, at " + basePath + ")")}  ${dim(out)}
  ${green("✓")} synq/server/            SYNQ itself: one file, no dependencies, plus its web app
  ${green("✓")} synq/.env               ${keepEnv ? "kept (your secrets and settings)" : `secrets + settings ${dim("(git-ignored)")}`}
  ${green("✓")} synq/synq.mjs + .d.mts  client for your backend
  ${green("✓")} synq/README.md          the next steps

${bold("Mount it")} in your Node server (Node 22.13+):
  import { createSynqServer, readSynqEnv } from "./synq/server/synq-server.mjs";
  const synq = await createSynqServer({ ...readSynqEnv("synq/.env"), dataDir: "synq/data" });
  app.use(synq.handle);   ${dim("// Express / Connect / node:http — or synq.fetch(request) for fetch-style servers")}

Then open ${url} — and follow synq/README.md to sync users and add an "Attendance" link.
`);
}

// ── synq init --cloudflare: SYNQ inside the product's Cloudflare Worker (a Durable Object per organisation) ──
function initCloudflare(target, out) {
  const bundle = join(HOME, "apps", "server", "dist", "cloudflare");
  if (!existsSync(join(bundle, "synq-worker.mjs")) || flag("rebuild")) {
    if (!existsSync(join(HOME, "node_modules"))) npm("ci", "--no-audit", "--no-fund");
    npm("run", "build:cloudflare");
  }
  const basePath = (opt("path") ?? "/synq").replace(/\/+$/, "");
  const tz = opt("timezone") ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  let pkgName;
  try { pkgName = JSON.parse(readFileSync(join(target, "package.json"), "utf8")).name; } catch { /* no package.json */ }
  const product = opt("name") ?? pkgName ?? basename(target);
  mkdirSync(out, { recursive: true });
  rmSync(join(out, "worker"), { recursive: true, force: true });
  cpSync(bundle, join(out, "worker"), { recursive: true });
  rmSync(join(out, "worker", "wrangler.jsonc"), { force: true }); // that one is for SYNQ on its own Worker
  cpSync(join(HOME, "sdk", "js", "synq.mjs"), join(out, "synq.mjs"));
  cpSync(join(HOME, "sdk", "js", "synq.d.mts"), join(out, "synq.d.mts"));
  writeFileSync(join(out, "README.md"), readmeCloudflare({ product, basePath, tz, webhook: opt("webhook") ?? "", office: opt("office") ?? "Main office", adminCode: opt("admin-code") ?? "admin" }));
  console.log(`
${bold(`SYNQ added to ${product}`)} ${dim("(inside your Cloudflare Worker, at " + basePath + ")")}  ${dim(out)}
  ${green("✓")} synq/worker/            SYNQ itself (synq-worker.mjs, with its web app) + the routing helpers (synq-route.mjs)
  ${green("✓")} synq/synq.mjs + .d.mts  client for your backend
  ${green("✓")} synq/README.md          wrangler settings and the code to add
  ${dim("No secrets file: each organisation's secrets are generated and kept in its Durable Object.")}

${bold("Next")}: follow synq/README.md — add the Durable Object to wrangler, export SynqOrg, route ${basePath}/* with synqFetch.
`);
}

function readmeCloudflare({ product, basePath, tz, webhook, office, adminCode }) {
  return `# SYNQ in ${product} (Cloudflare Workers)

Generated by \`synq init --cloudflare\`. SYNQ runs **inside ${product}'s own Worker**
at \`${basePath}\`: same domain, same HTTPS, no second service. Each organisation
(one, or one per customer) is a Durable Object holding its own data in SQLite,
and runs its scheduled jobs on an alarm every minute.

## 1. wrangler

Add to \`wrangler.jsonc\` (or the matching keys in \`wrangler.toml\`):

\`\`\`jsonc
"compatibility_flags": ["nodejs_compat"],
"durable_objects": { "bindings": [{ "name": "SYNQ", "class_name": "SynqOrg" }] },
"migrations": [{ "tag": "synq-v1", "new_sqlite_classes": ["SynqOrg"] }]
\`\`\`

If you already have \`migrations\`, append the entry with a new tag.

## 2. Your Worker

\`\`\`js
import { SynqOrg, synqFetch } from "./synq/worker/synq-worker.mjs";
export { SynqOrg };                       // the Durable Object class must be exported by your Worker

const synqOptions = (org, origin) => ({
  org,                                    // one organisation per customer: their id. One for everyone: "default"
  basePath: "${basePath}",                       // several customers on one domain: \`${basePath}/\${org}\`
  origin,                                 // your HTTPS address (phones need HTTPS)
  timezone: "${tz}",
  ${webhook ? `webhookUrls: ["${webhook}"],` : `// webhookUrls: [origin + "/hooks/synq"],`}
  firstStart: { officeName: "${office}", admin: { code: "${adminCode}" } },
});

export default {
  async fetch(request, env, ctx) {
    const synq = await synqFetch(request, env.SYNQ, synqOptions("default", new URL(request.url).origin));
    if (synq) return synq;
    return yourApp.fetch(request, env, ctx);
  },
};
\`\`\`

With OpenNext (Next.js on Workers), put this in a custom worker that wraps
\`.open-next/worker.js\`, or route \`${basePath}/*\` to it from your middleware.

## 3. Connect your product

Your backend reaches SYNQ straight through the Durable Object, never over the internet:

\`\`\`js
// synq-route.mjs has no Workers-only imports, so this also loads where your framework runs code in Node (Next.js build).
import { synqInfo, synqDirectFetch } from "./synq/worker/synq-route.mjs";
import { createSynq, verifyWebhook } from "./synq/synq.mjs";

const o = synqOptions("default", "https://app.example.com");
const info = await synqInfo(env.SYNQ, o);         // url, integrationToken, webhookSecret, firstAdminLink
const api = createSynq({ url: info.url, token: info.integrationToken, fetch: synqDirectFetch(env.SYNQ, o) });

await api.upsertPerson(user.id, { name: user.name, email: user.email, manager: user.managerId });
const { url } = await api.signInLink(user.id, { portal: "employee" });   // your "Attendance" link: redirect there
\`\`\`

The first admin's one-time sign-in key is \`info.firstAdminLink\` (24 h, one use),
also written to the Worker's logs when the organisation is created.

## 4. Phones, monitoring, backups

- Phones need **HTTPS** (your Worker's domain is fine); each person registers once, their manager approves.
- SYNQ → Admin → **System** shows the jobs and the storage; \`${basePath}/api/health\` for uptime checks.
- Durable Object storage keeps 30 days of point-in-time recovery; HR/Admin can also download a full export.

Updating SYNQ: \`synq update\` in your SYNQ checkout, then \`synq init --cloudflare --force --rebuild\`
here: it replaces \`synq/worker/\`. Your organisations' data stays in their Durable Objects.
`;
}

function readmeEmbedded({ product, url, basePath }) {
  return `# SYNQ in ${product}

Generated by \`synq init --embedded\`. SYNQ runs **inside ${product}'s own Node
server** at \`${basePath}\`: same port, same domain, same HTTPS. Its data is one
SQLite file in \`synq/data/\`. Needs Node 22.13 or newer.

## 1. Mount SYNQ in your server

\`\`\`js
import { createSynqServer, readSynqEnv } from "./synq/server/synq-server.mjs";

const synq = await createSynqServer({ ...readSynqEnv("synq/.env"), dataDir: "synq/data" });

// Express / Connect:
app.use(synq.handle);                          // answers ${basePath}/*, passes everything else on
// node:http:
http.createServer((req, res) => synq.handle(req, res, () => yourApp(req, res)));
// Hono, Next.js route handlers, Bun, Deno — anything that speaks Request/Response:
//   return synq.fetch(request);
\`\`\`

On the first start SYNQ creates the office and an admin, and logs a one-time
link for the admin's sign-in key. Open ${url}.

## 2. Connect your product

The same calls as any SYNQ, with the token SYNQ gives you:

\`\`\`js
import { createSynq, verifyWebhook } from "./synq/synq.mjs";
const api = createSynq({ url: synq.url, token: synq.integrationToken });

await api.upsertPerson(user.id, { name: user.name, email: user.email, manager: user.managerId, roles: user.isManager ? ["manager"] : [] });

app.get("/attendance", async (req, res) => {       // your "Attendance" menu item
  const { url } = await api.signInLink(req.user.id, { portal: req.user.isManager ? "manager" : "employee" });
  res.redirect(url);
});

const { counts, people } = await api.presence();   // who is in, for your dashboard
\`\`\`

Webhooks (optional): set \`SYNQ_WEBHOOK_URL\` in \`synq/.env\` to a route of your own
and check each one with \`verifyWebhook(rawBody, signatureHeader, synq.webhookSecret)\`.

## 3. Phones

Each person registers their phone once (Employee portal → *Register this phone*);
their manager approves it. Phones need **HTTPS** for passkeys and GPS, so use your
product's HTTPS address in \`SYNQ_URL\`. \`http://localhost\` works on a desktop for testing.

## 4. Monitoring and backups

- \`GET ${url}/api/health\` and \`GET ${url}/metrics\` (Bearer token)
- SYNQ → Admin → **System**: jobs, backups, webhook deliveries
- Back up \`synq/data/\` (SYNQ also keeps nightly copies in \`synq/data/backups/\`)

Updating SYNQ: \`synq update\` in your SYNQ checkout, then \`synq init --embedded --force --rebuild\`
in ${product}: it replaces \`synq/server/\` and keeps \`synq/.env\` and \`synq/data/\`.
`;
}

function readmeFor({ product, url, lang, port }) {
  const js = `\`\`\`js
// server-side only — never ship the token to a browser
import { createSynq, verifyWebhook } from "./synq/synq.mjs";
const synq = createSynq({ url: process.env.SYNQ_URL, token: process.env.SYNQ_INTEGRATION_TOKEN });

// 1. When a user is created or changed in ${product}:
await synq.upsertPerson(user.id, { name: user.name, email: user.email, manager: user.managerId, roles: user.isManager ? ["manager"] : [] });

// 2. "Attendance" menu item → send the signed-in user to SYNQ, already signed in:
app.get("/attendance", async (req, res) => {
  const { url } = await synq.signInLink(req.user.id, { portal: req.user.isManager ? "manager" : "employee" });
  res.redirect(url);
});

// 3. Show who is in on your own dashboard:
const { counts, people } = await synq.presence();

// 4. Receive events (check-ins, leave, approvals) — use the RAW body:
app.post("/hooks/synq", express.raw({ type: "application/json" }), (req, res) => {
  const event = verifyWebhook(req.body.toString(), req.get("x-synq-signature"), process.env.SYNQ_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);
  console.log(event.type, event.data);   // e.g. attendance.checked_in { code, at, ... }
  res.sendStatus(204);
});
\`\`\``;
  const py = `\`\`\`python
# server-side only — never ship the token to a browser
import os
from synq.synq_client import Synq, verify_webhook
synq = Synq(os.environ["SYNQ_URL"], os.environ["SYNQ_INTEGRATION_TOKEN"])

# 1. When a user is created or changed in ${product}:
synq.upsert_person(str(user.id), name=user.name, email=user.email, manager=str(user.manager_id), roles=["manager"] if user.is_manager else [])

# 2. "Attendance" menu item → redirect to synq.sign_in_link(str(request.user.id))["url"]

# 3. Who is in right now: synq.presence()["counts"]

# 4. Webhook view (use the raw body):
event = verify_webhook(request.body, request.headers.get("X-SYNQ-Signature"), os.environ["SYNQ_WEBHOOK_SECRET"])
\`\`\``;
  return `# SYNQ in ${product}

Generated by \`synq init\`. SYNQ runs as its own small service next to ${product}
(one Node process + one SQLite file); ${product} talks to it over HTTP.

## 1. Start SYNQ

\`\`\`bash
docker compose -f synq/docker-compose.yml up -d --build     # or: synq serve (no Docker)
curl ${url}/api/health
\`\`\`

On first start SYNQ creates the office and an admin from \`synq/.env\`. The logs
print a one-time link for the admin's sign-in key.

## 2. Give your backend the settings

Load these from \`synq/.env\` (or copy them into your own secrets store):
\`SYNQ_URL\`, \`SYNQ_INTEGRATION_TOKEN\`, \`SYNQ_WEBHOOK_SECRET\`.

## 3. Connect your product

${lang === "python" ? py : lang === "js" ? js : `${js}\n\n${py}`}

Any other language: it is plain HTTP with \`Authorization: Bearer $SYNQ_INTEGRATION_TOKEN\` —
see the API reference in SYNQ's \`docs/integrate.md\`.

## 4. How people check in

Each person registers their phone once in SYNQ (Employee portal → *Register this
phone*); their manager approves it. From then on they open SYNQ on the phone and
tap **Check in** — the phone's fingerprint / face / PIN unlocks it. Signing in
through ${product} does **not** let anyone check in: that always needs the
person's own approved phone.

Phones need **HTTPS** for passkeys and GPS: put SYNQ behind your HTTPS proxy
(e.g. \`https://attendance.your-domain\`) and set \`SYNQ_ORIGIN\` and \`SYNQ_URL\` to that address.
Local testing on \`http://localhost:${port}\` works in a desktop browser.

## 5. Monitoring

- \`GET ${url}/api/health\` — liveness (also the container healthcheck)
- \`GET ${url}/metrics\` — Prometheus metrics (Bearer token, or \`SYNQ_METRICS_PUBLIC=1\` on a private network)
- SYNQ → Admin → **System**: jobs, backups, webhook deliveries, live counts
`;
}

function serve() {
  const envFile = resolve(opt("env") ?? process.env.SYNQ_ENV ?? join(process.cwd(), "synq", ".env"));
  if (!existsSync(envFile)) { console.error(red(`No ${envFile}. Run \`synq init\` in your product's folder first, or pass --env <file>.`)); process.exit(1); }
  const fileEnv = parseEnv(readFileSync(envFile, "utf8"));
  const env = { ...process.env, ...fileEnv };
  env.SYNQ_DATA_DIR = resolve(fileEnv.SYNQ_DATA_DIR ?? join(dirname(envFile), "data"));
  env.PORT = String(opt("port") ?? fileEnv.SYNQ_PORT ?? 8090);
  env.SYNQ_MODE = "pilot";
  if (!existsSync(join(HOME, "node_modules"))) npm("ci", "--no-audit", "--no-fund");
  if (!existsSync(join(HOME, "apps", "web", "dist", "index.html"))) npm("run", "build");
  console.log(`${bold("SYNQ")} for ${dim(envFile)} → ${fileEnv.SYNQ_URL ?? `http://localhost:${env.PORT}`}  ${dim(`data: ${env.SYNQ_DATA_DIR}`)}`);
  run("npm", ["start"], { env });
}

// ───────────── commands ─────────────
const HELP = `${bold("synq")} — open-source attendance without RFID

  ${bold("synq demo")}              demo with fictional data at http://localhost:5173 (no server needed)
  ${bold("synq demo --share")}      built demo on port 4173 that phones on the same network can open
  ${bold("synq docker")} [up|down|reset|logs]
                         shared demo in Docker at http://localhost:8080 (reset wipes the demo data)
  ${bold("synq init")} [dir]        add SYNQ to your product (run in its folder): compose file, secrets, client, next steps
                         [--port 8090] [--url https://…] [--lang js|python] [--webhook URL] [--source local|git]
  ${bold("synq init --embedded")}   SYNQ inside your own Node server instead (same port, at /synq; no Docker)
                         [--url https://app.example.com] [--path /synq] [--port 3000]
  ${bold("synq init --cloudflare")} SYNQ inside your Cloudflare Worker (a Durable Object per organisation)
                         [--path /synq] [--timezone Europe/Madrid] [--webhook URL]
  ${bold("synq serve")} [--env f]   run SYNQ for that product without Docker (reads synq/.env)
  ${bold("synq setup")} [flags]     first-time setup of a real server (office, first admin) — see docs/deploy.md
  ${bold("synq start")}             run the real server (needs synq setup first)
  ${bold("synq build")}             build the web app
  ${bold("synq check")}             typecheck + tests
  ${bold("synq doctor")}            check this machine
  ${bold("synq update")}            pull the latest SYNQ, reinstall, rebuild, refresh the skill
  ${bold("synq skill install")} [--host claude|codex|agents|all]
  ${bold("synq skill uninstall")} [--host …]
  ${bold("synq path")}              print where SYNQ is installed

Run with: node bin/synq.mjs <command>   or   npm run synq -- <command>`;

switch (cmd) {
  case "demo":
    flag("share") ? npm("run", "demo:share") : npm("run", "dev");
    break;
  case "docker": {
    if (!has("docker")) { console.error(red("Docker is not installed. Get it at https://docs.docker.com/get-docker/")); process.exit(1); }
    const sub = args[0] ?? "up";
    if (sub === "up") { run("docker", [...COMPOSE, "up", "-d", "--build"]); console.log(`\n${green("SYNQ demo is running:")} http://localhost:8080`); }
    else if (sub === "down") run("docker", [...COMPOSE, "down"]);
    else if (sub === "reset") { run("docker", [...COMPOSE, "down", "-v"]); run("docker", [...COMPOSE, "up", "-d", "--build"]); }
    else if (sub === "logs") run("docker", [...COMPOSE, "logs", "-f", "--tail", "100"]);
    else { console.error(`Unknown: synq docker ${sub}`); process.exit(1); }
    break;
  }
  case "init": init(); break;
  case "serve": serve(); break;
  case "setup": npm("run", "setup", "--", ...args); break;
  case "start": npm("start"); break;
  case "build": npm("run", "build"); break;
  case "check": npm("run", "typecheck"); npm("test"); break;
  case "doctor": doctor(); break;
  case "update":
    run("git", ["pull", "--ff-only"]);
    npm("ci", "--no-audit", "--no-fund");
    npm("run", "build");
    skillInstall();
    break;
  case "skill":
    if (args[0] === "install") skillInstall();
    else if (args[0] === "uninstall") skillUninstall();
    else { console.error("Use: synq skill install | synq skill uninstall"); process.exit(1); }
    break;
  case "path": console.log(HOME); break;
  case "help": case "--help": case "-h": console.log(HELP); break;
  default: console.error(red(`Unknown command: ${cmd}\n`)); console.log(HELP); process.exit(1);
}
