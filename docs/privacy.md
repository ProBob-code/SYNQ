# SYNQ — privacy notice and data inventory

This document is for HR, legal and the company's data-protection contact. It
describes what the SYNQ software collects, why, who can see it, and what it
never collects. It is written from the code: if the code changes what is
collected, this file and `apps/web/src/components/Privacy.tsx` (the notice the
employees see in the app, at `#/privacy`) change in the same commit.

The documents staff see are in [legal/](legal/): the
[Privacy policy](legal/privacy-policy.md), [Terms of use](legal/terms-of-use.md)
and [Safety measures](legal/safety-measures.md). The app shows those same files
at `#/privacy`, `#/terms` and `#/safety`, so editing them changes the app.

It is not a legal opinion. The legal basis, the retention periods and the
company's formal notice to staff (for example under India's DPDP Act 2023, or
GDPR for EU staff) are for legal to set. See *Decisions for legal* at the end.

## In one paragraph

Staff check in and out by tapping one button in SYNQ on their own registered
phone (tap in, tap out, tap in again: a gap under 4 hours is a break) and unlocking it with their fingerprint, face or PIN.
The phone checks the fingerprint, face or PIN itself and only produces a
signature. SYNQ never receives them. At the moment of the tap, and only then,
the phone reads its location once. SYNQ keeps whether that was at the office and
how far away it was. It keeps the exact position only when the tap was away
from the office, so the manager can decide on it. Nothing runs in the
background: there is no tracking during the day, after work or on days off.

## Never collected

| Never collected | How the software ensures it |
|---|---|
| Fingerprints, face data or any biometric | Clock-in uses passkeys (WebAuthn). The phone's own secure hardware checks the fingerprint, face or PIN. The browser API gives websites only a signature and a "user verified" flag, never biometric data. |
| Phone PIN, pattern or password | Same: the unlock happens inside the phone's operating system. SYNQ has no password field for staff at all. |
| The private key of the passkey | It never leaves the phone's secure hardware. The server stores only the public key, which cannot sign anything. |
| Location in the background | The app requests the location once, inside the button's handler, at the moment of the tap (and once at phone registration). There is no `watchPosition`, no background sync with location, no geofencing, and no location while the app is closed. |
| Location on an approved work-from-home or on-duty day | A tap on such a day is recorded as *remote* with no coordinates. |
| Exact position for a normal check-in at the office | Only "inside", the distance in metres and the GPS accuracy are stored. The coordinates are dropped. |
| Where the phone was at registration | Only the distance from the office and the accuracy are stored. |
| Phone number, contacts, photos, camera, microphone, other apps, browsing | SYNQ is a web page. It asks for no such permission. (The camera is used only if someone chooses to scan the one-time registration QR an IT admin shows them; no image is stored or sent.) |

## What is kept, and why

| Data | Why | Where it comes from |
|---|---|---|
| Name, Employee ID, SAP number, email, office, manager, roles | Whose hours these are; payroll in SAP | HR / IT import |
| Phone: public key, model, OS, browser, passkey provider, when it was registered and approved, by whom | Check that a check-in was signed by the person's approved phone | Phone registration |
| Distance from the office at registration, and GPS accuracy | Lets the manager see the phone was registered at or near the office | Phone registration |
| Each check-in, break and check-out: time, which button, which office, whether it was made offline | Hours, breaks, LOP, the monthly timesheet | Each tap |
| Location verdict and distance at each tap | Confirm attendance was at the office | Each tap |
| Exact coordinates and accuracy, **only** for a tap away from the office (or with location off, the reason) | So the manager can approve or refuse it (for example a client visit). It then stays as the record of that decision. | Each tap away from the office |
| Leave requests, balances, holidays | Leave and payroll | Employee, manager, HR |
| Monthly submissions, approvals, LOP, corrections with their reasons | Month close and SAP | Employee, manager, HR |
| Project splits and approved project hours | Skills evidence | Employee, manager |
| Audit log: who changed what, when, and why | Disputes and audits | Every change |
| Notifications shown in the app | Tell people what needs their action | System |

## Who sees what

Every rule below is enforced on the server (`packages/engine/src/view.ts`), not
only hidden in the screens.

| Who | Sees |
|---|---|
| The person | All of their own data |
| Their manager | Their team's attendance, breaks, leave, check-ins away from the office, and phones waiting for approval |
| HR | Attendance, leave and payroll data for everyone |
| IT administrators | People, roles, offices and phones. **Not** attendance, leave or locations. The audit log shown to them leaves out attendance entries. |
| Other colleagues | Name, Employee ID, title, office, manager, and the skill map (skills and approved hours per project). **Never** check-in times, locations or leave. |
| Skills platform (API token, optional) | Approved project hours per person, after a month is locked |
| SAP | The approved monthly totals in the upload file HR sends |

Every export (Excel, SAP file, backup download) is written to the audit log
with who made it.

## The phone when it is offline

A tap made with no network is saved on the phone before anything is sent. It
uploads by itself when the network is back. While it waits, the phone holds:

- the record of the tap: which button, the time, a random one-time number, the
  passkey's id, and the one location reading taken at the tap (or the reason
  there was none);
- the passkey's signature over that record.

It is kept in the browser's local storage for SYNQ's address only, and removed
once the server has confirmed it. It holds no biometric data, PIN or password.
The signature means nobody, including the employee, can change the time or the
place after the tap: the server checks the signature against the record it
receives and refuses any change.

A tap that reaches the server more than 2 minutes after it was made is marked
*made offline*, so the manager can see it. A tap for a month that HR has already
locked is not changed silently: it goes to the manager, who adds a correction.

The phone also keeps the last few answers from the server (for example
"Recorded 09:02") so the person can see them, and the server's time, so the
times of offline taps are correct.

## Security measures (summary)

- Passkeys only: no staff passwords to steal or reuse.
- A new phone works only after the person's manager approves it, by typing a
  6-digit code shown on that phone, in person. Five wrong codes cancel it.
- Every check-in is signed by the phone; edited or replayed records are refused.
- Strict role checks on the server; cross-site writes refused; rate limits on
  sign-in and registration; security headers and a strict content policy.
- All data stays on the company's own server: no cloud service, no analytics,
  no advertising, no third-party scripts.
- Data files are readable only by the service account. Back-ups must be
  protected in the same way (see the deploy guide).

## Decisions for legal

These are not decided by the software and need an owner:

1. **Legal basis and notice.** The formal notice to staff, and consent where it
   is needed. The in-app notice (`#/privacy`) can link to it.
2. **Retention.** How long attendance, locations of away check-ins, audit log
   entries and removed phones are kept. SYNQ does not delete anything
   automatically yet; it can be added once periods are set.
3. **Erasure and access requests.** The process for a leaver or a request to
   see or correct data. HR can see and export a person's data today; deletion
   is a manual step on the server.
4. **Encryption at rest.** The SQLite file is protected by file permissions,
   not encrypted. Use disk encryption on the server if policy requires it.
5. **Colleague visibility of project hours** on the skill map: confirm this is
   acceptable, or limit it to managers.
6. **Fake-GPS apps.** Location is a check, not proof. Decide how disputes about
   location refusals are handled (the manager can approve them today).
