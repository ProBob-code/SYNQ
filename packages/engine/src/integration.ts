// Integration with a host product: the product pushes its users into SYNQ
// (keyed by their employee code, which can be the product's own user id) and
// reads presence and attendance back. Called by the server's
// /api/v1/integration/* routes behind the integration token; the actor is the
// integration itself and every change is audited under "integration".
import { addDays, monthOf, openShiftSince, randomId, ymd, type Employee, type Role } from "@synq/core";
import { ApiError } from "./actions";
import { approvedLeaveByDate, emp, livePunches, monthFor, punchesOn } from "./queries";
import { mutate } from "./runtime";
import type { DB } from "./types";

export const INTEGRATION_ACTOR = "integration";
const ROLES: Role[] = ["employee", "manager", "hr", "admin"];
const fail = (msg: string): never => { throw new ApiError(msg); };

export interface PersonUpsert {
  name?: string;
  email?: string;
  title?: string;
  /** Office id or office name. New people default to the first office. */
  office?: string;
  /** The manager's employee code, or null to clear. */
  manager?: string | null;
  /** Extra roles; everyone is also an employee. */
  roles?: Role[];
  active?: boolean;
  /** false: the person has no smartphone (their manager records their time). */
  smartphone?: boolean;
  /** Payroll number, if different from the code. */
  payrollId?: string;
}

/** What the integration API returns for a person: no devices, keys or personal history. */
export function publicPerson(db: DB, e: Employee) {
  const mgr = e.managerId ? emp(db, e.managerId) : undefined;
  const phone = db.devices.find((d) => d.employeeId === e.id && !d.revokedAt && (d.kind ?? "phone") === "phone");
  return {
    code: e.code, name: e.name, email: e.email, title: e.title,
    office: e.officeId, manager: mgr?.code ?? null, roles: e.roles, active: e.active, smartphone: e.hasSmartphone,
    /** "integration": your product manages this person. "synq": created inside SYNQ (e.g. the setup admin) — leave it alone when syncing. */
    managedBy: e.managedBy ?? ("synq" as const),
    phone: phone ? (phone.approvedAt ? "approved" : "pending") : "none",
  };
}

const findByCode = (db: DB, code: string) => db.employees.find((e) => e.code.toLowerCase() === code.toLowerCase());

/** Create or update one person. Returns whether they were created. */
export function upsertPerson(code: string, input: PersonUpsert, nowMs: number): { created: boolean; person: ReturnType<typeof publicPerson> } {
  code = String(code ?? "").trim();
  if (!/^[\w.@-]{1,64}$/.test(code)) fail("The person's code must be 1–64 letters, digits, . _ - or @.");
  return mutate((db) => {
    let e = findByCode(db, code);
    const created = !e;
    const officeId = input.office === undefined ? undefined
      : (db.offices.find((o) => o.id === input.office || o.name.toLowerCase() === String(input.office).toLowerCase())?.id ?? fail(`No office "${input.office}". Create it in SYNQ first (Admin → Offices).`));
    let managerId: string | null | undefined;
    if (input.manager === null || input.manager === "") managerId = null;
    else if (input.manager !== undefined) {
      const m = findByCode(db, String(input.manager)) ?? fail(`No person with code "${input.manager}" to be the manager. Send the manager first.`);
      if (m.code.toLowerCase() === code.toLowerCase()) fail("A person cannot be their own manager.");
      managerId = m.id;
    }
    const roles = input.roles === undefined ? undefined : Array.from(new Set<Role>(["employee", ...input.roles.filter((r) => ROLES.includes(r))]));
    const clean = (s: unknown, max: number) => String(s ?? "").trim().slice(0, max);

    if (!e) {
      const name = clean(input.name, 120);
      if (!name) fail("A new person needs a name.");
      e = {
        id: randomId("u"), code, sapPernr: clean(input.payrollId, 32), name, email: clean(input.email, 200).toLowerCase(),
        title: clean(input.title, 120), officeId: officeId ?? db.offices[0]?.id ?? fail("SYNQ has no office yet."),
        managerId: managerId ?? null, roles: roles ?? ["employee"], active: input.active ?? true, hasSmartphone: input.smartphone ?? true,
        managedBy: "integration",
      };
      db.employees.push(e);
      db.audit.unshift({ id: randomId("a"), at: nowMs, actorId: INTEGRATION_ACTOR, action: "employee.register", detail: `Registered ${e.name} (${code}) from the integration` });
    } else {
      e.managedBy = "integration"; // the product has taken this person over (e.g. the setup admin, via --admin-code)
      const changed: string[] = [];
      const set = <K extends keyof Employee>(k: K, v: Employee[K] | undefined) => {
        if (v === undefined || JSON.stringify(e![k]) === JSON.stringify(v)) return;
        e![k] = v; changed.push(k);
      };
      if (input.name !== undefined) set("name", clean(input.name, 120) || e.name);
      if (input.email !== undefined) set("email", clean(input.email, 200).toLowerCase());
      if (input.title !== undefined) set("title", clean(input.title, 120));
      if (input.payrollId !== undefined) set("sapPernr", clean(input.payrollId, 32));
      set("officeId", officeId);
      set("managerId", managerId);
      set("roles", roles);
      set("hasSmartphone", input.smartphone);
      if (input.active !== undefined && input.active !== e.active) {
        e.active = input.active; changed.push("active");
        if (!input.active) for (const d of db.devices) if (d.employeeId === e.id && !d.revokedAt) { d.revokedAt = nowMs; d.revokedBy = INTEGRATION_ACTOR; d.revokeReason = "Deactivated by the integration"; }
      }
      if (changed.length) db.audit.unshift({ id: randomId("a"), at: nowMs, actorId: INTEGRATION_ACTOR, action: "employee.update", detail: `${e.name} (${code}) from the integration: ${changed.join(", ")}` });
    }
    return { created, person: publicPerson(db, e) };
  });
}

export function listPeople(db: DB) {
  return db.employees.map((e) => publicPerson(db, e));
}

export type PresenceState = "in" | "on-break" | "left" | "not-in" | "on-leave" | "day-off";

/** Who is where right now — what a host product shows on its own dashboard. */
export function presence(db: DB, nowMs: number) {
  const today = ymd(nowMs);
  const people = db.employees.filter((e) => e.active).map((e) => {
    const ps = punchesOn(db, e.id, today);
    const since = openShiftSince(ps);
    const last = ps[ps.length - 1];
    const leave = approvedLeaveByDate(db, e.id).get(today);
    const row = monthFor(db, e.id, monthOf(today), nowMs).days.find((d) => d.date === today);
    let state: PresenceState;
    if (since !== null) state = "in";
    else if (last?.kind === "out") state = nowMs - last.at < 4 * 3600_000 ? "on-break" : "left";
    else if (leave?.isLeave && !leave.half) state = "on-leave";
    else if (row && row.targetMin === 0) state = "day-off";
    else state = "not-in";
    return { code: e.code, name: e.name, office: e.officeId, state, since: since ?? last?.at ?? null, workedMin: row?.workedMin ?? 0 };
  });
  const counts = Object.fromEntries((["in", "on-break", "left", "not-in", "on-leave", "day-off"] as const).map((s) => [s, people.filter((p) => p.state === s).length]));
  return { date: today, at: nowMs, counts, people };
}

/** Daily attendance rows for [from, to] (max 92 days), optionally for one person. */
export function attendance(db: DB, from: string, to: string, nowMs: number, code?: string) {
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!DATE.test(from) || !DATE.test(to) || from > to) fail("Use ?from=YYYY-MM-DD&to=YYYY-MM-DD with from ≤ to.");
  if (addDays(from, 92) < to) fail("Ask for at most 92 days at a time.");
  const people = db.employees.filter((e) => (code ? e.code.toLowerCase() === code.toLowerCase() : e.active));
  if (code && !people.length) fail(`No person with code "${code}".`);
  const months: string[] = [];
  for (let m = monthOf(from); m <= monthOf(to); m = monthOf(addDays(`${m}-28`, 7))) months.push(m);
  const rows = people.flatMap((e) =>
    months.flatMap((m) => monthFor(db, e.id, m, nowMs).days)
      .filter((d) => d.date >= from && d.date <= to)
      .map((d) => ({
        code: e.code, date: d.date, state: d.state, targetMin: d.targetMin, workedMin: d.workedMin, breakMin: d.breakMin,
        firstIn: d.firstIn ?? null, lastOut: d.lastOut ?? null, autoClosed: d.autoOut, leave: d.leave?.code ?? null, holiday: d.holidayName ?? null,
      })),
  );
  return { from, to, rows };
}

/** Counts for monitoring (Prometheus /metrics and the admin System page). */
export function liveCounts(db: DB, nowMs: number) {
  const today = ymd(nowMs);
  const p = presence(db, nowMs);
  return {
    peopleActive: db.employees.filter((e) => e.active).length,
    peopleInactive: db.employees.filter((e) => !e.active).length,
    presentNow: p.counts["in"] ?? 0,
    onBreakNow: p.counts["on-break"] ?? 0,
    punchesToday: db.employees.reduce((n, e) => n + livePunches(db, e.id).filter((x) => ymd(x.at) === today).length, 0),
    devicesApproved: db.devices.filter((d) => d.approvedAt && !d.revokedAt).length,
    devicesPending: db.devices.filter((d) => !d.approvedAt && !d.revokedAt).length,
    leavePending: db.leaveRequests.filter((r) => r.status === "pending").length,
    locationPending: (db.locationEvents ?? []).filter((x) => x.outcome === "refused" && !x.decision).length,
    autoClosedToday: db.punches.filter((x) => x.source === "auto" && !x.voidedAt && ymd(x.at) === today).length,
    offices: db.offices.length,
  };
}
