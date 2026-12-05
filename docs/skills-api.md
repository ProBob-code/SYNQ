# Skills API: integration guide

SYNQ does the clock-in, leave, monthly approval and payroll export. Any skills,
resourcing or HR platform can then use its **approved work hours** as evidence
on each skill:

> React — used on Project Atlas, 340 approved hours

This guide is for developers of the consuming platform. The full contract is in
[openapi.yaml](openapi.yaml).

## Who owns what

| Attendance service (this repo) | Skills platform (yours) |
|---|---|
| Phones, QR scans, in/out, breaks | Skills catalogue, self-ratings |
| Leave, LOP, monthly approval, SAP | Which skills were used on which project, confirmed by the project lead |
| Each person's usual project split, and the one-tap changes on days that differ | Skill pages, referral search, growth charts |
| **Approved hours per person × project × month** → served by this API | Evidence = approved hours on projects where the skill is confirmed |

The demo UI in `apps/web` also has simple skills screens (*Skill map*,
*Find people by skill*). They only show the data flow. Your own UI
replaces them.

## Connecting

- **Base URL**
  - Demo: `http://<laptop>:5173/api/v1/skillmap` (run `npm run dev`)
  - Pilot: `https://<synq-server>/api/v1/skillmap` (your own server)
- **Auth:** `Authorization: Bearer <token>`
  - Demo token: `demo-skillmap-token`
  - Pilot server: printed by `npm run setup` (also in the server's `data/config.json` as `skillmapToken`), shared with your backend only. Keep it out of browser code.
- **Methods:** `GET` only, JSON responses.
  - CORS is open in the demo.
  - On the pilot server it is off unless `SYNQ_SKILLMAP_ORIGIN` names the skills platform's web origin.

```bash
curl -H "Authorization: Bearer demo-skillmap-token" \
  "http://localhost:5173/api/v1/skillmap/employees/40010105/hours"
```

```json
{
  "employeeCode": "EMP1041",
  "data": [
    { "projectCode": "P-24017", "projectName": "Project Atlas", "approvedHours": 508.02,
      "from": "2026-03", "to": "2026-10",
      "months": [{ "month": "2026-03", "approvedHours": 56.67 }] },
    { "projectCode": "P-24022", "projectName": "Project Helix", "approvedHours": 120,
      "from": "2026-09", "to": "2026-09", "months": [{ "month": "2026-09", "approvedHours": 120 }] }
  ]
}
```

## Endpoints

| GET | Use it for |
|---|---|
| `/project-hours?since=&until=&employeeCode=&projectCode=` | The main feed: one row per person × project × month. Sync this. |
| `/employees/{code}/hours?since=` | A person's evidence: total hours per project, the months covered, and a monthly breakdown. |
| `/projects/{code}/actuals` | Project actuals: hours per person. |
| `/months` | Which months are final. Re-pull hours when a month turns `final: true`. |
| `/employees` | Match people by `code`, `sapPernr` or `email`. |
| `/projects` | Project codes (from SAP) and the project lead's code. |

## Rules you can rely on

1. **Only approved hours.** A month appears only after its manager has approved it and HR has locked it. Locked months never change.
2. **Late corrections come as adjustments.** A correction to a locked month is added to the next open month, so the past is never rewritten. A month you have already synced stays correct.
3. **The split is already applied.** Hours are worked time × the person's project split for each day (their usual split, or a different one they picked for that day).
4. **Breaks are excluded.** Only time checked in counts, never the time between scanning out and back in.
5. **Nothing private.** Daily attendance, breaks, short days, leave and LOP are never returned. Other teams see the skill, the hours and the project names only.

## Suggested sync

1. Every night, call `GET /months`. For any month that is newly `final: true`, call `GET /project-hours?since=<month>&until=<month>`.
2. Upsert on the key (employeeCode, projectCode, month). Rows are final, so replacing them is safe.
3. Work out a skill's evidence as the sum of `approvedHours` on projects where that skill is confirmed by the project lead.
4. Referral search example: people with Kubernetes and at least 200 approved hours in the last two years. Filter your evidence with `month >= today − 24 months`.

## Optional webhook

A webhook (`SKILLMAP_WEBHOOK_URL` on the SYNQ server) to be told when a month locks,
instead of polling. The payload is:

```json
{ "event": "month.locked", "month": "2026-11", "employees": 17 }
```

This is signed with `X-Signature: hex(HMAC-SHA256(SKILLMAP_API_TOKEN, body))`.
The webhook is not built yet — a good first contribution.

## Embedding the attendance screens in another app

The attendance UI is a single-page app with hash routes. While piloting, it
can be linked to or framed from another app:

| Route | Screen |
|---|---|
| `#/me` | Employee: today, breaks, monthly balance |
| `#/me/month` | Employee: timesheet |
| `#/me/leave` | Employee: leave |
| `#/team` | Manager: month approval |
| `#/team/today` | Manager: the real day — every break |
| `#/team/leave` | Manager: leave approvals |
| `#/hr/close` | HR: month close and SAP |
| `#/admin/people` | Admin: register people and their phones |
| `#/phone` | The phone screen: one button to check in and out |

Both apps should use the same company SSO (Microsoft Entra / Google) so
people sign in once.
