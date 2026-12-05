// Who sees what. The pilot server sends each person only this slice:
// - an employee: their own attendance, leave, month, notifications;
// - a manager: plus their team's (direct reports and the reports' reports);
// - HR: everyone's attendance, leave and SAP;
// - an IT admin: people, phones, entrances and the audit log (not attendance).
// The skill map (skills, approved project hours, projects) is visible to all —
// "other teams see the skill, the hours and the project names".
// Secrets never leave the server: passkey public keys, raw nonces.
// Privacy: exact coordinates are sent only for location exceptions (outside / too vague), to the
// people who may review them; an IT admin's audit log leaves out everyone's attendance and leave.
import type { DB } from "./types";
import { distanceM, type ScanLocation } from "@synq/core";
import { canManage, emp } from "./queries";
import { now } from "./runtime";

/** Audit actions that describe someone's attendance, leave or pay: HR's business, not IT's. */
const ATTENDANCE_AUDIT = /^(punch|scan|leave|ledger|month|lop|adjustment|day|location|sap|skill|allocation)\./;

/** Drop coordinates unless the reading is an exception a manager reviews (older rows may still hold them). */
function minimalLocation(l: ScanLocation, remote: boolean): ScanLocation {
  if (!remote && (l.verdict === "outside" || l.verdict === "vague")) return l;
  const { lat: _lat, lng: _lng, ...rest } = l;
  return remote ? { verdict: rest.verdict } : rest;
}

/** Where a device was registered, as a distance from the office only. */
function registeredPlace(db: DB, d: DB["devices"][number]): DB["devices"][number]["registeredAt"] {
  const r = d.registeredAt;
  if (!r?.location) return r;
  const office = db.offices.find((o) => o.id === emp(db, d.employeeId)?.officeId);
  return { distanceM: office?.geo ? Math.round(distanceM(office.geo, r.location)) : undefined, accuracyM: Math.round(r.location.accuracyM), locationError: r.locationError };
}

export function scopedView(db: DB, actorId: string, opts: { employeeOnly?: boolean } = {}): DB {
  const me = emp(db, actorId);
  if (!me || !me.active) throw new Error("Not an active user");
  // Signed in through the employee portal: only their own data, whatever their roles.
  const isHr = !opts.employeeOnly && me.roles.includes("hr");
  const isAdmin = !opts.employeeOnly && me.roles.includes("admin");
  const team = new Set(opts.employeeOnly ? [] : db.employees.filter((e) => e.id !== actorId && canManage(db, actorId, e.id)).map((e) => e.id));
  const attendance = (id: string) => id === actorId || isHr || team.has(id);
  const people = (id: string) => attendance(id) || isAdmin;

  return {
    version: db.version,
    seededFor: db.seededFor,
    offices: db.offices,
    entrances: db.entrances,
    employees: db.employees.map((e) => (people(e.id) ? e : { ...e, email: "", sapPernr: "", hasSmartphone: true })),
    devices: db.devices.filter((d) => isAdmin || attendance(d.employeeId)).map((d) => ({ ...d, publicKey: "", credentialId: d.employeeId === actorId ? d.credentialId : "", pairingHash: d.pairingHash ? "set" : undefined, registeredAt: registeredPlace(db, d) })),
    punches: db.punches.filter((p) => attendance(p.employeeId)).map((p) => ({ ...p, nonce: undefined, location: p.location && minimalLocation(p.location, p.source === "remote") })),
    holidays: db.holidays,
    leaveTypes: db.leaveTypes,
    ledger: db.ledger.filter((l) => attendance(l.employeeId)),
    leaveRequests: db.leaveRequests.filter((r) => attendance(r.employeeId) || r.escalatedTo === actorId),
    dayFlags: db.dayFlags.filter((f) => attendance(f.employeeId)),
    monthSheets: db.monthSheets.filter((s) => attendance(s.employeeId)),
    sapLog: db.sapLog.filter((l) => isHr || l.employeeId === actorId),
    projects: db.projects,
    allocations: db.allocations,
    daySplits: db.daySplits.filter((s) => attendance(s.employeeId)),
    projectHours: db.projectHours,
    skills: db.skills,
    skillCatalog: db.skillCatalog,
    adjustments: db.adjustments.filter((a) => attendance(a.employeeId)),
    notifications: db.notifications.filter((n) => n.employeeId === actorId).slice(0, 100),
    audit: isHr ? db.audit.slice(0, 1000) : isAdmin ? db.audit.filter((a) => !ATTENDANCE_AUDIT.test(a.action)).slice(0, 1000) : [],
    locationEvents: (db.locationEvents ?? []).filter((x) => attendance(x.employeeId)).slice(0, 500).map((x) => ({ ...x, nonce: undefined })),
    enrollments: isAdmin ? db.enrollments.filter((e) => !e.usedAt || e.usedAt > now() - 3600_000) : [], // recent ones, so the admin sees "registered"
    digitTries: [],
    sapWillReject: {},
    warned: [],
    jobRuns: [],
  };
}
