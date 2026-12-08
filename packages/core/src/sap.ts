// What goes to SAP, per employee per day: date, planned hours, worked hours,
// attendance/absence code and LOP. The file export ships first so the pilot
// never waits on integration access; the API sender reuses the same rows.
import type { Employee } from "./types";
import type { MonthResult } from "./month";
import { sha256Hex } from "./crypto";
import { fmtClock } from "./time";

/** Example codes — to be mapped with the SAP team (decision 1). */
export const SAP_CODES = {
  present: "0800",
  remote: "0810",
  absent: "0400",
  lopHalfDay: "0410",
} as const;

export interface SapRow {
  pernr: string;
  date: string;
  plannedHours: number;
  workedHours: number;
  code: string; // attendance (IT2002) or absence (IT2001) type
  kind: "attendance" | "absence" | "none";
  lopDays: number;
  firstIn?: string;
  lastOut?: string;
}

export function sendKey(employeeCode: string, month: string): string {
  return `${employeeCode}-${month}`;
}

export function sapRows(emp: Employee, sheet: MonthResult, opts: { includeTimes?: boolean; lopOverride?: number } = {}): SapRow[] {
  const h = (m: number) => Math.round((m / 60) * 100) / 100;
  const t = (ms?: number) => (ms ? fmtClock(ms) : undefined);
  const rows: SapRow[] = [];
  for (const d of sheet.days) {
    if (d.state === "weekend" || d.state === "future") continue;
    if (d.state === "holiday") continue;
    let code = "";
    let kind: SapRow["kind"] = "none";
    if (d.state === "leave" && d.leave) { code = sapCodeFor(d.leave.code); kind = "absence"; }
    else if (d.state === "absent") { code = SAP_CODES.absent; kind = "absence"; }
    else if (d.state === "remote") { code = SAP_CODES.remote; kind = "attendance"; }
    else if (d.workedMin > 0) { code = SAP_CODES.present; kind = "attendance"; }
    rows.push({
      pernr: emp.sapPernr,
      date: d.date,
      plannedHours: h(d.targetMin),
      workedHours: h(d.workedMin),
      code,
      kind,
      lopDays: d.state === "absent" ? 1 : 0,
      ...(opts.includeTimes ? { firstIn: t(d.firstIn), lastOut: t(d.lastOut) } : {}),
    });
  }
  // Shortfall LOP is posted on the last day of the month as half-day blocks.
  const shortLop = (opts.lopOverride ?? sheet.totals.lopDays) - sheet.totals.absentDays;
  if (shortLop > 0 && rows.length) {
    const last = rows[rows.length - 1];
    rows.push({ pernr: emp.sapPernr, date: last.date, plannedHours: 0, workedHours: 0, code: SAP_CODES.lopHalfDay, kind: "absence", lopDays: shortLop });
  }
  return rows;
}

const LEAVE_SAP: Record<string, string> = { PL: "0100", CL: "0110", SL: "0200", EL: "0120", BL: "0130", CO: "0140", ML: "0300", LOP: "0400" };
export function sapCodeFor(leaveCode: string): string {
  return LEAVE_SAP[leaveCode] ?? "0999";
}

export function toSapCsv(rows: readonly SapRow[]): string {
  const head = "PERNR,DATE,PLANNED_HRS,WORKED_HRS,TYPE,KIND,LOP_DAYS,FIRST_IN,LAST_OUT";
  const body = rows.map((r) => [r.pernr, r.date.replaceAll("-", ""), r.plannedHours.toFixed(2), r.workedHours.toFixed(2), r.code, r.kind, r.lopDays, r.firstIn ?? "", r.lastOut ?? ""].join(","));
  return [head, ...body].join("\r\n");
}

export function payloadHash(rows: readonly SapRow[]): string {
  return sha256Hex(JSON.stringify(rows)).slice(0, 16);
}
