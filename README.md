<p align="center">
  <img src="brand/synq-logo.svg" width="96" alt="SYNQ logo" />
</p>

<h1 align="center">SYNQ</h1>

<p align="center">
  <b>Open-source attendance and work hours — without RFID.</b><br/>
  Staff check in by unlocking the phone they already carry. No card readers, no tags, no biometrics stored.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-2fb3a6"></a>
  <a href="https://github.com/ProBob-code/SYNQ/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ProBob-code/SYNQ/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-one%20Node%20process%20%2B%20SQLite-25607a">
  <img alt="Agent skill" src="https://img.shields.io/badge/agent%20skill-%2Fsynq-1b2a41">
</p>

---

RFID attendance means buying readers for every door, handing out cards that
get lost, shared and "swiped for a friend", and still typing hours into a
timesheet at the end of the month. **SYNQ replaces all of it with a free web
app you host yourself.**

- **Check in by phone unlock.** One button on the person's own registered phone. The phone checks the fingerprint, face or PIN itself and signs the check-in with a passkey; SYNQ never sees the biometric.
- **Proxy-proof by design.** A check-in needs *that person's* approved phone *and* its unlock. One GPS reading at the moment of the tap is checked against the office; taps away from the office go to the manager.
- **Works offline.** No network? The tap is signed and queued on the phone, and uploads later at its real time.
- **Hours that add up.** Breaks, an 8-hour day target with no hard cut-off, a monthly balance where long days cover short ones, leave with balances and approvals, forgotten check-outs handled.
- **Month close and payroll.** Employee submits, manager approves, HR locks; a payroll upload file (SAP format today) and an Excel export.
- **Skills evidence.** Approved project hours are served by a read-only Skills API to any skills, resourcing or HR platform.
- **Yours to run.** One Node.js process and one SQLite file. No cloud, no telemetry, no per-seat fees.

## RFID vs SYNQ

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

**One-liner without cloning first** (clones into `~/synq`, or `$SYNQ_HOME`):

```bash
curl -fsSL https://raw.githubusercontent.com/ProBob-code/SYNQ/main/install.sh | bash        # macOS / Linux
```

```powershell
irm https://raw.githubusercontent.com/ProBob-code/SYNQ/main/install.ps1 | iex                # Windows
```

**Docker only** (no Node needed): `git clone https://github.com/ProBob-code/SYNQ.git && cd SYNQ && docker compose -p synq -f deploy/docker-compose.yml up -d --build` → http://localhost:8080

## Use it from your AI coding agent: `/synq`

The installer adds a `synq` skill (standard `SKILL.md` format) to
**Claude Code** (`~/.claude/skills/synq`) and, if it is installed, **Codex**
(`~/.codex/skills/synq`). Other tools that read Agent Skills can use
`node bin/synq.mjs skill install --host agents` (`~/.agents/skills/synq`).

| Type | What happens |
|---|---|
| `/synq` | Checks your install and shows what you can do |
| `/synq demo` | Starts the demo and walks you through it |
| `/synq docker` | Runs the shared demo in Docker |
| `/synq setup` | Guides a real deployment for your office: HTTPS name, office location, first admin |
| `/synq build <feature>` | Adds a feature the SYNQ way — rule, role check, audit, UI and tests — e.g. `/synq build Slack notifications` |
| `/synq update` | Pulls the latest SYNQ, rebuilds, refreshes the skill |
| `/synq contribute` | Branches, commits and opens a PR to this repo from your fork |

In Codex, mention the skill with `$synq` or pick it from `/skills`. ChatGPT
in the browser cannot run local commands, so it cannot run the skill; use the
CLI below instead.

## Add attendance to your product

Already have a product (an HR tool, an intranet, a field-service app)? Add SYNQ attendance in **three commands**, with no RFID hardware:

```bash
git clone https://github.com/ProBob-code/SYNQ.git ~/synq && cd ~/synq && npm ci && npm run build
cd ~/code/your-product && node ~/synq/bin/synq.mjs init     # writes synq/: secrets, compose file, client, next steps
docker compose -f synq/docker-compose.yml up -d --build     # or: node ~/synq/bin/synq.mjs serve
```

Your backend then:

1. **Syncs users** with `upsertPerson(id, …)`.
2. **Adds an "Attendance" link** using a one-time sign-in link, so there is no second password.
3. **Shows who is in** with `presence()`.
4. **Receives signed webhooks** such as `attendance.checked_in`.

SYNQ brings the screens, the phone check-in, the monthly hours, leave and month close. Admins also get a **System** page, and you get `/metrics` for Prometheus and `/api/health` for uptime checks. Clients for JS and Python are in [sdk/](sdk/). A runnable example product is in [examples/host-app](examples/host-app/server.mjs).

The whole path is tested: `npm run test:e2e` starts a real SYNQ and the example product. It then signs in through the product, registers a phone with a passkey, checks in, verifies the webhooks, scrapes the metrics and restarts SYNQ.

**Guide:** [docs/integrate.md](docs/integrate.md). **API spec:** [docs/integration-openapi.yaml](docs/integration-openapi.yaml). Or ask your agent: `/synq add to my product`.

## The `synq` command

Everything the skill does is also a plain command (`npm run synq -- <cmd>` or `node bin/synq.mjs <cmd>`):

```
synq demo [--share]            demo at :5173 (--share: built demo on :4173 for phones on your network)
synq init [dir] [--webhook URL] add SYNQ to your product: secrets, compose file, client, next steps
synq serve [--env synq/.env]   run SYNQ for that product without Docker
synq docker [up|down|reset|logs]
synq setup [flags]             first-time setup of a real server — see docs/deploy.md
synq start                     run the real server
synq check                     typecheck + tests
synq doctor                    check this machine
synq update                    pull, reinstall, rebuild, refresh the skill
synq skill install [--host claude|codex|agents|all]
```

## Try the demo

`npm run synq -- demo`, then open http://localhost:5173. All people and data are fictional.

- **Sign in** with the quick buttons on the login page: an employee, a person registering a new phone, or the manager.
- **Phone demo** (in the menu): check in, take a break, check out — with a **No network** switch to see offline queueing, and a location switch (at the office / 3 km away / location off).
- **Manager portal:** who is in right now, approvals for new phones and away-from-office scans, month approval, leave, Excel export.
- **Demo button** (bottom right): fast-forward the clock, run the scheduled jobs, reset the data.

**On real phones:** `npm run synq -- demo --share` serves a built demo on port 4173. Phones need **HTTPS** for the real fingerprint / PIN and GPS — a quick way is VS Code's *Ports → Forward a Port → 4173* with visibility *Public*, then open the `https://…devtunnels.ms` address on the laptop and the phones, and use *Demo → Put the office where I am*. On plain `http://<laptop-ip>:4173` everything works but unlock and GPS are simulated.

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

## What it does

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

## Tested

```bash
npm run typecheck
npm test         # 27 rule tests + 22 end-to-end server tests (real WebAuthn signatures, SQLite)
```

The server tests use a software passkey to prove that:

- registration only works with the admin's one-time code, or with the manager's approval and the phone's pairing code;
- check in → break → back in → check out works;
- a forged signature, a record edited after signing, an unapproved phone, a computer key used to clock in, a check-in from 3 km away and a check-in with location off are all refused or sent to the manager;
- offline taps queued overnight upload the next morning at their real times, replace the automatic close of a forgotten check-out, and a repeated upload is recorded once;
- each person receives only the data they may see, roles are enforced on the server, and writes from another site are refused;
- a deactivated person loses access at once; the Skills API requires its token; data survives a restart.

## Build on top of it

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
server · translations · an importer for RFID-system exports.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md)
and the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems
privately as described in [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE) — free to use, modify, self-host and build
products on, commercially or not.
