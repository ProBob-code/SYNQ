// Every action a signed-in person can call, in one table. The pilot server
// exposes these at POST /api/call/:name; the demo calls them in the browser.
// Who is calling and the time always come from the server (session + clock),
// never from the request body.
import * as A from "./actions";
import type { LeaveType, Role, SplitPart } from "@synq/core";

export interface CallCtx {
  actorId: string;
  now: number;
}

const LEAVE_TYPE_FIELDS = ["applyBeforeDays", "applyAfterDays", "approval", "annualQuota", "monthlyAccrual", "sapCode", "certificateAfterDays", "rule", "paid"] as const;
const PERSON_FIELDS = ["name", "code", "sapPernr", "email", "title", "officeId", "managerId", "roles", "hasSmartphone"] as const;
const pick = <T extends object>(o: T, keys: readonly string[]) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => keys.includes(k))) as Partial<T>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Leave requests take exactly these fields, checked; anything else in the body is dropped. */
function cleanLeaveInput(i: unknown) {
  const o = (i && typeof i === "object" ? i : {}) as Record<string, unknown>;
  const typeId = String(o.typeId ?? "");
  const from = String(o.from ?? "");
  const to = String(o.to ?? "");
  if (!A.leaveTypeExists(typeId) || !DATE.test(from) || !DATE.test(to)) throw new A.ApiError("Pick a leave type and the dates.");
  const note = o.note === undefined || o.note === null ? undefined : String(o.note).slice(0, 500);
  return { typeId, from, to, halfDay: o.halfDay === true, note };
}

export const CALLS = {
  // ── everyone (own data) ──
  requestLeave: (c: CallCtx, input: { typeId: string; from: string; to: string; halfDay: boolean; note?: string }) => A.requestLeave(c.actorId, cleanLeaveInput(input), c.now),
  cancelLeave: (c: CallCtx, requestId: string) => A.cancelLeave(c.actorId, requestId, c.now),
  submitMonth: (c: CallCtx, month: string) => A.submitMonth(c.actorId, month, c.now),
  setDaySplit: (c: CallCtx, date: string, split: SplitPart[] | null) => A.setDaySplit(c.actorId, date, split),
  setSelfRating: (c: CallCtx, skill: string, rating: number) => A.setSelfRating(c.actorId, skill, Math.max(1, Math.min(5, Math.round(rating)))),
  tagSkill: (c: CallCtx, skill: string, projectId: string) => A.tagSkill(c.actorId, skill, projectId, c.now),
  confirmSkill: (c: CallCtx, employeeId: string, skill: string, projectId: string, ok: boolean) => A.confirmSkill(c.actorId, employeeId, skill, projectId, ok),
  markAllRead: (c: CallCtx) => A.markAllRead(c.actorId),

  // ── managers ──
  decideLeave: (c: CallCtx, requestId: string, approve: boolean, reason: string) => A.decideLeave(c.actorId, requestId, approve, reason, c.now),
  addTime: (c: CallCtx, employeeId: string, date: string, inHM: string, outHM: string, reason: string) => A.addTime(c.actorId, employeeId, date, inHM, outHM, reason, c.now),
  voidPunch: (c: CallCtx, punchId: string, reason: string) => A.voidPunch(c.actorId, punchId, reason, c.now),
  excuseDay: (c: CallCtx, employeeId: string, date: string, reason: string) => A.excuseDay(c.actorId, employeeId, date, reason, c.now),
  approveMonth: (c: CallCtx, employeeIds: string[], month: string) => A.approveMonth(c.actorId, employeeIds, month, c.now),
  sendBack: (c: CallCtx, employeeId: string, month: string, dates: string[], reason: string) => A.sendBack(c.actorId, employeeId, month, dates, reason, c.now),
  setLopOverride: (c: CallCtx, employeeId: string, month: string, days: number | null, reason: string) => A.setLopOverride(c.actorId, employeeId, month, days, reason, c.now),
  revokePhone: (c: CallCtx, deviceId: string, reason: string) => A.revokePhone(c.actorId, deviceId, reason, c.now),
  decideDevice: (c: CallCtx, deviceId: string, approve: boolean, reason: string, pairingCode?: string) => A.decideDevice(c.actorId, deviceId, !!approve, String(reason ?? ""), c.now, String(pairingCode ?? "").slice(0, 12)),
  setUsualSplit: (c: CallCtx, employeeId: string, split: SplitPart[]) => A.setUsualSplit(c.actorId, employeeId, split),
  decideLocation: (c: CallCtx, eventId: string, approve: boolean, reason: string) => A.decideLocation(c.actorId, String(eventId), !!approve, String(reason ?? ""), c.now),

  // ── HR ──
  lockMonth: (c: CallCtx, month: string) => A.lockMonth(c.actorId, month, c.now),
  sendToSap: (c: CallCtx, month: string) => A.sendToSap(c.actorId, month, c.now),
  markSapFixed: (c: CallCtx, employeeId: string, month: string) => A.markSapFixed(c.actorId, employeeId, month),
  markSapUploaded: (c: CallCtx, month: string, reference: string) => A.markSapUploaded(c.actorId, month, reference, c.now),
  updateLeaveType: (c: CallCtx, typeId: string, patch: Partial<LeaveType>) => A.updateLeaveType(c.actorId, typeId, pick(patch, LEAVE_TYPE_FIELDS)),
  addHoliday: (c: CallCtx, officeId: string, date: string, name: string) => A.addHoliday(c.actorId, officeId, date, name),
  removeHoliday: (c: CallCtx, officeId: string, date: string) => A.removeHoliday(c.actorId, officeId, date),
  correctLedger: (c: CallCtx, employeeId: string, typeId: string, days: number, note: string) => A.correctLedger(c.actorId, employeeId, typeId, days, note, c.now),
  setOpeningBalance: (c: CallCtx, employeeId: string, typeId: string, balance: number) => A.setOpeningBalance(c.actorId, employeeId, typeId, balance, c.now),
  addProject: (c: CallCtx, input: { code: string; name: string; from: string; leadId: string }) => A.addProject(c.actorId, input),

  // ── IT admin ──
  registerEmployee: (c: CallCtx, input: A.PersonInput) => A.registerEmployee(c.actorId, { ...(pick(input, PERSON_FIELDS) as A.PersonInput), roles: (input.roles ?? []) as Role[] }, c.now),
  updateEmployee: (c: CallCtx, employeeId: string, patch: Partial<A.PersonInput>) => A.updateEmployee(c.actorId, employeeId, pick(patch, PERSON_FIELDS)),
  importEmployees: (c: CallCtx, csv: string) => A.importEmployees(c.actorId, csv, c.now),
  setEmployeeActive: (c: CallCtx, employeeId: string, active: boolean) => A.setEmployeeActive(c.actorId, employeeId, active, c.now),
  issueEnrollment: (c: CallCtx, employeeId: string, purpose: "phone" | "computer" = "phone") => A.issueEnrollment(c.actorId, employeeId, c.now, purpose === "computer" ? "computer" : "phone"),
  addOffice: (c: CallCtx, name: string) => A.addOffice(c.actorId, name),
  setOfficeLocation: (c: CallCtx, officeId: string, geo: { lat: number; lng: number; radiusM: number } | null, policy: "off" | "record" | "enforce") =>
    A.setOfficeLocation(c.actorId, officeId, geo ? { lat: Number(geo.lat), lng: Number(geo.lng), radiusM: Number(geo.radiusM) } : null, ["off", "record", "enforce"].includes(policy) ? policy : "record"),
};

export type CallName = keyof typeof CALLS;
type Rest<F> = F extends (c: CallCtx, ...args: infer P) => unknown ? P : never;
export type CallArgs<N extends CallName> = Rest<(typeof CALLS)[N]>;
export type CallResult<N extends CallName> = ReturnType<(typeof CALLS)[N]>;

export function isCallName(n: string): n is CallName {
  return Object.prototype.hasOwnProperty.call(CALLS, n);
}

export function runCall<N extends CallName>(name: N, ctx: CallCtx, args: CallArgs<N>): CallResult<N> {
  const fn = CALLS[name] as (c: CallCtx, ...a: unknown[]) => CallResult<N>;
  return fn(ctx, ...(args as unknown[]));
}
