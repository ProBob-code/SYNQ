// First-time setup: `npm run setup` (asks a few questions), or non-interactive:
//   npm run setup -- --office "Chennai office" --lat 13.0108 --lng 80.2125 --radius 250 \
//     --admin-name "Arjun Pillai" --admin-code EMP1201 --admin-email arjun.pillai@example.com
// Creates <data>/config.json (secrets) and <data>/synq.db, and prints a one-time
// link for the first IT admin to register their key. Never overwrites existing data.
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { dataDir, ensureSecrets, loadConfig } from "./config";
import { createOrg } from "./bootstrap";
import { Storage } from "./storage";
import { setTimeZone } from "@synq/core";

const argv = process.argv.slice(2);
const flag = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };

const dir = dataDir();
const secrets = ensureSecrets(dir);
const cfg = loadConfig({ dataDir: dir, ...secrets });
setTimeZone(cfg.timezone);
if (existsSync(cfg.dbFile) && new Storage(cfg.dbFile).load()) {
  console.error(`SYNQ data already exists in ${cfg.dbFile}. Setup will not overwrite it.`);
  console.error("To start again, stop the server and move that folder away first.");
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q: string, def?: string, given?: string) => {
  if (given) return given;
  if (!process.stdin.isTTY) { if (def !== undefined) return def; throw new Error(`Missing --${q}`); }
  const a = (await rl.question(`${q}${def ? ` [${def}]` : ""}: `)).trim();
  return a || def || "";
};

console.log("\nSYNQ — pilot setup\n");
const officeName = await ask("Office name", "Chennai office", flag("office"));
const adminName = await ask("First IT admin — full name", undefined, flag("admin-name"));
const adminCode = await ask("First IT admin — employee code", undefined, flag("admin-code"));
const adminEmail = await ask("First IT admin — company email", undefined, flag("admin-email"));
rl.close();

const lat = Number(flag("lat")), lng = Number(flag("lng")), radiusM = Number(flag("radius") ?? 250);
const geo = Number.isFinite(lat) && Number.isFinite(lng) && flag("lat") && flag("lng") ? { lat, lng, radiusM } : undefined;
const { adminLink } = createOrg(cfg, { officeName, geo, admin: { name: adminName, code: adminCode, email: adminEmail } });

console.log(`
Done. Data folder: ${cfg.dataDir}   (back up config.json and synq.db; keep them private)

1. Start the server:            npm start
2. ${adminName} opens this link on the computer they will use (valid 24 hours, one use),
   and unlocks with Windows Hello / Touch ID / the phone — that registers their sign-in key:

     ${adminLink}

${geo ? "" : "   Office location not set yet: scans are not checked against a location until IT sets it\n   (Admin → Offices & locations → “Use my current location” while standing in the office).\n"}3. Then, in SYNQ → Admin: import the pilot team, register phones, add holidays,
   projects and opening leave balances (see docs/pilot-runbook.md).

Integration token (your product's backend: /api/v1/integration and /metrics — see docs/integrate.md):
     ${secrets.integrationToken}
Webhook signing secret:
     ${secrets.webhookSecret}
Skills API token (give only to the team running your skills platform):
     ${secrets.skillmapToken}
`);
