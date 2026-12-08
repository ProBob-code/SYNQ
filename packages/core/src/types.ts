// Domain types — one per collection in the SYNQ state (packages/engine/src/types.ts).
// Rows that hold time or money are never edited or deleted: only voided,
// revoked or corrected by a new row.

import type { GeoError, GeoReading, LocationPolicy, OfficeGeo } from "./geo";

export type Role = "employee" | "manager" | "hr" | "admin";

export interface Office {
  id: string;
  name: string;
  timezone: string;
  workStart: string; // "09:00"
  /** Where the office is; scans are checked against this circle. */
  geo?: OfficeGeo;
  locationPolicy?: LocationPolicy;
}

export interface Entrance {
  id: string;
  officeId: string;
  name: string;
  /** Bumping this kills every old kiosk link for the entrance. */
  keyVersion: number;
}

export interface Employee {
  id: string;
  code: string; // employee code
  sapPernr: string; // SAP personnel number
  name: string;
  email: string;
  title: string;
  officeId: string;
  managerId: string | null;
  roles: Role[]; // everyone is an employee; some are also manager / hr / admin
  active: boolean;
  hasSmartphone: boolean;
  /** "integration" once a host product created or updated this person through the integration API. */
  managedBy?: "integration";
}

export interface Device {
  id: string;
  employeeId: string;
  label: string; // "Pixel 8 · Chrome"
  /** phone = attendance key (one per person); computer = web sign-in only, cannot clock in. */
  kind?: "phone" | "computer";
  signCount?: number;
  /** What was recorded when the device was registered (no biometric data — the device only reports that it verified the person). */
  details?: DeviceDetails;
  /**
   * Where the device was registered, as a distance from the person's office only. Coordinates are not
   * kept (a phone registered at home would reveal the home address); `location` exists only in old rows.
   */
  registeredAt?: { location?: GeoReading; locationError?: GeoError; distanceM?: number; accuracyM?: number };
  credentialId: string; // passkey id (public half is stored server-side)
  publicKey: string;
  createdAt: number;
  approvedAt?: number;
  approvedBy?: string;
  revokedAt?: number;
  revokedBy?: string;
  revokeReason?: string;
  /**
   * Phones registered from the employee portal: hash of the 6-digit pairing code shown only on that
   * phone. The manager must type the code to approve, so the person holding the phone is in front of them.
   * Never sent to any screen or export.
   */
  pairingHash?: string;
  /** Wrong pairing codes typed so far; the request is cancelled at PAIRING_MAX_TRIES. */
  pairingTries?: number;
}

export type PunchKind = "in" | "out";
export type PunchSource = "scan" | "auto" | "manager" | "remote";

export interface DeviceDetails {
  userAgent?: string;
  os?: string;
  browser?: string;
  model?: string;
  screen?: string;
  language?: string;
  /** Passkey provider, from the authenticator's AAGUID — e.g. "Windows Hello", "Google Password Manager". */
  authenticator?: string;
  aaguid?: string;
  /** The device confirmed the person with its biometric or PIN (WebAuthn user verification). */
  userVerified?: boolean;
  /** "singleDevice" = key stays on this phone; "multiDevice" = synced passkey (e.g. iCloud / Google). */
  credentialDeviceType?: string;
  backedUp?: boolean;
  transports?: string[];
}

/** Where the phone said it was when it scanned, and what we concluded. */
export interface ScanLocation {
  lat?: number;
  lng?: number;
  accuracyM?: number;
  error?: GeoError;
  distanceM?: number;
  verdict: "inside" | "outside" | "vague" | "missing" | "not-configured";
}

export interface LocationEvent {
  id: string;
  employeeId: string;
  at: number;
  entranceId: string | null;
  location: ScanLocation;
  outcome: "refused" | "flagged";
  /** Why it waits for the manager: away from the office (default), or uploaded late for a month already locked. */
  cause?: "location" | "locked-month";
  /** What the person tapped, and whether it came from the phone's offline queue. */
  intent?: "in" | "break" | "out";
  offline?: { syncedAt: number; clock: "synced" | "device" };
  /** The phone's nonce for this tap: a re-upload never creates a second event. */
  nonce?: string;
  /** The manager's decision on a refused scan: approved → the time is recorded. */
  decision?: { approved: boolean; by: string; at: number; reason: string; punchId?: string };
}

export interface Punch {
  id: string;
  employeeId: string;
  entranceId: string | null;
  kind: PunchKind;
  at: number; // server time
  source: PunchSource;
  nonce?: string; // UNIQUE — a retried scan can never land twice
  deviceId?: string;
  /** Phone location at the scan (source=scan / remote). */
  location?: ScanLocation;
  /** Office whose circle the phone was in (phone check-ins have no entrance). */
  officeId?: string;
  /** For an "out" from the phone: a break, or the end of the day. */
  intent?: "break" | "end";
  /** Made with no network and uploaded later from the phone's queue. */
  offline?: { syncedAt: number; clock: "synced" | "device" };
  /** For source=auto: when the person later scanned on the way out. */
  exitConfirmedAt?: number;
  reason?: string; // required for source=manager
  createdBy?: string;
  createdAt: number;
  voidedAt?: number;
  voidedBy?: string;
  voidReason?: string;
}

export interface Holiday {
  officeId: string;
  date: string;
  name: string;
}

export type ApprovalBy = "manager" | "manager-after" | "hr";

export interface LeaveType {
  id: string;
  code: string; // PL, CL, SL …
  name: string;
  paid: boolean;
  isLeave: boolean; // false for WFH / On duty
  rule: string; // when it can be applied, in plain words
  applyBeforeDays: number; // working days notice (0 = same day)
  applyAfterDays: number; // working days after returning (0 = not allowed after)
  certificateAfterDays: number | null;
  approval: ApprovalBy;
  annualQuota: number | null; // null = per policy / unlimited
  monthlyAccrual: number | null;
  sapCode: string;
  color: string;
}

export type LedgerReason = "opening" | "accrual" | "used" | "lapsed" | "encashed" | "correction" | "earned";

export interface LedgerLine {
  id: string;
  employeeId: string;
  typeId: string;
  days: number; // + or −
  reason: LedgerReason;
  note: string;
  at: number;
  by?: string;
  requestId?: string;
}

export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface LeaveRequest {
  id: string;
  employeeId: string;
  typeId: string;
  from: string;
  to: string;
  halfDay: boolean;
  days: number;
  note?: string;
  status: LeaveStatus;
  createdAt: number;
  decidedBy?: string;
  decidedAt?: number;
  decisionReason?: string;
  escalatedTo?: string;
}

export type FlagKind = "unaccounted" | "absent" | "no_exit_scan" | "excused";

export interface DayFlag {
  id: string;
  employeeId: string;
  date: string;
  kind: FlagKind;
  createdAt: number;
  resolvedBy?: string;
  resolvedAt?: number;
  note?: string;
}

export type SheetStatus = "open" | "submitted" | "approved" | "locked" | "sent";

export interface SentBackDay {
  date: string;
  reason: string;
  by: string;
  at: number;
  resolvedAt?: number;
}

export interface MonthTotals {
  plannedMin: number;
  workedMin: number;
  shortMin: number;
  caughtUpMin: number;
  owedMin: number;
  absentDays: number;
  unaccountedDays: number;
  noExitScans: number;
  leaveDays: number;
  lopDays: number;
  breakMin: number;
  breakCount: number;
  daysWorked: number;
  /** Hours worked beyond the day targets. */
  extraMin: number;
  /** Hours in hand at month end (extra beyond what was needed). */
  creditMin: number;
}

export interface MonthSheet {
  employeeId: string;
  month: string;
  status: SheetStatus;
  submittedAt?: number;
  autoSubmitted?: boolean;
  approvedAt?: number;
  approvedBy?: string;
  lockedAt?: number;
  lockedBy?: string;
  sentBack: SentBackDay[];
  lopOverride?: { days: number; reason: string; by: string; at: number };
  snapshot?: MonthTotals;
}

export interface SapSyncLog {
  id: string;
  employeeId: string;
  month: string;
  sendKey: string; // UNIQUE per employee-month
  payloadHash: string;
  sentAt: number;
  triggeredBy: string;
  status: "accepted" | "rejected";
  sapDocNo?: string;
  response: string;
  rows: number;
}

export interface Project {
  id: string;
  code: string; // from SAP project / cost codes
  name: string;
  from: string;
  to: string | null;
  leadId: string;
}

export interface SplitPart {
  projectId: string;
  pct: number;
}

export interface Allocation {
  employeeId: string;
  split: SplitPart[]; // usual split, sums to 100
}

export interface ProjectHours {
  employeeId: string;
  projectId: string;
  month: string;
  minutes: number;
  source: "approved-month" | "imported";
}

export interface SkillClaim {
  employeeId: string;
  skill: string;
  selfRating: number; // 1–5
  projects: { projectId: string; status: "pending" | "confirmed" | "declined" }[];
}

export interface Adjustment {
  id: string;
  employeeId: string;
  forDate: string; // the locked day it corrects
  inMonth: string; // the month it is sent with
  minutes: number;
  reason: string;
  by: string;
  at: number;
}

export interface Notification {
  id: string;
  employeeId: string;
  at: number;
  title: string;
  body: string;
  channel: "push" | "teams" | "email";
  read?: boolean;
}

export interface AuditEntry {
  id: string;
  at: number;
  actorId: string;
  action: string;
  detail: string;
  device?: string;
}
