// Excel export (.xlsx) for a month — built here, no library: an .xlsx file is
// a zip of a few XML files. Sheets: Summary, Daily, Scans, Leave.
import { fmtClock, monthOf, parseYmd, ymd, type MonthResult, outKind } from "@synq/core";
import { emp, monthFor, sheetRecord, type DB } from "@synq/engine";

type Cell = string | number | null | undefined;
interface Sheet { name: string; head: string[]; widths: number[]; rows: Cell[][] }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i: number) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

function sheetXml(sh: Sheet) {
  const row = (cells: Cell[], r: number, style: number) => `<row r="${r}">${cells.map((v, c) => {
    const ref = `${colName(c)}${r}`;
    if (v === null || v === undefined || v === "") return `<c r="${ref}" s="${style}"/>`;
    if (typeof v === "number") return `<c r="${ref}" s="${style === 1 ? 1 : 2}"><v>${Math.round(v * 100) / 100}</v></c>`;
    return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join("")}</row>`;
  const last = `${colName(sh.head.length - 1)}${sh.rows.length + 1}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${row(sh.head, 1, 1)}${sh.rows.map((r, i) => row(r, i + 2, 0)).join("")}</sheetData>
<autoFilter ref="A1:${last}"/>
</worksheet>`;
}

function workbook(sheets: Sheet[]): Record<string, string> {
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E6F73"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s); });
  return files;
}

// ── minimal zip (stored, no compression) ──
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files: Record<string, string>): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = enc.encode(text);
    const nameB = enc.encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameB.length, true);
    parts.push(new Uint8Array(local.buffer), nameB, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true); cen.setUint16(28, nameB.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameB);
    offset += 30 + nameB.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const h = (min: number) => Math.round((min / 60) * 100) / 100;
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Build the month workbook for these people and download it. */
export function downloadMonthExcel(db: DB, employeeIds: string[], month: string, nowMs: number, fileTag = "team") {
  const people = employeeIds.map((id) => emp(db, id)!).filter(Boolean);
  const results = new Map<string, MonthResult>(people.map((e) => [e.id, monthFor(db, e.id, month, nowMs)]));
  const office = (id: string) => db.offices.find((o) => o.id === id)?.name ?? id;
  const summary: Sheet = {
    name: "Summary",
    head: ["Employee ID", "Name", "Office", "Planned h", "Worked h", "Breaks h", "Breaks", "Days worked", "Extra h", "Owed h", "In hand h", "Leave days", "LOP days", "Absent days", "Forgot to check out", "Month status"],
    widths: [13, 26, 34, 10, 10, 10, 8, 11, 9, 9, 10, 10, 9, 11, 17, 13],
    rows: people.map((e) => {
      const t = results.get(e.id)!.totals;
      return [e.code, e.name, office(e.officeId), h(t.plannedMin), h(t.workedMin), h(t.breakMin), t.breakCount, t.daysWorked, h(t.extraMin), h(t.owedMin), h(t.creditMin), t.leaveDays, t.lopDays, t.absentDays, t.noExitScans, sheetRecord(db, e.id, month).status];
    }),
  };
  const daily: Sheet = {
    name: "Daily",
    head: ["Employee ID", "Name", "Date", "Day", "Status", "First in", "Last out", "Worked h", "Breaks h", "Breaks", "Target h", "Forgot to check out", "Corrected by manager", "Leave", "Holiday"],
    widths: [13, 26, 11, 6, 12, 9, 9, 9, 9, 7, 9, 18, 19, 22, 22],
    rows: people.flatMap((e) => results.get(e.id)!.days.filter((d) => d.state !== "future").map((d) => [
      e.code, e.name, d.date, DOW[parseYmd(d.date).getDay()], d.state,
      d.firstIn ? fmtClock(d.firstIn) : "", d.lastOut ? fmtClock(d.lastOut) : "",
      h(d.workedMin), h(d.breakMin), d.breaks.length, h(d.targetMin),
      d.autoOut ? "Yes — closed automatically" : d.noExitScan ? "Yes" : "", d.managerEdited ? "Yes" : "",
      d.leave ? `${d.leave.code}${d.leave.half ? " (half day)" : ""}` : "", d.holidayName ?? "",
    ])),
  };
  const ids = new Set(employeeIds);
  const scans: Sheet = {
    name: "Scans",
    head: ["Employee ID", "Name", "Date", "Time", "In / out", "How", "Office", "Device", "Location check", "Distance m", "Reason / note", "Voided"],
    widths: [13, 26, 11, 8, 8, 10, 28, 30, 15, 11, 44, 8],
    rows: db.punches.filter((p) => ids.has(p.employeeId) && monthOf(ymd(p.at)) === month).sort((a, b) => a.employeeId.localeCompare(b.employeeId) || a.at - b.at).map((p) => {
      const e = emp(db, p.employeeId)!;
      const dev = db.devices.find((d) => d.id === p.deviceId);
      const how = (p.source === "scan" ? (outKind(db.punches.filter((q) => q.employeeId === p.employeeId), p) === "break" ? "Phone · break" : "Phone") : p.source === "auto" ? "Auto close" : p.source === "remote" ? "Remote" : "Manager") + (p.offline ? " · made offline" : "");
      return [e.code, e.name, ymd(p.at), fmtClock(p.at), p.kind, how, db.offices.find((o) => o.id === p.officeId)?.name ?? db.entrances.find((x) => x.id === p.entranceId)?.name ?? "", dev ? [dev.details?.model, dev.details?.os].filter(Boolean).join(" · ") || dev.label : "", p.location?.verdict ?? "", p.location?.distanceM !== undefined ? Math.round(p.location.distanceM) : "", p.reason ?? "", p.voidedAt ? "Yes" : ""];
    }),
  };
  const leave: Sheet = {
    name: "Leave",
    head: ["Employee ID", "Name", "Type", "From", "To", "Days", "Status", "Note"],
    widths: [13, 26, 24, 11, 11, 7, 11, 40],
    rows: db.leaveRequests.filter((r) => ids.has(r.employeeId) && (monthOf(r.from) === month || monthOf(r.to) === month)).map((r) => {
      const e = emp(db, r.employeeId)!;
      return [e.code, e.name, db.leaveTypes.find((t) => t.id === r.typeId)?.name ?? r.typeId, r.from, r.to, r.days, r.status, r.note ?? ""];
    }),
  };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(zip(workbook([summary, daily, scans, leave])));
  a.download = `SYNQ-attendance-${fileTag}-${month}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
