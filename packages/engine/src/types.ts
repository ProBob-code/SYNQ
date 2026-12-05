// The whole state of SYNQ. The pilot server keeps it in SQLite
// (apps/server/src/storage.ts); the browser demo keeps it in localStorage.
// Every write goes through an action in actions.ts.
import type {
  Adjustment, Allocation, AuditEntry, DayFlag, Device, Employee, Entrance, Holiday, LeaveRequest,
  LeaveType, LedgerLine, LocationEvent, MonthSheet, Notification, Office, Project, ProjectHours, Punch, SapSyncLog,
  SkillClaim, SplitPart,
} from "@synq/core";

export type EnrollPurpose = "phone" | "computer";

export interface Enrollment {
  token: string;
  code: string; // 6 digits shown under the QR
  employeeId: string;
  purpose: EnrollPurpose;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
}

export interface DB {
  version: number;
  seededFor: string; // "pilot" on a real server, a scenario name in the demo
  offices: Office[];
  entrances: Entrance[];
  employees: Employee[];
  devices: Device[];
  punches: Punch[];
  holidays: Holiday[];
  leaveTypes: LeaveType[];
  ledger: LedgerLine[];
  leaveRequests: LeaveRequest[];
  dayFlags: DayFlag[];
  monthSheets: MonthSheet[];
  sapLog: SapSyncLog[];
  projects: Project[];
  allocations: Allocation[];
  daySplits: { employeeId: string; date: string; split: SplitPart[] }[];
  projectHours: ProjectHours[];
  skills: SkillClaim[];
  skillCatalog: string[];
  adjustments: Adjustment[];
  notifications: Notification[];
  audit: AuditEntry[];
  enrollments: Enrollment[];
  /** Scans refused or flagged because of where the phone was. */
  locationEvents?: LocationEvent[];
  /** Six-digit fallback attempts per employee (rate limit). */
  digitTries: { employeeId: string; at: number }[];
  /** Demo only: SAP rejections the simulator returns once. */
  sapWillReject: Record<string, string>;
  /** Notifications already sent once per day: `${employeeId}|${date}`. */
  warned: string[];
  /** Jobs that ran, so a restart never runs a daily job twice: `${job}|${key}`. */
  jobRuns?: string[];
}

export const COLLECTIONS = [
  "offices", "entrances", "employees", "devices", "punches", "holidays", "leaveTypes", "ledger", "leaveRequests",
  "dayFlags", "monthSheets", "sapLog", "projects", "allocations", "daySplits", "projectHours", "skills", "skillCatalog",
  "adjustments", "notifications", "audit", "enrollments", "locationEvents", "digitTries", "sapWillReject", "warned", "jobRuns",
] as const;
