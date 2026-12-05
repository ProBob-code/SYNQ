// Date helpers. Dates are 'YYYY-MM-DD' strings, months are 'YYYY-MM'.
// Instants are epoch milliseconds (UTC). Display uses the runtime's local
// timezone; in production the server formats with each office's timezone.

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function ymd(d: Date | number): string {
  const x = typeof d === "number" ? new Date(d) : d;
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

export function parseYmd(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Local midnight of a date, as epoch ms. */
export function startOfDay(s: string): number {
  return parseYmd(s).getTime();
}

/** Epoch ms for a local wall-clock time on a date, e.g. at('2026-11-24', 9, 2). */
export function at(date: string, h: number, m = 0): number {
  const d = parseYmd(date);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export function addDays(s: string, n: number): string {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}

export function monthOf(s: string): string {
  return s.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
}

export function isWeekend(s: string): boolean {
  const wd = parseYmd(s).getDay();
  return wd === 0 || wd === 6;
}

export function isWorkingDay(s: string, holidays: ReadonlySet<string>): boolean {
  return !isWeekend(s) && !holidays.has(s);
}

/** Working days strictly after `from` up to and including `to`. */
export function workingDaysBetween(from: string, to: string, holidays: ReadonlySet<string>): number {
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isWorkingDay(d, holidays)) n++;
  return n;
}

/** 1-based index of a working day inside its month (0 if not a working day). */
export function workingDayIndex(s: string, holidays: ReadonlySet<string>): number {
  if (!isWorkingDay(s, holidays)) return 0;
  let n = 0;
  for (const d of daysOfMonth(monthOf(s))) {
    if (isWorkingDay(d, holidays)) n++;
    if (d === s) return n;
  }
  return n;
}

export function workingDaysLeftInMonth(today: string, holidays: ReadonlySet<string>): number {
  return daysOfMonth(monthOf(today)).filter((d) => d > today && isWorkingDay(d, holidays)).length;
}

// ---------- formatting ----------

/** "8 h 00 min" — the format the proposal uses in notifications. */
export function fmtHMin(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)} h ${pad(m % 60)} min`;
}

/** "176 h", "169 h 30 min", "45 min" — compact totals. */
export function fmtHours(minutes: number): string {
  const m = Math.round(Math.abs(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  const sign = minutes < 0 ? "−" : "";
  if (h === 0) return `${sign}${r} min`;
  return r === 0 ? `${sign}${h} h` : `${sign}${h} h ${r} min`;
}

export function fmtClock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Tue 3 Dec" */
export function fmtDay(s: string): string {
  const d = parseYmd(s);
  return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]}`;
}

/** "3 Dec 2026" */
export function fmtDate(s: string): string {
  const d = parseYmd(s);
  return `${d.getDate()} ${MO[d.getMonth()]} ${d.getFullYear()}`;
}

/** "November 2026" */
export function fmtMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}

export function fmtDateTime(ms: number): string {
  return `${fmtDay(ymd(ms))}, ${fmtClock(ms)}`;
}

export function weekdayShort(s: string): string {
  return WD[parseYmd(s).getDay()];
}
