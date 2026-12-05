# SYNQ — Safety measures

**Version 2026-12-04**

How SYNQ protects employees' data and keeps attendance records trustworthy.
Everything listed under *In place* is built into the software today. Items
under *For the company to do* depend on how the server is run.

## In place

### Your identity

- **Passkeys, no passwords.** Staff sign in and check in with a passkey: the
  phone's own fingerprint, face or PIN unlock. There is no SYNQ password to
  steal, guess or reuse.
- **Biometrics never leave the phone.** The phone's secure hardware checks the
  fingerprint or face and only returns a signature. The server stores only the
  public key, which cannot be used to sign anything.
- **A new phone needs the manager, in person.** After registering, the phone
  shows a 6-digit pairing code. The manager must type that code to approve it.
  Five wrong codes cancel the request. Registration codes from IT expire after
  15 minutes and work once.
- **Computer keys cannot clock in.** Keys registered on a laptop can sign in to
  the portals but are refused for check-in.

### Check-ins that cannot be faked or changed

- **Signed by the phone.** Every check-in is a record (time, the one location
  reading, a random number) signed by the phone's passkey after its unlock. The
  server rebuilds what was signed from the record it receives: any change to
  the time or place after signing breaks the signature and the record is
  refused.
- **Never counted twice.** Each tap carries a unique number. An upload that is
  repeated after a dropped connection is recorded once.
- **Double taps ignored.** A second tap within 3 minutes is ignored, so nobody
  is checked out by accident.
- **Location at the moment of the tap only.** A tap away from the office is not
  recorded as attendance until the person's manager approves it.
- **Phone clocks cannot move time forward.** A time ahead of the server is
  treated as "now". Taps that arrive late are marked *made offline* so the
  manager can see them.
- **Locked months stay locked.** A check-in that arrives after HR has locked a
  month goes to the manager as an adjustment; it never changes the month
  silently.

### Nothing lost offline

- Each tap is saved on the phone **before** it is sent, and removed only when
  the server has answered it. Network errors keep it and retry by themselves.
- Uploads start when the network returns, when the app is opened, and every
  15 seconds while anything is waiting. Only one tab uploads at a time.
- A real check-out that arrives after the automatic 12-hour close replaces
  that close.

### Who sees what

- Every view is filtered on the server by role: the person, their manager, HR,
  IT and colleagues each see only what the Privacy policy says.
- IT administrators manage people and phones but do not see attendance,
  leave or locations; the audit log shown to them leaves out attendance.
- Sign-in, registration and code pages never show whose an Employee ID is
  (no names before sign-in), and guessing IDs or codes is rate-limited.
- Employees cannot approve their own leave, phones or location exceptions; HR
  cannot approve their own leave.
- Every change is in the audit log with who, when and why. Every export (Excel,
  SAP file, backup download) is logged too.

### The server

- **Attacks on sign-in are slowed:** per-network limits on sign-in (30 per
  15 minutes), registration codes (10 per 15 minutes, 100 overall) and phone
  registration (15 per 15 minutes).
- **Sessions:** HTTP-only, secure, same-site cookies that expire after 12
  hours. Writes must come from SYNQ's own pages. A deactivated person loses
  access immediately.
- **Browser protections:** a strict content security policy (no third-party
  scripts, no inline scripts except SYNQ's own by hash), no framing, no
  referrer, HTTPS enforced (HSTS), and the microphone, payment and USB features
  disabled.
- **Data stays in-house:** one server, one database file, on company
  infrastructure. No cloud service, analytics, advertising or third-party
  trackers.
- **Private files:** data and backup files are created readable only by the
  service account. Daily backups are kept 30 days.
- **Input checks:** check-ins, leave requests and registrations are validated
  on the server field by field; anything unexpected is dropped or refused, and
  error messages do not reveal internals.
- **Tested:** automated tests use real passkey signatures to check forged and
  edited records, replays, unapproved phones, computer keys, location
  refusals, offline uploads, role limits and cross-site writes.

## For the company to do

| Measure | Owner |
|---|---|
| Serve SYNQ only over HTTPS with a certificate the phones trust | IT |
| Set `SYNQ_TRUST_PROXY=1` only behind the company's own reverse proxy | IT |
| Restrict the server and its data folder to the service account; enable disk encryption if policy requires it | IT |
| Protect and test backups (`synq.db` and `config.json`) the same way as the live data | IT |
| Keep the server, Node.js and SYNQ updated | IT |
| Remove leavers and lost phones the same day | HR, managers, IT |
| Set retention periods and the data-protection contact; approve the Terms of use and Privacy policy | HR, legal |
| Review the audit log and location exceptions regularly | Managers, HR |
| Report and handle a suspected breach: contain, assess, notify the people affected and the authority within the legal deadline | IT, legal |

## Known limits

- **Fake-GPS apps** can make a phone report a false location. Because a
  check-in needs the person's own approved phone and its unlock, a colleague
  cannot check in for them; but a false location on the person's own phone
  cannot be detected. Only physical access control fully stops it.
- **Offline times** rely on the phone's own clock if the app was restarted with
  no network. Those taps are marked *made offline*.
- **Clearing the browser's data** while taps are waiting to upload deletes
  them. SYNQ warns about this but cannot prevent it.
- **Sign-out** removes the session cookie from the browser; the session itself
  expires on the server after 12 hours.
