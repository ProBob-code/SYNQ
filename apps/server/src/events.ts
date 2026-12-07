// Events for host products. After every committed write, the state before and
// after are compared and turned into a few plain events ("attendance.checked_in",
// "leave.approved", …). They go to the webhook dispatcher and into a feed the
// product can poll (GET /api/v1/integration/events?after=<seq>).
// Events carry codes and times only: never keys, locations or free-text notes
// beyond what the product already knows.
import type { DB } from "@synq/engine";

export interface SynqEvent {
  /** Increasing number, for polling and de-duplication. */
  seq: number;
  /** Unique id (also sent as X-SYNQ-Delivery). */
  id: string;
  type: string;
  at: number;
  data: Record<string, unknown>;
}

export const EVENT_TYPES = [
  "attendance.checked_in", "attendance.checked_out", "attendance.auto_closed", "attendance.voided",
  "leave.requested", "leave.approved", "leave.rejected", "leave.cancelled",
  "device.pending", "device.approved", "device.revoked",
  "location.exception", "location.decided",
  "month.submitted", "month.approved", "month.locked", "month.sent",
  "person.created", "person.updated", "person.deactivated", "person.reactivated",
  "ping",
] as const;

type Raw = Omit<SynqEvent, "seq" | "id">;

const byId = <T extends { id: string }>(xs: readonly T[] | undefined) => new Map((xs ?? []).map((x) => [x.id, x]));

/** The events between two states of the database. Pure. */
export function diffEvents(prev: DB, next: DB, nowMs: number): Raw[] {
  const out: Raw[] = [];
  const code = (employeeId: string) => next.employees.find((e) => e.id === employeeId)?.code ?? null;

  // People
  const pe = byId(prev.employees);
  for (const e of next.employees) {
    const was = pe.get(e.id);
    if (!was) { out.push({ type: "person.created", at: nowMs, data: { code: e.code, name: e.name, roles: e.roles, office: e.officeId } }); continue; }
    if (was.active !== e.active) out.push({ type: e.active ? "person.reactivated" : "person.deactivated", at: nowMs, data: { code: e.code } });
    else if (JSON.stringify(was) !== JSON.stringify(e)) out.push({ type: "person.updated", at: nowMs, data: { code: e.code } });
  }

  // Check-ins and check-outs
  const pp = byId(prev.punches);
  for (const p of next.punches) {
    const was = pp.get(p.id);
    if (!was) {
      const type = p.source === "auto" ? "attendance.auto_closed" : p.kind === "in" ? "attendance.checked_in" : "attendance.checked_out";
      out.push({ type, at: p.at, data: { code: code(p.employeeId), punchId: p.id, kind: p.kind, at: p.at, source: p.source, offline: !!p.offline, office: p.officeId ?? null } });
    } else if (!was.voidedAt && p.voidedAt) {
      out.push({ type: "attendance.voided", at: nowMs, data: { code: code(p.employeeId), punchId: p.id } });
    }
  }

  // Leave
  const pl = byId(prev.leaveRequests);
  for (const r of next.leaveRequests) {
    const was = pl.get(r.id);
    const data = { code: code(r.employeeId), requestId: r.id, type: r.typeId, from: r.from, to: r.to, days: r.days, status: r.status };
    if (!was) out.push({ type: r.status === "pending" ? "leave.requested" : `leave.${r.status}`, at: nowMs, data });
    else if (was.status !== r.status && r.status !== "pending") out.push({ type: `leave.${r.status}`, at: nowMs, data });
  }

  // Phones
  const pd = byId(prev.devices);
  for (const d of next.devices) {
    const was = pd.get(d.id);
    const data = { code: code(d.employeeId), deviceId: d.id, label: d.label, kind: d.kind ?? "phone" };
    if (!was) out.push({ type: d.approvedAt ? "device.approved" : "device.pending", at: nowMs, data });
    else if (!was.approvedAt && d.approvedAt && !d.revokedAt) out.push({ type: "device.approved", at: nowMs, data });
    if (d.revokedAt && !was?.revokedAt && was) out.push({ type: "device.revoked", at: nowMs, data: { ...data, reason: d.revokeReason ?? "" } });
  }

  // Taps away from the office
  const px = byId(prev.locationEvents);
  for (const x of next.locationEvents ?? []) {
    const was = px.get(x.id);
    if (!was) out.push({ type: "location.exception", at: x.at, data: { code: code(x.employeeId), eventId: x.id, outcome: x.outcome, cause: x.cause ?? "location", intent: x.intent ?? null, distanceM: x.location?.distanceM ?? null } });
    else if (!was.decision && x.decision) out.push({ type: "location.decided", at: nowMs, data: { code: code(x.employeeId), eventId: x.id, approved: x.decision.approved } });
  }

  // Month close
  const key = (s: { employeeId: string; month: string }) => `${s.employeeId}|${s.month}`;
  const pm = new Map(prev.monthSheets.map((s) => [key(s), s]));
  for (const s of next.monthSheets) {
    const was = pm.get(key(s));
    if (s.status !== "open" && was?.status !== s.status) out.push({ type: `month.${s.status}`, at: nowMs, data: { code: code(s.employeeId), month: s.month } });
  }
  return out;
}

/** A bounded, in-memory feed of recent events with increasing sequence numbers. */
export class EventFeed {
  private items: SynqEvent[] = [];
  private seq = 0;
  private listeners = new Set<(e: SynqEvent) => void>();
  constructor(private max = 1000) {}

  push(raw: Raw): SynqEvent {
    const e: SynqEvent = { seq: ++this.seq, id: `evt_${Date.now().toString(36)}_${this.seq}`, ...raw };
    this.items.push(e);
    if (this.items.length > this.max) this.items.splice(0, this.items.length - this.max);
    for (const l of this.listeners) l(e);
    return e;
  }

  after(seq: number, limit = 100): { events: SynqEvent[]; next: number } {
    const events = this.items.filter((e) => e.seq > seq).slice(0, Math.min(Math.max(limit, 1), 500));
    return { events, next: events.length ? events[events.length - 1].seq : Math.max(seq, 0) };
  }

  get lastSeq() { return this.seq; }
  onEvent(fn: (e: SynqEvent) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}
