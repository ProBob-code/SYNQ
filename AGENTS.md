# Working on SYNQ (for people and coding agents)

SYNQ is an open-source, self-hosted attendance and work-hours system that
replaces RFID card readers with the phone people already carry. This file is
the map for anyone — human or AI agent — who builds on it.

## Ground rules (never break these)

1. **No biometrics, ever.** The phone checks the fingerprint / face / PIN
   itself. SYNQ only receives a passkey signature. Never add code that
   collects, stores or transmits biometric data.
2. **Location only at the moment of a tap.** No background tracking. The exact
   position is stored only for a tap that failed the office check.
3. **Nothing is edited or deleted silently.** Corrections are new records with
   a reason and a name, and they go to the audit log.
4. **The server decides who and when.** The actor and the time come from the
   session and the server clock — never from the request body.
5. **Self-hosted first.** No required cloud service, analytics or telemetry.
   Integrations (payroll, email, SSO, skills platforms) are optional.
6. **The same engine runs in the browser demo and on the server.** Keep
   `packages/core` and `packages/engine` free of Node- or browser-only APIs.
7. **SYNQ can run inside someone else's server.** Never change the process
   (no `process.env.TZ`, no globals the host would notice): set the office
   zone with `setTimeZone()` from `@synq/core`. In `apps/server`, the
   host-neutral files (`app.ts`, `integration.ts`, `live.ts`, `schedule.ts`,
   `hub.ts`, `events.ts`, `webhooks.ts`, `device.ts`, `host.ts`, `site.ts`,
   `org.ts`, `chunked.ts`) reach the host only through `host.ts` (`Store`,
   `HostInfo`); Node-only code lives in `storage.ts`, `state.ts`, `jobs.ts`,
   `backup.ts`, `config.ts`, `node-host.ts`, `web.ts`, `embed.ts` and `main.ts`;
   Workers-only code in `cloudflare.ts`. `apps/server/test/host.test.ts` checks this.
   Several organisations can share one process (Cloudflare): never keep an
   organisation's state in a module-level variable. The engine and the clock
   find the current one through `setRuntimeResolver` / `setTimeZoneResolver`.

## Layout

```
packages/core/      pure business rules, no I/O (RULES, month maths, leave, geo, signed clock records) + tests
packages/engine/    every action with its role checks (actions.ts), the call table (calls.ts),
                    who-sees-what (view.ts), jobs, seed data, the Skills API (skillmap.ts)
apps/web/           React 19 + Vite UI (employee, manager, HR, admin, phone). Demo mode runs the engine in the browser
apps/server/        Hono server: passkeys (@simplewebauthn), node:sqlite storage, jobs, backups, setup CLI + e2e tests
deploy/             Dockerfile, docker-compose, systemd + nginx, Windows service + IIS
skills/synq/        the /synq agent skill (Claude Code, Codex and other Agent-Skills tools)
bin/synq.mjs        the synq CLI the installer and the skill use (init/serve add SYNQ to another product)
sdk/js, sdk/python  dependency-free clients for a host product's backend — keep them in step with apps/server/src/integration.ts
examples/host-app/  sample host product; apps/server/test/e2e/run.ts drives it against a real SYNQ (next to it, or --embedded inside it)
apps/server/src/embed.ts  SYNQ inside a product's Node server; `npm run build:embedded` bundles it to apps/server/dist/embedded (types: embed.d.mts, checked by test/embed-types.ts)
apps/server/src/cloudflare.ts  SYNQ inside a product's Cloudflare Worker, a Durable Object per organisation; `npm run build:cloudflare` bundles it (web app included) to apps/server/dist/cloudflare (types: cloudflare.d.mts, checked by test/cloudflare-types.ts; runtime test: test/cloudflare.test.ts in Miniflare)
docs/               deploy guide, pilot runbook, privacy inventory, legal drafts, Skills API + OpenAPI
```

## Commands

```bash
npm ci                 # install (Node >= 22.13)
npm run dev            # demo at http://localhost:5173, fictional data, no server needed
npm test               # core rule tests + end-to-end server tests (real WebAuthn signatures, SQLite)
npm run typecheck      # all four workspaces
npm run build          # web build into apps/web/dist
npm run test:e2e       # real processes: synq init → serve → example product → SSO, passkey, check-in, webhooks, metrics, restart
npm run test:e2e -- --embedded   # the same, with SYNQ mounted inside the example product's server
npm run build:cloudflare         # SYNQ for Cloudflare Workers into apps/server/dist/cloudflare
node bin/synq.mjs help # the CLI: demo, docker, init, serve, setup, start, doctor, update, skill install
```

Run `npm run typecheck && npm test` before every commit. Both must pass.

## How to add a feature

Most features follow the same path. Example: "managers can add a note to a day".

1. **Data** — add the field or collection in `packages/core/src/types.ts`.
   A new collection also goes in `COLLECTIONS` (`packages/engine/src/types.ts`)
   so the server stores it.
2. **Rule** (if there is maths) — a pure function in `packages/core`, with a
   test in `packages/core/test/`.
3. **Action** — a function in `packages/engine/src/actions.ts` that checks the
   actor's role and scope first (copy the pattern of a neighbouring action),
   then mutates, then writes an audit entry.
4. **Call** — expose it in `CALLS` (`packages/engine/src/calls.ts`). Validate and
   pick fields from the input; drop everything else.
5. **Visibility** — if the data is new, decide who may see it in
   `scopedView` (`packages/engine/src/view.ts`). Default: nobody else.
6. **UI** — a page in `apps/web/src/pages/...`, a route in `apps/web/src/main.tsx`
   and a nav item in `components/Layout.tsx`. Call the action with
   `api.<name>(...)` from `apps/web/src/demo/api.ts`; it works in both demo and
   server mode.
7. **Test** — an end-to-end case in `apps/server/test/pilot.test.ts` that proves
   the role check (someone without the role is refused).

Rules that change hours or leave must keep the month result reproducible:
the same punches and settings always give the same month.

## Good first contributions

- Email / Microsoft Teams / Slack delivery for notifications (`deliver` hook in `apps/server/src/main.ts`).
- The `month.locked` webhook for the Skills API (`docs/skills-api.md`).
- Payroll connectors beyond the SAP upload file (`packages/core/src/sap.ts` is the model).
- SSO sign-in (OpenID Connect) for the manager portal.
- Translations of the UI and the legal drafts.
- Offices in several time zones on one server.
- A CSV / RFID-log importer so teams can migrate history from their old system.

## Style

- TypeScript, strict. No new runtime dependency without a reason in the PR.
- UI copy is short and plain; say what happens, not how it works.
- Comments explain *why*, not what.
