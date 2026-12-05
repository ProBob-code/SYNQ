// The phone's location, asked for when scanning and when registering.
// Needs HTTPS on phones (like passkeys). The person sees the browser's own
// "Allow location?" prompt the first time.
import type { DeviceDetails, GeoError, GeoReading } from "@synq/core";

export type GeoResult = { reading: GeoReading; error?: undefined } | { reading?: undefined; error: GeoError };

/** Always a fresh fix (no cached position): a position from minutes ago, or from somewhere else, must not count. */
export function getLocation(timeoutMs = 12_000): Promise<GeoResult> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve({ error: "unsupported" });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ reading: { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy), at: Date.now() } }),
      (e) => resolve({ error: e.code === e.PERMISSION_DENIED ? "denied" : e.code === e.TIMEOUT ? "timeout" : "unavailable" }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** For the API: { location, locationError } */
export const geoPayload = (g: GeoResult | null) => (g?.reading ? { location: { lat: g.reading.lat, lng: g.reading.lng, accuracyM: g.reading.accuracyM } } : { locationError: g?.error ?? "unavailable" });

/** What the browser can tell us about the device (no fingerprints, no identifiers beyond the model). */
export async function deviceDetails(): Promise<Pick<DeviceDetails, "userAgent" | "os" | "browser" | "model" | "screen" | "language">> {
  const ua = navigator.userAgent;
  let model: string | undefined;
  let os: string | undefined;
  const uad = (navigator as Navigator & { userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ model?: string; platform?: string; platformVersion?: string }> } }).userAgentData;
  try {
    if (uad) {
      const h = await uad.getHighEntropyValues(["model", "platform", "platformVersion"]);
      model = h.model || undefined;
      const major = Number((h.platformVersion ?? "").split(".")[0]);
      // Chrome reports Windows 11 as platform version 13+ and Windows 10 as 1–10.
      os = h.platform === "Windows" ? (major >= 13 ? "Windows 11" : "Windows 10") : h.platform ? `${h.platform}${major ? ` ${major}` : ""}` : undefined;
    }
  } catch { /* not available */ }
  os ??= /iPhone|iPad/.test(ua) ? `iOS ${ua.match(/OS (\d+)[._]/)?.[1] ?? ""}`.trim() : /Android (\d+)/.test(ua) ? `Android ${ua.match(/Android (\d+)/)![1]}` : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : "Unknown";
  model ??= /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : ua.match(/Android [^;]+; ([^;)]+)/)?.[1]?.trim();
  const browser = /Edg\/(\d+)/.test(ua) ? `Edge ${ua.match(/Edg\/(\d+)/)![1]}` : /SamsungBrowser\/(\d+)/.test(ua) ? `Samsung Internet ${ua.match(/SamsungBrowser\/(\d+)/)![1]}` : /(?:CriOS|Chrome)\/(\d+)/.test(ua) ? `Chrome ${ua.match(/(?:CriOS|Chrome)\/(\d+)/)![1]}` : /Version\/(\d+).*Safari/.test(ua) ? `Safari ${ua.match(/Version\/(\d+)/)![1]}` : /Firefox\/(\d+)/.test(ua) ? `Firefox ${ua.match(/Firefox\/(\d+)/)![1]}` : "Browser";
  return { userAgent: ua, os, browser, model, screen: `${screen.width}×${screen.height}`, language: navigator.language };
}
