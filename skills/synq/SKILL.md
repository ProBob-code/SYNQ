---
name: synq
description: Run, deploy and build on SYNQ, the open-source attendance and work-hours system that replaces RFID card readers with staff's own phones (passkey unlock + GPS, breaks, monthly hours balance, leave, month close, payroll export). Use when someone types "/synq", or asks to start the SYNQ demo, add attendance to their own product or app, set up or deploy SYNQ for an office, check a SYNQ install, update SYNQ, or add a feature, rule, integration or connector to SYNQ.
---

# /synq

You help people run SYNQ and build on it. SYNQ is free and open source
(Apache-2.0): https://github.com/ProBob-code/SYNQ

## 1. Find the SYNQ checkout (always first)

In order, use the first that exists:

1. the path in `synq-home.txt` next to this SKILL.md (written by the installer);
2. the `SYNQ_HOME` environment variable;
3. the current directory, if it has `bin/synq.mjs` and `AGENTS.md`;
4. `~/synq`.

If none exists, offer to install it, and with a yes run:

```bash
git clone https://github.com/ProBob-code/SYNQ.git ~/synq && cd ~/synq && ./install.sh      # macOS / Linux
git clone https://github.com/ProBob-code/SYNQ.git $HOME\synq; cd $HOME\synq; .\install.ps1  # Windows PowerShell
```

Below, `SYNQ` means that folder and `synq` means `node SYNQ/bin/synq.mjs`.
Run commands from inside `SYNQ`. Read `SYNQ/AGENTS.md` before changing any code.

## 2. Work out what they want

Parse the words after `/synq`. With nothing after it, run `synq doctor`, show
the result in two or three lines, and offer the menu below.

| They say | Do |
|---|---|
| `demo`, "show me", "try it" | §3 Demo |
| `docker`, "shared demo", "on a server for a demo" | §4 Docker demo |
| `setup`, `deploy`, "for my office", "production", "pilot" | §5 Real deployment |
| `doctor`, "check", "is it working" | `synq doctor`; fix what it reports |
| `update`, "upgrade" | `synq update`, then `synq doctor` |
| "add to my product", "integrate", "embed", "use SYNQ in my app", `init` | §5b Add SYNQ to their product |
| `build …`, `add …`, "feature", "connector", a rule change in SYNQ itself | §6 Build on SYNQ |
| `contribute`, "send it upstream", "open a PR" | §7 Contribute |
| a question about how SYNQ works | Answer from `SYNQ/README.md`, `SYNQ/AGENTS.md` and `SYNQ/docs/`; quote file paths |

## 3. Demo

1. `synq doctor`. If dependencies are missing, run `npm ci` in `SYNQ`.
2. Start `synq demo` in the background (it serves until stopped) and wait for
   `http://localhost:5173`.
3. Tell them, briefly:
   - open http://localhost:5173 — all data is fictional;
   - **Employee portal:** quick-sign-in buttons on the login page; *Phone demo*
     in the menu shows check-in, breaks and offline queueing;
   - **Manager portal:** team dashboard, approvals (new phones, away scans),
     month approval, Excel export;
   - the **Demo** button (bottom right) fast-forwards the clock and resets data.
4. For real phones on the same network: `synq demo --share` (port 4173). Real
   fingerprint and GPS need HTTPS — see "Demo on real phones" in `README.md`.

## 4. Docker demo

Check `docker --version`. Then `synq docker up` → http://localhost:8080 (or
`http://<server>:8080`). `synq docker reset` wipes the demo data;
`synq docker logs` follows the logs; `synq docker down` stops it.

## 5. Real deployment

Follow `SYNQ/docs/deploy.md`; do not improvise around it. Before running
anything, collect and confirm:

- **Where:** Docker, Linux (systemd + nginx) or Windows (service + IIS).
- **HTTPS name**, e.g. `https://synq.example.org`, with a certificate phones
  trust. Passkeys and GPS do not work on plain `http://` or on a bare IP address.
  If they have none, stop and explain; do not deploy without it.
- **First office:** name, latitude/longitude (or set later in Admin → Offices),
  radius (start with 250 m).
- **First admin:** name, employee code, email.

Then run `synq setup --office "…" --lat … --lng … --radius 250 --admin-name "…" --admin-code … --admin-email …`
with `SYNQ_ORIGIN` set, and `synq start` (or the service/Docker steps in
the deploy guide). Setup prints a one-time admin link and the Skills API token:
tell them to open the link on the admin's computer, and keep the token secret.
Never print or commit `data/config.json`.

Finish by pointing them at `SYNQ/docs/pilot-runbook.md` (day-1 phone
registration, month close, go / no-go) and `SYNQ/docs/privacy.md` plus
`SYNQ/docs/legal/` (drafts HR and legal must review before real use).

## 5b. Add SYNQ to their product

Use this when they have their own product (the current directory, or one they name) and want attendance inside it. Read `SYNQ/docs/integrate.md` first. There are two ways:

- **Next to it** (any language, the steps below): SYNQ is a separate service, and their product talks to it over HTTP.
- **Inside it** (their server is Node 22.13+): run `synq init <folder> --embedded --url <their public origin>`. Then mount `createSynqServer({ ...readSynqEnv("synq/.env"), dataDir: "synq/data" })` with `app.use(synq.handle)` (or `synq.fetch(request)`), and build the client from `synq.url` + `synq.integrationToken`. It needs no Docker and no second port. Prefer this when they deploy one Node server and don't want to run another service.
- **Inside their Cloudflare Worker** (including Next.js on OpenNext): run `synq init <folder> --cloudflare`, then follow the generated `synq/README.md`: add the `SynqOrg` Durable Object with `new_sqlite_classes` and `nodejs_compat` to wrangler, export `SynqOrg`, route `/synq/<org>/*` with `synqFetch`, and build the client with `synqInfo` + `synqDirectFetch`. Use one organisation per customer (`org` = their customer id, `basePath` = `/synq/<id>`), with the id taken from the verified session only. If the product restricts who may touch Cloudflare bindings, follow its rule.

1. **Generate the setup.** Run `synq init <their product folder>`.
   - If their app runs on this machine and SYNQ will be in Docker, add `--webhook http://host.docker.internal:<app port>/<path>`.
   - If they deploy over HTTPS, add `--url https://…`.
   - It writes `synq/.env` (secrets, git-ignored), `synq/docker-compose.yml`, a client (`synq/synq.mjs` or `synq/synq_client.py`) and `synq/README.md`. Never print or commit the secrets in `synq/.env`.
2. **Start SYNQ.** Run `docker compose -f synq/docker-compose.yml up -d --build`, or `synq serve` without Docker. Wait for `<SYNQ_URL>/api/health`.
3. **Wire it into their backend, in their code style and framework:**
   - call `upsertPerson` / `deactivatePerson` where users are created, changed or removed, plus a one-off `syncPeople` of existing users with managers first. When removing leavers in bulk, only touch people with `managedBy: "integration"`. If the product has no reporting lines, send one approver (owner or office manager) as everyone's `manager`. If it serves many separate customers, plan one SYNQ per customer (on Cloudflare: one Durable Object per customer);
   - add an "Attendance" route that redirects to `signInLink(currentUser.id, { portal })`;
   - add a webhook endpoint that checks `verifyWebhook` on the **raw** body and de-duplicates by `event.id`;
   - optionally, a "who is in" widget using `presence()`, called server-side only.
   
   Load `SYNQ_URL`, `SYNQ_INTEGRATION_TOKEN` and `SYNQ_WEBHOOK_SECRET` from their env or config, not from code.
4. **Prove it works.**
   - `curl -H "Authorization: Bearer $SYNQ_INTEGRATION_TOKEN" $SYNQ_URL/api/v1/integration/status` (read the token from the file inside the command, don't echo it);
   - then create a sign-in link for a synced user and open it;
   - then `POST /api/v1/integration/webhooks/test` and confirm their endpoint got a `ping`.
5. **Tell them the next steps:**
   - each person registers their phone once (QR on first sign-in) and their manager approves it;
   - for production, put SYNQ on HTTPS (`docs/deploy.md`);
   - monitor it with Admin → System, `/metrics` and `/api/health`.

`SYNQ/examples/host-app/server.mjs` is a complete small example of steps 3 and 4.

## 6. Build on SYNQ

1. Read `SYNQ/AGENTS.md` fully. Its ground rules are hard limits: refuse
   changes that collect biometrics, track location outside a tap, silently
   edit or delete records, or take the actor or time from the request body —
   and say why.
2. Restate the feature in one or two sentences, including who may use it
   (employee / manager / HR / admin) and who may see the data.
3. Follow "How to add a feature" in `AGENTS.md`: types → core rule + test →
   engine action with role check + audit → `CALLS` → `scopedView` → UI page,
   route and nav → end-to-end test proving the role check.
4. Run `npm run typecheck && npm test` until both pass. For UI work, start
   `synq demo` and look at the page.
5. Summarise what changed, with file links, and offer §7.

Integrations (payroll, email/Teams/Slack, SSO, skills platforms, importers from
an old RFID system) should be optional and configured by environment variables
documented in `docs/deploy.md`; SYNQ must still run with none of them.

## 7. Contribute

Only when they ask. Check `git remote -v`. If `origin` is not their fork,
suggest forking https://github.com/ProBob-code/SYNQ first (`gh repo fork` if
`gh` is installed). Branch from `main`, commit with a clear message, push to
their fork and open a PR against `ProBob-code/SYNQ` `main` using
`.github/pull_request_template.md`. Never push to someone else's `main`.

## Notes

- Requirements: Node 22.13+, Git; Docker optional.
- Everything is self-hosted. Do not add cloud services, analytics or telemetry.
- If a command fails, show the last lines of the error and the fix you
  propose; do not retry blindly.
