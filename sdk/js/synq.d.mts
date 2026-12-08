// Types for synq.mjs, the SYNQ client for your product's backend.
// `synq init` copies this next to synq.mjs; TypeScript picks it up automatically
// (it reads synq.d.mts for synq.mjs). Docs: https://github.com/ProBob-code/SYNQ/blob/main/docs/integrate.md

export type SynqRole = "employee" | "manager" | "hr" | "admin";
export type PresenceState = "in" | "on-break" | "left" | "not-in" | "on-leave" | "day-off";
export type SynqEventType =
  | "attendance.checked_in" | "attendance.checked_out" | "attendance.auto_closed" | "attendance.voided"
  | "leave.requested" | "leave.approved" | "leave.rejected" | "leave.cancelled"
  | "device.pending" | "device.approved" | "device.revoked"
  | "location.exception" | "location.decided"
  | "month.submitted" | "month.approved" | "month.locked" | "month.sent"
  | "person.created" | "person.updated" | "person.deactivated" | "person.reactivated"
  | "ping";

/** Fields you can send for a person. Every field is optional on update. */
export interface PersonInput {
  name?: string;
  email?: string;
  title?: string;
  /** Office id or name. Defaults to the first office. */
  office?: string;
  /** The manager's code (your user id), or null for none. Send managers first. */
  manager?: string | null;
  /** "employee" is always added. */
  roles?: SynqRole[];
  active?: boolean;
  /** false for people without a smartphone (their manager records their time). */
  smartphone?: boolean;
  payrollId?: string;
}

export interface Person {
  /** Your stable user id. */
  code: string;
  name: string;
  email: string;
  title: string;
  office: string;
  manager: string | null;
  roles: SynqRole[];
  active: boolean;
  smartphone: boolean;
  phone: "none" | "pending" | "approved";
  /** "integration": your product manages this person. "synq": created inside SYNQ (e.g. the setup admin) — leave it alone when syncing. */
  managedBy: "integration" | "synq";
}

export interface PresenceRow {
  code: string;
  name: string;
  office: string;
  state: PresenceState;
  /** When the current state began (ms), if known. */
  since: number | null;
  workedMin: number;
}

export interface Presence {
  date: string;
  at: number;
  counts: Record<PresenceState, number>;
  people: PresenceRow[];
}

export interface AttendanceRow {
  code: string;
  date: string;
  state: string;
  targetMin: number;
  workedMin: number;
  breakMin: number;
  firstIn: number | null;
  lastOut: number | null;
  autoClosed: boolean;
  leave: string | null;
  holiday: string | null;
}

export interface SynqEvent<T extends string = SynqEventType> {
  seq: number;
  id: string;
  type: T;
  at: number;
  /** Has `code` (the person) whenever the event is about a person. */
  data: { code?: string | null } & Record<string, unknown>;
}

export interface SynqClient {
  /** Is this the right SYNQ and token? Version, live counts and webhook totals. */
  status(): Promise<{ ok: true; app: "synq"; version: number; serverNow: number; origin: string; counts: Record<string, number>; lastEventSeq: number; webhooks: { enabled: boolean; delivered: number; failed: number; retried: number } }>;
  /** Create (201) or update one person. */
  upsertPerson(code: string, fields?: PersonInput): Promise<Person>;
  /** Create or update many people in order (managers first). Stops at the first error. */
  syncPeople(people: (PersonInput & { code: string })[]): Promise<{ created: number; updated: number }>;
  getPerson(code: string): Promise<Person>;
  listPeople(): Promise<Person[]>;
  /** The person leaves: access and phone removed at once. History is kept. */
  deactivatePerson(code: string): Promise<Person>;
  /** A one-time link (60 s) that signs the user in to SYNQ. Redirect their browser to `url`. */
  signInLink(code: string, opts?: { portal?: "employee" | "manager"; path?: string }): Promise<{ url: string; expiresAt: number }>;
  presence(): Promise<Presence>;
  /** Daily rows for YYYY-MM-DD dates, up to 92 days. */
  attendance(from: string, to: string, code?: string): Promise<{ from: string; to: string; rows: AttendanceRow[] }>;
  /** Events after a sequence number — poll this if SYNQ cannot reach your webhook URL. */
  events(after?: number, limit?: number): Promise<{ events: SynqEvent[]; next: number }>;
  /** Sends a "ping" event to your webhook URL(s). */
  testWebhook(): Promise<{ sent: boolean; targets: number; event: SynqEvent<"ping"> }>;
}

export class SynqError extends Error {
  /** HTTP status SYNQ answered with. */
  status: number;
  body: unknown;
}

export function createSynq(opts: { url: string; token: string; fetch?: typeof fetch; timeoutMs?: number }): SynqClient;

/** The parsed event if X-SYNQ-Signature is valid and fresh, else null. Pass the RAW body. */
export function verifyWebhook(rawBody: string, signatureHeader: string | null | undefined, secret: string, toleranceSec?: number): SynqEvent | null;
