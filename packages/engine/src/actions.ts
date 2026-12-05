// SYNQ actions — every write in the system. The pilot server runs these
// behind its HTTP API; the browser demo runs them locally. Each does the same
// checks: who you are comes from the session, never from a form; every
// role is checked before a write; rows holding time are voided, never edited.
import {
  addDays, at, fmtHours, decideClock, fmtClock, fmtDay, fmtHMin, fmtMonth, isWorkingDay,
  leaveDays, monthOf, nudgeText, openShiftSince, stretchStart, payloadHash, randomDigits6, randomId, safeEqual, sha256Hex, REFUSAL_TEXT, RULES, sapRows,
  sendKey, toSapCsv, workedMinutes, workingDaysBetween, workingDaysLeftInMonth, ymd,
  checkLeaveRequest, balance, checkLocation, distanceM, fmtDistance, GEO, GEO_ERROR_TEXT, MIN, HOUR, DAY,
  type LeaveType, type Punch, type SplitPart, type Role, type GeoReading, type ClockRecord, type Office, OFFLINE_AFTER_MS, type GeoError, type ScanLocation,
  type DeviceDetails, type LocationPolicy, type OfficeGeo,
} from "@synq/core";
import { getDb, mutate, now as clockNow, deliver } from "./runtime";
import type { DB, EnrollPurpose } from "./types";
import {
  approvedLeaveByDate, canManage, closeMonth, emp, empName, firstName, holidaySet, leaveType, livePunches, monthFor,
  projectMinutes, punchesOn, sheetRecord, team, todayStatus,
} from "./queries";


export class ApiError extends Error {}

const fail = (msg: string): never => { throw new ApiError(msg); };

function need(db: DB, actorId: string, role: Role) {
  const a = emp(db, actorId);
  if (!a || !a.active) fail("Your company login is not active.");
  if (!a!.roles.includes(role)) fail(`Only ${role === "hr" ? "HR" : role === "admin" ? "IT admins" : `${role}s`} can do this.`);
  return a!;
}

function audit(db: DB, actorId: string, action: string, detail: string, device?: string) {
  db.audit.unshift({ id: randomId("a"), at: clockNow(), actorId, action, detail, device });
}

function notify(db: DB, employeeId: string, title: string, body: string, nowMs: number, channel: "push" | "teams" | "email" = "push") {
  db.notifications.unshift({ id: randomId("n"), employeeId, at: nowMs, title, body, channel });
  deliver({ employeeId, title, body, channel });
}

const isPhone = (d: { kind?: string }) => (d.kind ?? "phone") === "phone";
const activeDevice = (db: DB, employeeId: string) => db.devices.find((d) => d.employeeId === employeeId && !d.revokedAt && isPhone(d));

/** How SAP sends behave: the demo simulates SAP; the pilot uses the upload file until a connector exists. */
let sapMode: "simulated" | "file-only" = "simulated";
export function setSapMode(m: "simulated" | "file-only") {
  sapMode = m;
}

// ───────────────────────── registration (admin) & phones ─────────────────────────
// The admin registers each person once and issues a one-time phone-registration
// code. The person opens it on their own phone and unlocks with the phone's
// fingerprint, face, PIN or password; the phone creates a passkey. We keep only
// its public half — never a fingerprint, face, PIN or password.

export const ENROLL_TTL_MS = 15 * MIN;

export function registerEmployee(actorId: string, input: { name: string; code: string; sapPernr: string; email: string; title: string; officeId: string; managerId: string | null; roles: Role[] }, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "admin");
    if (!input.name.trim() || !input.code.trim()) fail("Name and employee code are required.");
    if (db.employees.some((e) => e.code.toLowerCase() === input.code.trim().toLowerCase())) fail("That employee code is already registered.");
    const id = randomId("u");
    db.employees.push({ id, ...input, name: input.name.trim(), code: input.code.trim(), roles: Array.from(new Set<Role>(["employee", ...input.roles])), active: true, hasSmartphone: true });
    db.ledger.push({ id: randomId("l"), employeeId: id, typeId: "cl", days: 6, reason: "accrual", note: "Annual quota (pro-rata to confirm with HR)", at: nowMs, by: actorId });
    db.ledger.push({ id: randomId("l"), employeeId: id, typeId: "sl", days: 12, reason: "accrual", note: "Annual quota", at: nowMs, by: actorId });
    db.ledger.push({ id: randomId("l"), employeeId: id, typeId: "pl", days: 1.5, reason: "accrual", note: "First monthly accrual", at: nowMs, by: actorId });
    audit(db, actorId, "employee.register", `Registered ${input.name} (${input.code})`);
    return id;
  });
}

export function setEmployeeActive(actorId: string, employeeId: string, active: boolean, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "admin");
    const e = emp(db, employeeId) ?? fail("Person not found.");
    e.active = active;
    if (!active) db.devices.filter((d) => d.employeeId === employeeId && !d.revokedAt).forEach((d) => { d.revokedAt = nowMs; d.revokedBy = actorId; d.revokeReason = "Left the company"; });
    audit(db, actorId, active ? "employee.reactivate" : "employee.deactivate", `${active ? "Reactivated" : "Deactivated"} ${e.name}${active ? "" : " — next check-in is refused"}`);
  });
}

/** One-time, 15-minute phone-registration code. Replaces any phone the person had. */
export function issueEnrollment(actorId: string, employeeId: string, nowMs: number, purpose: EnrollPurpose = "phone") {
  return mutate((db) => {
    need(db, actorId, "admin");
    const e = emp(db, employeeId) ?? fail("Person not found.");
    if (!e.active) fail("This person is deactivated.");
    db.enrollments.filter((x) => x.employeeId === employeeId && !x.usedAt && (x.purpose ?? "phone") === purpose).forEach((x) => (x.expiresAt = Math.min(x.expiresAt, nowMs)));
    const token = randomId("en") + randomId("");
    const code = randomDigits6();
    db.enrollments.push({ token, code, employeeId, purpose, createdBy: actorId, createdAt: nowMs, expiresAt: nowMs + ENROLL_TTL_MS });
    audit(db, actorId, "enrollment.issue", `Issued a ${purpose === "phone" ? "phone" : "computer sign-in"} registration code for ${e.name} (valid 15 min, one use)`);
    return { token, code, expiresAt: nowMs + ENROLL_TTL_MS };
  });
}

export function enrollmentInfo(tokenOrCode: string, nowMs: number) {
  const db = getDb();
  const en = db.enrollments.find((x) => x.token === tokenOrCode || x.code === tokenOrCode);
  if (!en) return { ok: false as const, message: "This registration code is not valid. Ask the admin for a new one." };
  if (en.usedAt) return { ok: false as const, message: "This registration code was already used. Ask the admin for a new one." };
  if (nowMs > en.expiresAt) return { ok: false as const, message: "This registration code has expired (they last 15 minutes). Ask the admin for a new one." };
  const e = emp(db, en.employeeId)!;
  return { ok: true as const, token: en.token, employeeId: e.id, name: e.name, code: e.code, expiresAt: en.expiresAt, purpose: en.purpose ?? "phone" };
}

export interface EnrollExtras {
  details?: DeviceDetails;
  location?: GeoReading;
  locationError?: GeoError;
}

/** Privacy: keep only how far from the person's office the device was registered, never its coordinates. */
export function registrationPlace(db: DB, employeeId: string, extras: EnrollExtras): { distanceM?: number; accuracyM?: number; locationError?: GeoError } {
  const office = db.offices.find((o) => o.id === emp(db, employeeId)?.officeId);
  const r = extras.location;
  return {
    distanceM: r && office?.geo ? Math.round(distanceM(office.geo, r)) : undefined,
    accuracyM: r ? Math.round(r.accuracyM) : undefined,
    locationError: extras.locationError,
  };
}

export function enrollPhone(token: string, label: string, credentialId: string, nowMs: number, publicKey?: string, signCount = 0, extras: EnrollExtras = {}) {
  return mutate((db) => {
    const info = enrollmentInfo(token, nowMs);
    if (!info.ok) fail(info.message);
    const en = db.enrollments.find((x) => x.token === token)!;
    if (db.devices.some((d) => d.credentialId === credentialId)) fail("This key is already registered.");
    en.usedAt = nowMs;
    const kind = en.purpose ?? "phone";
    // One phone per person: the old one stops working. Computer sign-in keys can be several.
    if (kind === "phone") db.devices.filter((d) => d.employeeId === en.employeeId && !d.revokedAt && isPhone(d)).forEach((d) => { d.revokedAt = nowMs; d.revokedBy = en.createdBy; d.revokeReason = "Replaced by a newly registered phone"; });
    const device = {
      id: randomId("d"), employeeId: en.employeeId, label, kind, credentialId, publicKey: publicKey ?? `pk-${credentialId.slice(0, 16)}`, signCount,
      createdAt: nowMs, approvedAt: nowMs, approvedBy: en.createdBy,
      details: extras.details, registeredAt: registrationPlace(db, en.employeeId, extras),
    };
    db.devices.push(device);
    notify(db, en.employeeId, kind === "phone" ? "Phone registered" : "Computer key registered", kind === "phone" ? `${label} is now your attendance key. Open SYNQ on it and tap Check in.` : `${label} can now sign you in to SYNQ. It cannot clock you in.`, nowMs, "email");
    audit(db, en.employeeId, "device.register", `${empName(db, en.employeeId)} registered ${label} (${kind}) with the admin's one-time code`, label);
    return { employeeId: en.employeeId, deviceId: device.id, credentialId };
  });
}

export function revokePhone(actorId: string, deviceId: string, reason: string, nowMs: number) {
  return mutate((db) => {
    const a = emp(db, actorId)!;
    const d = db.devices.find((x) => x.id === deviceId) ?? fail("Phone not found.");
    if (!reason.trim()) fail("A reason is required.");
    const allowed = a.roles.includes("admin") || (a.roles.includes("manager") && canManage(db, actorId, d.employeeId));
    if (!allowed) fail("Only IT or the person's manager can remove a phone.");
    d.revokedAt = nowMs;
    d.revokedBy = actorId;
    d.revokeReason = reason.trim();
    notify(db, d.employeeId, "Phone removed", `${d.label} was removed: ${reason}. Ask the admin to register your new phone.`, nowMs, "email");
    audit(db, actorId, "device.revoke", `Removed ${empName(db, d.employeeId)}'s ${d.label} — ${reason}`);
  });
}

// ───────────────────────── check in / out from the phone ─────────────────────────
// The person taps the one button on their own phone (in, then out, then in…) and
// unlocks it. The phone signs a clock record with its passkey and queues it; the
// server (after checking the signature) calls recordClock — at once, or hours
// later when an offline phone comes back. The same record uploaded twice is
// recorded once; a late record is placed at the time it was made.

export type ClockResult =
  | { status: "ok"; kind: "in" | "out"; at: number; offline: boolean; employeeId: string; name: string; title: string; detail: string }
  | { status: "already"; employeeId?: string; title: string; detail: string }
  /** Kept, but waiting for the manager: away from the office, or for a month already locked. */
  | { status: "held"; employeeId: string; title: string; detail: string }
  | { status: "refused"; employeeId?: string; title: string; detail: string };

export const deviceByCredential = (db: DB, credentialId: string) => db.devices.find((d) => d.credentialId === credentialId);

/** What the phone reported about its position at the tap. */
export interface ScanGeo {
  reading?: GeoReading;
  error?: GeoError;
}

export function locationPolicyOf(office: { geo?: OfficeGeo; locationPolicy?: LocationPolicy } | undefined): LocationPolicy {
  if (!office) return "off";
  return office.locationPolicy ?? (office.geo ? "enforce" : "record");
}

/**
 * Privacy (data minimisation): coordinates are kept only when a tap is an exception the manager
 * must review (outside the office circle, or too vague). A normal check-in keeps only "inside" and the
 * distance; a remote (WFH) clock-in keeps no position at all, so nobody's home is ever recorded.
 */
function toScanLocation(office: { geo?: OfficeGeo } | undefined, geo: ScanGeo | undefined, opts: { remote?: boolean } = {}): ScanLocation {
  const v = checkLocation(office?.geo, opts.remote ? undefined : geo?.reading, geo?.error);
  const base: ScanLocation = { verdict: v.result };
  if (opts.remote) return base;
  if (geo?.reading) base.accuracyM = Math.round(geo.reading.accuracyM);
  if (geo?.reading && (v.result === "outside" || v.result === "vague")) Object.assign(base, { lat: round6(geo.reading.lat), lng: round6(geo.reading.lng) });
  if (geo?.error) base.error = geo.error;
  if ("distanceM" in v) base.distanceM = v.distanceM;
  return base;
}
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** The office whose circle the phone is closest to (people may work from any office); else their own. */
function nearestOffice(db: DB, home: Office | undefined, reading: GeoReading | undefined): Office | undefined {
  if (!reading) return home;
  const withGeo = db.offices.filter((o) => o.geo);
  if (!withGeo.length) return home;
  return withGeo.reduce((best, o) => (distanceM(o.geo!, reading) < distanceM(best.geo!, reading) ? o : best));
}

export function recordClock(r: ClockRecord, nowMs: number): ClockResult {
  return mutate((db): ClockResult => {
    const dev = deviceByCredential(db, r.credentialId);
    const e = dev ? emp(db, dev.employeeId) : undefined;
    // A phone clock ahead of the server counts as "now", never the future.
    const at = Math.min(r.at, nowMs);
    const offline = nowMs - r.at > OFFLINE_AFTER_MS ? { syncedAt: nowMs, clock: r.clock } : undefined;
    const mine = e ? db.punches.filter((p) => p.employeeId === e.id) : [];
    const usedNonces = new Set([...mine.map((p) => p.nonce), ...(db.locationEvents ?? []).filter((x) => x.employeeId === e?.id).map((x) => x.nonce)].filter(Boolean) as string[]);
    const decision = decideClock({ employee: e, device: dev, intent: r.intent, nonce: r.nonce, at, punches: mine, usedNonces });
    if (decision.action === "refuse") {
      const t = REFUSAL_TEXT[decision.why];
      return { status: "refused", employeeId: e?.id, title: t.title, detail: t.next };
    }
    if (decision.action === "already-done") {
      const last = decision.last;
      return {
        status: "already", employeeId: e!.id,
        title: decision.why === "nonce" ? "Already recorded." : decision.why === "too-soon" ? `Already tapped at ${fmtClock(last!.at)}.` : decision.why === "already-in" ? "You were already checked in." : "You were already checked out.",
        detail: decision.why === "nonce" ? "This was uploaded before — nothing was added twice." : decision.why === "too-soon" ? "A second tap within 3 minutes is ignored, so a double tap never checks you out. Wait 3 minutes, then tap again." : last ? `Last recorded: ${last.kind} at ${fmtClock(last.at)}${last.source === "manager" ? " (by your manager)" : ""}.` : "Nothing to close.",
      };
    }
    const person = e!;
    const date = ymd(at);
    const kind = decision.action;
    const kindText = kind === "in" ? "check-in" : "check-out";
    const geo: ScanGeo = { reading: r.location ? { ...r.location, at } : undefined, error: r.locationError ?? (r.location ? undefined : "unavailable") };
    const home = db.offices.find((o) => o.id === person.officeId);
    const office = nearestOffice(db, home, geo.reading);
    const policy = locationPolicyOf(home);
    const dayLeave = approvedLeaveByDate(db, person.id).get(date);
    let location = toScanLocation(office, geo);
    const bad = location.verdict === "outside" || location.verdict === "missing" || location.verdict === "vague";
    const remote = !!dayLeave && !dayLeave.isLeave && location.verdict !== "inside"; // approved WFH / on-duty day
    const when = `${fmtDay(date)} ${fmtClock(at)}${offline ? " (made offline, uploaded later)" : ""}`;
    const hold = (cause: "location" | "locked-month", title: string, detail: string): ClockResult => {
      (db.locationEvents ??= []).unshift({ id: randomId("le"), employeeId: person.id, at, entranceId: null, location, outcome: "refused", cause, intent: r.intent === "tap" ? kind : r.intent, offline, nonce: r.nonce });
      return { status: "held", employeeId: person.id, title, detail };
    };

    if (remote) location = toScanLocation(undefined, geo, { remote: true });
    else if (policy === "enforce" && bad) {
      audit(db, person.id, "scan.refused_location", `${person.name} ${when}: ${location.verdict}${location.distanceM !== undefined ? `, ${fmtDistance(location.distanceM)} from ${office?.name ?? "the office"}` : ""}${location.error ? ` (${location.error})` : ""}`, dev!.label);
      if (person.managerId) notify(db, person.managerId, "Check-in away from the office", `${person.name}, ${when}: ${location.verdict === "outside" ? `${fmtDistance(location.distanceM ?? 0)} from ${office?.name ?? "the office"}` : "location not confirmed"}. Approve or decline it in Approvals.`, nowMs, "teams");
      const detail = location.verdict === "outside"
        ? `Your phone was ${fmtDistance(location.distanceM ?? 0)} from ${office?.name ?? "the office"}. It is kept and sent to your manager to approve (for example a client visit).`
        : location.verdict === "vague"
          ? "Your phone's location was too rough to confirm you were at the office. It is kept and sent to your manager. Next time, turn on precise location."
          : `${GEO_ERROR_TEXT[location.error ?? "unavailable"]} It is kept and sent to your manager to approve.`;
      return hold("location", location.verdict === "outside" ? "Not at the office — sent to your manager." : "Location not confirmed — sent to your manager.", detail);
    }
    const st = sheetRecord(db, person.id, monthOf(date)).status;
    if (st === "locked" || st === "sent") {
      if (person.managerId) notify(db, person.managerId, "Late check-in for a locked month", `${person.name}'s ${kindText} ${when} arrived after ${fmtMonth(monthOf(date))} was locked. Add it as an adjustment if it should count.`, nowMs, "teams");
      audit(db, person.id, "scan.locked_month", `${person.name} ${when}: ${fmtMonth(monthOf(date))} is locked — held for the manager`, dev!.label);
      return hold("locked-month", "Kept — your manager will add it.", `${fmtMonth(monthOf(date))} is already closed, so this ${kindText} was sent to your manager to add as an adjustment.`);
    }
    if (bad && policy === "record" && !remote) (db.locationEvents ??= []).unshift({ id: randomId("le"), employeeId: person.id, at, entranceId: null, location, outcome: "flagged", intent: r.intent === "tap" ? kind : r.intent, offline });

    // A forgotten check-out closed automatically is replaced by the real one.
    for (const p of decision.action === "out" ? decision.replaces : []) {
      p.voidedAt = nowMs; p.voidedBy = "system"; p.voidReason = `Replaced by the real check-out from ${firstName(db, person.id)}'s phone at ${fmtClock(at)}`;
      audit(db, "system", "punch.auto_replaced", `${person.name} ${fmtDay(date)}: automatic close at ${fmtClock(p.at)} replaced by the real check-out at ${fmtClock(at)}`);
    }
    // Explicit buttons (older app) say what a check-out was; a tap leaves it to the 4-hour rule.
    const intent = kind === "out" && r.intent !== "tap" ? (r.intent === "break" ? "break" as const : "end" as const) : undefined;
    db.punches.push({ id: randomId("p"), employeeId: person.id, entranceId: null, officeId: remote ? undefined : office?.id, kind, at, source: remote ? "remote" : "scan", nonce: r.nonce, deviceId: dev!.id, createdAt: nowMs, location, intent, offline });
    // The day is no longer "no attendance".
    db.dayFlags.filter((f) => f.employeeId === person.id && f.date === date && !f.resolvedAt && (f.kind === "unaccounted" || f.kind === "absent")).forEach((f) => { f.resolvedAt = nowMs; f.resolvedBy = "system"; f.note = "Attendance arrived from the phone's offline queue"; });
    if (offline && (st === "submitted" || st === "approved") && person.managerId)
      notify(db, person.managerId, "Offline check-in added to a submitted month", `${person.name}'s ${kind === "in" ? "check-in" : "check-out"} ${when} was added to ${fmtMonth(monthOf(date))}.`, nowMs, "teams");
    const worked = workedMinutes(punchesOn(db, person.id, date), Math.max(nowMs, at));
    const what = kind === "in" ? "checked in" : intent === "break" ? "on a break" : "checked out";
    const back = fmtClock(at + RULES.dayEndAfterOutMin * MIN);
    audit(db, person.id, `punch.${kind}`, `${person.name} — ${what}, ${when}${remote ? " (remote)" : ""}`, dev!.label);
    return {
      status: "ok", kind, at, offline: !!offline, employeeId: person.id, name: person.name,
      title: `${firstName(db, person.id)} — ${what}, ${fmtClock(at)}${remote ? " (remote)" : ""}`,
      detail: offline ? `Made offline at ${fmtClock(at)} on ${fmtDay(date)} and uploaded now. ${fmtHMin(worked)} that day.` : kind === "in" ? "Have a good day." : r.intent === "tap" && !offline ? `${fmtHMin(worked)} today. Back by ${back}? Tap again — the time in between is a break. Out longer, and this is your check-out for the day.` : `${fmtHMin(worked)} today.`,
    };
  });
}

// ───────────────────────── leave ─────────────────────────

export const leaveTypeExists = (typeId: string) => getDb().leaveTypes.some((t) => t.id === typeId);

export function previewLeave(actorId: string, typeId: string, from: string, to: string, halfDay: boolean, nowMs: number) {
  const db = getDb();
  const e = emp(db, actorId)!;
  const hol = holidaySet(db, e.officeId);
  const type = leaveType(db, typeId);
  const days = from && to ? leaveDays(from, to, halfDay, hol) : 0;
  const today = ymd(nowMs);
  const untilStart = !from ? 0 : from >= today ? (from === today ? 0 : workingDaysBetween(today, from, hol)) : -workingDaysBetween(from, today, hol);
  const before = balance(db.ledger, actorId, typeId);
  const check = from && to
    ? checkLeaveRequest({ type, from, to, halfDay, days, today, workingDaysUntilStart: untilStart, available: before, existing: db.leaveRequests.filter((r) => r.employeeId === actorId) })
    : ({ ok: false, reason: "Pick the dates." } as const);
  const needsCert = type.certificateAfterDays !== null && days > type.certificateAfterDays;
  return { days, before, after: type.annualQuota !== null ? before - days : null, check, needsCert };
}

export function requestLeave(actorId: string, input: { typeId: string; from: string; to: string; halfDay: boolean; note?: string }, nowMs: number) {
  const pv = previewLeave(actorId, input.typeId, input.from, input.to, input.halfDay, nowMs);
  if (!pv.check.ok) fail(pv.check.reason);
  return mutate((db) => {
    need(db, actorId, "employee");
    const t = leaveType(db, input.typeId);
    const e = emp(db, actorId)!;
    // Only these fields come from the request: the person, status and dates of decision are never taken from it.
    const r = { id: randomId("lr"), employeeId: actorId, typeId: input.typeId, from: input.from, to: input.to, halfDay: input.halfDay, note: input.note, days: pv.days, status: "pending" as const, createdAt: nowMs };
    db.leaveRequests.push(r);
    const approver = t.approval === "hr" ? db.employees.find((x) => x.roles.includes("hr"))?.id : e.managerId;
    if (approver) notify(db, approver, `${t.name} request`, `${e.name}: ${describeDates(input.from, input.to, input.halfDay)} (${pv.days} day${pv.days === 1 ? "" : "s"}).`, nowMs, "teams");
    audit(db, actorId, "leave.request", `${e.name} asked for ${t.code} ${describeDates(input.from, input.to, input.halfDay)}`);
    return r;
  });
}

export function cancelLeave(actorId: string, requestId: string, nowMs: number) {
  return mutate((db) => {
    const r = db.leaveRequests.find((x) => x.id === requestId) ?? fail("Request not found.");
    if (r.employeeId !== actorId) fail("You can only cancel your own requests.");
    if (r.from <= ymd(nowMs) && r.status === "approved") fail("This leave has started. Only your manager can change it now.");
    if (r.status !== "pending" && r.status !== "approved") fail("This request is already closed.");
    if (r.status === "approved") db.ledger.push({ id: randomId("l"), employeeId: actorId, typeId: r.typeId, days: r.days, reason: "correction", note: `Cancelled ${describeDates(r.from, r.to, r.halfDay)}`, at: nowMs, requestId: r.id, by: actorId });
    r.status = "cancelled";
    audit(db, actorId, "leave.cancel", `${empName(db, actorId)} cancelled ${leaveType(db, r.typeId).code} ${describeDates(r.from, r.to, r.halfDay)}`);
  });
}

export function decideLeave(actorId: string, requestId: string, approve: boolean, reason: string, nowMs: number) {
  return mutate((db) => {
    const r = db.leaveRequests.find((x) => x.id === requestId) ?? fail("Request not found.");
    const t = leaveType(db, r.typeId);
    if (r.employeeId === actorId) fail("You cannot decide your own leave.");
    if (t.approval === "hr") need(db, actorId, "hr");
    else {
      need(db, actorId, "manager");
      if (!canManage(db, actorId, r.employeeId) && r.escalatedTo !== actorId) fail("This person is not in your team.");
    }
    if (!approve && !reason.trim()) fail("Turning a request down needs a reason.");
    // UPDATE … WHERE status = 'pending' — if two managers act at once, one wins.
    if (r.status !== "pending") fail("Someone already decided this request.");
    r.status = approve ? "approved" : "rejected";
    r.decidedBy = actorId;
    r.decidedAt = nowMs;
    r.decisionReason = reason.trim() || undefined;
    if (approve && (t.annualQuota !== null || t.code === "LOP")) db.ledger.push({ id: randomId("l"), employeeId: r.employeeId, typeId: r.typeId, days: -r.days, reason: "used", note: describeDates(r.from, r.to, r.halfDay), at: nowMs, requestId: r.id, by: actorId });
    notify(db, r.employeeId, approve ? `${t.code} approved` : `${t.code} not approved`, approve ? `${describeDates(r.from, r.to, r.halfDay)} is approved.` : `${describeDates(r.from, r.to, r.halfDay)}: ${reason}`, nowMs);
    audit(db, actorId, approve ? "leave.approve" : "leave.reject", `${approve ? "Approved" : "Turned down"} ${empName(db, r.employeeId)}'s ${t.code} ${describeDates(r.from, r.to, r.halfDay)}${reason ? ` — ${reason}` : ""}`);
  });
}

export function correctLedger(actorId: string, employeeId: string, typeId: string, days: number, note: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "hr");
    if (!note.trim()) fail("A reason is required.");
    db.ledger.push({ id: randomId("l"), employeeId, typeId, days, reason: "correction", note, at: nowMs, by: actorId });
    audit(db, actorId, "ledger.correct", `${empName(db, employeeId)} ${leaveType(db, typeId).code} ${days > 0 ? "+" : ""}${days} — ${note}`);
  });
}

export function describeDates(from: string, to: string, half = false) {
  if (from === to) return `${fmtDay(from)}${half ? " (half day)" : ""}`;
  return `${fmtDay(from)} – ${fmtDay(to)}`;
}

// ───────────────────────── corrections ─────────────────────────

export function addTime(actorId: string, employeeId: string, date: string, inHM: string, outHM: string, reason: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "manager");
    if (employeeId === actorId) fail("Your own time is corrected by your manager.");
    if (!canManage(db, actorId, employeeId)) fail("This person is not in your team.");
    if (!reason.trim()) fail("A reason is required — corrections are never silent.");
    const [ih, im] = inHM.split(":").map(Number);
    const [oh, om] = outHM.split(":").map(Number);
    const inAt = at(date, ih, im);
    const outAt = at(date, oh, om);
    if (!(outAt > inAt)) fail("The out time must be after the in time.");
    if (outAt > nowMs) fail("That time has not happened yet.");
    const sheet = sheetRecord(db, employeeId, monthOf(date));
    if (sheet.status === "locked" || sheet.status === "sent") {
      // After the lock a correction is never an edit: it becomes an adjustment line in the next open month.
      const next = monthOf(ymd(nowMs));
      db.adjustments.push({ id: randomId("adj"), employeeId, forDate: date, inMonth: next, minutes: Math.round((outAt - inAt) / MIN), reason, by: actorId, at: nowMs });
      audit(db, actorId, "adjustment.add", `${empName(db, employeeId)} ${fmtDay(date)} +${fmtHMin((outAt - inAt) / MIN)} as an adjustment in ${fmtMonth(next)} — ${reason}`);
      return "adjustment" as const;
    }
    for (const [kind, t] of [["in", inAt], ["out", outAt]] as const)
      db.punches.push({ id: randomId("p"), employeeId, entranceId: null, kind, at: t, source: "manager", reason, createdBy: actorId, createdAt: nowMs });
    db.dayFlags.filter((f) => f.employeeId === employeeId && f.date === date && !f.resolvedAt).forEach((f) => { f.resolvedAt = nowMs; f.resolvedBy = actorId; });
    notify(db, employeeId, "Time added by your manager", `${fmtDay(date)}: ${inHM}–${outHM} — ${reason}`, nowMs);
    audit(db, actorId, "punch.add", `Added ${empName(db, employeeId)}'s time ${fmtDay(date)} ${inHM}–${outHM} — ${reason}`);
    return "punch" as const;
  });
}

export function voidPunch(actorId: string, punchId: string, reason: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "manager");
    const p = db.punches.find((x) => x.id === punchId) ?? fail("Punch not found.");
    if (!canManage(db, actorId, p.employeeId)) fail("This person is not in your team.");
    if (!reason.trim()) fail("A reason is required.");
    const st = sheetRecord(db, p.employeeId, monthOf(ymd(p.at))).status;
    if (st === "locked" || st === "sent") fail("That month is locked. Add an adjustment instead.");
    p.voidedAt = nowMs; p.voidedBy = actorId; p.voidReason = reason;
    audit(db, actorId, "punch.void", `Voided ${empName(db, p.employeeId)}'s ${p.kind} at ${fmtDay(ymd(p.at))} ${fmtClock(p.at)} — ${reason}`);
  });
}

export function excuseDay(actorId: string, employeeId: string, date: string, reason: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "manager");
    if (!canManage(db, actorId, employeeId)) fail("This person is not in your team.");
    if (!reason.trim()) fail("A reason is required.");
    db.dayFlags.push({ id: randomId("f"), employeeId, date, kind: "excused", createdAt: nowMs, resolvedBy: actorId, resolvedAt: nowMs, note: reason });
    audit(db, actorId, "day.excuse", `Excused ${empName(db, employeeId)} on ${fmtDay(date)} (no LOP) — ${reason}`);
  });
}

// ───────────────────────── month close ─────────────────────────

function upsertSheet(db: DB, employeeId: string, month: string) {
  let s = db.monthSheets.find((x) => x.employeeId === employeeId && x.month === month);
  if (!s) { s = { employeeId, month, status: "open", sentBack: [] }; db.monthSheets.push(s); }
  return s;
}

export function submitMonth(actorId: string, month: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "employee");
    if (month >= monthOf(ymd(nowMs))) fail("A month can be submitted once it has ended.");
    const s = upsertSheet(db, actorId, month);
    if (s.status !== "open") fail("This month is already submitted.");
    const r = monthFor(db, actorId, month, nowMs);
    if (r.totals.unaccountedDays > 0) fail(`${r.totals.unaccountedDays} day(s) have no attendance and no leave. Apply leave or ask your manager to add your time first.`);
    s.status = "submitted";
    s.submittedAt = nowMs;
    s.sentBack.forEach((b) => (b.resolvedAt ??= nowMs));
    const m = emp(db, actorId)!.managerId;
    if (m) notify(db, m, "Month submitted", `${empName(db, actorId)} submitted ${fmtMonth(month)}.`, nowMs, "teams");
    audit(db, actorId, "month.submit", `${empName(db, actorId)} submitted ${fmtMonth(month)}`);
  });
}

export function approveMonth(actorId: string, employeeIds: string[], month: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "manager");
    let n = 0;
    for (const id of employeeIds) {
      if (id === actorId) fail("Your own month is approved by your manager.");
      if (!canManage(db, actorId, id)) fail(`${empName(db, id)} is not in your team.`);
      const s = upsertSheet(db, id, month);
      if (s.status !== "submitted") continue;
      s.status = "approved";
      s.approvedAt = nowMs;
      s.approvedBy = actorId;
      notify(db, id, "Month approved", `${fmtMonth(month)} is approved.`, nowMs);
      audit(db, actorId, "month.approve", `Approved ${empName(db, id)}'s ${fmtMonth(month)}`);
      n++;
    }
    if (!n) fail("Nothing to approve — only submitted months can be approved.");
    return n;
  });
}

export function sendBack(actorId: string, employeeId: string, month: string, dates: string[], reason: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "manager");
    if (!canManage(db, actorId, employeeId)) fail("This person is not in your team.");
    if (!dates.length) fail("Pick the days to send back.");
    if (!reason.trim()) fail("Sending days back needs a reason.");
    const s = upsertSheet(db, employeeId, month);
    if (s.status === "locked" || s.status === "sent") fail("This month is locked.");
    s.status = "open";
    for (const date of dates) s.sentBack.push({ date, reason, by: actorId, at: nowMs });
    notify(db, employeeId, "Days sent back", `${dates.map(fmtDay).join(", ")}: ${reason}`, nowMs);
    audit(db, actorId, "month.send_back", `Sent back ${empName(db, employeeId)}'s ${dates.map(fmtDay).join(", ")} — ${reason}`);
  });
}

export function setLopOverride(actorId: string, employeeId: string, month: string, days: number | null, reason: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "manager");
    if (!canManage(db, actorId, employeeId)) fail("This person is not in your team.");
    const s = upsertSheet(db, employeeId, month);
    if (s.status === "approved" || s.status === "locked" || s.status === "sent") fail("LOP can only be changed before the month is approved.");
    if (days === null) { s.lopOverride = undefined; return; }
    if (!reason.trim()) fail("Overturning LOP needs a reason.");
    s.lopOverride = { days, reason, by: actorId, at: nowMs };
    audit(db, actorId, "lop.override", `Set ${empName(db, employeeId)}'s ${fmtMonth(month)} LOP to ${days} day(s) — ${reason}`);
  });
}

export function lockMonth(actorId: string, month: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "hr");
    let n = 0;
    for (const s of db.monthSheets.filter((x) => x.month === month && x.status === "approved")) {
      const r = monthFor(db, s.employeeId, month, nowMs);
      s.status = "locked";
      s.lockedAt = nowMs;
      s.lockedBy = actorId;
      s.snapshot = { ...r.totals, lopDays: s.lopOverride?.days ?? r.totals.lopDays };
      // Skill map: hours × project split become approved project hours.
      for (const [projectId, minutes] of Object.entries(projectMinutes(db, s.employeeId, r)))
        db.projectHours.push({ employeeId: s.employeeId, projectId, month, minutes, source: "approved-month" });
      n++;
    }
    if (!n) fail("No approved months to lock.");
    audit(db, actorId, "month.lock", `Locked ${n} approved month(s) for ${fmtMonth(month)}`);
    return n;
  });
}

export function sendToSap(actorId: string, month: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "hr");
    if (sapMode === "file-only") fail("The SAP connection is not set up yet (decision 1). Download the SAP upload file, upload it in SAP, then press Mark as uploaded.");
    const out = { accepted: 0, rejected: 0, skipped: 0 };
    let doc = 4900013000 + db.sapLog.length;
    for (const s of db.monthSheets.filter((x) => x.month === month && x.status === "locked")) {
      const e = emp(db, s.employeeId)!;
      const key = sendKey(e.code, month);
      // One send key per employee-month: a retry after a timeout can never post twice.
      if (db.sapLog.some((l) => l.sendKey === key && l.status === "accepted")) { s.status = "sent"; out.skipped++; continue; }
      const rows = sapRows(e, monthFor(db, e.id, month, nowMs), { lopOverride: s.snapshot?.lopDays });
      const reject = db.sapWillReject[`${e.id}|${month}`];
      db.sapLog.unshift({
        id: randomId("s"), employeeId: e.id, month, sendKey: key, payloadHash: payloadHash(rows), sentAt: nowMs, triggeredBy: actorId,
        status: reject ? "rejected" : "accepted", sapDocNo: reject ? undefined : String(doc++), response: reject ?? "Accepted", rows: rows.length,
      });
      if (reject) out.rejected++;
      else { s.status = "sent"; out.accepted++; }
    }
    if (!out.accepted && !out.rejected && !out.skipped) fail("No locked months to send.");
    audit(db, actorId, "sap.send", `Sent ${fmtMonth(month)} to SAP — ${out.accepted} accepted, ${out.rejected} rejected`);
    return out;
  });
}

export function markSapFixed(actorId: string, employeeId: string, month: string) {
  return mutate((db) => {
    need(db, actorId, "hr");
    delete db.sapWillReject[`${employeeId}|${month}`];
    audit(db, actorId, "sap.fix", `Marked ${empName(db, employeeId)}'s ${fmtMonth(month)} rejection as fixed`);
  });
}

export function sapFile(month: string, nowMs: number): string {
  const db = getDb();
  const rows = db.monthSheets
    .filter((s) => s.month === month && (s.status === "locked" || s.status === "sent"))
    .flatMap((s) => sapRows(emp(db, s.employeeId)!, monthFor(db, s.employeeId, month, nowMs), { includeTimes: true, lopOverride: s.snapshot?.lopDays }));
  return toSapCsv(rows);
}

// ───────────────────────── project split & skills ─────────────────────────

export function setDaySplit(actorId: string, date: string, split: SplitPart[] | null) {
  return mutate((db) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) fail("Bad date.");
    if (split && (!Array.isArray(split) || split.length > 20 || split.some((p) => !Number.isInteger(p?.pct) || p.pct < 0 || p.pct > 100 || !db.projects.some((x) => x.id === p.projectId)))) fail("Each part needs a known project and a whole percentage between 0 and 100.");
    if (split) split = split.map((p) => ({ projectId: p.projectId, pct: p.pct }));
    const st = sheetRecord(db, actorId, monthOf(date)).status;
    if (st !== "open") fail("This month is already submitted. Ask your manager to send the day back.");
    db.daySplits = db.daySplits.filter((s) => !(s.employeeId === actorId && s.date === date));
    if (split) {
      if (split.reduce((t, p) => t + p.pct, 0) !== 100) fail("The split must add up to 100%.");
      db.daySplits.push({ employeeId: actorId, date, split });
    }
  });
}

const cleanSkill = (skill: unknown) => { const s = String(skill ?? "").trim(); if (!s || s.length > 60) fail("A skill name is 1–60 characters."); return s; };

export function setSelfRating(actorId: string, skill: string, rating: number) {
  skill = cleanSkill(skill);
  return mutate((db) => {
    const s = db.skills.find((x) => x.employeeId === actorId && x.skill === skill);
    if (s) s.selfRating = rating;
    else db.skills.push({ employeeId: actorId, skill, selfRating: rating, projects: [] });
  });
}

export function tagSkill(actorId: string, skill: string, projectId: string, nowMs: number) {
  skill = cleanSkill(skill);
  return mutate((db) => {
    if (!db.projects.some((p) => p.id === projectId)) fail("Unknown project.");
    let s = db.skills.find((x) => x.employeeId === actorId && x.skill === skill);
    if (!s) { s = { employeeId: actorId, skill, selfRating: 3, projects: [] }; db.skills.push(s); }
    if (s.projects.some((p) => p.projectId === projectId)) fail("Already tagged on this project.");
    s.projects.push({ projectId, status: "pending" });
    const lead = db.projects.find((p) => p.id === projectId)!.leadId;
    notify(db, lead, "Skill to confirm", `${empName(db, actorId)} says they used ${skill} on ${db.projects.find((p) => p.id === projectId)!.name}.`, nowMs, "teams");
    audit(db, actorId, "skill.tag", `${empName(db, actorId)} tagged ${skill} on ${projectId}`);
  });
}

export function confirmSkill(actorId: string, employeeId: string, skill: string, projectId: string, ok: boolean) {
  return mutate((db) => {
    const p = db.projects.find((x) => x.id === projectId)!;
    if (p.leadId !== actorId) fail("Only the project lead can confirm skills for this project.");
    const s = db.skills.find((x) => x.employeeId === employeeId && x.skill === skill);
    const tag = s?.projects.find((x) => x.projectId === projectId) ?? fail("Tag not found.");
    tag.status = ok ? "confirmed" : "declined";
    audit(db, actorId, ok ? "skill.confirm" : "skill.decline", `${ok ? "Confirmed" : "Declined"} ${empName(db, employeeId)}'s ${skill} on ${p.name}`);
  });
}

// ───────────────────────── HR & admin settings ─────────────────────────

export function updateLeaveType(actorId: string, typeId: string, patch: Partial<LeaveType>) {
  return mutate((db) => {
    need(db, actorId, "hr");
    const t = db.leaveTypes.find((x) => x.id === typeId)!;
    Object.assign(t, patch);
    audit(db, actorId, "leave_type.update", `${t.name}: ${Object.entries(patch).map(([k, v]) => `${k} = ${v}`).join(", ")}`);
  });
}

export function addHoliday(actorId: string, officeId: string, date: string, name: string) {
  return mutate((db) => {
    need(db, actorId, "hr");
    if (!date || !name.trim()) fail("A date and a name are required.");
    if (db.holidays.some((h) => h.officeId === officeId && h.date === date)) fail("There is already a holiday on that date.");
    db.holidays.push({ officeId, date, name });
    audit(db, actorId, "holiday.add", `${name} on ${fmtDay(date)} for ${officeId}`);
  });
}

export function removeHoliday(actorId: string, officeId: string, date: string) {
  return mutate((db) => {
    need(db, actorId, "hr");
    db.holidays = db.holidays.filter((h) => !(h.officeId === officeId && h.date === date));
    audit(db, actorId, "holiday.remove", `Removed holiday on ${fmtDay(date)} for ${officeId}`);
  });
}

/** Record something the server did outside an action, e.g. personal data leaving the system in an export. */
export function recordAudit(actorId: string, action: string, detail: string) {
  return mutate((db) => audit(db, actorId, action, detail));
}

export function markAllRead(actorId: string) {
  return mutate((db) => db.notifications.filter((n) => n.employeeId === actorId).forEach((n) => (n.read = true)));
}

// ───────────────────────── scheduled jobs ─────────────────────────

/**
 * [JOB] every 5 min (every few seconds in the demo).
 * 1. When someone reaches the day's target: a notification, not a check-out —
 *    extra hours count towards the month.
 * 2. Forgot to check out: still in 12 h after this stretch of work began → the day is closed,
 *    credited with the day's target only, flagged "no check-out".
 */
export function jobAutoCheckout(nowMs: number): number {
  const db = getDb();
  type Work = { employeeId: string; date: string; kind: "target" | "safety"; at: number; creditAt: number; target: number };
  const work: Work[] = [];
  for (const e of db.employees) {
    const ps = livePunches(db, e.id).sort((a, b) => a.at - b.at);
    const last = ps[ps.length - 1];
    if (!last || last.kind !== "in" || last.at > nowMs) continue;
    const date = ymd(last.at);
    const st = todayStatus(db, e.id, date === ymd(nowMs) ? nowMs : at(date, 23, 59));
    const dayPunches = punchesOn(db, e.id, date);
    const firstIn = stretchStart(dayPunches) ?? dayPunches.find((p) => p.kind === "in")!.at;
    const doneBefore = workedMinutes(dayPunches.filter((p) => p.at < last.at));
    const safetyAt = firstIn + RULES.forgotScanOutAfterMin * MIN;
    // Credit only up to the day's target when the check-out is missing.
    const creditAt = Math.min(safetyAt, last.at + Math.max(0, st.targetMin - doneBefore) * MIN);
    if (nowMs >= safetyAt) work.push({ employeeId: e.id, date, kind: "safety", at: safetyAt, creditAt, target: st.targetMin });
    else if (st.targetMin > 0 && st.workedMin >= st.targetMin && !db.warned.includes(`${e.id}|${date}`)) work.push({ employeeId: e.id, date, kind: "target", at: nowMs, creditAt, target: st.targetMin });
  }
  if (!work.length) return 0;
  return mutate((d) => {
    let n = 0;
    for (const w of work) {
      const key = `${w.employeeId}|${w.date}`;
      if (w.kind === "target") {
        if (d.warned.includes(key)) continue;
        d.warned.push(key);
        notify(d, w.employeeId, `${fmtHMin(w.target)} done today`, "Check out when you leave — any extra time counts towards your month.", nowMs);
        n++;
        continue;
      }
      const still = livePunches(d, w.employeeId).sort((a, b) => a.at - b.at).slice(-1)[0];
      if (!still || still.kind !== "in") continue;
      d.punches.push({ id: randomId("p"), employeeId: w.employeeId, entranceId: still.entranceId, kind: "out", at: Math.max(still.at, w.creditAt), source: "auto", createdAt: nowMs });
      notify(d, w.employeeId, "You did not check out", `Your day was closed and credited with ${fmtHours(w.target)} — flagged "no check-out". If your phone had no network, your real check-out replaces this when it uploads. Otherwise ask your manager to add the time.`, nowMs);
      audit(d, "system", "punch.auto_out", `${empName(d, w.employeeId)} did not check out on ${fmtDay(w.date)} — closed with ${fmtHours(w.target)}, no check-out`);
      n++;
    }
    return n;
  });
}

/** [JOB] 09:00 each office: a working day with no punches and no leave → notify. */
export function jobNoShowCheck(nowMs: number): number {
  return mutate((db) => {
    let n = 0;
    const today = ymd(nowMs);
    for (const e of db.employees.filter((x) => x.active)) {
      const hol = holidaySet(db, e.officeId);
      const leave = approvedLeaveByDate(db, e.id);
      for (let d = addDays(today, -10); d < today; d = addDays(d, 1)) {
        if (!isWorkingDay(d, hol) || leave.has(d) || punchesOn(db, e.id, d).length) continue;
        if (db.dayFlags.some((f) => f.employeeId === e.id && f.date === d)) continue;
        const gone = workingDaysBetween(d, today, hol) > RULES.absentGraceWorkingDays;
        db.dayFlags.push({ id: randomId("f"), employeeId: e.id, date: d, kind: gone ? "absent" : "unaccounted", createdAt: nowMs });
        if (!gone) notify(db, e.id, `No attendance for ${fmtDay(d)}`, "Apply leave, or ask your manager to add your time.", nowMs);
        n++;
      }
    }
    audit(db, "system", "job.no_show", `No-show check flagged ${n} day(s)`);
    return n;
  });
}

/** [JOB] end of working day 3: unsubmitted months submit themselves. */
export function jobAutoSubmit(nowMs: number): number {
  return mutate((db) => {
    const { month } = closeMonth(db, nowMs);
    let n = 0;
    for (const e of db.employees.filter((x) => x.active)) {
      const s = upsertSheet(db, e.id, month);
      if (s.status !== "open") continue;
      s.status = "submitted";
      s.submittedAt = nowMs;
      s.autoSubmitted = true;
      n++;
    }
    audit(db, "system", "job.auto_submit", `Auto-submitted ${n} month(s) for ${fmtMonth(month)}`);
    return n;
  });
}

/** [JOB] hourly: leave pending > 48 h goes to the manager's manager. */
export function jobEscalate(nowMs: number): number {
  return mutate((db) => {
    let n = 0;
    for (const r of db.leaveRequests.filter((x) => x.status === "pending" && !x.escalatedTo && nowMs - x.createdAt > RULES.escalateAfterMs)) {
      const mgr = emp(db, emp(db, r.employeeId)?.managerId);
      if (!mgr?.managerId) continue;
      r.escalatedTo = mgr.managerId;
      notify(db, mgr.managerId, "Leave request waiting 48 h", `${empName(db, r.employeeId)}'s ${leaveType(db, r.typeId).code} for ${describeDates(r.from, r.to, r.halfDay)} has waited over 48 hours for ${mgr.name}.`, nowMs, "teams");
      n++;
    }
    audit(db, "system", "job.escalate", `Escalated ${n} leave request(s)`);
    return n;
  });
}

/** [JOB] weekly: "You are 3 h 20 min short this month…" */
export function jobWeeklyNudge(nowMs: number): number {
  return mutate((db) => {
    let n = 0;
    const today = ymd(nowMs);
    for (const e of db.employees.filter((x) => x.active)) {
      const r = monthFor(db, e.id, monthOf(today), nowMs);
      const owed = r.days.find((d) => d.date === today)?.owedBeforeMin ?? r.totals.owedMin;
      if (owed <= 0) continue;
      notify(db, e.id, "Hours this month", nudgeText(owed, workingDaysLeftInMonth(today, holidaySet(db, e.officeId)) + 1), nowMs);
      n++;
    }
    return n;
  });
}

export function teamOf(actorId: string) {
  return team(getDb(), actorId);
}

export type { Punch };
export { DAY, HOUR };


// ───────────────────────── pilot setup & administration ─────────────────────────

/** HR uploaded the SAP file by hand: record it per employee-month, so nothing is posted twice. */
export function markSapUploaded(actorId: string, month: string, sapReference: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "hr");
    if (!sapReference.trim()) fail("Enter SAP's upload reference (batch or session name) so the upload can be traced.");
    let n = 0;
    for (const s of db.monthSheets.filter((x) => x.month === month && x.status === "locked")) {
      const e = emp(db, s.employeeId)!;
      const rows = sapRows(e, monthFor(db, e.id, month, nowMs), { lopOverride: s.snapshot?.lopDays });
      db.sapLog.unshift({ id: randomId("s"), employeeId: e.id, month, sendKey: sendKey(e.code, month), payloadHash: payloadHash(rows), sentAt: nowMs, triggeredBy: actorId, status: "accepted", sapDocNo: sapReference.trim(), response: "Uploaded to SAP by file", rows: rows.length });
      s.status = "sent";
      n++;
    }
    if (!n) fail("No locked months to mark.");
    audit(db, actorId, "sap.file_uploaded", `${fmtMonth(month)}: ${n} month(s) uploaded to SAP by file — ${sapReference}`);
    return n;
  });
}

export interface PersonInput {
  name: string; code: string; sapPernr: string; email: string; title: string;
  officeId: string; managerId: string | null; roles: Role[]; hasSmartphone?: boolean;
}

export function updateEmployee(actorId: string, employeeId: string, patch: Partial<PersonInput>) {
  return mutate((db) => {
    need(db, actorId, "admin");
    const e = emp(db, employeeId) ?? fail("Person not found.");
    if (patch.managerId === employeeId) fail("A person cannot be their own manager.");
    if (patch.code && db.employees.some((x) => x.id !== employeeId && x.code.toLowerCase() === patch.code!.toLowerCase())) fail("That employee code is already used.");
    if (patch.roles) {
      if (employeeId === actorId && !patch.roles.includes("admin")) fail("You cannot remove your own admin role.");
      patch.roles = Array.from(new Set<Role>(["employee", ...patch.roles]));
    }
    Object.assign(e, patch);
    audit(db, actorId, "employee.update", `${e.name}: ${Object.keys(patch).join(", ")}`);
  });
}

/**
 * Import the pilot team from a CSV (header row required):
 * name, code, sap_pernr, email, title, office, manager_code, roles, smartphone
 * `office` is an office id or name; `manager_code` an employee code (in the file or already registered);
 * `roles` e.g. "manager" or "hr;admin"; `smartphone` yes/no (default yes).
 */
export function importEmployees(actorId: string, csv: string, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "admin");
    const rows = parseCsv(csv);
    if (rows.length < 2) fail("The file needs a header row and at least one person.");
    const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, "_"));
    const col = (r: string[], ...names: string[]) => {
      for (const n of names) { const i = head.indexOf(n); if (i >= 0) return (r[i] ?? "").trim(); }
      return "";
    };
    const problems: string[] = [];
    let added = 0;
    const pendingManagers: { id: string; managerCode: string; line: number }[] = [];
    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      if (r.every((c) => !c.trim())) return;
      const name = col(r, "name", "full_name");
      const code = col(r, "code", "employee_code");
      const email = col(r, "email", "company_email").toLowerCase();
      if (!name || !code || !email) { problems.push(`Line ${line}: name, code and email are required.`); return; }
      if (db.employees.some((e) => e.code.toLowerCase() === code.toLowerCase())) { problems.push(`Line ${line}: ${code} is already registered — skipped.`); return; }
      if (db.employees.some((e) => e.email.toLowerCase() === email)) { problems.push(`Line ${line}: ${email} is already registered — skipped.`); return; }
      const officeRaw = col(r, "office", "office_id");
      const office = officeRaw
        ? db.offices.find((o) => o.id === officeRaw || o.name.toLowerCase() === officeRaw.toLowerCase() || o.name.toLowerCase().startsWith(officeRaw.toLowerCase()))
        : db.offices[0];
      if (!office) { problems.push(`Line ${line}: office “${officeRaw}” not found.`); return; }
      const roles = col(r, "roles", "role").split(/[;,|]/).map((x) => x.trim().toLowerCase()).filter((x): x is Role => ["manager", "hr", "admin"].includes(x));
      const id = randomId("u");
      db.employees.push({
        id, name, code, email, sapPernr: col(r, "sap_pernr", "sap", "pernr"), title: col(r, "title", "job_title"),
        officeId: office.id, managerId: null, roles: Array.from(new Set<Role>(["employee", ...roles])), active: true,
        hasSmartphone: !/^(n|no|false|0)$/i.test(col(r, "smartphone", "has_smartphone")),
      });
      const managerCode = col(r, "manager_code", "manager");
      if (managerCode) pendingManagers.push({ id, managerCode, line });
      added++;
    });
    for (const p of pendingManagers) {
      const m = db.employees.find((e) => e.code.toLowerCase() === p.managerCode.toLowerCase());
      if (m && m.id !== p.id) db.employees.find((e) => e.id === p.id)!.managerId = m.id;
      else problems.push(`Line ${p.line}: manager ${p.managerCode} not found — set it on the People page.`);
    }
    audit(db, actorId, "employee.import", `Imported ${added} people from CSV`);
    return { added, problems };
  });
}

export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === "\"" && t[i + 1] === "\"") { cell += "\""; i++; }
      else if (ch === "\"") quoted = false;
      else cell += ch;
    } else if (ch === "\"") quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); out.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}

export function addProject(actorId: string, input: { code: string; name: string; from: string; leadId: string }) {
  return mutate((db) => {
    const a = emp(db, actorId)!;
    if (!a.roles.includes("admin") && !a.roles.includes("hr")) fail("Only HR or IT admins can register projects.");
    if (!input.code.trim() || !input.name.trim()) fail("Project code and name are required.");
    if (!emp(db, input.leadId)) fail("Pick the project lead.");
    if (db.projects.some((p) => p.code.toLowerCase() === input.code.trim().toLowerCase())) fail("That project code already exists.");
    const id = input.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
    db.projects.push({ id, code: input.code.trim(), name: input.name.trim(), from: input.from, to: null, leadId: input.leadId });
    audit(db, actorId, "project.add", `${input.code} ${input.name}`);
    return id;
  });
}

export function setUsualSplit(actorId: string, employeeId: string, split: SplitPart[]) {
  return mutate((db) => {
    const a = emp(db, actorId)!;
    const allowed = a.roles.includes("admin") || a.roles.includes("hr") || (a.roles.includes("manager") && canManage(db, actorId, employeeId));
    if (!allowed) fail("Only HR, IT or the person's manager can set the usual split.");
    const clean = split.filter((p) => p.pct > 0);
    if (clean.some((p) => !db.projects.some((x) => x.id === p.projectId))) fail("Unknown project.");
    if (clean.reduce((t, p) => t + p.pct, 0) !== 100) fail("The split must add up to 100%.");
    db.allocations = db.allocations.filter((x) => x.employeeId !== employeeId);
    db.allocations.push({ employeeId, split: clean });
    audit(db, actorId, "allocation.set", `${empName(db, employeeId)}: ${clean.map((p) => `${p.projectId} ${p.pct}%`).join(" · ")}`);
  });
}

/** Opening balance for the pilot: one ledger line that brings the balance to HR's figure. */
export function setOpeningBalance(actorId: string, employeeId: string, typeId: string, target: number, nowMs: number) {
  return mutate((db) => {
    need(db, actorId, "hr");
    if (!Number.isFinite(target) || target < 0) fail("Enter a balance of 0 or more.");
    const current = db.ledger.filter((l) => l.employeeId === employeeId && l.typeId === typeId).reduce((t, l) => t + l.days, 0);
    const diff = Math.round((target - current) * 100) / 100;
    if (!diff) return 0;
    db.ledger.push({ id: randomId("l"), employeeId, typeId, days: diff, reason: "opening", note: `Opening balance set to ${target} by HR`, at: nowMs, by: actorId });
    audit(db, actorId, "ledger.opening", `${empName(db, employeeId)} ${leaveType(db, typeId).code} opening balance ${target}`);
    return diff;
  });
}

/** [JOB] 1st of each month: monthly accrual (e.g. PL +1.5). Runs once per month even after restarts. */
export function jobMonthlyAccrual(nowMs: number): number {
  return mutate((db) => {
    const month = monthOf(ymd(nowMs));
    const key = `accrual|${month}`;
    db.jobRuns ??= [];
    if (db.jobRuns.includes(key)) return 0;
    db.jobRuns.push(key);
    let n = 0;
    for (const t of db.leaveTypes.filter((x) => x.monthlyAccrual))
      for (const e of db.employees.filter((x) => x.active)) {
        db.ledger.push({ id: randomId("l"), employeeId: e.id, typeId: t.id, days: t.monthlyAccrual!, reason: "accrual", note: `Monthly accrual — ${month}`, at: nowMs });
        n++;
      }
    audit(db, "system", "job.accrual", `Monthly accrual for ${month}: ${n} line(s)`);
    return n;
  });
}

/** Run a daily job at most once per key (e.g. the date), even if the server restarts. */
export function onceFor(job: string, key: string, run: () => unknown): boolean {
  const k = `${job}|${key}`;
  const already = mutate((db) => {
    db.jobRuns ??= [];
    if (db.jobRuns.includes(k)) return true;
    db.jobRuns.push(k);
    if (db.jobRuns.length > 2000) db.jobRuns = db.jobRuns.slice(-1000);
    return false;
  });
  if (!already) run();
  return !already;
}


// ───────────────────────── office locations ─────────────────────────

/** Set where an office is and how strictly scans are checked against it. */
export function setOfficeLocation(actorId: string, officeId: string, geo: OfficeGeo | null, policy: LocationPolicy) {
  return mutate((db) => {
    const a = emp(db, actorId)!;
    if (!a.roles.includes("admin") && !a.roles.includes("hr")) fail("Only IT admins or HR can set office locations.");
    const o = db.offices.find((x) => x.id === officeId) ?? fail("Office not found.");
    if (geo) {
      if (!(Math.abs(geo.lat) <= 90 && Math.abs(geo.lng) <= 180)) fail("Those coordinates are not valid.");
      if (!(geo.radiusM >= 50 && geo.radiusM <= 5000)) fail("Use a radius between 50 m and 5 km.");
      o.geo = { lat: round6(geo.lat), lng: round6(geo.lng), radiusM: Math.round(geo.radiusM) };
    } else {
      delete o.geo;
    }
    if (policy === "enforce" && !o.geo) fail("Set the office location before holding check-ins away from it.");
    o.locationPolicy = policy;
    audit(db, actorId, "office.location", `${o.name}: ${o.geo ? `${o.geo.lat}, ${o.geo.lng} ± ${o.geo.radiusM} m` : "no location"} · ${policy}`);
  });
}

export function addOffice(actorId: string, name: string) {
  return mutate((db) => {
    need(db, actorId, "admin");
    if (!name.trim()) fail("Give the office a name.");
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 16) || randomId("o");
    if (db.offices.some((o) => o.id === id)) fail("That office already exists.");
    db.offices.push({ id, name: name.trim(), timezone: db.offices[0]?.timezone ?? "Asia/Kolkata", workStart: "09:00", locationPolicy: "record" });
    audit(db, actorId, "office.add", name);
    return id;
  });
}

export { GEO };


// ───────────────────────── employee portal: register a phone, manager approves ─────────────────────────
// The employee enters their Employee ID on their own phone and unlocks it; the
// phone's passkey is recorded as *pending*. It can neither sign in nor clock in
// until their manager (or IT) approves it in the manager portal.

export type Portal = "employee" | "manager";
export const MANAGER_PORTAL_ROLES: Role[] = ["manager", "hr", "admin"];
export const canUseManagerPortal = (roles: Role[]) => roles.some((r) => MANAGER_PORTAL_ROLES.includes(r));

export function findEmployeeByCode(db: DB, code: string) {
  const c = code.trim().toLowerCase();
  return db.employees.find((e) => e.code.toLowerCase() === c);
}

export function requestDeviceRegistration(employeeCode: string, label: string, credentialId: string, nowMs: number, publicKey?: string, signCount = 0, extras: EnrollExtras = {}) {
  return mutate((db) => {
    const e = findEmployeeByCode(db, employeeCode);
    if (!e) fail("That Employee ID is not in SYNQ yet. Ask HR or IT to add you.");
    if (!e!.active) fail("This Employee ID is not active.");
    if (db.devices.some((d) => d.credentialId === credentialId)) fail("This key is already registered.");
    // The pairing code: shown only on this phone; the manager types it to approve.
    const pairingCode = randomDigits6();
    const deviceId = randomId("d");
    // A newer request replaces an older one still waiting.
    db.devices.filter((d) => d.employeeId === e!.id && !d.revokedAt && !d.approvedAt).forEach((d) => { d.revokedAt = nowMs; d.revokedBy = e!.id; d.revokeReason = "Replaced by a newer request"; });
    const device = {
      id: deviceId, employeeId: e!.id, label, kind: "phone" as const, credentialId, publicKey: publicKey ?? `pk-${credentialId.slice(0, 16)}`, signCount,
      createdAt: nowMs, details: extras.details, registeredAt: registrationPlace(db, e!.id, extras),
      pairingHash: pairingHash(deviceId, pairingCode), pairingTries: 0,
    };
    db.devices.push(device);
    const approvers = e!.managerId ? [e!.managerId] : db.employees.filter((x) => x.active && x.roles.includes("admin")).map((x) => x.id);
    for (const a of approvers) notify(db, a, "Phone waiting for your approval", `${e!.name} (${e!.code}) registered ${label}. To approve it in the SYNQ manager portal, type the 6-digit code shown on their phone.`, nowMs, "teams");
    audit(db, e!.id, "device.request", `${e!.name} asked to register ${label} (waiting for approval)`, label);
    return { employeeId: e!.id, name: e!.name, deviceId: device.id, approver: empName(db, approvers[0]), pairingCode };
  });
}

export const PAIRING_MAX_TRIES = 5;
const pairingHash = (deviceId: string, code: string) => sha256Hex(`pairing|${deviceId}|${code}`);

export function decideDevice(actorId: string, deviceId: string, approve: boolean, reason: string, nowMs: number, pairingCode = "") {
  // The pairing code is checked before the decision. A wrong code is counted in its own write, because the
  // decision's write is undone when it fails; after PAIRING_MAX_TRIES wrong codes the request is cancelled.
  const pre = getDb().devices.find((x) => x.id === deviceId);
  if (approve && pre?.pairingHash && !pre.approvedAt && !pre.revokedAt) {
    const a = emp(getDb(), actorId);
    const allowed = !!a && pre.employeeId !== actorId && (a.roles.includes("admin") || (a.roles.includes("manager") && canManage(getDb(), actorId, pre.employeeId)));
    if (allowed && !safeEqual(pairingHash(pre.id, String(pairingCode).trim()), pre.pairingHash)) {
      const cancelled = mutate((db) => {
        const d = db.devices.find((x) => x.id === deviceId)!;
        d.pairingTries = (d.pairingTries ?? 0) + 1;
        if (d.pairingTries < PAIRING_MAX_TRIES) return false;
        d.revokedAt = nowMs; d.revokedBy = actorId; d.revokeReason = "Not approved: too many wrong pairing codes";
        notify(db, d.employeeId, "Phone not approved", `${d.label}: the pairing code was typed wrong too many times. Register the phone again, with your manager.`, nowMs);
        audit(db, actorId, "device.reject", `${empName(db, d.employeeId)}'s ${d.label} cancelled after ${PAIRING_MAX_TRIES} wrong pairing codes`);
        return true;
      });
      fail(cancelled
        ? `Wrong code ${PAIRING_MAX_TRIES} times: this request is cancelled. The person registers the phone again.`
        : String(pairingCode).trim() ? `That is not the code on their phone (${PAIRING_MAX_TRIES - (pre.pairingTries ?? 0) - 1} tries left).` : "Type the 6-digit code shown on their phone. If they are not with you, ask them to read it to you on a call you trust.");
    }
  }
  return mutate((db) => {
    const a = emp(db, actorId)!;
    const d = db.devices.find((x) => x.id === deviceId) ?? fail("Phone not found.");
    if (d.approvedAt || d.revokedAt) fail("This phone is no longer waiting for approval.");
    if (d.employeeId === actorId) fail("Your own phone is approved by your manager.");
    const allowed = a.roles.includes("admin") || (a.roles.includes("manager") && canManage(db, actorId, d.employeeId));
    if (!allowed) fail("Only the person's manager or IT can approve their phone.");
    if (!approve && !reason.trim()) fail("Turning a phone down needs a reason.");
    const e = emp(db, d.employeeId)!;
    if (approve) {
      // One phone per person: approving a new phone retires the old one.
      db.devices.filter((x) => x.employeeId === d.employeeId && x.id !== d.id && !x.revokedAt && x.approvedAt && (x.kind ?? "phone") === "phone").forEach((x) => { x.revokedAt = nowMs; x.revokedBy = actorId; x.revokeReason = "Replaced by a newly approved phone"; });
      d.approvedAt = nowMs;
      d.approvedBy = actorId;
      d.pairingHash = undefined;
      notify(db, d.employeeId, "Phone approved", `${d.label} is approved. Sign in to the SYNQ employee portal with your Employee ID, and check in from SYNQ on that phone: tap Check in and unlock it.`, nowMs);
      audit(db, actorId, "device.approve", `Approved ${e.name}'s ${d.label}${pre?.pairingHash ? " with the pairing code from their phone" : ""}`);
    } else {
      d.revokedAt = nowMs;
      d.revokedBy = actorId;
      d.revokeReason = `Not approved: ${reason.trim()}`;
      notify(db, d.employeeId, "Phone not approved", `${d.label}: ${reason.trim()}`, nowMs);
      audit(db, actorId, "device.reject", `Turned down ${e.name}'s ${d.label} — ${reason}`);
    }
  });
}

/**
 * Location approval: a scan refused because the phone was not at the office
 * (or location was off) can be approved by the person's manager — for example
 * a client site visit. Approving records the in/out at the time of the scan,
 * marked as a manager decision with the reason; declining just closes it.
 */
export function decideLocation(actorId: string, eventId: string, approve: boolean, reason: string, nowMs: number) {
  return mutate((db) => {
    const ev = (db.locationEvents ?? []).find((x) => x.id === eventId) ?? fail("Location exception not found.");
    if (ev.outcome !== "refused") fail("Only check-ins away from the office need a decision.");
    if (ev.decision) fail("This check-in was already decided.");
    if (approve && ev.cause === "locked-month") fail("That month is locked. Add the time as an adjustment (Team → month → Add time), then decline this with a note.");
    if (ev.employeeId === actorId) fail("Your own check-ins are decided by your manager.");
    const a = emp(db, actorId)!;
    if (!a.roles.includes("manager") || !canManage(db, actorId, ev.employeeId)) fail("Only the person's manager can decide this.");
    if (!reason.trim()) fail(approve ? "Say why it is approved (e.g. client site visit)." : "Say why it is declined.");
    const st = sheetRecord(db, ev.employeeId, monthOf(ymd(ev.at))).status;
    if (approve && (st === "locked" || st === "sent")) fail("That month is locked. Add an adjustment instead.");
    const e = emp(db, ev.employeeId)!;
    ev.decision = { approved: approve, by: actorId, at: nowMs, reason: reason.trim() };
    if (approve) {
      const before = punchesOn(db, ev.employeeId, ymd(ev.at)).filter((p) => p.at < ev.at);
      // What the person tapped decides it; older events without it follow the day's sequence.
      const kind = ev.intent ? (ev.intent === "in" ? "in" : "out") : openShiftSince(before) ? "out" : "in";
      const id = randomId("p");
      db.punches.push({ id, employeeId: ev.employeeId, entranceId: ev.entranceId, kind, at: ev.at, source: "manager", reason: `Location approved — ${reason.trim()}`, createdBy: actorId, createdAt: nowMs, location: ev.location, intent: kind === "out" && ev.intent === "break" ? "break" : undefined, offline: ev.offline });
      db.dayFlags.filter((f) => f.employeeId === ev.employeeId && f.date === ymd(ev.at) && !f.resolvedAt && (f.kind === "unaccounted" || f.kind === "absent")).forEach((f) => { f.resolvedAt = nowMs; f.resolvedBy = actorId; });
      ev.decision.punchId = id;
      notify(db, ev.employeeId, "Check-in approved by your manager", `${fmtDay(ymd(ev.at))} ${fmtClock(ev.at)}: checked ${kind} — ${reason.trim()}`, nowMs);
      audit(db, actorId, "location.approve", `Approved ${e.name}'s ${kind} at ${fmtDay(ymd(ev.at))} ${fmtClock(ev.at)} away from the office — ${reason.trim()}`);
    } else {
      notify(db, ev.employeeId, "Check-in not approved", `${fmtDay(ymd(ev.at))} ${fmtClock(ev.at)}: ${reason.trim()}`, nowMs);
      audit(db, actorId, "location.decline", `Declined ${e.name}'s check-in at ${fmtDay(ymd(ev.at))} ${fmtClock(ev.at)} — ${reason.trim()}`);
    }
  });
}

/** Refused scans waiting for this manager's decision. */
export function pendingLocationFor(db: DB, actorId: string) {
  const a = emp(db, actorId);
  if (!a?.roles.includes("manager")) return [];
  return (db.locationEvents ?? []).filter((x) => x.outcome === "refused" && !x.decision && x.employeeId !== actorId && canManage(db, actorId, x.employeeId));
}

/** Phones waiting for this person to approve (their team; everyone for IT admins). */
export function pendingDevicesFor(db: DB, actorId: string) {
  const a = emp(db, actorId);
  if (!a) return [];
  return db.devices.filter((d) => !d.approvedAt && !d.revokedAt && d.employeeId !== actorId && (a.roles.includes("admin") || canManage(db, actorId, d.employeeId)));
}

/** Calls the employee portal may make (the manager portal may make all, subject to role checks). */
export const EMPLOYEE_PORTAL_CALLS = ["requestLeave", "cancelLeave", "submitMonth", "setDaySplit", "setSelfRating", "tagSkill", "markAllRead"] as const;
