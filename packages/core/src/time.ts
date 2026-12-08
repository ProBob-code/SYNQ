// Date helpers. Dates are 'YYYY-MM-DD' strings, months are 'YYYY-MM'.
// Instants are epoch milliseconds (UTC).
//
// Turning an instant into a wall-clock date or time needs a time zone: the
// office's. SYNQ never changes the process clock (process.env.TZ) for that,
// because it may run inside someone else's server. The server sets the zone
// here with setTimeZone(); a host running several organisations in one
// process (e.g. one Durable Object per clinic) passes a resolver instead.
// With neither, the runtime's own zone is used (the browser, the tests).
// Calendar arithmetic on date strings never depends on a zone.

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

// ---------- time zone ----------

let fixedZone: string | undefined;
let zoneResolver: (() => string | undefined) | undefined;

/** Throws on a name the runtime does not know (e.g. a typo in SYNQ_TIMEZONE). */
export function assertTimeZone(tz: string): string {
  new Intl.DateTimeFormat("en-US", { timeZone: tz }); // RangeError on an unknown zone
  return tz;
}

/** The office's IANA zone, e.g. "Asia/Kolkata". undefined: the runtime's own zone. */
export function setTimeZone(tz: string | undefined) {
  fixedZone = tz === undefined ? undefined : assertTimeZone(tz);
}

/** Per-call zone (a host serving several organisations). Wins over setTimeZone() when it returns one. */
export function setTimeZoneResolver(fn: (() => string | undefined) | undefined) {
  zoneResolver = fn;
}

/** The zone in use: the resolver's, then setTimeZone()'s; undefined means the runtime's own zone. */
export function currentTimeZone(): string | undefined {
  return zoneResolver?.() ?? fixedZone;
}

/** A wall-clock reading in the office's zone. weekday: 0 = Sunday. */
export interface WallClock { year: number; month: number; day: number; hour: number; minute: number; weekday: number }

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    formatters.set(tz, f);
  }
  return f;
}

// Zone offsets change rarely (DST, law changes): cache them per zone and quarter hour.
// Every offset in use today is a whole multiple of 15 minutes, and changes happen on such a boundary.
const offsets = new Map<string, number>();
const OFFSET_SLOT = 15 * MIN;

/** Minutes ahead of UTC in `tz` at instant `ms`. */
function offsetMin(tz: string, ms: number): number {
  const slot = Math.floor(ms / OFFSET_SLOT);
  const key = `${tz}|${slot}`;
  const hit = offsets.get(key);
  if (hit !== undefined) return hit;
  const t = slot * OFFSET_SLOT;
  const p: Record<string, number> = {};
  for (const x of formatter(tz).formatToParts(t)) if (x.type !== "literal") p[x.type] = Number(x.value);
  const off = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t) / MIN);
  if (offsets.size > 5000) offsets.clear();
  offsets.set(key, off);
  return off;
}

/** The office's wall clock at instant `ms`. */
export function wallClock(ms: number): WallClock {
  const tz = currentTimeZone();
  if (!tz) {
    const d = new Date(ms);
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), weekday: d.getDay() };
  }
  const d = new Date(ms + offsetMin(tz, ms) * MIN);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: d.getUTCDay() };
}

/** The instant of a wall-clock time in the office's zone (a time skipped by DST moves forward, as Date does). */
function wallToMs(y: number, mo: number, d: number, h: number, mi: number): number {
  const tz = currentTimeZone();
  if (!tz) return new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const first = guess - offsetMin(tz, guess) * MIN;
  const second = guess - offsetMin(tz, first) * MIN;
  const valid = [first, second].filter((t) => t + offsetMin(tz, t) * MIN === guess);
  // A repeated hour (clocks go back): the earlier one, as Date does. A skipped hour: moved forward.
  return valid.length ? Math.min(...valid) : Math.max(first, second);
}

// ---------- dates ----------

/** The office's date at an instant (or of a Date). */
export function ymd(d: Date | number): string {
  const w = wallClock(typeof d === "number" ? d : d.getTime());
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

const split = (s: string) => s.split("-").map(Number) as [number, number, number];
/** Calendar arithmetic only: a UTC Date for a date string. */
const utc = (s: string) => { const [y, m, d] = split(s); return new Date(Date.UTC(y, m - 1, d)); };
const fromUtc = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** A Date at the runtime's local midnight: use only its date parts (getDate, getDay). */
export function parseYmd(s: string): Date {
  const [y, m, d] = split(s);
  return new Date(y, m - 1, d);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(s: string): number {
  return utc(s).getUTCDay();
}

/** The office's midnight at the start of a date, as epoch ms. */
export function startOfDay(s: string): number {
  return at(s, 0, 0);
}

/** Epoch ms for an office wall-clock time on a date, e.g. at('2026-11-24', 9, 2). */
export function at(date: string, h: number, m = 0): number {
  const [y, mo, d] = split(date);
  return wallToMs(y, mo, d, h, m);
}

export function addDays(s: string, n: number): string {
  const d = utc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

export function monthOf(s: string): string {
  return s.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
}

export function isWeekend(s: string): boolean {
  const wd = weekday(s);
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

/** "09:02" on the office's clock. */
export function fmtClock(ms: number): string {
  const w = wallClock(ms);
  return `${pad(w.hour)}:${pad(w.minute)}`;
}

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Tue 3 Dec" */
export function fmtDay(s: string): string {
  const [, m, d] = split(s);
  return `${WD[weekday(s)]} ${d} ${MO[m - 1]}`;
}

/** "3 Dec 2026" */
export function fmtDate(s: string): string {
  const [y, m, d] = split(s);
  return `${d} ${MO[m - 1]} ${y}`;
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
  return WD[weekday(s)];
}
