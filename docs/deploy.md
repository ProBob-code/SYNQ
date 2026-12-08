# Deploying SYNQ on your own server

SYNQ runs entirely on your own infrastructure. It is one Node.js process that:

- serves the web app, the API, the phone screens (with an offline shell, so check-in works with no network) and the Skills API;
- runs the scheduled jobs (no separate scheduler needed);
- stores everything in one SQLite file in a data folder you choose (no database server).

There is no cloud dependency.

## What IT needs to provide

| Need | Why |
|---|---|
| A server: Windows Server 2019+ or Linux, 2 vCPU, 2 GB RAM, 10 GB disk | Ample for a 20–30 person pilot, and for the full 200 people |
| **Node.js 22.13 or later** (24 LTS recommended), or Docker | Runtime. SQLite is built into Node — nothing else to install |
| **An HTTPS address**, e.g. `https://synq.company.local`, with a certificate the phones trust | Phones only allow passkeys (fingerprint / face / PIN) and location on HTTPS. A company-CA certificate works only if the CA is installed on the phones; otherwise use a publicly trusted certificate for an internal name. |
| Reachable from staff phones on office Wi-Fi | Phones upload check-ins as they happen; ones made with no network upload when the phone is back on Wi-Fi |
| A backup of the data folder | It holds the database file and the secrets (`config.json`) |

The phones need nothing installed: they use the browser (adding SYNQ to the home screen is recommended, so it opens with no network).

## Option A — Windows Server with IIS (recommended if you run IIS already)

```powershell
# 1. Get the code onto the server, then in the repository folder:
npm ci
npm run build

# 2. First-time setup: creates D:\SYNQ\data\config.json (secrets) and synq.db,
#    and prints a one-time link for the first IT admin.
$env:SYNQ_DATA_DIR = "D:\SYNQ\data"
$env:SYNQ_ORIGIN   = "https://synq.company.local"
npm run setup -- --office "Chennai office" `
  --lat 13.0108 --lng 80.2125 --radius 250 `
  --admin-name "Arjun Pillai" --admin-code EMP1201 --admin-email arjun.pillai@example.com

# 3. Run it as a Windows service (needs NSSM, https://nssm.cc):
.\deploy\windows\install-service.ps1 -DataDir "D:\SYNQ\data" -Origin "https://synq.company.local"
```

4. In IIS, create a site bound to `https://synq.company.local` with the company certificate.
5. Install the **URL Rewrite** and **Application Request Routing** modules, and enable the ARR proxy.
6. Put `deploy/windows/web.config` in the site folder. IIS then forwards everything to SYNQ on `127.0.0.1:8080`.

## Option B — Linux with nginx

```bash
sudo useradd --system --home /opt/synq synq
sudo mkdir -p /opt/synq /var/lib/synq && sudo chown synq /var/lib/synq
# copy the repository to /opt/synq, then:
cd /opt/synq && sudo -u synq npm ci && sudo -u synq npm run build
sudo -u synq SYNQ_DATA_DIR=/var/lib/synq SYNQ_ORIGIN=https://synq.company.local \
  npm run setup -- --office "Chennai office" --lat 13.0108 --lng 80.2125 \
  --admin-name "Arjun Pillai" --admin-code EMP1201 --admin-email arjun.pillai@example.com
sudo cp deploy/linux/synq.service /etc/systemd/system/ && sudo systemctl enable --now synq
sudo cp deploy/linux/nginx-synq.conf /etc/nginx/conf.d/ && sudo nginx -t && sudo systemctl reload nginx
```

## Option C — Docker

```bash
docker compose -f deploy/docker-compose.yml build
docker compose -f deploy/docker-compose.yml run --rm synq npm run setup -- --office "Chennai office" ... (as above)
docker compose -f deploy/docker-compose.yml up -d
```

Edit `SYNQ_ORIGIN` in `deploy/docker-compose.yml` first. Then publish port 8080 through your reverse proxy with HTTPS.

## Option D — no reverse proxy

The server can serve HTTPS itself:

```
SYNQ_TLS_CERT=D:\certs\synq.crt  SYNQ_TLS_KEY=D:\certs\synq.key  PORT=443  npm start
```

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `SYNQ_ORIGIN` | `http://localhost:8080` | **The exact https:// address people open.** Passkeys are bound to this name; changing it later means everyone re-registers. |
| `SYNQ_DATA_DIR` | `./data` | Folder for `synq.db`, `config.json` and `backups/` |
| `PORT` / `HOST` | `8080` / `0.0.0.0` | Where the Node process listens (use `127.0.0.1` behind a proxy) |
| `SYNQ_TIMEZONE` (or `TZ`) | `UTC` | Office time zone (IANA name, e.g. `Asia/Kolkata`): working days, 09:00 jobs, displayed times. SYNQ uses it without changing the process clock. |
| `SYNQ_SAP_MODE` | `file-only` | The pilot uses the SAP upload file until a SAP connector is built (decision 1) |
| `SYNQ_TLS_CERT`, `SYNQ_TLS_KEY` | — | Serve HTTPS directly (option D) |
| `SYNQ_SKILLMAP_ORIGIN` | — | Allow a skills platform's web app to call `/api/v1/skillmap` from a browser (CORS) |
| `SYNQ_BACKUP_DIR`, `SYNQ_BACKUP_KEEP_DAYS` | `<data>/backups`, `30` | Daily backup location and retention |
| `SYNQ_LOG_NOTIFICATIONS` | — | Log notifications to the console (email / Teams delivery is not connected yet) |
| `SYNQ_TRUST_PROXY` | off | Set to `1` **only** behind your own reverse proxy (nginx / IIS ARR) that sets `X-Forwarded-For`. Rate limits then use the client address the proxy reports. Left off, a client could fake that header to dodge the limits. |

## Backups and restore

- **Automatic backups:** every day at 02:00 the server writes `backups/synq-<date>.db`, a consistent copy taken while it runs, and keeps 30 days.
- **On demand:** run `npm run backup` (with the same `SYNQ_DATA_DIR`).
- **Restore:** stop the service, replace `synq.db` with the backup, then start the service.
- **Also back up `config.json`.** Without it, sessions and the Skills API token change, and you would have to re-issue them.
- HR or admins can download a full JSON export from `/api/admin/export`.

## Health and logs

- `GET /api/health` returns `{ ok, version, time }`. Use it for monitoring.
- Logs go to stdout:
  - Windows service: `<data>\logs` (set by `install-service.ps1`)
  - Linux: `journalctl -u synq`

## Security notes

- **Secrets:** `config.json` holds the session secret and the Skills API token. Only the service account should be able to read the data folder.
- **No biometrics:** the server never receives fingerprints, faces or PINs. It stores each device's passkey public key and a "verified by the device" flag.
- **Location:** a phone's location is read once at registration and once at each check-in or check-out tap, never in the background. Only the distance from the office is kept, except for a tap away from the office, which the manager decides on. It is visible only to the person, their manager and HR. See [privacy.md](privacy.md) for the full inventory, and the decisions it leaves to HR and legal.
- **Signed check-ins:** each check-in is signed on the phone; the server refuses one that was edited or replayed, and records an uploaded-twice check-in once.
- **Writes are checked:** every write is checked server-side, including the person's role and that it comes from the SYNQ site. A deactivated person loses access at once.
- **Sessions follow the device:** a session made with a phone's or computer's passkey ends as soon as that device is removed (lost phone, replaced phone, someone leaving). Sessions last at most 12 hours.
- **Tokens are opaque:** sessions and webhooks are signed with HMAC-SHA256; the integration and Skills API tokens are long random values checked on the server. SYNQ uses no JWTs. An API whose token is not set is off, never open.
- **Request size:** bodies over 2 MB are refused before they are read.

### Post-quantum readiness

Someone recording traffic today could decrypt it once large quantum computers exist ("harvest now, decrypt later"). What SYNQ itself signs is already safe from that: sessions, webhooks and tokens use HMAC and random secrets, not RSA or elliptic-curve signatures. The part to upgrade is **HTTPS in front of SYNQ**: turn on hybrid post-quantum key exchange (X25519MLKEM768). Current Chrome, Edge, Firefox and Safari already offer it, so phones need nothing.

| In front of SYNQ | What to do |
|---|---|
| nginx (Option B) | Build against OpenSSL 3.5 or newer, then uncomment `ssl_ecdh_curve X25519MLKEM768:X25519:prime256v1;` in `nginx-synq.conf`. Check with `nginx -t`. |
| Caddy | Recent versions offer it by default. |
| Cloudflare | On for visitors by default. Reach the server through Cloudflare Tunnel to cover the origin side too. |
| IIS (Option A) | Depends on Windows Server support for ML-KEM; until then, Cloudflare Tunnel or nginx in front is the simplest route. |
| Inside your own Node server | Your product's TLS settings apply. Node with OpenSSL 3.5 or newer offers it by default. |

To check: open SYNQ in Chrome, then DevTools → Security. The connection should show `X25519MLKEM768`.

Passkeys (the phone unlock) use elliptic-curve signatures. These are made live for a one-time challenge, so recorded traffic does not help an attacker later. Post-quantum passkeys depend on Apple, Google and Microsoft adding them to phones; SYNQ will accept them when its WebAuthn library does.
- **Updating:** stop the service, get the new code, then run `npm ci` and `npm run build`, and start the service. The data folder is untouched.
