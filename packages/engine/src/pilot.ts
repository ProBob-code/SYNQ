// A fresh, empty SYNQ for a real pilot: offices, entrances, default leave
// types and one IT admin. Everything else (people, projects, holidays,
// opening balances) is entered through the app.
import { randomDigits6, randomId, type Office } from "@synq/core";
import type { DB, Enrollment } from "./types";
import { LEAVE_TYPES, SKILL_CATALOG } from "./seed";

export interface PilotConfig {
  offices: { id: string; name: string; timezone?: string; workStart?: string; geo?: { lat: number; lng: number; radiusM: number } }[];
  /** Old QR entrances (no longer used for clock-in); kept only so history can name them. */
  entrances?: { officeId: string; name: string }[];
  admin: { name: string; code: string; email: string; sapPernr?: string; title?: string; officeId?: string };
}

export function createPilotDb(cfg: PilotConfig, nowMs: number): { db: DB; enrollment: Enrollment } {
  if (!cfg.offices.length) throw new Error("At least one office is needed.");
  // Until the office location is set, scans record the phone's location but are not refused.
  const offices: Office[] = cfg.offices.map((o) => ({ id: o.id, name: o.name, timezone: o.timezone ?? "Asia/Kolkata", workStart: o.workStart ?? "09:00", ...(o.geo ? { geo: o.geo, locationPolicy: "enforce" as const } : { locationPolicy: "record" as const }) }));
  const adminId = randomId("u");
  const enrollment: Enrollment = {
    token: randomId("en") + randomId(""),
    code: randomDigits6(),
    employeeId: adminId,
    purpose: "computer",
    createdBy: adminId,
    createdAt: nowMs,
    expiresAt: nowMs + 24 * 3600_000,
  };
  const db: DB = {
    version: 1,
    seededFor: "pilot",
    offices,
    entrances: (cfg.entrances ?? []).map((e) => ({ id: `${e.officeId}-${e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20)}`, officeId: e.officeId, name: e.name, keyVersion: 1 })),
    employees: [{
      id: adminId, code: cfg.admin.code, sapPernr: cfg.admin.sapPernr ?? "", name: cfg.admin.name, email: cfg.admin.email.toLowerCase(),
      title: cfg.admin.title ?? "IT Administrator", officeId: cfg.admin.officeId ?? offices[0].id, managerId: null,
      roles: ["employee", "admin"], active: true, hasSmartphone: true,
    }],
    devices: [], punches: [], holidays: [],
    leaveTypes: LEAVE_TYPES.map((t) => ({ ...t })),
    ledger: [], leaveRequests: [], dayFlags: [], monthSheets: [], sapLog: [],
    projects: [], allocations: [], daySplits: [], projectHours: [], skills: [],
    skillCatalog: [...SKILL_CATALOG],
    adjustments: [], notifications: [],
    audit: [{ id: randomId("a"), at: nowMs, actorId: "system", action: "pilot.setup", detail: `SYNQ pilot created with admin ${cfg.admin.name} (${cfg.admin.code})` }],
    enrollments: [enrollment],
    locationEvents: [],
    digitTries: [], sapWillReject: {}, warned: [], jobRuns: [],
  };
  return { db, enrollment };
}
