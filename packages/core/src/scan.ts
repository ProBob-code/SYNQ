// Clock decision: given what the person tapped on their phone (Check in / Start
// break / Check out) and the day so far, the server decides what is recorded.
// It works the same for a tap that arrives at once and one that waited in the
// phone's offline queue for hours.
import type { Device, Employee, Punch } from "./types";
import type { ClockIntent } from "./clock";
import { MIN } from "./time";
import { RULES } from "./rules";

export type ClockDecision =
  | { action: "in" }
  /** `replaces`: automatic closes of a forgotten check-out that this real check-out supersedes. */
  | { action: "out"; replaces: Punch[] }
  | { action: "already-done"; why: "nonce" | "already-in" | "already-out" | "too-soon"; last?: Punch }
  | { action: "refuse"; why: ClockRefusal };

export type ClockRefusal = "no-device" | "computer-key" | "device-pending" | "device-revoked" | "not-employee";

export interface ClockInput {
  employee: Employee | undefined;
  device: Device | undefined;
  intent: ClockIntent;
  nonce: string;
  /** When the tap happened (server time). */
  at: number;
  /** This employee's punches, any order (voided ones are ignored). */
  punches: readonly Punch[];
  usedNonces: ReadonlySet<string>;
}

const isAutoOut = (p: Punch) => p.source === "auto" && p.kind === "out";

export function decideClock(i: ClockInput): ClockDecision {
  if (!i.employee || !i.employee.active) return { action: "refuse", why: "not-employee" };
  if (!i.device) return { action: "refuse", why: "no-device" };
  if ((i.device.kind ?? "phone") !== "phone") return { action: "refuse", why: "computer-key" };
  if (i.device.revokedAt) return { action: "refuse", why: "device-revoked" };
  if (!i.device.approvedAt) return { action: "refuse", why: "device-pending" };
  if (i.usedNonces.has(i.nonce)) return { action: "already-done", why: "nonce" };

  const live = i.punches.filter((p) => !p.voidedAt).sort((a, b) => a.at - b.at);
  const before = live.filter((p) => p.at <= i.at);
  // The last punch that is not an automatic close: that is what the person really did last.
  const lastReal = [...before].reverse().find((p) => !isAutoOut(p));
  const last = before[before.length - 1];

  if (i.intent === "tap") {
    // A second tap within 3 minutes of the last one is a double tap: ignored, so it never checks you out.
    const near = live.find((p) => p.source !== "auto" && p.source !== "manager" && Math.abs(i.at - p.at) < RULES.doubleScanMs);
    if (near) return { action: "already-done", why: "too-soon", last: near };
    // Toggle against what the person really did last. Still "in" from more than 12 h ago (the day was
    // closed automatically, or is about to be): this tap starts a new day.
    if (lastReal?.kind === "in" && i.at - lastReal.at < RULES.forgotScanOutAfterMin * MIN) {
      const replaces = live.filter((p) => isAutoOut(p) && p.at > lastReal.at && !live.some((q) => !isAutoOut(q) && q.at > lastReal.at && q.at < p.at));
      return { action: "out", replaces };
    }
    return { action: "in" };
  }
  if (i.intent === "in") {
    if (last?.kind === "in") return { action: "already-done", why: "already-in", last };
    return { action: "in" };
  }
  // Explicit Start break / Check out (older app versions).
  if (lastReal?.kind === "in") {
    // A forgotten check-out was closed automatically (credited the day's target only). The real
    // check-out, uploaded late from the phone, replaces that stand-in, wherever it falls in time.
    const replaces = live.filter((p) => isAutoOut(p) && p.at > lastReal.at && !live.some((q) => !isAutoOut(q) && q.at > lastReal.at && q.at < p.at));
    return { action: "out", replaces };
  }
  return { action: "already-done", why: "already-out", last };
}

export const REFUSAL_TEXT: Record<ClockRefusal, { title: string; next: string }> = {
  "no-device": { title: "This phone is not registered.", next: "Open the employee portal and register this phone. Your manager approves it." },
  "computer-key": { title: "This key only signs you in.", next: "Check in and out with your registered phone." },
  "device-pending": { title: "Your manager has not approved this phone yet.", next: "Ask your manager to approve it in the SYNQ manager portal, then try again." },
  "device-revoked": { title: "This phone was removed from your account.", next: "Register your current phone from the employee portal." },
  "not-employee": { title: "Your company login is not active.", next: "Contact HR if you think this is wrong." },
};
