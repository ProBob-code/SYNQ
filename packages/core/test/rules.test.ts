import { describe, expect, it } from "vitest";
import {
  at, computeMonth, RULES, daysOfMonth, decideClock, isWorkingDay, lopDays, nudgeText, clockChallenge, parseClockRecord,
  sha256Hex, hmacSha256Hex, sha256Base64url, workedMinutes, writtenOffMin, leaveDays, type ClockRecord,
  checkLeaveRequest, breaksOf, outKind, onBreakNow, stretchStart, type Punch, type Employee, type Device, type LeaveType,
} from "../src";

// December 2026 with Christmas off = 22 working days, target 176 h (the proposal's worked example).
const MONTH = "2026-12";
const HOLIDAYS = new Map([["2026-12-25", "Christmas"]]);
const workingDays = daysOfMonth(MONTH).filter((d) => isWorkingDay(d, new Set(HOLIDAYS.keys())));

function monthOf(deviation: Record<number, number>): Punch[] {
  const out: Punch[] = [];
  workingDays.forEach((d, k) => {
    const inAt = at(d, 9, 0);
    const mins = 480 + (deviation[k] ?? 0);
    out.push({ id: `${d}i`, employeeId: "e", entranceId: "x", kind: "in", at: inAt, source: "scan", createdAt: inAt });
    out.push({ id: `${d}o`, employeeId: "e", entranceId: "x", kind: "out", at: inAt + mins * 60_000, source: "scan", createdAt: inAt });
  });
  return out;
}

const sheet = (dev: Record<number, number>) =>
  computeMonth({ month: MONTH, today: "2027-01-05", nowMs: at("2027-01-05", 10), punches: monthOf(dev), leaveByDate: new Map(), holidays: HOLIDAYS, excused: new Set() });

describe("worked example — 22 working days, target 176 h", () => {
  it("has 22 working days", () => expect(workingDays.length).toBe(22));

  it("Priya: 4 h short, caught up 4 h → nothing owed, no LOP", () => {
    const r = sheet({ 2: -120, 5: -120, 8: 60, 9: 60, 10: 60, 11: 60 });
    expect(r.totals.plannedMin).toBe(176 * 60);
    expect(r.totals.workedMin).toBe(176 * 60);
    expect(r.totals.shortMin).toBe(240);
    expect(r.totals.caughtUpMin).toBe(240);
    expect(r.totals.owedMin).toBe(0);
    expect(r.totals.lopDays).toBe(0);
  });

  it("Ravi: 6 h 30 owed → 0.5 day LOP, 2 h 30 written off", () => {
    const r = sheet({ 3: -150, 7: -90, 12: -150 });
    expect(r.totals.workedMin).toBe(169 * 60 + 30);
    expect(r.totals.owedMin).toBe(390);
    expect(r.totals.lopDays).toBe(0.5);
    expect(writtenOffMin(r.totals.owedMin)).toBe(150);
  });

  it("Meera: 12 h owed → 1.5 days LOP", () => {
    const r = sheet({ 1: -240, 6: -180, 10: -180, 14: -120 });
    expect(r.totals.workedMin).toBe(164 * 60);
    expect(r.totals.lopDays).toBe(1.5);
  });

  it("extra hours before a short day cover it too — the month is what counts", () => {
    const r = sheet({ 0: 60, 3: -60 });
    expect(r.totals.owedMin).toBe(0);
    expect(r.totals.lopDays).toBe(0);
  });

  it("staying late beyond the shortfall leaves hours in hand, never negative LOP", () => {
    const r = sheet({ 1: -120, 5: 90, 6: 90 });
    expect(r.totals.owedMin).toBe(0);
    expect(r.totals.creditMin).toBe(60);
    expect(r.totals.extraMin).toBe(180);
  });
});

describe("the day", () => {
  it("there is no 8-hour cut-off; only a 12-hour forgotten-scan safety net", () => {
    expect(RULES.forgotScanOutAfterMin).toBe(720);
  });

  it("hours are the sum of every in→out pair, open pair up to now", () => {
    const d = "2026-12-01";
    const p = (kind: "in" | "out", h: number, m: number) => ({ kind, at: at(d, h, m) });
    expect(workedMinutes([p("in", 9, 0), p("out", 12, 0), p("in", 13, 0), p("out", 18, 0)])).toBe(480);
    expect(workedMinutes([p("in", 9, 0)], at(d, 11, 30))).toBe(150);
  });

  it("breaks are the gaps between an out and the next in; they don't count as worked", () => {
    const d = "2026-12-01";
    const mk = (kind: "in" | "out", h: number, m: number, i: number): Punch => ({ id: `${i}`, employeeId: "e", entranceId: "x", kind, at: at(d, h, m), source: "scan", createdAt: 0 });
    const punches = [mk("in", 9, 0, 1), mk("out", 13, 0, 2), mk("in", 13, 45, 3), mk("out", 15, 30, 4), mk("in", 15, 45, 5), mk("out", 18, 0, 6)];
    const r = computeMonth({ month: MONTH, today: "2026-12-02", nowMs: at("2026-12-02", 9), punches, leaveByDate: new Map(), holidays: HOLIDAYS, excused: new Set() });
    const day = r.days.find((x) => x.date === d)!;
    expect(day.workedMin).toBe(480);
    expect(day.breaks.map((b) => b.min)).toEqual([45, 15]);
    expect(day.breakMin).toBe(60);
    expect(day.spanMin).toBe(540);
    expect(day.shortMin).toBe(0);
  });

  it("LOP: every full 4 h = half a day, plus absent days", () => {
    expect(lopDays(239, 0)).toBe(0);
    expect(lopDays(240, 0)).toBe(0.5);
    expect(lopDays(720, 1)).toBe(2.5);
  });

  it("weekly nudge reads like the proposal", () => {
    expect(nudgeText(200, 9)).toBe("You are 3 h 20 min short this month. 9 working days left — about 22 extra minutes a day clears it.");
  });
});

describe("signed clock records", () => {
  it("sha256 / hmac match known vectors", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Base64url("abc")).toBe("ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
    expect(hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog")).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });

  const rec: ClockRecord = { v: 1, credentialId: "cred", intent: "in", at: 1_790_000_000_000, clock: "synced", nonce: "nonce-123", location: { lat: 13.01, lng: 80.21, accuracyM: 12 } };
  it("changing any field after signing changes the challenge (so the signature no longer matches)", () => {
    const c = clockChallenge(rec);
    expect(clockChallenge({ ...rec })).toBe(c);
    for (const changed of [{ at: rec.at - 3600_000 }, { intent: "out" as const }, { nonce: "nonce-124" }, { credentialId: "other" }, { location: { lat: 13.02, lng: 80.21, accuracyM: 12 } }, { clock: "device" as const }])
      expect(clockChallenge({ ...rec, ...changed })).not.toBe(c);
  });
  it("only well-formed records are accepted", () => {
    expect(parseClockRecord({ ...rec, extra: "dropped" })).toEqual(rec);
    expect(parseClockRecord({ ...rec, intent: "teleport" })).toBeNull();
    expect(parseClockRecord({ ...rec, at: "yesterday" })).toBeNull();
    expect(parseClockRecord({ ...rec, location: { lat: 200, lng: 0, accuracyM: 1 } })).toBeNull();
    expect(parseClockRecord(null)).toBeNull();
  });
});

describe("clock decision", () => {
  const emp: Employee = { id: "e", code: "E1", sapPernr: "1", name: "Anita", email: "", title: "", officeId: "o", managerId: null, roles: ["employee"], active: true, hasSmartphone: true };
  const dev: Device = { id: "d", employeeId: "e", label: "", credentialId: "c", publicKey: "k", createdAt: 0, approvedAt: 1 };
  const base = { employee: emp, device: dev, nonce: "n1", at: 10 * 60_000, usedNonces: new Set<string>() };
  const punch = (kind: "in" | "out", atMs: number, source: Punch["source"] = "scan", extra: Partial<Punch> = {}): Punch =>
    ({ id: `${kind}${atMs}`, employeeId: "e", entranceId: null, kind, at: atMs, source, createdAt: atMs, ...extra });

  it("check in when out; break or check out when in", () => {
    expect(decideClock({ ...base, intent: "in", punches: [] }).action).toBe("in");
    expect(decideClock({ ...base, intent: "break", punches: [punch("in", 0)] }).action).toBe("out");
    expect(decideClock({ ...base, intent: "out", punches: [punch("in", 0), punch("out", 60_000), punch("in", 120_000)] }).action).toBe("out");
  });
  it("tapping the same thing twice, or a retried upload, records nothing new", () => {
    expect(decideClock({ ...base, intent: "in", punches: [punch("in", 0)] })).toMatchObject({ action: "already-done", why: "already-in" });
    expect(decideClock({ ...base, intent: "out", punches: [] })).toMatchObject({ action: "already-done", why: "already-out" });
    expect(decideClock({ ...base, intent: "in", usedNonces: new Set(["n1"]), punches: [] })).toMatchObject({ action: "already-done", why: "nonce" });
  });
  it("a late check-out from the offline queue replaces the automatic close", () => {
    const auto = punch("out", 8 * 60_000, "auto");
    const d = decideClock({ ...base, intent: "out", at: 10 * 60_000, punches: [punch("in", 0), auto] });
    expect(d).toMatchObject({ action: "out" });
    expect(d.action === "out" && d.replaces.map((p) => p.id)).toEqual([auto.id]);
    // also when the real check-out was earlier than the automatic one
    const early = decideClock({ ...base, intent: "out", at: 5 * 60_000, punches: [punch("in", 0), auto] });
    expect(early.action === "out" && early.replaces.map((p) => p.id)).toEqual([auto.id]);
  });
  it("one button toggles: in, out, in — a second tap within 3 minutes is ignored", () => {
    const M = 60_000;
    expect(decideClock({ ...base, intent: "tap", at: 0, punches: [] }).action).toBe("in");
    expect(decideClock({ ...base, intent: "tap", at: 2 * M, punches: [punch("in", 0)] })).toMatchObject({ action: "already-done", why: "too-soon" });
    expect(decideClock({ ...base, intent: "tap", at: 3 * M, punches: [punch("in", 0)] }).action).toBe("out");
    expect(decideClock({ ...base, intent: "tap", at: 40 * M, punches: [punch("in", 0), punch("out", 30 * M)] }).action).toBe("in");
    // a manager's correction a minute ago does not block the person's own tap
    expect(decideClock({ ...base, intent: "tap", at: 31 * M, punches: [punch("in", 0), punch("out", 30 * M, "manager")] }).action).toBe("in");
  });
  it("a tap more than 12 h after checking in starts a new day; a late one replaces the automatic close", () => {
    const H = 3_600_000;
    const auto = punch("out", 8 * H, "auto");
    expect(decideClock({ ...base, intent: "tap", at: 24 * H, punches: [punch("in", 0), auto] }).action).toBe("in");
    const late = decideClock({ ...base, intent: "tap", at: 9 * H, punches: [punch("in", 0), auto] });
    expect(late.action === "out" && late.replaces.map((p) => p.id)).toEqual([auto.id]);
  });
  it("out under 4 h is a break; 4 h or more, and that check-out ended the day", () => {
    const H = 3_600_000;
    const ps = [punch("in", 0), punch("out", 4 * H), punch("in", 4.75 * H), punch("out", 6 * H), punch("in", 11 * H), punch("out", 13 * H)];
    expect(breaksOf(ps).map((b) => b.min)).toEqual([45]);
    expect(outKind(ps, ps[1])).toBe("break");
    expect(outKind(ps, ps[3])).toBe("end");
    expect(outKind(ps, ps[5], 14 * H)).toBe("out"); // left an hour ago: could still be a break
    expect(onBreakNow(ps, 14 * H)).toBe(true);
    expect(onBreakNow(ps, 17 * H)).toBe(false); // 4 h later: that was the day's check-out
    expect(outKind(ps, ps[5], 17 * H)).toBe("end");
    expect(stretchStart(ps)).toBe(11 * H);
    expect(outKind([punch("in", 0), punch("out", H, "auto")], punch("out", H, "auto"))).toBe("end");
  });
  it("pending phones and computer keys are refused in plain words", () => {
    expect(decideClock({ ...base, intent: "in", device: { ...dev, approvedAt: undefined }, punches: [] })).toEqual({ action: "refuse", why: "device-pending" });
    expect(decideClock({ ...base, intent: "in", device: { ...dev, kind: "computer" }, punches: [] })).toEqual({ action: "refuse", why: "computer-key" });
  });
});

describe("leave", () => {
  const holidays = new Set(["2026-12-25"]);
  const PL: LeaveType = { id: "pl", code: "PL", name: "Privilege leave", paid: true, isLeave: true, rule: "", applyBeforeDays: 3, applyAfterDays: 0, certificateAfterDays: null, approval: "manager", annualQuota: 18, monthlyAccrual: 1.5, sapCode: "0100", color: "" };
  it("counts working days only", () => {
    expect(leaveDays("2026-12-24", "2026-12-28", false, holidays)).toBe(2); // Thu, (Fri hol), Sat, Sun, Mon
    expect(leaveDays("2026-12-24", "2026-12-24", true, holidays)).toBe(0.5);
  });
  it("refuses short notice and overspending", () => {
    const args = { type: PL, from: "2026-12-07", to: "2026-12-07", halfDay: false, days: 1, today: "2026-12-04", available: 5, existing: [] };
    expect(checkLeaveRequest({ ...args, workingDaysUntilStart: 1 }).ok).toBe(false);
    expect(checkLeaveRequest({ ...args, workingDaysUntilStart: 5 }).ok).toBe(true);
    expect(checkLeaveRequest({ ...args, workingDaysUntilStart: 5, days: 6 }).ok).toBe(false);
  });
});

import { checkLocation, distanceM } from "../src/geo";

describe("location check at scan", () => {
  const office = { lat: 13.0108, lng: 80.2125, radiusM: 200 }; // somewhere in Chennai
  const at = 0;
  it("measures distance", () => {
    expect(distanceM(office, { lat: 13.0108, lng: 80.2125 })).toBe(0);
    expect(distanceM(office, { lat: 13.0198, lng: 80.2125 })).toBeGreaterThan(990);
  });
  it("inside the radius, with GPS inaccuracy forgiven up to a cap", () => {
    expect(checkLocation(office, { lat: 13.0115, lng: 80.2125, accuracyM: 20, at }).result).toBe("inside"); // ~78 m
    expect(checkLocation(office, { lat: 13.0135, lng: 80.2125, accuracyM: 120, at }).result).toBe("inside"); // ~300 m, ±120
    expect(checkLocation(office, { lat: 13.0135, lng: 80.2125, accuracyM: 10, at }).result).toBe("outside");
  });
  it("a reading 3 km away is outside; a very vague one cannot prove anything", () => {
    expect(checkLocation(office, { lat: 13.0378, lng: 80.2125, accuracyM: 15, at })).toMatchObject({ result: "outside" });
    expect(checkLocation(office, { lat: 13.0378, lng: 80.2125, accuracyM: 5000, at }).result).toBe("vague");
  });
  it("no reading, or no office location set", () => {
    expect(checkLocation(office, undefined, "denied")).toEqual({ result: "missing", error: "denied" });
    expect(checkLocation(undefined, { lat: 1, lng: 1, accuracyM: 5, at }).result).toBe("not-configured");
  });
});
