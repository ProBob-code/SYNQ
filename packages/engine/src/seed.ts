// Demo data. Every date is relative to the demo clock, so the story works in
// both scenarios: the previous month is in its close window, the current month
// is live. Names, projects, quotas and SAP numbers are fictional examples.
import {
  addDays, addMonths, at, daysOfMonth, distanceM, isWorkingDay, leaveDays, monthOf, sapRows, payloadHash, sendKey,
  ymd, MIN, HOUR, DAY, RULES,
  type Employee, type LeaveRequest, type LocationEvent, type LeaveType, type Punch, type SheetStatus,
} from "@synq/core";
import type { DB } from "./types";
import { holidaySet, monthFor, projectMinutes } from "./queries";

// ---------- deterministic randomness ----------
function rng(seedText: string) {
  let h = 2166136261;
  for (const c of seedText) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

let idn = 0;
const id = (p: string) => `${p}${(++idn).toString(36)}`;

const E = (
  idv: string, name: string, title: string, officeId: string, managerId: string | null,
  roles: Employee["roles"], code: string, extra: Partial<Employee> = {},
): Employee => ({
  id: idv, code, sapPernr: code, name,
  email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`,
  title, officeId, managerId, roles, active: true, hasSmartphone: true, ...extra,
});

const DEPT = "Operations";
// A fictional team: names, employee codes, attendance, leave and skills are all made up.
const EMPLOYEES: Employee[] = [
  E("e1", "Vikram Shah", DEPT, "c4", "m1", ["employee"], "40010101"),
  E("e2", "Kiran Rao", DEPT, "c4", "m1", ["employee"], "40010102"),
  E("e3", "Deepa Nair", DEPT, "c7", "m1", ["employee"], "40010103"),
  E("e4", "Farhan Ali", DEPT, "c4", "m1", ["employee"], "40010104"),
  E("e5", "Meera Iyer", DEPT, "c4", "m1", ["employee"], "40010105"),
  E("e9", "Rahul Verma", DEPT, "c4", "m1", ["employee"], "40010106"),
  E("e10", "Priya Raman", DEPT, "pt", "m1", ["employee"], "40010107"),
  // The manager also holds HR and IT rights for the demo: add / remove people, phones, offices.
  E("m1", "Daniel Ortiz", `Manager · ${DEPT}`, "c4", null, ["employee", "manager", "hr", "admin"], "DANIEL"),
  E("h1", "HR desk (demo)", "HR", "c4", null, ["employee", "hr"], "HR01"),
  E("a1", "IT desk (demo)", "IT administrator", "c4", null, ["employee", "admin"], "IT01"),
];

export const SKILL_CATALOG = ["React", "TypeScript", "SQL", "Kubernetes", "Python", "Azure", "Power BI", "SAP ABAP", "Node.js", "Piping design", "AutoCAD Plant 3D", "Process simulation (HYSYS)", "SmartPlant P&ID", "Test automation", "Data modelling"];

export const LEAVE_TYPES: LeaveType[] = [
  { id: "pl", code: "PL", name: "Privilege leave", paid: true, isLeave: true, rule: "In advance (3 working days)", applyBeforeDays: 3, applyAfterDays: 0, certificateAfterDays: null, approval: "manager", annualQuota: 18, monthlyAccrual: 1.5, sapCode: "0100", color: "#2f6fb5" },
  { id: "cl", code: "CL", name: "Casual leave", paid: true, isLeave: true, rule: "In advance or same morning", applyBeforeDays: 0, applyAfterDays: 0, certificateAfterDays: null, approval: "manager", annualQuota: 6, monthlyAccrual: null, sapCode: "0110", color: "#4c9a8a" },
  { id: "sl", code: "SL", name: "Sick leave", paid: true, isLeave: true, rule: "Up to 3 working days after returning; certificate over 2 days", applyBeforeDays: 0, applyAfterDays: 3, certificateAfterDays: 2, approval: "manager", annualQuota: 12, monthlyAccrual: null, sapCode: "0200", color: "#c0703c" },
  { id: "el", code: "EL", name: "Emergency leave", paid: true, isLeave: true, rule: "On the day or after returning", applyBeforeDays: 0, applyAfterDays: 5, certificateAfterDays: null, approval: "manager-after", annualQuota: null, monthlyAccrual: null, sapCode: "0120", color: "#b5475a" },
  { id: "bl", code: "BL", name: "Bereavement leave", paid: true, isLeave: true, rule: "On the day or after returning; no reason text required", applyBeforeDays: 0, applyAfterDays: 10, certificateAfterDays: null, approval: "manager-after", annualQuota: null, monthlyAccrual: null, sapCode: "0130", color: "#6b6b7b" },
  { id: "co", code: "CO", name: "Compensatory off", paid: true, isLeave: true, rule: "Within 60 days of the extra day worked", applyBeforeDays: 0, applyAfterDays: 0, certificateAfterDays: null, approval: "manager", annualQuota: 0, monthlyAccrual: null, sapCode: "0140", color: "#7a5cb8" },
  { id: "ml", code: "ML", name: "Maternity / paternity", paid: true, isLeave: true, rule: "In advance", applyBeforeDays: 10, applyAfterDays: 0, certificateAfterDays: null, approval: "hr", annualQuota: null, monthlyAccrual: null, sapCode: "0300", color: "#c4589b" },
  { id: "lop", code: "LOP", name: "Unpaid leave", paid: false, isLeave: true, rule: "Any time", applyBeforeDays: 0, applyAfterDays: 5, certificateAfterDays: null, approval: "manager", annualQuota: null, monthlyAccrual: null, sapCode: "0400", color: "#8a8f98" },
  { id: "wfh", code: "WFH", name: "Work from home / On duty", paid: true, isLeave: false, rule: "In advance — counts as present, hours still recorded", applyBeforeDays: 1, applyAfterDays: 0, certificateAfterDays: null, approval: "manager", annualQuota: null, monthlyAccrual: null, sapCode: "0810", color: "#3d8b5a" },
];

/** Short (−) and catch-up (+) minutes by 0-based working-day index; `noExit` = left without scanning out. */
const PATTERNS: Record<string, { prev?: Record<number, number>; cur?: Record<number, number>; prevNoExit?: number[]; curNoExit?: number[] }> = {
  e1: { prev: { 4: -30, 6: 30 }, prevNoExit: [11], cur: { 1: -90, 4: -110, 9: -60, 11: 60 }, curNoExit: [6] },
  e2: { prev: { 2: -120, 5: -120, 8: 60, 9: 60, 10: 60, 11: 60 }, cur: { 1: -45 } },
  e3: { prev: { 3: -150, 7: -90, 12: -150 }, cur: { 2: -60, 5: -30 } },
  e4: { prev: { 1: -240, 6: -180, 10: -180, 14: -120 }, cur: { 3: -90 } },
  e9: { prevNoExit: [2, 8, 13, 15] },
  e10: { cur: { 0: -30 } },
};

// Fictional offices in central Bangalore. Approximate pins — set the exact spot in Admin → Offices
// (or Demo → "Put the office where I am").
const BLR = { lat: 12.9763, lng: 77.5929 };

export function buildSeed(nowMs: number, scenarioName: string): DB {
  idn = 0;
  const today = ymd(nowMs);
  const cur = monthOf(today);
  const prev = addMonths(cur, -1);
  const start = `${addMonths(cur, -2)}-01`;

  const db: DB = {
    version: 1, seededFor: scenarioName,
    offices: [
      { id: "c4", name: "Bangalore · HQ, 4th floor", timezone: "Asia/Kolkata", workStart: "09:00", geo: { lat: BLR.lat, lng: BLR.lng, radiusM: 300 }, locationPolicy: "enforce" },
      { id: "c7", name: "Bangalore · HQ, 7th floor", timezone: "Asia/Kolkata", workStart: "09:00", geo: { lat: BLR.lat, lng: BLR.lng, radiusM: 300 }, locationPolicy: "enforce" },
      { id: "pt", name: "Bangalore · Riverside office", timezone: "Asia/Kolkata", workStart: "09:00", geo: { lat: 12.9756, lng: 77.5924, radiusM: 300 }, locationPolicy: "enforce" },
    ],
    entrances: [
      { id: "c4-main", officeId: "c4", name: "HQ 4F · Reception", keyVersion: 1 },
      { id: "c7-main", officeId: "c7", name: "HQ 7F · Reception", keyVersion: 1 },
      { id: "pt-main", officeId: "pt", name: "Riverside · Reception", keyVersion: 1 },
    ],
    employees: EMPLOYEES.map((e) => ({ ...e })),
    devices: [], punches: [], holidays: [], leaveTypes: LEAVE_TYPES.map((t) => ({ ...t })),
    ledger: [], leaveRequests: [], dayFlags: [], monthSheets: [], sapLog: [],
    projects: [
      { id: "atlas", code: "P-24017", name: "Skills platform", from: "2026-03-01", to: null, leadId: "m1" },
      { id: "helix", code: "P-24022", name: "SYNQ rollout", from: "2026-05-01", to: null, leadId: "m1" },
      { id: "support", code: "C-90010", name: "Operations support", from: "2025-01-01", to: null, leadId: "m1" },
      { id: "orion", code: "P-25003", name: "Digital transformation", from: "2026-08-01", to: null, leadId: "m1" },
    ],
    allocations: [], daySplits: [], projectHours: [], skills: [],
    skillCatalog: [...SKILL_CATALOG],
    adjustments: [], notifications: [], audit: [], enrollments: [], digitTries: [], sapWillReject: {}, warned: [],
  };

  // Holidays — examples per office.
  const hol = (officeId: string, date: string, name: string) => db.holidays.push({ officeId, date, name });
  for (const o of ["c4", "c7", "pt"]) {
    hol(o, "2026-10-02", "Gandhi Jayanti");
    hol(o, "2026-11-10", "Balipadyami (Deepavali)");
    hol(o, "2026-12-25", "Christmas");
    hol(o, "2027-01-15", "Makara Sankranti");
    hol(o, "2027-01-26", "Republic Day");
  }

  const chnHol = holidaySet(db, "c4");
  const wdList = (month: string) => daysOfMonth(month).filter((d) => isWorkingDay(d, chnHol));
  const prevWd = wdList(prev);
  const curWd = wdList(cur);
  const nthWorkingFromToday = (n: number) => {
    let d = today, k = 0;
    const step = n >= 0 ? 1 : -1;
    while (k !== n) { d = addDays(d, step); if (isWorkingDay(d, chnHol)) k += step; }
    return d;
  };
  const pastWdOfPrev = (k: number) => prevWd[Math.min(k, prevWd.length - 1)];

  // Devices.
  for (const e of db.employees) {
    if (!e.hasSmartphone || e.id === "h1" || e.id === "a1") continue;
    const created = nowMs - 120 * DAY;
    if (e.id === "e5") {
      // Meera's old phone was removed; they register their new phone live in the demo.
      db.devices.push({ id: id("d"), employeeId: e.id, label: "Redmi Note 12 · Chrome", credentialId: id("cred"), publicKey: "pk-demo", createdAt: created, approvedAt: created + HOUR, approvedBy: "m1", revokedAt: nowMs - 26 * HOUR, revokedBy: "m1", revokeReason: "Phone replaced" });
      continue;
    }
    const labels = ["Pixel 8 · Chrome", "iPhone 15 · Safari", "Galaxy S24 · Chrome", "OnePlus 12 · Chrome", "iPhone 13 · Safari"];
    db.devices.push({ id: id("d"), employeeId: e.id, label: labels[e.code.charCodeAt(5) % labels.length], credentialId: id("cred"), publicKey: "pk-demo", createdAt: created + DAY, approvedAt: created + DAY + 2 * HOUR, approvedBy: "a1" });
  }

  // What was recorded when each phone was registered (no biometric data — only that the phone verified the person).
  const AUTH: Record<string, [string, string, string, string]> = {
    "Pixel 8 · Chrome": ["Android 15", "Chrome 131", "Google Pixel 8", "Google Password Manager"],
    "iPhone 15 · Safari": ["iOS 18.1", "Safari 18", "iPhone 15", "iCloud Keychain"],
    "iPhone 13 · Safari": ["iOS 17.6", "Safari 17", "iPhone 13", "iCloud Keychain"],
    "iPhone 12 · Safari": ["iOS 17.5", "Safari 17", "iPhone 12", "iCloud Keychain"],
    "Galaxy S24 · Chrome": ["Android 14", "Chrome 131", "Samsung Galaxy S24", "Google Password Manager"],
    "OnePlus 12 · Chrome": ["Android 14", "Chrome 130", "OnePlus 12", "Google Password Manager"],
    "Redmi Note 12 · Chrome": ["Android 13", "Chrome 128", "Xiaomi Redmi Note 12", "Google Password Manager"],
  };
  for (const d of db.devices) {
    const [os, browser, model, authenticator] = AUTH[d.label] ?? ["", "", d.label, "Platform authenticator"];
    d.kind = "phone";
    d.details = { os, browser, model, authenticator, userVerified: true, credentialDeviceType: authenticator === "iCloud Keychain" || authenticator === "Google Password Manager" ? "multiDevice" : "singleDevice", backedUp: true, transports: ["internal", "hybrid"], screen: "1080×2400", language: "en-IN" };
    const office = db.offices.find((o) => o.id === db.employees.find((e) => e.id === d.employeeId)?.officeId);
    if (office?.geo) d.registeredAt = { distanceM: 24, accuracyM: 18 };
  }

  // Usual project splits.
  const split = (employeeId: string, ...parts: [string, number][]) => db.allocations.push({ employeeId, split: parts.map(([projectId, pct]) => ({ projectId, pct })) });
  split("e1", ["atlas", 100]); split("e2", ["atlas", 60], ["support", 40]); split("e3", ["helix", 100]); split("e4", ["orion", 80], ["support", 20]);
  split("e5", ["helix", 60], ["atlas", 40]); split("e9", ["support", 100]); split("e10", ["orion", 70], ["support", 30]);
  split("m1", ["orion", 50], ["atlas", 50]); split("h1", ["support", 100]); split("a1", ["support", 100]);

  // Leave requests (relative to today).
  const req = (employeeId: string, typeId: string, from: string, to: string, status: LeaveRequest["status"], opts: Partial<LeaveRequest> = {}) => {
    const e = db.employees.find((x) => x.id === employeeId)!;
    const r: LeaveRequest = {
      id: id("lr"), employeeId, typeId, from, to, halfDay: false,
      days: leaveDays(from, to, !!opts.halfDay, holidaySet(db, e.officeId)),
      status, createdAt: Math.min(nowMs - DAY, at(from, 9) - 5 * DAY),
      ...(status === "approved" ? { decidedBy: e.managerId ?? "h1", decidedAt: at(from, 9) - 4 * DAY } : {}),
      ...opts,
    };
    if (opts.halfDay) r.days = 0.5;
    db.leaveRequests.push(r);
    return r;
  };
  req("e1", "cl", pastWdOfPrev(9), pastWdOfPrev(9), "approved", { note: "Family function" });
  req("e2", "sl", pastWdOfPrev(16), pastWdOfPrev(16), "approved", { halfDay: true, note: "Doctor's appointment" });
  req("e3", "pl", pastWdOfPrev(17), pastWdOfPrev(19), "approved", { note: "Trip home" });
  req("e4", "wfh", pastWdOfPrev(12), pastWdOfPrev(12), "approved", { note: "Plumber visit" });
  req("e9", "pl", pastWdOfPrev(5), pastWdOfPrev(6), "approved");
  req("e1", "pl", nthWorkingFromToday(8), nthWorkingFromToday(10), "pending", { note: "Year-end break", createdAt: nowMs - 5 * HOUR });
  req("e3", "pl", nthWorkingFromToday(4), nthWorkingFromToday(5), "pending", { note: "Sister's wedding", createdAt: nowMs - 52 * HOUR });
  req("e2", "cl", nthWorkingFromToday(4), nthWorkingFromToday(4), "pending", { createdAt: nowMs - 3 * HOUR });
  req("e10", "pl", nthWorkingFromToday(5), nthWorkingFromToday(6), "approved", { createdAt: nowMs - 6 * DAY, decidedAt: nowMs - 5 * DAY });
  req("e4", "el", pastWdOfPrev(99), pastWdOfPrev(99), "pending", { note: "Parent unwell — took them to hospital", createdAt: nowMs - 2 * HOUR });
  if (curWd.filter((d) => d < today).length >= 6) req("e2", "wfh", curWd[5], curWd[5], "approved", { note: "Internet installation at home" });

  // Days with no punches on purpose.
  const missing = new Set<string>([
    `e9|${pastWdOfPrev(8)}`, // absent — nobody sorted it out
    `e4|${pastWdOfPrev(99)}`, // emergency leave pending
    `e10|${pastWdOfPrev(99)}`, // unaccounted — within the 3-day grace
  ]);
  const pastCur = curWd.filter((d) => d < today);
  if (pastCur.length >= 3) missing.add(`e10|${pastCur[pastCur.length - 1]}`);

  // Punches.
  const leaveOn = (employeeId: string, d: string) => db.leaveRequests.find((r) => r.employeeId === employeeId && r.status === "approved" && r.from <= d && d <= r.to);
  const mk = (p: Omit<Punch, "id" | "createdAt"> & { createdAt?: number }): Punch => ({ id: id("p"), createdAt: p.at, ...p });

  for (const e of db.employees) {
    if (e.id === "h1" || e.id === "a1") continue; // HR / IT desk accounts — not part of the team's attendance
    const holSet = holidaySet(db, e.officeId);
    const entrance = `${e.officeId}-main`;
    const device = db.devices.find((d) => d.employeeId === e.id && d.approvedAt && !d.revokedAt)?.id
      ?? db.devices.find((d) => d.employeeId === e.id && d.revokedAt)?.id;
    const r = rng(e.id);
    let owed = 0;
    let lastMonth = "";
    for (let d = start; d <= today; d = addDays(d, 1)) {
      const m = monthOf(d);
      if (m !== lastMonth) { owed = 0; lastMonth = m; }
      if (!isWorkingDay(d, holSet)) continue;
      if (missing.has(`${e.id}|${d}`)) continue;
      if (e.id === "e5" && d === today) continue; // new phone waiting for approval
      const lv = leaveOn(e.id, d);
      const lt = lv && db.leaveTypes.find((t) => t.id === lv.typeId)!;
      if (lv && lt!.isLeave && !lv.halfDay) continue;
      const target = lv?.halfDay ? RULES.halfDayTargetMin : RULES.dayTargetMin;
      const monthList = m === cur ? curWd : m === prev ? prevWd : [];
      const k = monthList.indexOf(d);
      const pat = PATTERNS[e.id];
      const dev = k < 0 ? 0 : (m === cur ? pat?.cur?.[k] : m === prev ? pat?.prev?.[k] : 0) ?? 0;
      const noExit = k >= 0 && ((m === cur && pat?.curNoExit?.includes(k)) || (m === prev && pat?.prevNoExit?.includes(k)));
      const inAt = e.id === "e1" && d === today ? at(d, 9, 2) : at(d, 8, 40 + Math.floor(r() * 50));
      if (inAt > nowMs) continue;
      const remote = lt && !lt.isLeave;
      const source = !e.hasSmartphone ? "manager" : remote ? "remote" : "scan";
      const reason = !e.hasSmartphone ? "No smartphone — time from the visitor register" : undefined;
      const office = db.offices.find((o) => o.id === e.officeId)!;
      const loc = () => {
        if (source !== "scan" || !office.geo) return undefined;
        const p = { lat: office.geo.lat + (r() - 0.5) * 0.0012, lng: office.geo.lng + (r() - 0.5) * 0.0012 };
        return { lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6, accuracyM: 8 + Math.floor(r() * 30), distanceM: distanceM(office.geo, p), verdict: "inside" as const };
      };
      const pIn = (atMs: number) => db.punches.push(mk({ employeeId: e.id, entranceId: remote ? null : entrance, kind: "in", at: atMs, source, deviceId: source === "scan" || source === "remote" ? device : undefined, nonce: id("n"), reason, createdBy: source === "manager" ? e.managerId! : undefined, createdAt: source === "manager" ? atMs + 2 * HOUR : atMs, location: loc() }));
      const pOut = (atMs: number) => db.punches.push(mk({ employeeId: e.id, entranceId: remote ? null : entrance, kind: "out", at: atMs, source, deviceId: source === "scan" || source === "remote" ? device : undefined, nonce: id("n"), reason, createdBy: source === "manager" ? e.managerId! : undefined, createdAt: source === "manager" ? atMs + HOUR : atMs, location: loc() }));

      // No 8-hour cut-off: people scan out when they leave. Most stay a few
      // minutes past 8 h; patterns add short days and deliberate catch-up days.
      let mins: number;
      if (dev !== 0) mins = target + dev;
      else mins = target + (e.id === "e1" ? 0 : Math.floor(r() * 25));
      const auto = noExit && source === "scan"; // forgot to scan out → closed at the target, flagged

      // Breaks: everyone scans out and back in. Lunch, sometimes a short break,
      // and a few people take long ones — the manager sees the real pattern.
      const heavy = e.id === "e9" || e.id === "e10";
      const plan: { after: number; len: number }[] = source === "manager" ? [] : [
        { after: 200 + Math.floor(r() * 50), len: (heavy ? 50 : 30) + Math.floor(r() * 25) },
        ...(r() < (heavy ? 0.9 : 0.5) ? [{ after: 90 + Math.floor(r() * 40), len: (heavy ? 18 : 8) + Math.floor(r() * 14) }] : []),
        ...(heavy && r() < 0.5 ? [{ after: 45 + Math.floor(r() * 20), len: 12 + Math.floor(r() * 10) }] : []),
      ];
      let t = inAt;
      let left = mins;
      let stopped = false;
      pIn(t);
      for (const b of plan) {
        if (left <= b.after + 30) break;
        t += b.after * MIN; left -= b.after;
        if (t > nowMs) { stopped = true; break; }
        pOut(t);
        t += b.len * MIN;
        if (t > nowMs) { stopped = true; break; }
        pIn(t);
      }
      if (stopped) continue; // on a break or in the office right now
      const outAt = t + left * MIN;
      if (outAt > nowMs) continue; // still in the office today
      owed += target - mins;
      db.punches.push(mk({
        employeeId: e.id, entranceId: remote ? null : entrance, kind: "out", at: outAt,
        source: auto ? "auto" : source,
        deviceId: source === "scan" && !auto ? device : undefined,
        nonce: auto ? undefined : id("n"), reason, createdBy: source === "manager" ? e.managerId! : undefined,
        createdAt: source === "manager" ? outAt + HOUR : outAt, location: auto ? undefined : loc(),
      }));
    }
  }

  // Leave ledger: opening balances, accruals, and a "used" line per approved request.
  const yearStart = at(`${today.slice(0, 4)}-01-01`, 9);
  for (const e of db.employees) {
    const r = rng(`${e.id}-leave`);
    db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "pl", days: 4.5, reason: "opening", note: "Carried forward from 2025", at: yearStart });
    for (let mi = 1; mi <= Number(cur.slice(5, 7)); mi++) {
      const mm = `${today.slice(0, 4)}-${String(mi).padStart(2, "0")}`;
      db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "pl", days: 1.5, reason: "accrual", note: `Monthly accrual — ${mm}`, at: at(`${mm}-01`, 6) });
    }
    db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "pl", days: -(6 + Math.floor(r() * 6)), reason: "used", note: "Used Jan–Sep (imported from the old system)", at: at(`${today.slice(0, 4)}-09-30`, 18) });
    db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "cl", days: 6, reason: "accrual", note: "Annual quota", at: yearStart });
    db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "cl", days: -(1 + Math.floor(r() * 3)), reason: "used", note: "Used Jan–Sep (imported)", at: at(`${today.slice(0, 4)}-09-30`, 18) });
    db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "sl", days: 12, reason: "accrual", note: "Annual quota", at: yearStart });
    db.ledger.push({ id: id("l"), employeeId: e.id, typeId: "sl", days: -Math.floor(r() * 4), reason: "used", note: "Used Jan–Sep (imported)", at: at(`${today.slice(0, 4)}-09-30`, 18) });
  }
  db.ledger.push({ id: id("l"), employeeId: "e9", typeId: "co", days: 1, reason: "earned", note: "Worked Sat 3 Oct for the Orion cut-over (approved)", at: at("2026-10-05", 10), by: "m1" });
  for (const lr of db.leaveRequests.filter((x) => x.status === "approved")) {
    const t = db.leaveTypes.find((x) => x.id === lr.typeId)!;
    if (t.annualQuota === null && t.code !== "LOP") continue;
    db.ledger.push({ id: id("l"), employeeId: lr.employeeId, typeId: lr.typeId, days: -lr.days, reason: "used", note: `${lr.from}${lr.to !== lr.from ? ` to ${lr.to}` : ""}`, at: lr.decidedAt ?? nowMs, requestId: lr.id, by: lr.decidedBy });
  }

  // Month sheets.
  const closeWd = curWd.filter((d) => d <= today).length;
  const prevInClose = closeWd <= RULES.lockWorkingDay;
  const PREV_STATUS: Record<string, SheetStatus> = {
    e1: "open", e10: "open", e4: "open",
    e2: "submitted", e3: "submitted", e5: "submitted", e9: "submitted",
    m1: "approved", h1: "approved", a1: "approved",
  };
  let docNo = 4900012000;
  for (const e of db.employees) {
    for (let m = monthOf(start); m < cur; m = addMonths(m, 1)) {
      const status: SheetStatus = m === prev && prevInClose ? PREV_STATUS[e.id] ?? "submitted" : "sent";
      const result = monthFor(db, e.id, m, nowMs);
      const lastDay = daysOfMonth(m).slice(-1)[0];
      const sheet = {
        employeeId: e.id, month: m, status, sentBack: [] as DB["monthSheets"][number]["sentBack"],
        ...(status !== "open" ? { submittedAt: at(lastDay, 18) + DAY } : {}),
        ...(status === "approved" || status === "sent" ? { approvedAt: at(lastDay, 12) + 4 * DAY, approvedBy: e.managerId ?? "h1" } : {}),
        ...(status === "sent" ? { lockedAt: at(lastDay, 12) + 6 * DAY, lockedBy: "h1", snapshot: result.totals } : {}),
      };
      db.monthSheets.push(sheet);
      if (status === "sent") {
        const rows = sapRows(e, result);
        db.sapLog.push({ id: id("s"), employeeId: e.id, month: m, sendKey: sendKey(e.code, m), payloadHash: payloadHash(rows), sentAt: sheet.lockedAt! + 20 * MIN, triggeredBy: "system", status: "accepted", sapDocNo: String(docNo++), response: "Accepted", rows: rows.length });
        for (const [projectId, minutes] of Object.entries(projectMinutes(db, e.id, result))) db.projectHours.push({ employeeId: e.id, projectId, month: m, minutes, source: "approved-month" });
      }
    }
  }
  // Farhan's month is sent back for one day so the loop is visible.
  const back = db.monthSheets.find((s) => s.employeeId === "e4" && s.month === prev);
  if (back && prevInClose) {
    back.status = "open";
    back.sentBack.push({ date: pastWdOfPrev(3), reason: "That day was the Digital Transformation workshop — change the project split to Digital Transformation 100% and resubmit.", by: "m1", at: nowMs - 3 * HOUR });
  }
  db.sapWillReject[`e9|${prev}`] = `Absence type 0400 is not allowed for Rahul's employee subgroup on ${pastWdOfPrev(8)}. Ask the SAP team to allow it for this subgroup, or change the day's absence type, then resend.`;

  // Imported project history (before the system) — the skill-map evidence the proposal quotes.
  const imp = (employeeId: string, projectId: string, months: string[], hoursEach: number) =>
    months.forEach((month) => db.projectHours.push({ employeeId, projectId, month, minutes: hoursEach * 60, source: "imported" }));
  imp("e1", "atlas", ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08"], 340 / 6);
  imp("e1", "helix", ["2026-09"], 120);
  imp("e2", "atlas", ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"], 96);
  imp("e3", "helix", ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"], 150);
  imp("e4", "atlas", ["2026-06", "2026-07", "2026-08", "2026-09"], 150);
  imp("e5", "helix", ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"], 120);
  imp("e5", "atlas", ["2026-07", "2026-08", "2026-09"], 80);
  imp("e9", "support", ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"], 150);
  imp("e10", "orion", ["2026-08", "2026-09"], 140);
  for (const h of db.projectHours) h.minutes = Math.round(h.minutes);

  // Skill claims.
  const skill = (employeeId: string, name: string, selfRating: number, projects: [string, "pending" | "confirmed" | "declined"][]) =>
    db.skills.push({ employeeId, skill: name, selfRating, projects: projects.map(([projectId, status]) => ({ projectId, status })) });
  skill("e1", "React", 4, [["atlas", "confirmed"], ["helix", "confirmed"]]);
  skill("e1", "SQL", 3, [["atlas", "confirmed"]]);
  skill("e1", "TypeScript", 4, [["atlas", "confirmed"], ["helix", "pending"]]);
  skill("e1", "Kubernetes", 3, []);
  skill("e2", "React", 5, [["atlas", "confirmed"]]);
  skill("e2", "Kubernetes", 4, [["support", "confirmed"]]);
  skill("e2", "Azure", 3, [["support", "confirmed"]]);
  skill("e3", "Python", 4, [["helix", "confirmed"]]);
  skill("e3", "Kubernetes", 3, [["helix", "confirmed"]]);
  skill("e4", "SQL", 5, [["atlas", "confirmed"]]);
  skill("e4", "Power BI", 4, [["atlas", "confirmed"]]);
  skill("e4", "Data modelling", 4, [["atlas", "pending"]]);
  skill("e5", "React", 4, [["helix", "confirmed"], ["atlas", "confirmed"]]);
  skill("e5", "TypeScript", 4, [["helix", "confirmed"]]);
  skill("e5", "Node.js", 4, [["helix", "confirmed"]]);
  skill("e5", "Azure", 3, [["atlas", "pending"]]);
  skill("e9", "Kubernetes", 4, [["support", "confirmed"]]);
  skill("e9", "Azure", 4, [["support", "confirmed"]]);
  skill("e10", "Power BI", 3, [["orion", "confirmed"]]);
  skill("e10", "SAP ABAP", 4, [["orion", "confirmed"]]);
  skill("m1", "Power BI", 4, [["orion", "confirmed"]]);

  // A few notifications already on Vikram's phone.
  const note = (employeeId: string, ago: number, title: string, body: string, channel: "push" | "teams" | "email" = "push") =>
    db.notifications.push({ id: id("n"), employeeId, at: nowMs - ago, title, body, channel, read: true });
  note("e1", 3 * DAY, "Checked out at 18:12", "8 h 00 min today.");
  if (prevInClose) note("e1", 2 * HOUR, `Review your month`, `Your timesheet for the month is ready. Check it and submit by working day 3 — it submits itself after that.`, "teams");

  // Scans refused because the phone was not at the office (the anti-proxy check).
  const c4 = db.offices.find((o) => o.id === "c4")!.geo!;
  const yesterdayWd = pastCur.length ? pastCur[pastCur.length - 1] : prevWd[prevWd.length - 1];
  const away = { lat: 12.9352, lng: 77.6245 }; // Koramangala — about 4 km away
  db.locationEvents = ([
    { id: id("le"), employeeId: "e9", at: at(yesterdayWd, 9, 21), entranceId: "c4-main", outcome: "refused", location: { ...away, accuracyM: 14, distanceM: distanceM(c4, away), verdict: "outside" } },
    { id: id("le"), employeeId: "e10", at: at(yesterdayWd, 9, 48), entranceId: "pt-main", outcome: "refused", location: { error: "denied", verdict: "missing" } },
    { id: id("le"), employeeId: "e2", at: at(today, 9, 5), entranceId: "c4-main", outcome: "refused", location: { lat: BLR.lat + 0.0045, lng: BLR.lng + 0.001, accuracyM: 95, distanceM: distanceM(c4, { lat: BLR.lat + 0.0045, lng: BLR.lng + 0.001 }), verdict: "outside" } },
  ] as LocationEvent[]).filter((x) => x.at <= nowMs);

  // Audit trail so the log is not empty.
  const audit = (actorId: string, ago: number, action: string, detail: string) => db.audit.push({ id: id("a"), at: nowMs - ago, actorId, action, detail });
  audit("m1", 26 * HOUR, "device.revoke", "Removed Meera Iyer's Redmi Note 12 — Phone replaced");
  audit("a1", 30 * DAY, "employee.register", "Registered the Operations team for the pilot");
  audit("h1", 6 * DAY, "leave_type.update", "Sick leave: certificate needed after 2 days");
  db.audit.sort((a, b) => b.at - a.at);

  return db;
}
