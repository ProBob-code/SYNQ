// Full end-to-end test with real processes, the way a product team would use SYNQ:
//
//   1. `synq init` in a fresh "product" folder        (generated .env, compose file, client)
//   2. `synq serve` starts SYNQ (auto-setup, real HTTP, real SQLite)   — or --external: already running (Docker)
//                                                                       — or --embedded: inside the product's server
//   3. the example product (examples/host-app) syncs its users and receives webhooks
//   4. a "browser" opens Attendance through the product (one-time SSO link)
//   5. a "phone" (software passkey) registers; the manager approves it with the pairing code
//   6. the phone checks in; the product sees presence + a signed webhook
//   7. monitoring: /api/health, /metrics, the admin System page
//   8. SYNQ restarts: data survives, no second auto-setup
//
// Run: npm run test:e2e        Embedded: npm run test:e2e -- --embedded        Docker: see .github/workflows/ci.yml (job "e2e-docker")
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { clockChallenge, type ClockRecord } from "@synq/core";
import { SoftKey } from "../softkey";
import { signPayload } from "../../src/webhooks";

const ROOT = resolve(import.meta.dirname, "../../../..");
const CLI = join(ROOT, "bin", "synq.mjs");
const external = process.argv.includes("--external");
const embedded = process.argv.includes("--embedded");
const WIN = process.platform === "win32";

let failures = 0;
const results: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  results.push(`${ok ? "✓" : "✗"} ${name}${ok || !detail ? "" : ` — ${detail}`}`);
  console.log(results[results.length - 1]);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => Promise<T | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  let last: unknown;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (err) { last = err; }
    if (Date.now() > end) throw new Error(`timed out: ${what}${last ? ` (${(last as Error).message})` : ""}`);
    await sleep(400);
  }
}
const parseEnv = (file: string) => Object.fromEntries(readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean).map((m) => [m![1], m![2]]));
const port = () => 20000 + Math.floor(Math.random() * 20000);

const procs: ChildProcess[] = [];
const logs: { name: string; log: () => string }[] = [];
function start(name: string, args: string[], env: Record<string, string> = {}) {
  const p = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: !WIN });
  let log = "";
  p.stdout!.on("data", (d) => (log += d));
  p.stderr!.on("data", (d) => (log += d));
  procs.push(p);
  logs.push({ name, log: () => log });
  return { proc: p, log: () => log, name };
}
function stop(p: ChildProcess) {
  if (p.exitCode !== null || !p.pid) return;
  if (WIN) spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" });
  else try { process.kill(-p.pid, "SIGTERM"); } catch { p.kill("SIGTERM"); }
}
const stopAll = () => procs.forEach(stop);
process.on("exit", stopAll);

// ── a tiny cookie-keeping HTTP client ──
async function http(method: string, url: string, opts: { body?: unknown; cookie?: string; token?: string; origin?: string; redirect?: "manual" } = {}) {
  const r = await fetch(url, {
    method, redirect: opts.redirect ?? "follow",
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.origin ? { origin: opts.origin } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  const set = r.headers.get("set-cookie");
  return { status: r.status, json, text, location: r.headers.get("location"), cookie: set ? set.split(";")[0] : undefined };
}

async function main() {
  // ── 1. synq init in a fresh product folder ──
  let envFile: string;
  const hostPort = Number(process.env.HOST_APP_PORT ?? port());
  if (external) {
    envFile = resolve(process.env.E2E_ENV ?? "synq/.env");
  } else {
    const product = mkdtempSync(join(tmpdir(), "synq-e2e-product-"));
    writeFileSync(join(product, "package.json"), JSON.stringify({ name: "acme-workspace" }));
    const synqPort = port();
    const hook = `http://127.0.0.1:${hostPort}/hooks/synq`;
    const init = embedded
      ? spawnSync(process.execPath, [CLI, "init", product, "--embedded", "--rebuild", "--url", `http://localhost:${hostPort}`, "--webhook", hook, "--office", "Acme HQ"], { encoding: "utf8" })
      : spawnSync(process.execPath, [CLI, "init", product, "--port", String(synqPort), "--webhook", hook, "--office", "Acme HQ"], { encoding: "utf8" });
    envFile = join(product, "synq", ".env");
    const files = embedded
      ? ["synq/.env", "synq/server/synq-server.mjs", "synq/server/synq-server.d.mts", "synq/server/web/index.html", "synq/synq.mjs", "synq/synq.d.mts", "synq/README.md"]
      : ["synq/.env", "synq/docker-compose.yml", "synq/synq.mjs", "synq/synq.d.mts", "synq/README.md"];
    check(embedded ? "synq init --embedded copies SYNQ (one file + web app), .env, client and README" : "synq init writes .env, compose file, client and README",
      init.status === 0 && files.every((f) => { try { readFileSync(join(product, f)); return true; } catch { return false; } }), init.stderr);
    check("synq init git-ignores the secrets", /^synq\/\.env$/m.test(readFileSync(join(product, ".gitignore"), "utf8")));
  }
  const env = parseEnv(envFile);
  const SYNQ = env.SYNQ_URL;
  const ORIGIN = new URL(SYNQ).origin; // what a browser sends as Origin (no path)
  const TOKEN = env.SYNQ_INTEGRATION_TOKEN;
  const ADMIN = env.SYNQ_ADMIN_CODE || "admin";

  // ── 2. SYNQ (embedded: the product's own server is SYNQ's server) ──
  const hostArgs = () => [join(ROOT, "examples", "host-app", "server.mjs"), "--env", envFile, ...(embedded ? ["--embedded"] : [])];
  let host = embedded ? start("host-app", hostArgs(), { HOST_APP_PORT: String(hostPort) }) : null;
  let synq = external ? null : embedded ? host : start("synq", [CLI, "serve", "--env", envFile]);
  await until("SYNQ /api/health", async () => (await http("GET", `${SYNQ}/api/health`)).json?.ok, 180_000);
  check(embedded ? "SYNQ starts inside the product's server and /synq/api/health is ok" : "SYNQ starts and /api/health is ok", true);
  if (synq) check("first start creates the organisation from synq/.env", /first start: created "Acme HQ"/.test(synq.log()), synq.log().slice(-500));
  if (embedded) {
    const home = await http("GET", `http://127.0.0.1:${hostPort}/`);
    const page = await http("GET", `${SYNQ}/`);
    check("the product keeps its own pages; SYNQ's app is at /synq/", /Acme Workspace/.test(home.text) && /id="root"/.test(page.text));
  }

  // ── 3. the product ──
  host ??= start("host-app", hostArgs(), { HOST_APP_PORT: String(hostPort) });
  const HOST = `http://127.0.0.1:${hostPort}`;
  await until("product synced its users", async () => /Synced users to SYNQ/.test(host.log()), 60_000);
  const people = (await http("GET", `${SYNQ}/api/v1/integration/people`, { token: TOKEN })).json.people as any[];
  check("the product's users are in SYNQ, with their manager", people.some((p) => p.code === "acme-2" && p.manager === "acme-1") && people.some((p) => p.code === "acme-1" && p.roles.includes("manager")));
  check("the integration API refuses a wrong token", (await http("GET", `${SYNQ}/api/v1/integration/people`, { token: "nope" })).status === 401);

  // ── 4. Attendance link through the product → signed in to SYNQ ──
  const hop1 = await http("GET", `${HOST}/attendance?user=acme-1`, { redirect: "manual" });
  const hop2 = await http("GET", hop1.location!, { redirect: "manual" });
  const mgrCookie = hop2.cookie!;
  const mgrState = await http("GET", `${SYNQ}/api/state`, { cookie: mgrCookie });
  check("\"Attendance\" in the product signs the manager in to SYNQ (one-time link)", hop1.status === 302 && hop2.status === 302 && mgrState.json?.portal === "manager" && mgrState.json?.user?.code === "acme-1", `${hop1.status} ${hop2.status} ${mgrState.status}`);
  check("the sign-in link cannot be used twice", (await http("GET", hop1.location!, { redirect: "manual" })).status === 410);

  // ── 5. Dev registers a phone; Maya approves it ──
  const phone = new SoftKey(ORIGIN, new URL(SYNQ).hostname);
  const o = await http("POST", `${SYNQ}/api/portal/register/options`, { body: { employeeCode: "acme-2" }, origin: ORIGIN });
  const reg = await http("POST", `${SYNQ}/api/portal/register/verify`, { body: { challengeId: o.json.challengeId, response: phone.register(o.json.options), label: "Pixel 9 · Chrome", details: { model: "Pixel 9", os: "Android 15" } }, origin: ORIGIN });
  check("a phone registers with the employee code and waits for approval", reg.json?.pending === true && /^\d{6}$/.test(reg.json?.pairingCode ?? ""), reg.text);
  const view = (await http("GET", `${SYNQ}/api/state`, { cookie: mgrCookie })).json.view;
  const dev = view.devices.find((d: any) => !d.approvedAt);
  const approve = await http("POST", `${SYNQ}/api/call/decideDevice`, { body: { args: [dev.id, true, "", reg.json.pairingCode] }, cookie: mgrCookie, origin: ORIGIN });
  check("the manager approves it with the code from the phone", approve.status === 200, approve.text);

  // ── 6. check in from the phone ──
  const record: ClockRecord = { v: 1, credentialId: phone.id, intent: "in", at: Date.now(), clock: "synced", nonce: `e2e-${Date.now()}` };
  const sync = await http("POST", `${SYNQ}/api/clock/sync`, { body: { items: [{ record, response: phone.authenticate({ challenge: clockChallenge(record) }) }] }, origin: ORIGIN });
  check("the phone checks in (signed by its passkey)", sync.json?.results?.[0]?.status === "ok", sync.text);
  const forged = { ...record, nonce: `e2e-forged-${Date.now()}`, at: Date.now() - 3600_000 };
  const bad = await http("POST", `${SYNQ}/api/clock/sync`, { body: { items: [{ record: forged, response: phone.authenticate({ challenge: clockChallenge(record) }) }] }, origin: ORIGIN });
  check("a record changed after signing is refused", bad.json?.results?.[0]?.status === "refused");

  const presence = await until("presence shows Dev in", async () => { const p = (await http("GET", `${HOST}/api/presence`)).json; return p?.people?.find((x: any) => x.code === "acme-2" && x.state === "in") && p; });
  check("the product's dashboard shows who is in (via SYNQ presence)", presence.counts.in >= 1);
  const evts = await until("webhook for the check-in", async () => { const e = (await http("GET", `${HOST}/api/events`)).json as any[]; return e.some((x) => x.type === "attendance.checked_in" && x.data.code === "acme-2") && e; }, 30_000);
  check("the product receives signed webhooks (person.created, device.pending, device.approved, attendance.checked_in)",
    ["person.created", "device.pending", "device.approved", "attendance.checked_in"].every((t) => evts.some((x) => x.type === t)), evts.map((x) => x.type).join(","));
  const forgedHook = await http("POST", `${HOST}/hooks/synq`, { body: { type: "attendance.checked_in", data: {} } });
  check("the product rejects an unsigned webhook", forgedHook.status === 401);

  // ── 7. monitoring ──
  const metrics = await http("GET", `${SYNQ}/metrics`, { token: TOKEN });
  check("/metrics reports live numbers (Prometheus)", metrics.status === 200 && /^synq_present_now 1$/m.test(metrics.text) && /^synq_people_active 4$/m.test(metrics.text), metrics.text.slice(0, 300));
  check("/metrics needs the token", (await http("GET", `${SYNQ}/metrics`)).status === 401);
  const adminLink = (await http("POST", `${SYNQ}/api/v1/integration/sso`, { body: { code: ADMIN, portal: "manager" }, token: TOKEN })).json.url;
  const adminCookie = (await http("GET", adminLink, { redirect: "manual" })).cookie!;
  const sys = await http("GET", `${SYNQ}/api/admin/system`, { cookie: adminCookie });
  check("the admin System page has jobs, webhooks and counts", sys.status === 200 && sys.json.counts.presentNow === 1 && sys.json.integration.webhooks.delivered >= 4 && Object.keys(sys.json.jobs).length > 0, sys.text.slice(0, 300));
  check("the System page is refused to a manager without admin/HR", (await http("GET", `${SYNQ}/api/admin/system`, { cookie: mgrCookie })).status === 403);

  // ── the Python client against the same server ──
  const py = ["python3", "python"].find((b) => spawnSync(b, ["--version"], { stdio: "ignore" }).status === 0);
  if (py) {
    const body = JSON.stringify({ id: "evt_py", type: "ping", data: {} });
    const script = [
      "import os, sys",
      "sys.path.insert(0, os.environ['SDK'])",
      "from synq_client import Synq, SynqError, verify_webhook",
      "s = Synq(os.environ['SYNQ_URL'], os.environ['TOKEN'])",
      "assert s.status()['ok']",
      "p = s.upsert_person('py-1', name='Py Person', manager='acme-1')",
      "assert p['manager'] == 'acme-1', p",
      "assert any(x['code'] == 'acme-2' and x['state'] == 'in' for x in s.presence()['people'])",
      "assert s.sign_in_link('acme-2')['url'].startswith(os.environ['SYNQ_URL'])",
      "assert verify_webhook(os.environ['BODY'], os.environ['SIG'], os.environ['SECRET'])['id'] == 'evt_py'",
      "assert verify_webhook(os.environ['BODY'], os.environ['SIG'], 'wrong') is None",
      "try:",
      "    Synq(os.environ['SYNQ_URL'], 'bad').status(); raise SystemExit('no error')",
      "except SynqError as e:",
      "    assert e.status == 401",
      "s.deactivate_person('py-1')",
      "print('PY-OK')",
    ].join("\n");
    const r = spawnSync(py, ["-I", "-c", script], { encoding: "utf8", env: { ...process.env, SDK: join(ROOT, "sdk", "python"), SYNQ_URL: SYNQ, TOKEN, BODY: body, SIG: signPayload(env.SYNQ_WEBHOOK_SECRET, body), SECRET: env.SYNQ_WEBHOOK_SECRET } });
    check("the Python client works against the same SYNQ (people, presence, SSO, webhook signatures)", /PY-OK/.test(r.stdout), (r.stderr || r.stdout).slice(-600));
  } else {
    console.log("- Python not found: skipped the Python client check");
  }

  // ── 8. restart: data survives ──
  if (synq) {
    stop(synq.proc);
    await until("SYNQ stopped", async () => { try { await fetch(`${SYNQ}/api/health`); return false; } catch { return true; } }, 20_000);
    synq = embedded ? start("host-app", hostArgs(), { HOST_APP_PORT: String(hostPort) }) : start("synq", [CLI, "serve", "--env", envFile]);
  } else if (process.env.E2E_RESTART_CMD) {
    spawnSync(process.env.E2E_RESTART_CMD, { shell: true, stdio: "inherit" });
  }
  if (synq || process.env.E2E_RESTART_CMD) {
    await sleep(1500);
    await until("SYNQ back", async () => (await http("GET", `${SYNQ}/api/health`)).json?.ok, 120_000);
    const after = (await http("GET", `${SYNQ}/api/v1/integration/presence`, { token: TOKEN })).json;
    check("after a restart the data is still there (Dev still checked in)", after.people.some((x: any) => x.code === "acme-2" && x.state === "in"));
    if (synq) check("a restart does not run auto-setup again", !/first start/.test(synq.log()));
  }
}

main()
  .catch((err) => {
    failures++;
    console.error(`✗ ${(err as Error).message}`);
    for (const l of logs) console.error(`
--- ${l.name} (last output) ---
${l.log().slice(-2000)}`);
  })
  .finally(() => {
    stopAll();
    console.log(`\n${failures ? `✗ ${failures} check(s) failed` : `✓ all ${results.length} end-to-end checks passed`}`);
    process.exit(failures ? 1 : 0);
  });
