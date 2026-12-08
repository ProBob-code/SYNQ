// "Acme Workspace" — a stand-in for YOUR product, showing everything a product
// does to add SYNQ attendance: sync its users, an "Attendance" link that signs
// the user in, a live "who is in" panel, and a webhook receiver.
// No dependencies. Run it next to SYNQ:
//
//   node examples/host-app/server.mjs --env path/to/your-product/synq/.env
//
// or with SYNQ inside this server, at /synq (after `synq init --embedded`):
//
//   node examples/host-app/server.mjs --env path/to/your-product/synq/.env --embedded
//
// then open http://localhost:3999.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createSynq, verifyWebhook } from "../../sdk/js/synq.mjs";

// ── settings: from --env <synq/.env> and/or the environment ──
const argEnv = process.argv.indexOf("--env");
const fileEnv = {};
if (argEnv > 0) for (const line of readFileSync(process.argv[argEnv + 1], "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
  if (m) fileEnv[m[1]] = m[2];
}
const env = (k, d) => process.env[k] ?? fileEnv[k] ?? d;
const PORT = Number(env("HOST_APP_PORT", 3999));

// SYNQ inside this server (synq init --embedded): one port, SYNQ answers under /synq.
let embedded = null;
if (process.argv.includes("--embedded")) {
  const dir = dirname(resolve(process.argv[argEnv + 1]));
  const { createSynqServer, readSynqEnv } = await import(pathToFileURL(join(dir, "server", "synq-server.mjs")).href);
  embedded = await createSynqServer({ ...readSynqEnv(join(dir, ".env")), dataDir: join(dir, "data") });
}
const synq = embedded
  ? createSynq({ url: embedded.url, token: embedded.integrationToken })
  : createSynq({ url: env("SYNQ_URL"), token: env("SYNQ_INTEGRATION_TOKEN") });
const WEBHOOK_SECRET = embedded ? embedded.webhookSecret : env("SYNQ_WEBHOOK_SECRET");

// ── the product's own users (in a real product: your database) ──
export const USERS = [
  { id: "acme-1", name: "Maya Manager", email: "maya@acme.test", managerId: null, isManager: true },
  { id: "acme-2", name: "Dev Patel", email: "dev@acme.test", managerId: "acme-1", isManager: false },
  { id: "acme-3", name: "Sara Lee", email: "sara@acme.test", managerId: "acme-1", isManager: false },
];

/** 1. Keep SYNQ's people in step with the product's users (call on create / update / delete). */
async function syncUsers() {
  const people = USERS.map((u) => ({ code: u.id, name: u.name, email: u.email, manager: u.managerId, roles: u.isManager ? ["manager"] : [] }));
  return synq.syncPeople(people); // managers come first in USERS
}

// ── 4. events received from SYNQ ──
const events = [];

const html = (body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Acme Workspace</title><style>
body{font:15px system-ui,sans-serif;margin:0;background:#f4f6f8;color:#1b2a41}header{background:#1b2a41;color:#fff;padding:14px 24px;font-weight:600}
main{max-width:900px;margin:24px auto;padding:0 16px;display:grid;gap:16px}section{background:#fff;border-radius:12px;padding:16px 20px;box-shadow:0 1px 3px #0001}
a.btn{background:#25607a;color:#fff;padding:6px 12px;border-radius:8px;text-decoration:none;font-size:14px}td{padding:6px 10px}
.in{color:#1a7f4b}.on-break{color:#b7791f}.muted{color:#6b7785;font-size:13px}code{background:#eef2f5;padding:1px 5px;border-radius:4px}
</style></head><body><header>Acme Workspace <span class="muted" style="color:#9fb3c8">· your product, with SYNQ attendance</span></header><main>${body}</main>
<script>
async function refresh(){
  const p = await (await fetch('/api/presence')).json();
  document.getElementById('presence').innerHTML = p.people.map(x => '<tr><td>'+x.name+'</td><td class="'+x.state+'">'+x.state+'</td><td>'+Math.floor(x.workedMin/60)+' h '+(x.workedMin%60)+' m</td></tr>').join('');
  const e = await (await fetch('/api/events')).json();
  document.getElementById('events').innerHTML = e.slice(-12).reverse().map(x => '<li><code>'+x.type+'</code> '+(x.data.code||'')+'</li>').join('') || '<li class="muted">No events yet.</li>';
}
refresh(); setInterval(refresh, 3000);
</script></body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (embedded && (url.pathname === embedded.basePath || url.pathname.startsWith(`${embedded.basePath}/`))) return embedded.handle(req, res);
  try {
    // 2. "Attendance" menu item: SYNQ signs the user in — no second password.
    if (url.pathname === "/attendance") {
      const u = USERS.find((x) => x.id === url.searchParams.get("user")); // in a real product: the signed-in user
      if (!u) { res.writeHead(404).end("No such user"); return; }
      const { url: link } = await synq.signInLink(u.id, { portal: u.isManager && url.searchParams.get("as") !== "employee" ? "manager" : "employee" });
      res.writeHead(302, { location: link }).end();
      return;
    }
    // 3. Your own dashboard reads presence from SYNQ (server-side; the token never reaches the browser).
    if (url.pathname === "/api/presence") {
      const p = await synq.presence();
      const names = Object.fromEntries(USERS.map((u) => [u.id, u.name]));
      const people = p.people.filter((x) => names[x.code]).map((x) => ({ ...x, name: names[x.code] }));
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ counts: p.counts, people }));
      return;
    }
    // 4. Webhook receiver: verify the signature on the RAW body, then act on the event.
    if (url.pathname === "/hooks/synq" && req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const event = verifyWebhook(raw, req.headers["x-synq-signature"], WEBHOOK_SECRET);
      if (!event) { res.writeHead(401).end("bad signature"); return; }
      if (!events.some((e) => e.id === event.id)) events.push(event); // deliveries can repeat: de-duplicate by id
      res.writeHead(204).end();
      return;
    }
    if (url.pathname === "/api/events") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(events));
      return;
    }
    if (url.pathname === "/api/sync" && req.method === "POST") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(await syncUsers()));
      return;
    }
    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html(`
${embedded ? `<section>SYNQ runs inside this server: <a href="${embedded.basePath}/">${embedded.basePath}/</a></section>` : ""}
<section><h3 style="margin-top:0">People</h3><table>${USERS.map((u) => `<tr><td>${u.name}</td><td class="muted">${u.isManager ? "manager" : "employee"}</td>
<td><a class="btn" href="/attendance?user=${u.id}">Open Attendance as ${u.name.split(" ")[0]}</a></td></tr>`).join("")}</table>
<p class="muted">Each button is what your "Attendance" menu item does: your backend asks SYNQ for a one-time sign-in link.</p></section>
<section><h3 style="margin-top:0">Who is in right now <span class="muted">(from SYNQ, refreshes every 3 s)</span></h3><table id="presence"></table></section>
<section><h3 style="margin-top:0">Events from SYNQ <span class="muted">(signed webhooks)</span></h3><ul id="events"></ul></section>`));
      return;
    }
    res.writeHead(404).end("Not found");
  } catch (err) {
    res.writeHead(502, { "content-type": "text/plain" }).end(`SYNQ error: ${err.message}`);
  }
});

server.listen(PORT, async () => {
  console.log(`Acme Workspace on http://localhost:${PORT}  (SYNQ ${embedded ? "inside this server" : "next to it"}, at ${embedded ? embedded.url : env("SYNQ_URL")})`);
  for (let i = 0; i < 30; i++) {
    try { const r = await syncUsers(); console.log(`Synced users to SYNQ: ${r.created} created, ${r.updated} updated`); return; }
    catch (err) { if (i === 29) console.error(`Could not reach SYNQ: ${err.message}`); await new Promise((r) => setTimeout(r, 1000)); }
  }
});
