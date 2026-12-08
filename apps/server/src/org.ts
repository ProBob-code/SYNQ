// A new organisation's first data: its first office and admin, plus the one-time
// sign-in key for that admin. Host-neutral: the Node setup saves it to the SQLite
// file (bootstrap.ts); a Durable Object saves it to its own storage.
import { createPilotDb, type DB } from "@synq/engine";

export interface OrgInput {
  officeName: string;
  geo?: { lat: number; lng: number; radiusM: number };
  admin: { name: string; code: string; email: string };
}

export function newOrgDb(input: OrgInput, timezone: string, nowMs = Date.now()): { db: DB; officeId: string; enrollToken: string } {
  const officeId = input.officeName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 16) || "office";
  const { db, enrollment } = createPilotDb({
    offices: [{ id: officeId, name: input.officeName, timezone, geo: input.geo }],
    admin: { ...input.admin, officeId },
  }, nowMs);
  return { db, officeId, enrollToken: enrollment.token };
}

/** Where the first admin registers: `<public URL>/#/enroll/<token>`. */
export const enrollLink = (publicUrl: string, token: string) => `${publicUrl}/#/enroll/${token}`;
