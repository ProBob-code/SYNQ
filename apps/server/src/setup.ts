// First-time setup: `npm run setup` (asks a few questions), or non-interactive:
//   npm run setup -- --office "Chennai office" --lat 13.0108 --lng 80.2125 --radius 250 \
//     --admin-name "Arjun Pillai" --admin-code EMP1201 --admin-email arjun.pillai@company.com
// Creates <data>/config.json (secrets) and <data>/synq.db, and prints a one-time
// link for the first IT admin to register their key. Never overwrites existing data.
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { createPilotDb } from "@synq/engine";
import { createSecrets, dataDir, loadConfig, loadSecrets } from "./config";
import { Storage } from "./storage";

const argv = process.argv.slice(2);
const flag = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };

const dir = dataDir();
const secrets = loadSecrets(dir) ?? createSecrets(dir);
const cfg = loadConfig({ dataDir: dir, ...secrets });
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
const officeId = officeName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 16) || "office";
const { db, enrollment } = createPilotDb({
  offices: [{ id: officeId, name: officeName, timezone: cfg.timezone, geo }],
  admin: { name: adminName, code: adminCode, email: adminEmail, officeId },
}, Date.now());

const storage = new Storage(cfg.dbFile);
storage.save(db);
storage.close();

console.log(`
Done. Data folder: ${cfg.dataDir}   (back up config.json and synq.db; keep them private)

1. Start the server:            npm start
2. ${adminName} opens this link on the computer they will use (valid 24 hours, one use),
   and unlocks with Windows Hello / Touch ID / the phone — that registers their sign-in key:

     ${cfg.origin}/#/enroll/${enrollment.token}

${geo ? "" : "   Office location not set yet: scans are not checked against a location until IT sets it\n   (Admin → Offices & locations → “Use my current location” while standing in the office).\n"}3. Then, in SYNQ → Admin: import the pilot team, register phones, add holidays,
   projects and opening leave balances (see docs/pilot-runbook.md).

Skills API token (give only to the team running your skills platform):
     ${secrets.skillmapToken}
`);
