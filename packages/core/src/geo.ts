// Location check at the moment of a tap: is the phone at the office? Read once,
// only when the person taps to check in or out (never in the
// background), so a phone handed to someone elsewhere is caught. GPS can be off by tens of metres
// indoors, so the reported accuracy widens the circle, up to a cap.

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeoReading extends GeoPoint {
  accuracyM: number;
  at: number;
}

export type GeoError = "denied" | "unavailable" | "timeout" | "unsupported";

export interface OfficeGeo extends GeoPoint {
  radiusM: number;
}

/** off = not used; record = kept and outside scans flagged; enforce = scans outside the office are refused. */
export type LocationPolicy = "off" | "record" | "enforce";

export const GEO = {
  /** How much GPS inaccuracy we forgive on top of the office radius. */
  maxAccuracyAllowanceM: 150,
  /** A reading worse than this is too vague to prove anything. */
  maxUsableAccuracyM: 1000,
  defaultRadiusM: 200,
};

/** Great-circle distance in metres. */
export function distanceM(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export type GeoVerdict =
  | { result: "inside"; distanceM: number }
  | { result: "outside"; distanceM: number }
  | { result: "vague"; distanceM: number } // accuracy too poor to judge
  | { result: "missing"; error?: GeoError }
  | { result: "not-configured" };

export function checkLocation(office: OfficeGeo | undefined, reading: GeoReading | undefined, error?: GeoError): GeoVerdict {
  if (!office) return { result: "not-configured" };
  if (!reading) return { result: "missing", error };
  const d = distanceM(office, reading);
  if (reading.accuracyM > GEO.maxUsableAccuracyM) return { result: "vague", distanceM: d };
  const allowance = Math.min(Math.max(reading.accuracyM, 0), GEO.maxAccuracyAllowanceM);
  return d <= office.radiusM + allowance ? { result: "inside", distanceM: d } : { result: "outside", distanceM: d };
}

export function fmtDistance(m: number): string {
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}

export const GEO_ERROR_TEXT: Record<GeoError, string> = {
  denied: "Location is turned off for SYNQ. Allow location in your browser settings, then scan again.",
  unavailable: "Your phone could not find its location. Step near a window or turn on GPS, then scan again.",
  timeout: "Finding your location took too long. Scan again.",
  unsupported: "This browser cannot share location. Use Chrome, Safari or Samsung Internet.",
};
