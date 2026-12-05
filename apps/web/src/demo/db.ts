// The client-side store. Two modes:
//
// - demo:  the whole state lives in the browser (localStorage), shared with the
//          Vite dev server so a phone and the laptop see the same data. The engine
//          runs here.
// - pilot: the state lives on the SYNQ server. The browser holds only the
//          slice this person may see (GET /api/state) and refreshes it when the
//          server's version changes. Every write is an API call (app/api.ts).
import { bindRuntime, type DB } from "@synq/engine";
import type { Employee } from "@synq/core";
import { getClockState, applyClockState, onClockChanged, now as clockNow, type ClockState } from "./clock";

export type { DB };
export type Mode = "demo" | "pilot";

interface Shared { db: DB; clock: ClockState }

export interface PilotMe { user: Employee; portal: "employee" | "manager"; serverNow: number; config: { rpId: string; sapMode: string } }

// v3: fictional demo people. Older copies (with earlier names) are dropped, not migrated.
const KEY = "synq.db.v3";
try { localStorage.removeItem("synq.db.v2"); } catch { /* no storage */ }
const API = "./__demo";
let mode: Mode = "demo";
let db: DB | null = null;
let me: PilotMe | null = null;
let version = 0;
let shared = false;
let rev = -1;
let pushing: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

export const getMode = () => mode;
export const isShared = () => shared;
export const pilotMe = () => me;

export function getDb(): DB {
  if (!db) throw new Error("Database not initialised");
  return db;
}

function loadLocal(): DB | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as DB) : null;
  } catch {
    return null;
  }
}

function persistLocal() {
  if (mode !== "demo") return;
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* quota */ }
}

export function emit() {
  version++;
  listeners.forEach((l) => l());
}

const MODE_KEY = "synq.mode";

/**
 * Is a SYNQ pilot server behind this page? Remembered, so a phone that opens SYNQ with no
 * network stays on the real system (its check-ins queue) instead of falling back to the demo.
 */
export async function detectMode(): Promise<Mode> {
  try {
    const r = await fetch("./api/config", { cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") ?? "").includes("json")) {
      const j = await r.json();
      if (j.app === "synq") {
        localStorage.setItem(MODE_KEY, "pilot");
        if (j.rpId) localStorage.setItem("synq.rpId", j.rpId);
        return (mode = "pilot");
      }
    }
    // The server answered and it is not a pilot server: this is the demo.
    if (r.status !== 503 && r.status !== 504) localStorage.removeItem(MODE_KEY);
  } catch {
    // No network: trust what we knew.
  }
  return (mode = localStorage.getItem(MODE_KEY) === "pilot" ? "pilot" : "demo");
}

// ───────────── pilot ─────────────

/** Load this person's slice. Returns false when not signed in. */
export async function loadPilot(): Promise<boolean> {
  mode = "pilot";
  const r = await fetch("./api/state", { cache: "no-store", credentials: "same-origin" });
  if (r.status === 401) { db = null; me = null; return false; }
  if (!r.ok) throw new Error(`Server error ${r.status}`);
  const j = (await r.json()) as { view: DB } & PilotMe;
  db = j.view;
  me = { user: j.user, portal: j.portal, serverNow: j.serverNow, config: j.config };
  emit();
  return true;
}

let polling = false;
export function startPilotPolling() {
  if (polling) return;
  polling = true;
  const tick = async () => {
    try {
      const r = await fetch("./api/version", { cache: "no-store" });
      const { version: v } = (await r.json()) as { version: number };
      if (db && v !== db.version) await loadPilot();
    } catch { /* server restarting */ }
    setTimeout(tick, 3000);
  };
  setTimeout(tick, 3000);
}

// ───────────── demo ─────────────

/** Load state: the dev server's copy if there is one, else localStorage, else a fresh seed. */
export async function initDemo(seed: () => DB): Promise<void> {
  mode = "demo";
  bindRuntime({ getDb, mutate, now: clockNow });
  try {
    const r = await fetch(`${API}/state`, { cache: "no-store" });
    if (r.ok && (r.headers.get("content-type") ?? "").includes("json")) {
      shared = true;
      const j = (await r.json()) as { rev: number; state: Shared | null };
      if (j.state) {
        db = j.state.db;
        rev = j.rev;
        applyClockState(j.state.clock);
      }
    }
  } catch { /* static hosting — no dev server */ }
  if (!db) {
    db = (!shared && loadLocal()) || seed();
    if (shared) await push();
  }
  persistLocal();
  if (shared) startDemoPolling();
  onClockChanged(() => { if (shared) void queuePush(); });
}

export async function resetDb(seed: () => DB) {
  // Let any queued write (e.g. the clock change) land first, or it would
  // overwrite the fresh seed with the old data.
  await pushing;
  if (shared) await fetch(`${API}/state`, { method: "DELETE" }).catch(() => {});
  rev = -1;
  db = seed();
  persistLocal();
  if (shared) await push();
  emit();
}

/**
 * Demo writes. Applied locally at once, then sent with the revision they were
 * based on. If someone else wrote first, re-apply on top of their copy.
 */
export function mutate<T>(fn: (d: DB) => T): T {
  if (mode === "pilot") throw new Error("In the pilot, writes go through the server API.");
  if (!shared) {
    const fresh = loadLocal();
    if (fresh) db = fresh;
  }
  const result = fn(getDb());
  getDb().version++;
  persistLocal();
  emit();
  if (shared) void queuePush(fn);
  return result;
}

function queuePush(fn?: (d: DB) => unknown) {
  pushing = pushing.then(() => push(fn)).catch(() => {});
  return pushing;
}

async function push(fn?: (d: DB) => unknown, attempt = 0): Promise<void> {
  const body: Shared = { db: getDb(), clock: getClockState() };
  const r = await fetch(`${API}/state`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseRev: rev, state: body }) });
  const j = (await r.json()) as { rev: number; state?: Shared };
  if (r.status === 409 && j.state && attempt < 4) {
    db = j.state.db;
    rev = j.rev;
    applyClockState(j.state.clock);
    if (fn) { try { fn(db); db.version++; } catch { /* no longer applies */ } }
    emit();
    return push(fn, attempt + 1);
  }
  rev = j.rev;
}

function startDemoPolling() {
  const tick = async () => {
    try {
      await pushing;
      const r = await fetch(`${API}/rev`, { cache: "no-store" });
      const { rev: serverRev } = (await r.json()) as { rev: number };
      if (serverRev !== rev) {
        const s = await fetch(`${API}/state`, { cache: "no-store" });
        const j = (await s.json()) as { rev: number; state: Shared | null };
        if (!j.state && db) {
          // The dev server restarted and lost its copy: give it ours.
          rev = -1;
          await queuePush();
        } else if (j.state && j.rev !== rev) {
          db = j.state.db;
          rev = j.rev;
          applyClockState(j.state.clock);
          persistLocal();
          emit();
        }
      }
    } catch { /* dev server restarting */ }
    setTimeout(tick, 1000);
  };
  setTimeout(tick, 1000);
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function getVersion() {
  return version;
}

window.addEventListener("storage", (e) => {
  if (mode === "demo" && !shared && e.key === KEY && e.newValue) {
    db = JSON.parse(e.newValue);
    emit();
  }
});
