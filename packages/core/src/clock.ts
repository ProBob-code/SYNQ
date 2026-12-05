// A clock record: what the phone signs with its passkey when someone taps
// to check in or out. The phone builds it, unlocks (fingerprint,
// face or PIN, checked by the phone itself; this works with no network), and the
// passkey signs a challenge derived from the record. The signed record waits in
// the phone's queue until the server confirms it, so nothing is lost offline.
//
// The server recomputes the challenge from the record it receives: if any field
// was changed after signing (the time, the location, the person), the
// signature no longer matches and the record is refused.
import { sha256Base64url } from "./crypto";
import type { GeoError } from "./geo";

/**
 * "tap": one button that toggles — check in, the next tap checks out, the next checks in again
 * (the gap is a break). "in" / "break" / "out": explicit buttons (older app versions).
 */
export type ClockIntent = "tap" | "in" | "break" | "out";

export interface ClockRecord {
  v: 1;
  /** Passkey id of the phone that signed it (the server finds the person from it). */
  credentialId: string;
  /** What the person tapped. The server still decides in / out from the day's sequence. */
  intent: ClockIntent;
  /** When it happened, in server time as best the phone knows it (ms). */
  at: number;
  /** "synced": phone clock corrected with the server's time at its last contact; "device": the phone's own clock. */
  clock: "synced" | "device";
  /** Unique per tap: a record uploaded twice is recorded once. */
  nonce: string;
  /** One reading taken at the moment of the tap (never in the background). */
  location?: { lat: number; lng: number; accuracyM: number };
  locationError?: GeoError;
}

/** The exact bytes the passkey signs over, identical in the browser and on the server. */
export function clockChallenge(r: ClockRecord): string {
  const loc = r.location ? [r.location.lat, r.location.lng, r.location.accuracyM] : null;
  return sha256Base64url(`synq-clock|${JSON.stringify([r.v, r.credentialId, r.intent, r.at, r.clock, r.nonce, loc, r.locationError ?? null])}`);
}

const GEO_ERRORS = ["denied", "unavailable", "timeout", "unsupported"];

/** Accept only a well-formed record; anything else in the body is dropped. */
export function parseClockRecord(v: unknown): ClockRecord | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.v !== 1) return null;
  if (typeof o.credentialId !== "string" || !o.credentialId || o.credentialId.length > 512) return null;
  if (o.intent !== "tap" && o.intent !== "in" && o.intent !== "break" && o.intent !== "out") return null;
  if (typeof o.at !== "number" || !Number.isFinite(o.at) || o.at <= 0) return null;
  if (o.clock !== "synced" && o.clock !== "device") return null;
  if (typeof o.nonce !== "string" || o.nonce.length < 8 || o.nonce.length > 64) return null;
  const r: ClockRecord = { v: 1, credentialId: o.credentialId, intent: o.intent, at: Math.round(o.at), clock: o.clock, nonce: o.nonce };
  if (o.location !== undefined && o.location !== null) {
    const l = o.location as Record<string, unknown>;
    const lat = Number(l.lat), lng = Number(l.lng), acc = Number(l.accuracyM);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !Number.isFinite(acc) || acc < 0) return null;
    r.location = { lat, lng, accuracyM: acc };
  }
  if (o.locationError !== undefined && o.locationError !== null) {
    if (!GEO_ERRORS.includes(String(o.locationError))) return null;
    r.locationError = o.locationError as GeoError;
  }
  return r;
}

/** A record is "offline" when it reaches the server more than this long after it was made. */
export const OFFLINE_AFTER_MS = 2 * 60_000;
