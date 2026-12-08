# Add SYNQ to your product

SYNQ runs as a small service next to your product, the same way you would run Postgres or Redis. Your product keeps its own users and sign-in, and SYNQ provides the attendance part:

- phone check-in and check-out (passkey unlock plus GPS), breaks and forgotten check-outs;
- the monthly hours balance, leave, and month close;
- the employee, manager and HR screens;
- monitoring.

Your backend talks to SYNQ over a small HTTP API with one token.

```
 your product ───────────── server-to-server (Bearer token) ─────────────▶ SYNQ
   │  sync users · get sign-in links · read presence/attendance              │
   │                                                                          │
   ◀──────────────── signed webhooks (attendance.checked_in, …) ─────────────┘
   │
 user's browser ── "Attendance" link ──▶ one-time sign-in link ──▶ SYNQ screens
 user's phone   ─────────────── passkey + GPS check-in ─────────────▶ SYNQ
```

## Before you start: three things to know

1. **One SYNQ serves one organisation.** SYNQ has a single set of people, offices and rules.
   - If your product has one customer, or is your own company's tool, run one SYNQ.
   - If your product serves many separate customers (tenants), run **one SYNQ per customer**. On Cloudflare Workers that is built in: each customer is its own Durable Object ([below](#or-synq-inside-your-cloudflare-worker)). Elsewhere, give each customer their own `synq/.env` and URL, and store each customer's SYNQ URL and token next to that customer.
   - Several organisations inside one SYNQ database is not supported.
2. **SYNQ needs a manager for each person.** The manager approves each new phone and each month's hours. If your product has roles but no "reports to" field, send one approver (an owner or office manager) as everyone's `manager`.
3. **Your backend must be able to reach SYNQ.** Use a public HTTPS name in production, for example `attendance.example.com`.
   - Some serverless platforms only allow calls to public addresses. Cloudflare Workers with `global_fetch_strictly_public` is one, so `localhost` or a private IP works in development but not once deployed. With SYNQ inside your Worker this does not apply: your backend reaches SYNQ through its Durable Object.
   - SYNQ must also be able to reach your webhook URL.

## 1. Three commands

```bash
git clone https://github.com/ProBob-code/SYNQ.git ~/synq && cd ~/synq && npm ci && npm run build
cd ~/code/your-product
node ~/synq/bin/synq.mjs init                      # writes ./synq/ (see below)
docker compose -f synq/docker-compose.yml up -d --build     # or: node ~/synq/bin/synq.mjs serve
```

`synq init` adds a `synq/` folder to your project:

| File | What it is |
|---|---|
| `synq/.env` | Settings plus freshly generated secrets: `SYNQ_INTEGRATION_TOKEN`, `SYNQ_WEBHOOK_SECRET`, the session secret. It is git-ignored, and `init` also adds it to your `.gitignore`. |
| `synq/docker-compose.yml` | SYNQ as one container with a volume for its database and a health check. |
| `synq/synq.mjs` and/or `synq/synq_client.py` | A dependency-free client for your backend. |
| `synq/README.md` | The next steps, written for your stack. |

On first start, SYNQ creates the organisation, an office and a first admin from `synq/.env`. Then it prints a one-time link to register the admin's phone. Open `http://localhost:8090` to see it.

Useful `init` flags:

| Flag | What it does |
|---|---|
| `--url https://attendance.example.com` | The public address of SYNQ. Phones need HTTPS for passkeys; `localhost` is fine for development. |
| `--webhook http://host.docker.internal:3000/hooks/synq` | Where SYNQ POSTs events. From inside Docker, your app on the same machine is `host.docker.internal`, not `localhost`. |
| `--embed https://app.example.com` | Lets your product show SYNQ screens in an `<iframe>`. |
| `--lang js` or `--lang python` | Which client to copy. Detected by default. |
| `--source git` | Build the image from GitHub instead of your local checkout. |
| `--port 8090` | Choose the port. |
| `--office "HQ"` | Name the first office. |
| `--admin-code u-1` | Make the first admin one of your users. |

### Or: SYNQ inside your own Node server

If your product runs on Node (22.13 or newer), SYNQ can live **inside** it instead of next to it, with
no second port, container or domain. SYNQ answers under `/synq` on your own address, behind your own HTTPS.

```bash
node ~/synq/bin/synq.mjs init --embedded --url https://app.example.com
```

This copies SYNQ into `synq/server/`: one file, `synq-server.mjs`, with no dependencies, plus its web
app and TypeScript types. It also writes `synq/.env` and the client. Then mount it:

```js
import { createSynqServer, readSynqEnv } from "./synq/server/synq-server.mjs";

const synq = await createSynqServer({ ...readSynqEnv("synq/.env"), dataDir: "synq/data" });

app.use(synq.handle);                    // Express / Connect / node:http: answers /synq/*, passes the rest on
// fetch-style servers (Hono, Next.js route handlers, Bun, Deno): return synq.fetch(request)

const api = createSynq({ url: synq.url, token: synq.integrationToken });   // the same four calls as below
```

- **Separate from your product.** SYNQ's cookies stay on `/synq`, and its security headers only go on its own pages.
- **Leaves your process alone.** It never reads your environment variables and never changes your process's time zone.
- **Keeps your process quiet.** Its one-minute job timer never keeps your process alive.
- **One SYNQ per process.** That means one organisation per process.
- **Back up `synq/data/`.** SYNQ also keeps nightly copies in `synq/data/backups/`.
- **Updating:** run `synq update`, then `synq init --embedded --force --rebuild`. This replaces `synq/server/` and keeps your `.env` and data.

| `init --embedded` option | Use it to |
|---|---|
| `--url https://app.example.com` | Your product's public address. Phones need HTTPS. |
| `--path /synq` | Serve SYNQ under another path. |
| `--webhook https://app.example.com/hooks/synq` | Send events to a route of your own. |
| `--office`, `--admin-code` | The same as above. |

### Or: SYNQ inside your Cloudflare Worker

If your product runs on Cloudflare Workers (including Next.js through OpenNext), SYNQ can live inside
your Worker. Each organisation is a **Durable Object** with its own SQLite data, so a product with many
customers gets one SYNQ per customer, kept apart.

```bash
node ~/synq/bin/synq.mjs init --cloudflare --timezone Europe/Madrid
```

This copies SYNQ into `synq/worker/`: one file, `synq-worker.mjs`, with its web app built in, plus
TypeScript types and the client. There is no secrets file: each organisation generates its secrets
once and keeps them in its Durable Object. Add the Durable Object to `wrangler.jsonc`:

```jsonc
"compatibility_flags": ["nodejs_compat"],
"durable_objects": { "bindings": [{ "name": "SYNQ", "class_name": "SynqOrg" }] },
"migrations": [{ "tag": "synq-v1", "new_sqlite_classes": ["SynqOrg"] }]
```

Then route to it from your Worker, and use the client from your backend:

```js
// Your Worker entry:
import { SynqOrg, synqFetch } from "./synq/worker/synq-worker.mjs";
// Your backend code: synq-route.mjs has the same helpers without Workers-only imports,
// so it also loads where a framework runs your code in Node (the Next.js build does).
import { synqInfo, synqDirectFetch } from "./synq/worker/synq-route.mjs";
import { createSynq } from "./synq/synq.mjs";
export { SynqOrg };

// Where a customer's SYNQ lives. The router only needs this; SYNQ remembers the rest.
const route = (customerId, origin) => ({ org: customerId, basePath: `/synq/${customerId}`, origin });

export default {
  async fetch(request, env, ctx) {
    const id = new URL(request.url).pathname.match(/^\/synq\/([\w-]{1,64})(\/|$)/)?.[1];
    const synq = id && (await synqFetch(request, env.SYNQ, route(id, "https://app.example.com")));
    return synq || yourApp.fetch(request, env, ctx);
  },
};

// In your backend, with the customer id from the signed-in session:
const o = { ...route(customer.id, "https://app.example.com"), timezone: customer.timezone };
const info = await synqInfo(env.SYNQ, o);       // creates that customer's SYNQ on first use
const api = createSynq({ url: info.url, token: info.integrationToken, fetch: synqDirectFetch(env.SYNQ, o) });
```

- **Customers are kept apart.** Each has its own data, secrets, sign-in cookie path and clock, even when they share one Worker isolate.
- **Visitors cannot create organisations.** An unknown `/synq/<id>` is a 404 until your backend calls `synqInfo()` for it.
- **Your backend calls SYNQ directly.** `synqDirectFetch` goes straight to the Durable Object: no request over the internet and no URL to configure.
- **Jobs run on an alarm** every minute: auto check-out, reminders, month close.
- **Webhooks:** give `webhookUrls` in the options, and check each delivery with that organisation's `info.webhookSecret`.
- **Backups:** Durable Object storage keeps 30 days of point-in-time recovery; HR can also download a full export.
- **SYNQ on its own Worker:** `npm run build:cloudflare` also writes `wrangler.jsonc` next to the bundle. Run `npx wrangler deploy` there.

| `init --cloudflare` option | Use it to |
|---|---|
| `--timezone Europe/Madrid` | The time zone in the generated example. Per organisation, pass `timezone` to `synqInfo()`. |
| `--path /synq` | Serve SYNQ under another path. |
| `--webhook https://app.example.com/hooks/synq` | Put a webhook URL in the generated example. |

## 2. Wire it into your backend

Your backend makes four calls. Each one is a few lines with the client.

```js
import { createSynq, verifyWebhook } from "./synq/synq.mjs";
const synq = createSynq({ url: process.env.SYNQ_URL, token: process.env.SYNQ_INTEGRATION_TOKEN });

// a) Keep people in step with your users — on sign-up, profile change, leaving.
await synq.upsertPerson(user.id, { name: user.name, email: user.email, manager: user.managerId, roles: user.isManager ? ["manager"] : [] });
await synq.deactivatePerson(user.id);               // they left: access and phone removed at once

// b) An "Attendance" menu item: a one-time sign-in link, then redirect.
app.get("/attendance", async (req, res) => {
  const { url } = await synq.signInLink(req.user.id, { portal: req.user.isManager ? "manager" : "employee" });
  res.redirect(url);
});

// c) Show presence on your own dashboard (server-side: the token never reaches a browser).
const { counts, people } = await synq.presence();   // counts.in, counts["on-break"], people[].state …

// d) React to events.
app.post("/hooks/synq", express.raw({ type: "*/*" }), (req, res) => {
  const event = verifyWebhook(req.body.toString(), req.get("x-synq-signature"), process.env.SYNQ_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);
  // event.type === "attendance.checked_in" → event.data.code is your user id
  res.sendStatus(204);
});
```

**Keeping people in step.** Each person SYNQ returns has `managedBy`:
- `"integration"` for everyone your product sent;
- `"synq"` for people created inside SYNQ, such as the setup admin `synq init` makes.

To remove leavers, deactivate people with `managedBy === "integration"` who are no longer among your users, and leave the rest alone:

```js
const mine = new Set(users.map((u) => u.id));
for (const p of await synq.listPeople()) if (p.managedBy === "integration" && p.active && !mine.has(p.code)) await synq.deactivatePerson(p.code);
```

To make the setup admin one of your own users from the start, run `synq init --admin-code <their user id>`.

**TypeScript:** `synq init` also copies `synq/synq.d.mts`, so `import { createSynq } from "./synq/synq.mjs"` is fully typed with no extra setup.

Python works the same way, with the same names in snake_case: `Synq(url, token).upsert_person(...)`, `sign_in_link(...)`, `presence()` and `verify_webhook(raw, header, secret)`.

To see all of this working before you write any code, run the example product:

```bash
node ~/synq/examples/host-app/server.mjs --env synq/.env     # http://localhost:3999
```

## 3. What your users do

1. **Your user clicks "Attendance"** in your product and lands in SYNQ, already signed in.
2. **They register their phone once.** SYNQ shows a QR code, they scan it, and the phone creates a passkey.
3. **Their manager approves the phone.** The manager gets a `device.pending` event and sees it in SYNQ.
4. **From then on they check in and out on their phone,** using a fingerprint or face unlock plus GPS at the office.

Your product gets `attendance.checked_in` / `checked_out` events as these happen.

## Trust model: read this once

- **Your product decides who the user is.** A sign-in link is created only by your backend (it holds the token), works once, and expires after 60 seconds. Treat `SYNQ_INTEGRATION_TOKEN` like a database password.
- **Clocking in is never delegated.** Even with a valid sign-in, a check-in needs that person's own approved phone (a passkey bound to the device) and, where the office requires it, their GPS position. Neither your product nor a stolen session can check someone in from a laptop.
- **People are keyed by your user id** (`code`: letters, digits, `.`, `_`, `@`, `-`, up to 64 characters). Send managers before their reports.
- **Roles:** `employee` (always), `manager`, `hr`, `admin`. Only people with manager, HR or admin roles can get `portal: "manager"` links.

## API reference

Base URL: `SYNQ_URL`. Every route under `/api/v1/integration/` needs `Authorization: Bearer <SYNQ_INTEGRATION_TOKEN>`. Errors are `{ "error": "…" }` with a 4xx status. The full schema is in [integration-openapi.yaml](integration-openapi.yaml).

| Method & path | What it does |
|---|---|
| `GET /api/v1/integration/status` | Checks you are talking to the right SYNQ with the right token. Returns the version, live counts and webhook totals. |
| `PUT /api/v1/integration/people/{code}` | Creates (201) or updates (200) one person. Body fields: `name`, `email`, `title`, `office` (id or name), `manager` (code or null), `roles`, `active`, `smartphone`, `payrollId`. |
| `POST /api/v1/integration/people/sync` | `{ people: [{ code, … }] }`: up to 2000, applied in order, stopping at the first error. Returns `{ created, updated }`. |
| `GET /api/v1/integration/people` | Everyone, including `phone: none \| pending \| approved` and `managedBy: integration \| synq`. |
| `GET /api/v1/integration/people/{code}` | One person. |
| `DELETE /api/v1/integration/people/{code}` | Deactivates the person and revokes their phone. History is kept; `PUT` with `active: true` brings them back. |
| `POST /api/v1/integration/sso` | `{ code, portal?: "employee" \| "manager", path?: "/me/leave" }` returns `{ url, expiresAt }`. Redirect the browser to `url`. |
| `GET /api/v1/integration/presence` | `{ date, counts, people: [{ code, name, state, since, workedMin }] }`. `state` is one of `in`, `on-break`, `left`, `not-in`, `on-leave`, `day-off`. |
| `GET /api/v1/integration/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD[&code=]` | Daily rows (up to 92 days): `targetMin`, `workedMin`, `breakMin`, `firstIn`, `lastOut`, `autoClosed`, `leave`, `holiday`. |
| `GET /api/v1/integration/events?after=<seq>&limit=100` | `{ events, next }`. Poll with `after=next` if SYNQ cannot reach your webhook URL. |
| `POST /api/v1/integration/webhooks/test` | Sends a `ping` event to your webhook URL(s). |

Useful `path` values for sign-in links:

| Who | Paths |
|---|---|
| Employee | `/me` (today), `/me/dashboard`, `/me/month`, `/me/leave` |
| Manager | `/team/dashboard`, `/team/today`, `/team/approvals`, `/team` (month approval), `/team/leave` |
| Admin | `/admin/people`, `/admin/system` |

## Webhooks

SYNQ POSTs each event as JSON to every URL in `SYNQ_WEBHOOK_URL` (comma-separated):

```http
POST /hooks/synq
Content-Type: application/json
X-SYNQ-Event: attendance.checked_in
X-SYNQ-Delivery: evt_m4x1k2_17
X-SYNQ-Signature: t=1765100000,v1=5f2c…

{"seq":17,"id":"evt_m4x1k2_17","type":"attendance.checked_in","at":1765100000000,"data":{"code":"u-42","kind":"in","source":"phone","office":"o1",…}}
```

**Checking the signature:**

1. Compute `HMAC-SHA256(SYNQ_WEBHOOK_SECRET, "<t>.<raw body>")` as hex.
2. Compare it with `v1` in constant time.
3. Reject the event if `t` is more than 5 minutes old.

The clients' `verifyWebhook` / `verify_webhook` do all of this. Always check the signature on the **raw** body, before any JSON parsing.

**Delivery:**

- Any 2xx answer counts as delivered.
- After a failure, SYNQ retries after 5 s, 30 s, 2 min and 10 min, then gives up. Each attempt has a 10 s timeout.
- An event can arrive more than once, so de-duplicate by `id`.
- The admin **System** page shows recent deliveries and failures.

**Event types:**

| Area | Events |
|---|---|
| Attendance | `attendance.checked_in`, `attendance.checked_out`, `attendance.auto_closed` (a forgotten check-out closed by SYNQ), `attendance.voided` |
| Leave | `leave.requested`, `leave.approved`, `leave.rejected`, `leave.cancelled` |
| Phones | `device.pending` (a phone is waiting for its manager), `device.approved`, `device.revoked` |
| Location | `location.exception` (a check-in from outside the office was refused or flagged), `location.decided` |
| Month | `month.submitted`, `month.approved`, `month.locked`, `month.sent` |
| People | `person.created`, `person.updated`, `person.deactivated`, `person.reactivated` |
| Test | `ping` |

Events carry codes, times and states. They never contain keys or GPS coordinates. The event feed keeps the last 1000 events in memory and starts again from 1 after a restart, so use webhooks for anything you must not miss and treat `seq` as per-process.

## Monitoring

| Endpoint | Use |
|---|---|
| `GET /api/health` | `{"ok":true,…}` with uptime; returns 503 if the database is unreadable. Point your uptime checker or load balancer here. The compose file already uses it as the container health check. |
| `GET /metrics` | Prometheus text. Needs the integration token as a bearer token, or set `SYNQ_METRICS_PUBLIC=1` on a private network. Metrics include `synq_up`, `synq_present_now`, `synq_on_break_now`, `synq_checkins_today`, `synq_auto_closed_today`, `synq_devices_pending`, `synq_leave_pending`, `synq_webhook_deliveries_total{result}`, `synq_job_last_run_timestamp_seconds{job}`, `synq_last_backup_timestamp_seconds` and `synq_db_bytes`. |
| Admin → **System** | For admins and HR in SYNQ. Shows health, live counts, scheduled jobs, backups, webhook deliveries and the integration settings. |

A minimal Prometheus scrape job:

```yaml
- job_name: synq
  bearer_token: <SYNQ_INTEGRATION_TOKEN>
  static_configs: [{ targets: ["synq:8080"] }]
```

## Embedding SYNQ screens

Set `SYNQ_EMBED_ORIGINS=https://app.example.com` and SYNQ allows that origin to frame it. It sends a CSP `frame-ancestors` header and drops `X-Frame-Options`. Then:

```html
<iframe src="<url from synq.signInLink(code, { path: '/me' })>" style="width:100%;height:800px;border:0"></iframe>
```

When your product and SYNQ are on different sites, browsers only keep the session cookie inside the frame over **HTTPS**. SYNQ then marks the cookie `SameSite=None; Secure`. For phone check-in, open SYNQ directly rather than in a frame, because passkeys and GPS work best at the top level.

## Settings (`synq/.env`)

| Variable | Meaning |
|---|---|
| `SYNQ_URL` / `SYNQ_ORIGIN` | Where SYNQ is reached. Passkeys are bound to this origin's host. |
| `SYNQ_INTEGRATION_TOKEN` | Token your backend uses for the API and `/metrics`. |
| `SYNQ_WEBHOOK_URL`, `SYNQ_WEBHOOK_SECRET` | Where events are sent, and the secret they are signed with. |
| `SYNQ_EMBED_ORIGINS` | Origins allowed to show SYNQ in an iframe. |
| `SYNQ_METRICS_PUBLIC` | `1` serves `/metrics` without a token. |
| `SYNQ_AUTO_SETUP` | `1` creates the org, office and first admin on first start. |
| `SYNQ_OFFICE_NAME`, `SYNQ_OFFICE_LAT`, `SYNQ_OFFICE_LNG`, `SYNQ_OFFICE_RADIUS` | The first office and its geofence. You can also set them later in Admin → Offices. |
| `SYNQ_ADMIN_CODE`, `SYNQ_ADMIN_NAME`, `SYNQ_ADMIN_EMAIL` | The first admin. |
| `SYNQ_TIMEZONE` (or `TZ`) | The office time zone (e.g. `Europe/Madrid`), used for days, months and jobs. |
| `SYNQ_DATA_DIR`, `SYNQ_BACKUP_DIR`, `SYNQ_BACKUP_KEEP_DAYS` | Where the database and the nightly backups live. |

## Going to production

- **Put SYNQ behind HTTPS** on its own host name, for example `attendance.example.com`. Phones need HTTPS for passkeys. [deploy.md](deploy.md) has nginx and systemd recipes.
- **Keep the token server-side and rotate it** by changing `synq/.env` and restarting. Sign-in links already handed out expire within 60 seconds anyway.
- **Back up the `synq-data` volume.** SYNQ also writes a nightly copy to `SYNQ_BACKUP_DIR`.
- **Test the whole path before go-live:** `npm run test:e2e` in the SYNQ checkout starts a real SYNQ and a sample product and checks sign-in, phone registration, check-in, webhooks, metrics and a restart.
