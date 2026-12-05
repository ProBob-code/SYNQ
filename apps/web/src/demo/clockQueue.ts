// The phone's clock queue: every tap (check in / check out) is saved on
// the phone FIRST, signed by its passkey, and only then uploaded. With no network
// it simply waits; it uploads by itself, in order, when the network is back (on
// reconnect, when the app is opened again, and every few seconds while anything
// is waiting). An item leaves the queue only when the server has answered it
// (recorded / already recorded / sent to the manager / refused), never on a
// network error, so nothing is lost. Each tap carries a unique nonce, so an
// upload that is retried after a dropped answer is recorded once.
//
// Privacy: one location reading is taken at the moment of the tap. Nothing runs
// in the background, and the queue holds only these records.
import { startAuthentication } from "@simplewebauthn/browser";
import { clockChallenge, randomId, RULES, MIN, type ClockIntent, type ClockRecord, type GeoError, type GeoReading } from "@synq/core";
import { recordClock, clockToday, deviceByCredential, type ClockToday } from "@synq/engine";
import { getDb, getMode } from "./db";
import { now as demoNow } from "./clock";

const QUEUE_KEY = "synq.clockQueue.v1";
const STATUS_KEY = "synq.clockStatus.v1";
const NET_KEY = "synq.demoNetwork";

export interface QueueItem {
  record: ClockRecord;
  /** The passkey's signature over the record (absent in the laptop demo, where the unlock is simulated). */
  response?: unknown;
  queuedAt: number;
  tries: number;
  lastError?: string;
}

export interface ClockAnswer { nonce: string; status: "ok" | "already" | "held" | "refused"; title: string; detail: string; intent: ClockIntent; at: number; offline?: boolean; /** What the server recorded ("ok" only). */ kind?: "in" | "out" }

export interface PhoneClockStatus {
  /** As last confirmed by the server. */
  open: boolean;
  since: number | null;
  workedMin: number;
  date: string | null;
  /** The last check-out (not an automatic close), when it is the last thing recorded. */
  lastOutAt?: number | null;
  /** The last tap that counted (for the 3-minute guard). */
  lastTapAt?: number | null;
  /** Server time − phone time at the last contact. */
  serverOffset: number;
  syncedAt: number | null;
  /** The last few answers, newest first. */
  history: ClockAnswer[];
}

const read = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
};
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

export const queued = (): QueueItem[] => read<QueueItem[]>(QUEUE_KEY, []);
export const clockStatus = (): PhoneClockStatus => read<PhoneClockStatus>(STATUS_KEY, { open: false, since: null, workedMin: 0, date: null, serverOffset: 0, syncedAt: null, history: [] });
const saveStatus = (s: PhoneClockStatus) => { write(STATUS_KEY, s); changed(); };

// ───── listeners ─────
const listeners = new Set<() => void>();
export const onClockQueue = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const changed = () => listeners.forEach((f) => f());
if (typeof window !== "undefined") window.addEventListener("storage", (e) => { if (e.key === QUEUE_KEY || e.key === STATUS_KEY) changed(); });

// ───── network ─────
/** Demo only: a switch to show the phone going offline and coming back. */
export const demoNetworkOffline = () => getMode() === "demo" && localStorage.getItem(NET_KEY) === "offline";
export function setDemoNetworkOffline(off: boolean) {
  localStorage.setItem(NET_KEY, off ? "offline" : "online");
  changed();
  if (!off) void flush();
}
export const looksOnline = () => (getMode() === "demo" ? !demoNetworkOffline() : navigator.onLine);

// ───── server time ─────
// Anchor from the last server contact on a monotonic clock: changing the phone's clock
// afterwards does not move it. After an app restart only the stored offset is known.
let anchor: { server: number; perf: number } | null = null;
function noteServerTime(serverNow: number) {
  anchor = { server: serverNow, perf: performance.now() };
  const s = clockStatus();
  s.serverOffset = serverNow - Date.now();
  write(STATUS_KEY, s);
}
function serverTimeNow(): { at: number; clock: ClockRecord["clock"] } {
  if (getMode() === "demo") return { at: demoNow(), clock: "synced" };
  if (anchor) return { at: Math.round(anchor.server + (performance.now() - anchor.perf)), clock: "synced" };
  return { at: Date.now() + clockStatus().serverOffset, clock: "device" };
}
export const rpId = () => localStorage.getItem("synq.rpId") || location.hostname;
/**
 * Learn the passkey domain and the server's time while online (the phone needs them when offline),
 * and where the person stands today, so the button is right even on a new phone.
 */
export async function primeFromServer(credentialId?: string): Promise<void> {
  if (getMode() === "demo") {
    const d = credentialId ? deviceByCredential(getDb(), credentialId) : undefined;
    if (d && !demoNetworkOffline() && !queued().length) applyToday(clockToday(getDb(), d.employeeId, demoNow()), demoNow());
    return;
  }
  try {
    const j = await (await fetch("./api/config", { cache: "no-store" })).json();
    if (j.rpId) localStorage.setItem("synq.rpId", j.rpId);
    if (j.serverNow) noteServerTime(j.serverNow);
    // Signed in on this phone: ask for today's state (answered only for the person's own phone).
    // With taps still queued, the upload brings it instead, after they are recorded.
    if (credentialId && !queued().length) {
      const r = await fetch(`./api/clock/today?credentialId=${encodeURIComponent(credentialId)}`, { cache: "no-store", credentials: "same-origin" });
      if (r.ok) { const t = (await r.json()) as { serverNow: number; today: ClockToday }; applyToday(t.today, t.serverNow); }
    }
  } catch { /* offline: use what we have */ }
}

// ───── the phone's view of now: server-confirmed state + what is still queued ─────
// The same rules as the server (packages/core/src/scan.ts), so the screen is right while offline:
// a tap toggles in / out; a tap within 3 minutes of the last one is ignored; out for less than
// 4 hours is a break, longer is the end of the day; still "in" after 12 hours → the next tap checks in.
export interface PhoneState {
  open: boolean;
  /** Checked out less than 4 h ago: on a break if back in time. */
  onBreak: boolean;
  since: number | null;
  outAt: number | null;
  /** The last tap that counted (for the 3-minute guard). */
  lastAt: number | null;
  pending: (QueueItem & { as: "in" | "out" | "ignored" | "unknown" })[];
  now: number;
  /** False until the server has told this phone where the person stands. */
  known: boolean;
}
export const answerKind = (h: Pick<ClockAnswer, "kind" | "intent">): "in" | "out" | undefined => h.kind ?? (h.intent === "in" ? "in" : h.intent === "tap" ? undefined : "out");

export function phoneState(): PhoneState {
  const s = clockStatus();
  const now = serverTimeNow().at;
  let open = s.open && s.since !== null && now - s.since < RULES.forgotScanOutAfterMin * MIN;
  let since = open ? s.since : null;
  let lastAt = s.lastTapAt ?? null;
  let outAt = !open ? s.lastOutAt ?? null : null;
  const known = s.syncedAt !== null;
  const pending = queued().map((it) => {
    const r = it.record;
    let as: "in" | "out" | "ignored" | "unknown";
    if (r.intent === "tap") {
      if (lastAt !== null && Math.abs(r.at - lastAt) < RULES.doubleScanMs) as = "ignored";
      else as = open && since !== null && r.at - since < RULES.forgotScanOutAfterMin * MIN ? "out" : "in";
    } else as = r.intent === "in" ? (open ? "ignored" : "in") : open ? "out" : "ignored";
    if (as === "in") { open = true; since = r.at; outAt = null; }
    if (as === "out") { open = false; outAt = r.at; }
    if (as !== "ignored") lastAt = r.at;
    return { ...it, as: !known && r.intent === "tap" && as !== "ignored" ? "unknown" as const : as };
  });
  const onBreak = !open && outAt !== null && now - outAt < RULES.dayEndAfterOutMin * MIN;
  // Never heard from the server on this phone (new, or its app data was cleared): don't guess.
  return { open, onBreak: known && onBreak, since, outAt, lastAt, pending, now, known };
}

// ───── a tap ─────
export interface TapInput {
  intent: ClockIntent;
  credentialId: string;
  location?: GeoReading;
  locationError?: GeoError;
}

/**
 * Build the record, have the phone sign it (its own fingerprint / face / PIN prompt, which works
 * offline), save it in the queue, then try to upload. `simulatedUnlock`: the laptop demo, where the
 * prompt was simulated and the in-browser engine plays the server.
 */
export async function tap(t: TapInput, opts: { simulatedUnlock?: boolean } = {}): Promise<QueueItem> {
  const { at, clock } = serverTimeNow();
  const record: ClockRecord = { v: 1, credentialId: t.credentialId, intent: t.intent, at, clock, nonce: randomId("c") + randomId("") };
  if (t.location) record.location = { lat: Math.round(t.location.lat * 1e6) / 1e6, lng: Math.round(t.location.lng * 1e6) / 1e6, accuracyM: Math.round(t.location.accuracyM) };
  else if (t.locationError) record.locationError = t.locationError;
  let response: unknown;
  if (!opts.simulatedUnlock) {
    response = await startAuthentication({
      optionsJSON: { challenge: clockChallenge(record), rpId: rpId(), allowCredentials: [{ id: t.credentialId, type: "public-key" }], userVerification: "required", timeout: 60_000 },
    });
  }
  const item: QueueItem = { record, response, queuedAt: Date.now(), tries: 0 };
  write(QUEUE_KEY, [...queued(), item]);
  changed();
  void flush();
  return item;
}

// ───── upload ─────
let flushing: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** Upload what is waiting, oldest first. Safe to call any time, from any tab. */
export function flush(): Promise<void> {
  if (flushing) return flushing;
  const run = async () => {
    try {
      // One uploader across tabs, where the browser supports it.
      const locks = (navigator as Navigator & { locks?: { request(n: string, f: () => Promise<void>): Promise<void> } }).locks;
      if (locks) await locks.request("synq-clock-upload", uploadAll);
      else await uploadAll();
    } finally {
      flushing = null;
    }
  };
  flushing = run();
  return flushing;
}

async function uploadAll() {
  for (;;) {
    const batch = queued().slice(0, 20);
    if (!batch.length) return;
    let answers: ClockAnswer[];
    try {
      answers = await send(batch);
    } catch (e) {
      // Network down or server unavailable: keep everything, try again later.
      const msg = (e as Error).message || "No network";
      write(QUEUE_KEY, queued().map((it) => (batch.some((b) => b.record.nonce === it.record.nonce) ? { ...it, tries: it.tries + 1, lastError: msg } : it)));
      changed();
      scheduleRetry(batch[0].tries + 1);
      return;
    }
    // Drop exactly the items the server answered; keep anything it did not.
    const done = new Set(answers.map((a) => a.nonce));
    write(QUEUE_KEY, queued().filter((it) => !done.has(it.record.nonce)));
    const s = clockStatus();
    s.history = [...answers.reverse(), ...s.history].slice(0, 8);
    saveStatus(s);
    if (!answers.length) { scheduleRetry(batch[0].tries + 1); return; } // nothing answered: do not spin
  }
}

function scheduleRetry(tries: number) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryTimer = null; void flush(); }, Math.min(60_000, 3_000 * 2 ** Math.min(tries, 5)));
}

async function send(batch: QueueItem[]): Promise<ClockAnswer[]> {
  const byNonce = new Map(batch.map((b) => [b.record.nonce, b.record]));
  if (getMode() === "demo") {
    if (demoNetworkOffline()) throw new Error("No network (demo switch)");
    const out: ClockAnswer[] = [];
    let who: string | undefined;
    for (const it of batch) {
      const r = recordClock(it.record, demoNow());
      if (r.employeeId) who = r.employeeId;
      out.push({ nonce: it.record.nonce, status: r.status, title: r.title, detail: r.detail, intent: it.record.intent, at: it.record.at, offline: r.status === "ok" ? r.offline : undefined, kind: r.status === "ok" ? r.kind : undefined });
    }
    who ??= deviceByCredential(getDb(), batch[0].record.credentialId)?.employeeId;
    if (who) applyToday(clockToday(getDb(), who, demoNow()), demoNow());
    return out;
  }
  const res = await fetch("./api/clock/sync", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ items: batch.map((b) => ({ record: b.record, response: b.response })) }),
  });
  if (!res.ok) throw new Error(res.status === 429 ? "Server busy — will retry" : `Server error ${res.status} — will retry`);
  const j = (await res.json()) as { results: { nonce: string; status: ClockAnswer["status"]; title: string; detail: string; offline?: boolean; kind?: "in" | "out" }[]; serverNow: number; today?: ClockToday | null };
  noteServerTime(j.serverNow);
  if (j.today) applyToday(j.today, j.serverNow);
  return j.results.filter((r) => byNonce.has(r.nonce)).map((r) => ({ ...r, intent: byNonce.get(r.nonce)!.intent, at: byNonce.get(r.nonce)!.at }));
}

function applyToday(t: ClockToday, serverNow: number) {
  const s = clockStatus();
  Object.assign(s, { open: t.open, since: t.since, workedMin: t.workedMin, date: t.date, lastOutAt: t.lastOutAt, lastTapAt: t.lastTapAt, syncedAt: serverNow });
  saveStatus(s);
}

/** Forget this phone's queue and status (unregistering the phone). Only when nothing is waiting. */
export function clearClockData() {
  if (queued().length) throw new Error("Some check-ins have not uploaded yet. Connect to the network first.");
  localStorage.removeItem(QUEUE_KEY);
  localStorage.removeItem(STATUS_KEY);
  changed();
}

// Upload whenever there is a chance: reconnect, app back in front, and a slow heartbeat.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => void flush());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void flush(); });
  setInterval(() => { if (queued().length) void flush(); }, 15_000);
}
