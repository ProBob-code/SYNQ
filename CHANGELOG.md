# Changelog

All notable changes to SYNQ are listed here. SYNQ follows [semantic versioning](https://semver.org/); until 1.0, a minor version may change the API or the data format, and the release notes will say how to upgrade.

## 0.1.0 (beta) - 2026-12-09

The first public release. SYNQ has been tested end to end and in CI on Linux, Windows and macOS, but it has not yet been through a full month close and payroll at a live organisation. For the first month, run it next to your current system and compare the totals.

### Attendance

- Staff check in and out by unlocking their own phone. Each check-in is signed with a passkey and checked once against the office location by GPS. SYNQ never receives fingerprints, faces or PINs.
- Managers approve each new phone in person by typing the code the phone shows. IT can also register a phone directly with a one-time QR code.
- Check-ins made away from the office go to the manager for approval. Check-ins made without a network are saved on the phone and uploaded later with their real time.
- Breaks are counted from check-out to check-in. There's an 8-hour daily target but no cut-off, so extra hours cover short days anywhere in the month.
- Month end: the employee submits the month, the manager approves it and HR locks it. Then SYNQ produces the payroll upload file, and any month can be exported to Excel.
- Leave types, quotas, balances and approvals, with escalation after 48 hours.
- Dashboards for employees and for managers, in light and dark themes.
- Skills API: hours split by project, served read-only once a month is locked.

### Running it

- **Self-hosted:** Node.js and SQLite, or Docker. A one-line installer for macOS, Linux and Windows, the `synq` command (`demo`, `doctor` and more) and built-in backups.
- **Inside your product:** as Node middleware with your own base path, or inside a Cloudflare Worker with one Durable Object per organisation. Includes a typed JavaScript client, signed webhooks and the `managedBy` setting.
- **Monitoring:** a System page and a Prometheus metrics endpoint.

### Security

- Sessions are tied to the phone that signed in, and revoking the phone ends them.
- The Skills API refuses requests that don't carry its token.
- Requests are limited to 2 MB. Requests that change data must come from SYNQ's own origin.
- Security headers are set on every response, and the Content Security Policy uses hashes.
- See [SECURITY.md](.github/SECURITY.md) to report a vulnerability, and [docs/deploy.md](docs/deploy.md#post-quantum-readiness) for post-quantum TLS.

### Known limits

- One SYNQ instance serves one organisation. Products with several customers run one instance per customer. On Cloudflare this is built in.
- Each person needs a manager to approve their phone.
- GPS can be faked by a determined person. See [the known limits](docs/pilot-runbook.md#known-limits-say-them-up-front).
