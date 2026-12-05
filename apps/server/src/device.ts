// Device details recorded at registration. The browser tells us the phone
// model / OS; the verified passkey tells us which authenticator holds the key
// (its AAGUID) and that the device verified the person (biometric or PIN).
// No biometric data exists here: WebAuthn never releases it to websites.
import type { DeviceDetails, GeoError, GeoReading } from "@synq/core";

const AAGUID_NAMES: Record<string, string> = {
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "iCloud Keychain",
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": "iCloud Keychain (managed)",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "53414d53-554e-4700-0000-000000000000": "Samsung Pass",
  "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome on Mac",
  "b5397666-4885-aa6b-cebf-e52262a439a2": "Chromium browser",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
  "00000000-0000-0000-0000-000000000000": "Platform authenticator",
};

export function authenticatorName(aaguid: string | undefined): string {
  if (!aaguid) return "Unknown";
  return AAGUID_NAMES[aaguid.toLowerCase()] ?? `Authenticator ${aaguid.slice(0, 8)}`;
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : undefined);

/** Keep only expected fields from what the browser sent. */
export function cleanClientDetails(v: unknown): Pick<DeviceDetails, "userAgent" | "os" | "browser" | "model" | "screen" | "language"> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { userAgent: str(o.userAgent, 400), os: str(o.os, 60), browser: str(o.browser, 60), model: str(o.model, 80), screen: str(o.screen, 30), language: str(o.language, 20) };
}

/** Validate a location sent by the phone. */
export function cleanLocation(v: unknown, at: number): GeoReading | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const lat = Number(o.lat), lng = Number(o.lng), acc = Number(o.accuracyM);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng, accuracyM: Number.isFinite(acc) && acc >= 0 ? acc : 9999, at };
}

export function cleanGeoError(v: unknown): GeoError | undefined {
  return v === "denied" || v === "unavailable" || v === "timeout" || v === "unsupported" ? v : undefined;
}
