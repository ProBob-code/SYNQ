<p align="center">
  <img src="brand/synq-logo.svg" width="88" alt="SYNQ logo" />
</p>

<h1 align="center">SYNQ</h1>

<p align="center">
  <b>Open-source attendance without RFID.</b><br/>
  Staff check in by unlocking the phone they already carry.<br/>
  No card readers, no badges to lose, no biometrics stored, no per-seat fees.
</p>

<p align="center">
  <a href="https://probob-code.github.io/SYNQ/"><b>▶ Try the live demo</b></a> ·
  <a href="#get-started-in-60-seconds">Get started</a> ·
  <a href="#add-attendance-to-your-product">Add it to your product</a> ·
  <a href="docs/deploy.md">Deploy</a>
</p>

<p align="center">
  <a href="https://github.com/ProBob-code/SYNQ/actions/workflows/ci.yml?query=branch%3Amain"><img alt="CI" src="https://github.com/ProBob-code/SYNQ/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="CHANGELOG.md"><img alt="Version 0.1.0 beta" src="https://img.shields.io/badge/version-0.1.0%20beta-e0a43a"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-2fb3a6"></a>
  <a href="https://probob-code.github.io/SYNQ/"><img alt="Live demo" src="https://img.shields.io/badge/live%20demo-open-25607a"></a>
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-Node%20%2B%20SQLite-1b2a41">
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-2fb3a6"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
    <img src="docs/images/dashboard.png" alt="SYNQ team dashboard: who is in, on a break or not in yet, hours this month per person and average breaks" width="900">
  </picture>
</p>

> [!NOTE]
> **v0.1.0 beta.** Tested end to end and on every change in CI, but not yet through a full month close and payroll at a live organisation. For the first month, run it next to your current system and compare. [What's in 0.1.0](CHANGELOG.md)

## Why SYNQ

RFID attendance means buying a reader for every door, handing out cards that get lost, shared and "swiped for a friend", and still retyping hours into a timesheet at the end of the month. **SYNQ replaces all of it with a free web app you host yourself.**

| | |
|---|---|
| 📱 **Check in by phone unlock** | One button on the person's own registered phone. The phone checks the fingerprint, face or PIN itself and signs the check-in with a passkey. SYNQ never sees the biometric. |
| 🛡️ **Proxy-proof by design** | A check-in needs *that person's* approved phone *and* its unlock. One GPS reading at the tap is checked against the office; taps from elsewhere go to the manager. |
| 📶 **Works offline** | No network? The tap is signed and queued on the phone, then uploads later at its real time. |
| ⏱️ **Hours that add up** | Every break counts. An 8-hour day with no hard cut-off, and a monthly balance where long days cover short ones. Leave comes with balances and approvals. |
| ✅ **Month close and payroll** | Employee submits, manager approves, HR locks. Then a payroll upload file (SAP format today) and an Excel export. |
| 🔌 **Plugs into your product** | Run next to your app, or inside your own Node server at `/synq`, with four API calls, signed webhooks and monitoring. [How →](#add-attendance-to-your-product) |
| 🏠 **Yours to run** | One Node.js process and one SQLite file. No cloud, no telemetry, no vendor lock-in. Apache-2.0. |
| 🤖 **Built for coding agents** | Ask your agent: `/synq add to my product` or `/synq build <feature>`. The repo ships the skill and the ground rules. |

<table>
  <tr>
    <td width="33%"><img src="docs/images/phone.png" alt="Phone check-in: one button, works with no network"><br/><sub><b>The phone:</b> one button, unlocked by the phone itself, works with no network.</sub></td>
    <td width="33%"><img src="docs/images/approvals.png" alt="Manager approvals for check-ins away from the office"><br/><sub><b>Approvals:</b> new phones and check-ins away from the office, with the distance.</sub></td>
    <td width="33%"><img src="docs/images/system.png" alt="Admin System page: jobs, webhooks, server health"><br/><sub><b>System:</b> jobs, backups, webhook deliveries and health, at a glance.</sub></td>
  </tr>
</table>

<details>
<summary><b>How it works: one tap, from phone to payroll</b></summary>

```mermaid
sequenceDiagram
    participant P as Staff phone
    participant S as SYNQ (your server)
    participant M as Manager
    P->>P: Tap "Check in" and unlock (fingerprint / face / PIN, checked by the phone)
    P->>S: Check-in signed by the phone's passkey + one GPS reading
    S->>S: Verify signature, person, approved phone, office radius
    alt at the office
        S-->>P: Recorded ✓
    else away or location off
        S->>M: Waiting for approval, with the distance
    end
    Note over S: Hours, breaks and the monthly balance update live.<br/>Month end: employee submits → manager approves → HR locks → payroll file.
```

</details>

<details>
<summary><b>RFID vs SYNQ, and the honest limits</b></summary>

| | RFID card system | SYNQ |
|---|---|---|
| Hardware at each door | Reader + wiring + maintenance | None — staff phones (an optional tablet if you want a lobby screen) |
| Buddy punching | Hand your card to a friend | Needs the person's own approved phone **and** its unlock |
| Lost / forgotten card | Re-issue, manual fix | Nothing to lose; offline taps still count |
| Breaks and real hours | Usually first-in / last-out only | Every break, live, per person |
| Timesheets and month close | Exported, fixed and retyped | Filled automatically; approve once a month |
| Biometric data | Some systems store fingerprints | **Never** received or stored |
| Cost | Hardware + licences per seat | Free (Apache-2.0); your own server |
| Extend it | Vendor roadmap | Fork it, or ask your coding agent: `/synq build …` |

**Honest limits.** SYNQ needs staff to have a smartphone (people without one
are marked as such, and their manager records their time). A fake-GPS app on a
person's *own* phone cannot be fully detected — only a physical door lock stops
a determined proxy. See [the known limits](docs/pilot-runbook.md#known-limits-say-them-up-front).

</details>

## Get started in 60 seconds

**1. Just look:** open the **[live demo](https://probob-code.github.io/SYNQ/)**. It runs entirely in your browser with fictional data. Sign in with the *Daniel (manager)* button, then try **Phone demo** in the menu.

**2. Run it on your machine** (needs [Node.js 22.13+](https://nodejs.org)):

```bash
git clone https://github.com/ProBob-code/SYNQ.git && cd SYNQ && npm ci && npm run synq -- demo
```

**3. Use it for real:** [add it to your product](#add-attendance-to-your-product), or [deploy it for your office](#run-it-for-real) with Docker, Linux or Windows.

## Install

You need [Node.js 22.13+](https://nodejs.org) and [Git](https://git-scm.com). Docker is optional.

**macOS / Linux**

```bash
git clone https://github.com/ProBob-code/SYNQ.git ~/synq && cd ~/synq && ./install.sh
```

**Windows (PowerShell)**

```powershell
git clone https://github.com/ProBob-code/SYNQ.git $HOME\synq; cd $HOME\synq; .\install.ps1
```

The installer installs dependencies, builds the web app and installs the
**`/synq` skill** for your coding agents. Then:

```bash
npm run synq -- demo        # demo with fictional data → http://localhost:5173
```

<details>
<summary><b>One-liner without cloning, or Docker only</b></summary>

**One-liner without cloning first** (clones into `~/synq`, or `$SYNQ_HOME`):

```bash
curl -fsSL https://raw.githubusercontent.com/ProBob-code/SYNQ/main/install.sh | bash        # macOS / Linux
```

```powershell
irm https://raw.githubusercontent.com/ProBob-code/SYNQ/main/install.ps1 | iex                # Windows
```

**Docker only** (no Node needed): `git clone https://github.com/ProBob-code/SYNQ.git && cd SYNQ && docker compose -p synq -f deploy/docker-compose.yml up -d --build` → http://localhost:8080

</details>

<details>
<summary><b>Use it from your AI coding agent: <code>/synq</code></b></summary>

The installer adds a `synq` skill (standard `SKILL.md` format) to
**Claude Code** (`~/.claude/skills/synq`) and, if it is installed, **Codex**
(`~/.codex/skills/synq`). Other tools that read Agent Skills can use
`node bin/synq.mjs skill install --host agents` (`~/.agents/skills/synq`).

| Type | What happens |
|---|---|
| `/synq` | Checks your install and shows what you can do |
| `/synq demo` | Starts the demo and walks you through it |
| `/synq docker` | Runs the shared demo in Docker |
| `/synq add to my product` | Runs `synq init` in your project and wires the sync, the Attendance link and the webhook into your code |
| `/synq setup` | Guides a real deployment for your office: HTTPS name, office location, first admin |
| `/synq build <feature>` | Adds a feature the SYNQ way — rule, role check, audit, UI and tests — e.g. `/synq build Slack notifications` |
| `/synq update` | Pulls the latest SYNQ, rebuilds, refreshes the skill |
| `/synq contribute` | Branches, commits and opens a PR to this repo from your fork |

In Codex, mention the skill with `$synq` or pick it from `/skills`. ChatGPT
in the browser cannot run local commands, so it cannot run the skill; use the
CLI below instead.

</details>

## Add attendance to your product

Already have a product, such as an HR tool, an intranet, a field-service app or a SaaS for your customers? SYNQ can be its attendance system. SYNQ runs as a small service **next to** your product, the way Postgres or Redis does. If your product runs on Node, SYNQ can also run **inside** your own server, at `/synq`, with no extra port or container. Your product keeps its own users and sign-in, and SYNQ brings the rest:

- phone check-in;
- breaks and hours;
- leave and month close;
- the employee and manager screens;
- monitoring.

Your backend talks to it over HTTP with one token.

```
 your product ──── people sync · sign-in links · presence ────▶ SYNQ ◀──── staff phones (passkey + GPS)
      ▲                                                          │
      └────────────── signed webhooks: attendance.checked_in … ──┘
```

> **Good to know.** One SYNQ serves one organisation; a product with many separate customers runs one SYNQ per customer (built in on Cloudflare: one Durable Object each). Each person needs a manager to approve their phone. In production SYNQ needs a public HTTPS name your backend can reach. Details: [Before you start](docs/integrate.md#before-you-start-three-things-to-know).

**Three steps:** run `synq init` in your product, start SYNQ, then make four calls from your backend. Open each part below.

<details>
<summary><b>1. Set it up (3 commands)</b></summary>

```bash
# once: get SYNQ
git clone https://github.com/ProBob-code/SYNQ.git ~/synq && cd ~/synq && npm ci && npm run build

# in YOUR product's folder
node ~/synq/bin/synq.mjs init --webhook http://host.docker.internal:3000/hooks/synq

# start SYNQ next to your product
docker compose -f synq/docker-compose.yml up -d --build      # or, without Docker: node ~/synq/bin/synq.mjs serve
```

On Windows, use `$HOME\synq` instead of `~/synq`.

`synq init` writes a `synq/` folder into your product:

| File | What it is |
|---|---|
| `synq/.env` | Settings and freshly generated secrets (integration token, webhook secret, session secret). It is git-ignored, and `init` also adds it to your `.gitignore`. |
| `synq/docker-compose.yml` | SYNQ as one container with a data volume and a health check. |
| `synq/synq.mjs` (+ `synq.d.mts` types) or `synq/synq_client.py` | A dependency-free client for your backend. TypeScript projects get full types with no setup. The language is detected; force it with `--lang js` or `--lang python`. |
| `synq/README.md` | These next steps, written for your stack. |

On first start SYNQ creates the organisation, an office and a first admin on its own, then serves at **http://localhost:8090**.

| `init` option | Use it to |
|---|---|
| `--webhook <url>` | Say where SYNQ sends events. From Docker, your app on the same machine is `host.docker.internal`, not `localhost`. |
| `--url https://attendance.example.com` | Set SYNQ's public address. Phones need HTTPS for passkeys. |
| `--embed https://app.example.com` | Allow your product to show SYNQ screens in an `<iframe>`. |
| `--port 8090` | Choose the port. |
| `--office "HQ"` | Name the first office. |
| `--admin-code <your user id>` | Make the first admin one of your users (for example your owner), so your sync manages them too. |
| `--source git` | Build the image from GitHub instead of your local checkout. |

</details>

<details>
<summary><b>&nbsp;&nbsp;&nbsp;Or: inside your own Node server, at <code>/synq</code></b></summary>

```bash
node ~/synq/bin/synq.mjs init --embedded --url https://app.example.com
```

```js
import { createSynqServer, readSynqEnv } from "./synq/server/synq-server.mjs";
const synq = await createSynqServer({ ...readSynqEnv("synq/.env"), dataDir: "synq/data" });
app.use(synq.handle);   // SYNQ answers /synq/* on your own port and HTTPS; or synq.fetch(request)
```

`synq/server/` is one file with no dependencies, plus SYNQ's web app. It needs Node 22.13 or newer. Then use `createSynq({ url: synq.url, token: synq.integrationToken })` for the four calls below. Details: [docs/integrate.md](docs/integrate.md#or-synq-inside-your-own-node-server).

</details>

<details>
<summary><b>&nbsp;&nbsp;&nbsp;Or: inside your Cloudflare Worker</b></summary>

```bash
node ~/synq/bin/synq.mjs init --cloudflare
```

```js
import { SynqOrg, synqFetch } from "./synq/worker/synq-worker.mjs";
export { SynqOrg };   // a Durable Object per organisation: one per customer if you have many
export default {
  async fetch(request, env, ctx) {
    return (await synqFetch(request, env.SYNQ, { org: "acme", basePath: "/synq/acme" })) ?? yourApp.fetch(request, env, ctx);
  },
};
```

Each organisation keeps its own data, secrets and clock in its Durable Object, and runs its jobs on an alarm. Works with Next.js on Workers (OpenNext). Details: [docs/integrate.md](docs/integrate.md#or-synq-inside-your-cloudflare-worker).

</details>

<details>
<summary><b>2. Connect your backend (four calls, JavaScript or Python)</b></summary>

Set `SYNQ_URL`, `SYNQ_INTEGRATION_TOKEN` and `SYNQ_WEBHOOK_SECRET` from `synq/.env` in your backend's environment. These calls are server-side only: never send the token to a browser.

**JavaScript / TypeScript** (Node 18+, Deno, Bun):

```js
import { createSynq, verifyWebhook } from "./synq/synq.mjs";
const synq = createSynq({ url: process.env.SYNQ_URL, token: process.env.SYNQ_INTEGRATION_TOKEN });

// 1. Keep people in step with your users (on sign-up, profile change, offboarding)
await synq.upsertPerson(user.id, { name: user.name, email: user.email, manager: user.managerId, roles: user.isManager ? ["manager"] : [] });
await synq.syncPeople(allUsers.map((u) => ({ code: u.id, name: u.name, manager: u.managerId })));  // first time: everyone, managers first
await synq.deactivatePerson(user.id);            // they left: access and phone removed at once, history kept

// Bulk clean-up: only touch people your product sent (managedBy "integration"), never SYNQ's own setup admin
const mine = new Set(allUsers.map((u) => u.id));
for (const p of await synq.listPeople())
  if (p.managedBy === "integration" && p.active && !mine.has(p.code)) await synq.deactivatePerson(p.code);

// 2. An "Attendance" menu item: one-time sign-in link (60 s, single use), no second password
app.get("/attendance", async (req, res) => {
  const { url } = await synq.signInLink(req.user.id, { portal: req.user.isManager ? "manager" : "employee" });
  res.redirect(url);
});

// 3. "Who is in" on your own dashboard
const { counts, people } = await synq.presence();  // states: in, on-break, left, not-in, on-leave, day-off

// 4. Events: verify the signature on the RAW body, de-duplicate by id
app.post("/hooks/synq", express.raw({ type: "*/*" }), (req, res) => {
  const event = verifyWebhook(req.body.toString(), req.get("x-synq-signature"), process.env.SYNQ_WEBHOOK_SECRET);
  if (!event) return res.sendStatus(401);
  if (event.type === "attendance.checked_in") { /* event.data.code is your user id */ }
  res.sendStatus(204);
});
```

**Python** (3.8+, standard library only):

```python
from synq.synq_client import Synq, verify_webhook
synq = Synq(os.environ["SYNQ_URL"], os.environ["SYNQ_INTEGRATION_TOKEN"])

synq.upsert_person(user.id, name=user.name, email=user.email, manager=user.manager_id)
url = synq.sign_in_link(user.id, portal="employee")["url"]      # redirect the browser here
who = synq.presence()
event = verify_webhook(request.get_data(), request.headers["X-SYNQ-Signature"], os.environ["SYNQ_WEBHOOK_SECRET"])
```

TypeScript gets types automatically (`synq/synq.d.mts`). Any other language works too: it is plain HTTP with a bearer token. See [the API reference](docs/integrate.md#api-reference) and [the OpenAPI spec](docs/integration-openapi.yaml).

**See it working first.** [examples/host-app](examples/host-app/server.mjs) is a small sample product with all four calls. Run it against your SYNQ and open http://localhost:3999:

```bash
node ~/synq/examples/host-app/server.mjs --env synq/.env
```

</details>

<details>
<summary><b>3. What your users do</b></summary>

1. Click **Attendance** in your product. They land in SYNQ, already signed in.
2. **Register their phone once** by scanning a QR code; the phone creates a passkey.
3. **Their manager approves it.** Your product gets a `device.pending` event.
4. **From then on they check in and out on the phone** with fingerprint, face or PIN, plus GPS at the office. Your product gets `attendance.checked_in` and `attendance.checked_out`.

Managers, HR and admins use the manager portal: who is in, approvals, month approval, leave, and payroll export.

Your product decides *who* the user is. A check-in still needs **that person's own approved phone** and its unlock, so neither your product nor a stolen session can clock someone in.

</details>

<details>
<summary><b>4. Dashboard, monitoring and webhook events</b></summary>

| What | Where |
|---|---|
| **System page** for admins and HR: health, live counts, scheduled jobs, backups, webhook deliveries and failures | SYNQ → Admin → System |
| **Health check** for your load balancer or uptime monitor; returns 503 if the database is unreadable | `GET /api/health` |
| **Prometheus metrics**: present now, check-ins today, pending approvals, webhook deliveries, job runs, last backup | `GET /metrics` (bearer token, or `SYNQ_METRICS_PUBLIC=1`) |
| **Event feed**, to poll if SYNQ cannot reach your webhook URL | `GET /api/v1/integration/events?after=<seq>` |

**Webhook events:**
- **attendance:** `checked_in`, `checked_out`, `auto_closed`, `voided`;
- **leave:** `requested`, `approved`, `rejected`, `cancelled`;
- **device:** `pending`, `approved`, `revoked`;
- **location:** `exception`, `decided`;
- **month:** `submitted`, `approved`, `locked`, `sent`;
- **person:** `created`, `updated`, `deactivated`, `reactivated`.

Failed deliveries are retried after 5 s, 30 s, 2 min and 10 min.

</details>

<details>
<summary><b>5. Going live</b></summary>

- **Put SYNQ on HTTPS** on its own name, for example `attendance.example.com`. Phones need it for passkeys and GPS. See [docs/deploy.md](docs/deploy.md).
- **Keep `synq/.env` secret, and back up the `synq-data` volume.** SYNQ also writes a nightly backup.
- **To update SYNQ,** run `git pull` in `~/synq`, then `docker compose -f synq/docker-compose.yml up -d --build`.

</details>

<details>
<summary><b>6. Test it end to end</b></summary>

```bash
cd ~/synq && npm run test:e2e
```

This starts a real SYNQ and the example product. It then checks the whole path:
1. `synq init`;
2. sign-in through the product, and that a sign-in link cannot be used twice;
3. phone registration with a passkey and the manager's approval;
4. check-in, and refusal of a record altered after signing;
5. presence on the product's dashboard;
6. signed webhooks, and rejection of an unsigned one;
7. `/metrics` and the System page with its role check;
8. the Python client;
9. a restart that keeps the data.

CI runs it on Linux and Windows on every push to `main`, on macOS too for pull requests, weekly and manual runs, and against the Docker container.

It has also been tried on a real product: a multi-clinic Next.js app on Cloudflare, first with SYNQ next to it, then inside its Worker with one Durable Object per clinic. Those runs are where the TypeScript types, `managedBy`, `synqDirectFetch` and the [Before you start](docs/integrate.md#before-you-start-three-things-to-know) notes came from.

</details>

Full guide: **[docs/integrate.md](docs/integrate.md)**. Or let your coding agent do it: **`/synq add to my product`**.

## Run it for real

```bash
npm run synq -- setup --office "Head office" --lat 12.9716 --lng 77.5946 --radius 250 \
  --admin-name "…" --admin-code … --admin-email …          # with SYNQ_ORIGIN=https://synq.example.org
npm run synq -- start
```

- **HTTPS is required.** Passkeys and GPS only work on an `https://` host name with a certificate phones trust — not on plain `http://` or a bare IP address.
- **Setup** prints a one-time link for the first admin. Everything else (people, offices, holidays, leave rules) is done in the app.
- **Deploy guide:** [docs/deploy.md](docs/deploy.md) — Docker, Linux (systemd + nginx) or Windows (service + IIS).
- **Rolling out:** [docs/pilot-runbook.md](docs/pilot-runbook.md) — phone registration on day 1, month close, a go / no-go gate.
- **Privacy:** [docs/privacy.md](docs/privacy.md) (data inventory) and drafts of a [privacy policy](docs/legal/privacy-policy.md), [terms of use](docs/legal/terms-of-use.md) and [safety measures](docs/legal/safety-measures.md). They are templates: have your HR and legal team review them for your country before real use.

## Reference

<details>
<summary><b>What it does: registration, clocking, hours, leave, month close</b></summary>

| Area | Behaviour |
|---|---|
| **Registration** | HR / IT add each person (CSV import or one by one). The person registers their phone from the **employee portal**, and their **manager approves it** in person by typing the 6-digit code the phone shows (IT can also register a phone directly with a one-time QR). SYNQ records the device (model, OS, browser, passkey provider) and that the device verified the person — never biometric data. |
| **Clocking** | One button toggles in / out (taps within 3 minutes ignored; out under 4 h = break, 4 h or more = the day's check-out), each signed by the phone's passkey after its unlock, with one GPS reading checked against the office circle. A tap away from the office goes to the manager to approve (or is recorded and flagged — per office). Offline taps upload later at their real time, marked *made offline*. |
| **Hours** | Each day has an 8 h target (4 h on a half-day leave) but no cut-off: every hour checked in counts, and extra hours cover short days anywhere in the month. A forgotten check-out is closed after 12 h and credited 8 h only; a real check-out arriving later from an offline phone replaces it. |
| **Month end** | Every full 4 h still owed = half a day of unpaid leave (LOP). Absent days are 1 day each. All rules live in `packages/core/src/rules.ts`. |
| **Dashboards** | **Employee:** hours versus planned, owed or in hand, breaks, leave left, recent check-ins with their location check. **Manager:** who is in / on a break / not in / on leave, hours and breaks per person, location exceptions, pending approvals. |
| **Leave** | Types and quotas set by HR, balances as a ledger, approvals with "who else is off", 48 h escalation. |
| **Month close** | Employee submits (days 1–3), manager approves or sends days back (4–5), HR locks (6). Then the payroll upload file and *mark as uploaded*. Excel export for any month. |
| **Skills API** | Projects and usual splits, with a one-tap change per day. Locking a month turns approved hours into evidence, served read-only to other platforms ([docs/skills-api.md](docs/skills-api.md), [OpenAPI](docs/openapi.yaml)). |

</details>

<details>
<summary><b>Try the demo: what to click</b></summary>

`npm run synq -- demo`, then open http://localhost:5173. All people and data are fictional.

- **Sign in** with the quick buttons on the login page: an employee, a person registering a new phone, or the manager.
- **Phone demo** (in the menu): check in, take a break, check out — with a **No network** switch to see offline queueing, and a location switch (at the office / 3 km away / location off).
- **Manager portal:** who is in right now, approvals for new phones and away-from-office scans, month approval, leave, Excel export.
- **Demo button** (bottom right): fast-forward the clock, run the scheduled jobs, reset the data.

**On real phones:** `npm run synq -- demo --share` serves a built demo on port 4173. Phones need **HTTPS** for the real fingerprint / PIN and GPS — a quick way is VS Code's *Ports → Forward a Port → 4173* with visibility *Public*, then open the `https://…devtunnels.ms` address on the laptop and the phones, and use *Demo → Put the office where I am*. On plain `http://<laptop-ip>:4173` everything works but unlock and GPS are simulated.

</details>

<details>
<summary><b>The <code>synq</code> command</b></summary>

Everything the skill does is also a plain command (`npm run synq -- <cmd>` or `node bin/synq.mjs <cmd>`):

```
synq demo [--share]            demo at :5173 (--share: built demo on :4173 for phones on your network)
synq init [dir] [--webhook URL] add SYNQ to your product: secrets, compose file, client, next steps
synq init --embedded           or put SYNQ inside your own Node server, at /synq (one file, no dependencies)
synq init --cloudflare         or inside your Cloudflare Worker (a Durable Object per organisation)
synq serve [--env synq/.env]   run SYNQ for that product without Docker
synq docker [up|down|reset|logs]
synq setup [flags]             first-time setup of a real server — see docs/deploy.md
synq start                     run the real server
synq check                     typecheck + tests
synq doctor                    check this machine
synq update                    pull, reinstall, rebuild, refresh the skill
synq skill install [--host claude|codex|agents|all]
```

</details>

<details>
<summary><b>Tests and CI</b></summary>

```bash
npm run typecheck
npm test         # 34 rule tests + 60 server tests (real WebAuthn signatures, SQLite, integration API, time zones, security edges,
                 #   and SYNQ inside a Worker in Cloudflare's own runtime: two organisations, passkeys, restart)
npm run test:e2e # 22 checks with real processes: synq init → SYNQ → example product → phone → webhooks → restart
npm run test:e2e -- --embedded   # the same 22 checks + 1, with SYNQ inside the product's own server
```

The server tests use a software passkey to prove that:

- registration only works with the admin's one-time code, or with the manager's approval and the phone's pairing code;
- check in → break → back in → check out works;
- a forged signature, a record edited after signing, an unapproved phone, a computer key used to clock in, a check-in from 3 km away and a check-in with location off are all refused or sent to the manager;
- offline taps queued overnight upload the next morning at their real times, replace the automatic close of a forgotten check-out, and a repeated upload is recorded once;
- each person receives only the data they may see, roles are enforced on the server, and writes from another site are refused;
- a deactivated person loses access at once; the Skills API requires its token; data survives a restart;
- **the integration API:**
  - it refuses a wrong token;
  - it validates people sync, and marks who the product manages (`managedBy`);
  - sign-in links are one-time and expire after 60 seconds, and their paths are cleaned;
  - webhooks are signed and retried when the product doesn't accept them;
  - presence and attendance numbers are correct;
  - `/metrics` and the System page only show to the right roles.

**CI** ([workflow](.github/workflows/ci.yml)):
- **Every push to `main`:** typecheck, tests, build and the end-to-end suite on Ubuntu and Windows, plus a Docker image build and the end-to-end suite against the container.
- **Pull requests, every Monday and the "Run workflow" button:** all of that, plus macOS. GitHub's Mac runners can queue for a long time, so they don't hold up `main`.

</details>

<details>
<summary><b>Build on top of it: project layout and what's wanted next</b></summary>

SYNQ is meant to be a base others extend: payroll connectors, chat
notifications, SSO, kiosk screens, shift rules, importers from old RFID
systems. Start with [AGENTS.md](AGENTS.md) — the ground rules, the layout and
a step-by-step path for adding a feature — or let your agent do it with
`/synq build <feature>`.

```
packages/core/      business rules, no I/O: targets, breaks, monthly balance, LOP, signed clock records, leave, location, payroll rows + tests
packages/engine/    every action (with its role checks), who-sees-what views, jobs, seed data — runs in the browser demo and on the server
apps/web/           React UI: employee, manager, HR, admin and phone screens; the phone's offline queue
apps/server/        the server: HTTP API (Hono), passkeys (@simplewebauthn/server), SQLite, scheduled jobs, backups, setup CLI + e2e tests
deploy/             Dockerfile, docker-compose, Linux systemd + nginx, Windows service + IIS
skills/synq/        the /synq agent skill
bin/synq.mjs        the synq command
sdk/                clients for your product's backend (JS, Python): people sync, sign-in links, presence, webhooks
examples/host-app/  a sample product with SYNQ added: what `synq init` + four calls look like
docs/               integration guide, deploy guide, pilot runbook, privacy inventory, legal templates, Skills API + OpenAPI
```

**Wanted next** (good first contributions): email / Teams / Slack delivery for
notifications · OpenID Connect sign-in for managers · payroll connectors beyond
the SAP file · offices in several time zones on one
server · translations · an importer for RFID-system exports · one SYNQ office per branch time zone on Cloudflare.

</details>

## Contributing and license

Issues and pull requests are welcome: see [CONTRIBUTING.md](.github/CONTRIBUTING.md) and the [Code of Conduct](.github/CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](.github/SECURITY.md).

[Apache License 2.0](LICENSE): free to use, modify, self-host and build products on, commercially or not.

> ⭐ **If SYNQ saves your team from buying card readers, please star the repo.** It helps other teams find a free alternative.
