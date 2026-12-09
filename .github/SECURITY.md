# Security policy

SYNQ handles attendance and personal data, so security reports get priority.

## Reporting a vulnerability

**Do not open a public issue.** Report privately through
[GitHub private vulnerability reporting](https://github.com/ProBob-code/SYNQ/security/advisories/new).

Please include:

- what an attacker can do, and what they need first (a signed-in employee, a stolen phone, network access, …);
- steps to reproduce, or a failing test;
- the commit or release you tested.

You will get an acknowledgement within 7 days. Fixes are released as soon as
they are ready, and you are credited in the release notes unless you ask not to be.

## Supported versions

Only the latest commit on `main` is supported while SYNQ is pre-1.0.

## How SYNQ protects sign-in and data

- Sign-in uses passkeys (the phone's own fingerprint, face or PIN); the server keeps only public keys.
- Sessions and webhooks are signed with HMAC-SHA256; API tokens are long random values. No JWTs, so no signing keys to steal or forge.
- A session ends when its device is removed or the person is deactivated.
- Every write is checked on the server for role and origin; bodies over 2 MB are refused.
- For HTTPS, see [post-quantum readiness](../docs/deploy.md#post-quantum-readiness).

## What is in scope

- Clocking in for someone else without their phone (proxy attendance).
- Forging, replaying or editing a signed clock record.
- Reading or changing another person's data, or acting above your role.
- Bypassing manager approval of a new phone.
- Anything that leaks secrets from `data/config.json` or the database.

The design and its known limits (for example, fake-GPS apps on a person's own
phone) are described in [docs/legal/safety-measures.md](../docs/legal/safety-measures.md)
and [docs/pilot-runbook.md](../docs/pilot-runbook.md#known-limits-say-them-up-front).
