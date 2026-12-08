// Demo clock. "Live" follows the real time; "Mid-month" replays Tue 24 Nov 2026
// from 16:40 so the balance, nudges and auto check-out have something to show.
// Fast-forward shifts both. The clock is shared with the phone screens
// (through db.ts), because check-in times are taken from it.
import { at } from "@synq/core";

export type Scenario = "live" | "midmonth";

export interface ClockState {
  scenario: Scenario;
  base: number; // scenario time at `startedReal`
  startedReal: number;
  offset: number; // fast-forward
}

const KEY = "synq.clock.v1";

export const SCENARIOS: Record<Scenario, { label: string; hint: string; start: () => number }> = {
  live: { label: "Live — today", hint: "Real date and time. Best for the month-close story at the start of a month.", start: () => Date.now() },
  midmonth: { label: "Mid-month — Tue 24 Nov 2026", hint: "Vikram is 3 h 20 min short with 5 days left: nudges, breaks, extra hours covering the shortfall.", start: () => at("2026-11-24", 16, 40) },
};

function load(): ClockState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "");
    if (s && s.scenario) return s;
  } catch { /* first run */ }
  return { scenario: "live", base: Date.now(), startedReal: Date.now(), offset: 0 };
}

let state = load();
const changed = new Set<() => void>();

function save(notify = true) {
  localStorage.setItem(KEY, JSON.stringify(state));
  if (notify) changed.forEach((f) => f());
}

export function now(): number {
  if (state.scenario === "live") return Date.now() + state.offset;
  return state.base + (Date.now() - state.startedReal) + state.offset;
}

export const scenario = () => state.scenario;
export const clockOffset = () => state.offset;
export const getClockState = () => state;
export const onClockChanged = (f: () => void) => changed.add(f);

export function applyClockState(s: ClockState | undefined) {
  if (!s) return;
  state = s;
  save(false);
}

export function setScenario(s: Scenario) {
  state = { scenario: s, base: SCENARIOS[s].start(), startedReal: Date.now(), offset: 0 };
  save();
}

export function advance(ms: number) {
  state = { ...state, offset: state.offset + ms };
  save();
}

export function resetOffset() {
  state = { ...state, offset: 0 };
  save();
}

window.addEventListener("storage", (e) => {
  if (e.key === KEY) state = load();
});
