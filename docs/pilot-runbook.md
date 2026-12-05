# SYNQ pilot runbook

This runbook takes one team of 20–30 people through a one-month pilot running
beside the existing attendance system (RFID cards, biometric terminals or paper), ending in a go / no-go.

## Before day 1 (IT + HR, about half a day)

1. **IT deploys the server** using [deploy.md](deploy.md). Run setup with the office coordinates.
2. **The first IT admin opens the setup link** on their computer and unlocks with Windows Hello or Touch ID. That is their sign-in key.
3. **Admin → Offices & locations.** Stand in the middle of the office with a phone or laptop and press *Use my current location*. Then:
   - Check it on the map.
   - Set the radius (start with 250 m).
   - Choose *Manager approves*. If you'd rather watch for a week first, choose *Record & flag*.
4. **Admin → People & phones → Import CSV.** Use the template, with managers in the same file. Then for each person:
   - *Edit* to check their manager and roles.
   - For HR and managers who will use a laptop, click *+ Computer key*.
5. **HR → Leave balances.** Enter each person's balance on the start date. Monthly PL accrual then runs on the 1st.
6. **HR → Holidays.** Enter the office calendar.
7. **Projects & splits.** Add the pilot's projects (codes from SAP) and each person's usual split.
8. **Skills platform (optional).** Give its team the API token printed by setup, plus [skills-api.md](skills-api.md).
9. **Privacy notice.** HR and legal review the [Privacy policy](legal/privacy-policy.md), [Terms of use](legal/terms-of-use.md) and [Safety measures](legal/safety-measures.md) and the inventory in [privacy.md](privacy.md), fill in the contact and retention placeholders, settle the *Decisions for legal* at its end, and tell the pilot team (the app shows the same notice at `#/privacy`):
    - **recorded:** employee ID and name; phone model, OS and browser; each check-in, break and check-out time; at each tap, whether it was at the office and the distance; the exact position only for a tap away from the office;
    - **never recorded:** fingerprint, face, PIN or password (the phone checks them itself); location at any time other than the moment of a tap; location on approved WFH days; contacts, photos or phone number.

## Day 1 — register phones (2 minutes per person)

**Usual route: the employee portal plus manager approval**

1. The person opens SYNQ on their phone, chooses **Employee portal**, types their Employee ID and taps **Register this phone**. They allow location and unlock with their fingerprint, face or PIN.
2. The phone shows a 6-digit **pairing code**. Their manager opens **Manager portal → Phone approvals**, checks the device and how far from the office it was registered, types the code from the person's phone, and clicks **Approve**. Do this with the person in front of you: the code proves the phone being approved is the one in their hand. Never accept the code by chat or email. Five wrong codes cancel the request, and the person registers again.
3. The person opens **Check in on this phone** and can check in from then on. Suggest they add SYNQ to the home screen so it opens with no network.

**Alternative route: IT registers the phone directly**

The person stands with the IT admin:

1. The admin clicks **Register phone** on the person's row. A one-time QR appears, valid for 15 minutes.
2. The person scans it with the phone camera and allows location. They tap *Create my attendance key* and unlock with their fingerprint, face or PIN.
3. The row shows **Registered**. Click the device name to see what was recorded.

**People without a smartphone:** untick *Has a smartphone* in *Edit*. Their manager adds their time with a reason, from **Today & corrections**.

## Every day

- **Staff:** open SYNQ on their phone, tap the button and unlock. Each tap flips them in or out:
  - tap on arrival (check in);
  - tap when leaving for lunch or a break (check out), and again when back (check in) — the gap is the break;
  - tap when going home. Out for 4 hours or more, and that check-out counts as the day's check-out.
  A second tap within 3 minutes is ignored, so a double tap never checks anyone out.
  With no network it still works: the phone shows *Saved on this phone* and uploads by itself later, at the time they tapped. They should not uninstall the app or clear its data while anything is *Waiting to upload*. On an approved WFH day the same buttons record a remote check-in with no location.
- **Managers:**
  - **Team dashboard** shows who is in, on a break, not in, or on leave, plus location exceptions and long breaks.
  - **Today & corrections** shows each person's timeline. Add missing time (always with a reason).
  - **Leave requests:** decide them.
- **Forgot to check out:** the day is closed 12 h after arriving and credited with 8 h only. It is flagged *no check-out*. If the person did check out but the phone was offline, the real check-out replaces that close when it uploads. More than 3 in a month flags the person to their manager.

## Month end (working days 1–6)

| Day | Who | What |
|---|---|---|
| 1–3 | Each person | **My month** → check, fix open days → *Submit*. Unsubmitted months submit themselves at the end of day 3. |
| 4–5 | Manager | **Month approval** → approve, or send specific days back with a reason. Check LOP; overturn it with a reason if needed. |
| 6 | HR | **Month close** → *Lock*. Then *SAP upload file* → upload it in SAP → *Mark as uploaded* with SAP's reference. |

Locking a month also turns its approved project hours into skill-map evidence. Those hours then appear in the Skills API.

## Daily checks during the pilot (5 minutes)

- **Old-system comparison:** compare a few people's SYNQ hours with the old system for the same days. The gate needs these to match.
- **Location exceptions (Team dashboard):**
  - Many *location turned off*: coach people to allow location for SYNQ.
  - Many *away from the office* while inside the building: GPS indoors is poor, so widen the radius.
  - Check-ins marked *made offline*: normal in places with no signal; many of them from one person are worth a conversation.
- **Admin → Audit log:** every change, with who made it and why.

## Go / no-go (end of week 18)

A suggested gate:

- [ ] Pilot hours match the old system's for the same days.
- [ ] Every pilot manager approves the month in under 15 minutes.
- [ ] HR's SAP upload needs no manual fixes.

## Known limits (say them up front)

- **Fake-GPS apps:** these exist. The check-in must be signed by the person's own approved phone after its unlock, so a colleague cannot check in for them without their phone and its PIN; but a fake location on the person's own phone is not detectable. Only a door lock fully stops a determined proxy.
- **Offline times:** the phone uses the server time it learned at its last contact. If the app was closed and reopened with no network, it relies on the phone's own clock until it reconnects; such check-ins are marked *made offline* for the manager to see.
- **Offline needs HTTPS:** the app opens with no network only over the company's https:// address.
- **iPhone notifications:** these work only after the app is added to the home screen. Email and Teams delivery is not connected yet; notifications show in the app (bell icon).
- **SAP:** the connection is file-based until the SAP team confirms the system (decision 1).
