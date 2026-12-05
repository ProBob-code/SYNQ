#!/usr/bin/env node
// synq — one command for running, deploying and extending SYNQ.
// No dependencies: only Node's standard library, so it works before `npm ci`.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WIN = process.platform === "win32";
const COMPOSE = ["compose", "-p", "synq", "-f", join(HOME, "deploy", "docker-compose.yml")];
const MIN_NODE = [22, 13];

const [cmd = "help", ...args] = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

const c = (n) => (s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s);
const bold = c(1), green = c(32), yellow = c(33), red = c(31), dim = c(2);

// On Windows, npm/docker/git are often .cmd shims that need a shell; pass one quoted
// command line instead of an argv array (Node refuses or warns on .cmd + argv).
const quote = (s) => (/^[\w@%+=:,./\\-]+$/.test(s) ? s : `"${String(s).replace(/"/g, '\\"')}"`);
const spawn = (bin, argv, o) => (WIN ? spawnSync([bin, ...argv].map(quote).join(" "), { ...o, shell: true }) : spawnSync(bin, argv, o));

function run(bin, argv, { allowFail = false } = {}) {
  const r = spawn(bin, argv, { cwd: HOME, stdio: "inherit" });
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

// ───────────── commands ─────────────
const HELP = `${bold("synq")} — open-source attendance without RFID

  ${bold("synq demo")}              demo with fictional data at http://localhost:5173 (no server needed)
  ${bold("synq demo --share")}      built demo on port 4173 that phones on the same network can open
  ${bold("synq docker")} [up|down|reset|logs]
                         shared demo in Docker at http://localhost:8080 (reset wipes the demo data)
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
