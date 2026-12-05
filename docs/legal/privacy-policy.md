# SYNQ — Privacy policy

**Draft for HR and legal review · version 2026-12-04**

This policy explains what personal data SYNQ, the company's attendance and
work-hours system, collects about you, why, who sees it, how long it is kept,
and your rights. The detailed data inventory for HR and legal is in
`docs/privacy.md`.

## In short

- **No biometrics, PINs or passwords.** Your phone checks your fingerprint,
  face or PIN itself. SYNQ only receives a signature that says "verified".
- **No tracking.** Your location is read once, only at the moment you tap to
  check in or out (and once when you register your phone). Nothing runs in the
  background: not during the day, not after work, not on days off.
- **As little location as possible.** At the office, SYNQ keeps only "at the
  office" and the distance, not where you were. Your exact position is kept
  only for a tap away from the office, so your manager can approve it. On an
  approved work-from-home or on-duty day, no location is kept at all.
- **Stays in the company.** All data is kept on the company's own servers. No
  cloud service, no advertising, no analytics, no sale.

## 1. Who is responsible

The company that employs you is responsible for your data in SYNQ
("data fiduciary" under India's Digital Personal Data Protection Act 2023;
"controller" under the GDPR where it applies).
Contact: **[HR to add the data-protection / grievance officer's name and email]**.

## 2. What we collect, and why

| What | Why |
|---|---|
| Name, Employee ID, SAP number, work email, title, office, manager, roles | To know whose hours these are; payroll in SAP |
| Your phone's passkey **public** key, model, operating system and browser, and when it was registered and approved | To check that a check-in really came from your approved phone. The public key cannot be used to sign anything. |
| How far from the office your phone was when registered (not where it was) | So your manager can see it was registered at or near the office |
| The time of each check-in and check-out, the office, and whether it was made offline | Hours, breaks, loss of pay, the monthly timesheet |
| At each tap: whether you were at the office, and the distance | To confirm attendance at the office |
| Your exact position, **only** for a tap away from the office (or why there was no location) | So your manager can approve or decline it; it then stays as the record of that decision |
| Leave requests and balances; month submissions, approvals and corrections with reasons | Leave, payroll and month close |
| Project splits and approved project hours | Skills evidence of your project experience |
| An audit log of who changed what, when and why | To resolve disputes and for audits |

## 3. What we never collect

- Your fingerprint, face or any other biometric data.
- Your phone PIN, pattern or password, or the private part of your passkey.
- Your location at any time other than the moment of a tap or registration.
- Your location on an approved work-from-home or on-duty day.
- Your phone number, contacts, photos, files, camera images, microphone, other
  apps or browsing.

## 4. On your phone

SYNQ is a web app. On your phone it keeps:

- the passkey, inside your phone's secure hardware (SYNQ cannot read it);
- check-ins made with no network, until the server confirms them. Each holds
  only the time, the one location reading taken at the tap, a random number and
  the passkey's signature. They are removed once uploaded;
- the last few answers from the server, the server's time, and a session cookie.

## 5. Who can see your data

| Who | What |
|---|---|
| You | All of your own data |
| Your manager | Your attendance, breaks, leave, taps away from the office, your phones awaiting approval |
| HR | Attendance, leave and payroll data for everyone |
| IT administrators | People, roles, offices and phones; **not** attendance, leave or locations |
| Other colleagues | Your name, Employee ID, title, office, manager and your skill map (skills and approved hours per project); **never** your check-in times, location or leave |
| SAP (payroll) | Your approved monthly totals |
| Skills platform (if your organisation connects one) | Your approved project hours, after the month is locked |

These limits are enforced by the server, not only hidden on screen. Every
export is recorded in the audit log with who made it.

## 6. How long we keep it

**[Legal to set the periods.]** Proposed defaults for legal to confirm:

- attendance, leave and month records: as long as payroll and labour law
  require;
- exact positions from taps away from the office: until the month is locked,
  plus the period for disputes;
- removed phones: their public key and details, for the audit period;
- daily server backups: 30 days.

SYNQ does not delete records automatically yet; this will follow the periods
legal sets.

## 7. Your rights

You can ask HR to:

- show you the data SYNQ holds about you (you can also see it yourself in
  SYNQ);
- correct anything that is wrong (your manager can correct times, with a
  reason);
- explain how a decision about your hours or pay was made;
- remove a phone you no longer use;
- erase data that is no longer needed, within the limits of payroll and labour
  law;
- name someone to exercise your rights if you cannot (DPDP Act nomination).

You can also complain to the data-protection contact in section 1, and, if you
are not satisfied, to the Data Protection Board of India (or your local
supervisory authority under the GDPR).

## 8. Security

See [Safety measures](#/safety) for how SYNQ protects your data.

## 9. Changes

When this policy changes, SYNQ shows the new version before it applies, with a
summary of what changed.
