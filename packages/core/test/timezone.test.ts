import { afterEach, describe, expect, it } from "vitest";
import {
  addDays, addMonths, at, computeMonth, currentTimeZone, daysOfMonth, fmtClock, fmtDate, fmtDay, isWeekend,
  setTimeZone, setTimeZoneResolver, startOfDay, wallClock, weekday, weekOf, ymd, type Punch,
} from "../src";

// SYNQ may run inside someone else's server, so it must never rely on the process clock (TZ).
// These tests pin the office zone explicitly and must pass whatever zone the machine is in.

afterEach(() => { setTimeZone(undefined); setTimeZoneResolver(undefined); });

describe("office time zone", () => {
  it("reads instants on the office's clock, not the process's", () => {
    const t = Date.UTC(2026, 11, 7, 20, 0); // 7 Dec 20:00 UTC
    setTimeZone("Asia/Kolkata"); // UTC+5:30
    expect(ymd(t)).toBe("2026-12-08");
    expect(fmtClock(t)).toBe("01:30");
    expect(wallClock(t)).toEqual({ year: 2026, month: 12, day: 8, hour: 1, minute: 30, weekday: 2 });
    setTimeZone("America/New_York"); // UTC−5 in December
    expect(ymd(t)).toBe("2026-12-07");
    expect(fmtClock(t)).toBe("15:00");
  });

  it("turns office wall-clock times into instants", () => {
    setTimeZone("Asia/Kolkata");
    expect(at("2026-12-07", 9, 2)).toBe(Date.UTC(2026, 11, 7, 3, 32));
    expect(startOfDay("2026-12-07")).toBe(Date.UTC(2026, 11, 6, 18, 30));
    setTimeZone("UTC");
    expect(at("2026-12-07", 9)).toBe(Date.UTC(2026, 11, 7, 9));
  });

  it("round-trips across daylight saving changes", () => {
    setTimeZone("Europe/Madrid"); // clocks go forward 29 Mar 2026 02:00, back 25 Oct 2026 03:00
    for (const date of ["2026-03-28", "2026-03-29", "2026-03-30", "2026-10-24", "2026-10-25", "2026-10-26"])
      for (const h of [0, 1, 4, 9, 18, 23]) {
        const t = at(date, h, 15);
        expect(ymd(t)).toBe(date);
        expect(fmtClock(t)).toBe(`${String(h).padStart(2, "0")}:15`);
      }
    expect(at("2026-03-29", 9) - at("2026-03-29", 0)).toBe(8 * 3_600_000); // the 23-hour day
    expect(at("2026-10-25", 9) - at("2026-10-25", 0)).toBe(10 * 3_600_000); // the 25-hour day
    expect(fmtClock(at("2026-03-29", 2, 30))).toBe("03:30"); // a time that does not exist moves forward
  });

  it("calendar arithmetic is the same in every zone", () => {
    for (const tz of [undefined, "Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Kolkata"]) {
      setTimeZone(tz);
      expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
      expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
      expect(addMonths("2026-12", 1)).toBe("2027-01");
      expect(daysOfMonth("2028-02")).toHaveLength(29);
      expect(weekday("2026-12-07")).toBe(1);
      expect(isWeekend("2026-12-12")).toBe(true);
      expect(weekOf("2026-12-09")).toEqual(["2026-12-07", "2026-12-13"]);
      expect(fmtDay("2026-12-08")).toBe("Tue 8 Dec");
      expect(fmtDate("2026-12-08")).toBe("8 Dec 2026");
    }
  });

  it("a resolver wins over the fixed zone (one process, several organisations)", () => {
    setTimeZone("UTC");
    let org: string | undefined = "Asia/Kolkata";
    setTimeZoneResolver(() => org);
    const t = Date.UTC(2026, 11, 7, 20, 0);
    expect(currentTimeZone()).toBe("Asia/Kolkata");
    expect(ymd(t)).toBe("2026-12-08");
    org = undefined; // no organisation in scope: fall back to the fixed zone
    expect(ymd(t)).toBe("2026-12-07");
  });

  it("refuses an unknown zone", () => {
    expect(() => setTimeZone("Mars/Olympus_Mons")).toThrow();
  });

  it("a month is computed on the office's days", () => {
    // A check-in at 23:30 UTC on Monday 7 Dec is Tuesday 8 Dec 05:00 in Kolkata.
    setTimeZone("Asia/Kolkata");
    const t = Date.UTC(2026, 11, 7, 23, 30);
    const punches = [
      { id: "p1", employeeId: "e1", at: t, kind: "in", source: "phone" },
      { id: "p2", employeeId: "e1", at: t + 8 * 3_600_000, kind: "out", source: "phone" },
    ] as unknown as Punch[];
    const m = computeMonth({ month: "2026-12", today: "2027-01-05", nowMs: at("2027-01-05", 10), punches, leaveByDate: new Map(), holidays: new Map(), excused: new Set() });
    const worked = m.days.filter((d) => d.workedMin > 0).map((d) => d.date);
    expect(worked).toEqual(["2026-12-08"]);
  });
});
