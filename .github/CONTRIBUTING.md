# Contributing to SYNQ

Thanks for helping build a free, open alternative to RFID attendance systems.
Everyone is welcome: developers, HR and payroll people, translators, and the
teams running SYNQ in their offices.

## Ways to help

- **Use it and report what breaks** — open an issue with the steps.
- **Share how your organisation runs attendance** — leave rules, shifts, payroll
  formats. These become settings and connectors other teams can reuse.
- **Code** — pick an issue labelled `good first issue`, or one of the ideas in
  [AGENTS.md](../AGENTS.md#good-first-contributions).
- **Translate** the UI or the legal drafts in `docs/legal/`.

## Development

```bash
git clone https://github.com/ProBob-code/SYNQ.git && cd SYNQ
npm ci
npm run dev                         # demo at http://localhost:5173
npm run typecheck && npm test       # must pass before a PR
```

Read [AGENTS.md](../AGENTS.md) for the layout, the ground rules (no biometrics,
no background location, nothing deleted silently) and the step-by-step path for
adding a feature. If you use Claude Code or Codex, the `/synq` skill knows these
too — run `./install.sh` once and ask it to `/synq build <your feature>`.

## Pull requests

1. Fork, then branch from `main`.
2. Keep a PR to one change. Include tests: a rule test in `packages/core/test`
   or an end-to-end test in `apps/server/test` that proves the role check.
3. Explain *why* in the description, and add screenshots for UI changes.
4. CI runs typecheck, tests and the build. It must be green.

By contributing you agree that your contribution is licensed under the
[Apache License 2.0](../LICENSE), the same as the project.

## Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
Security problems go through [SECURITY.md](SECURITY.md), never a public issue.
