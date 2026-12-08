// Creating a new organisation: used by `npm run setup` (asks or takes flags)
// and by the first start with SYNQ_AUTO_SETUP=1 (reads SYNQ_* variables), so a
// container or a host product can start SYNQ with no manual step.
import type { Config } from "./config";
import { Storage } from "./storage";
import { enrollLink, newOrgDb, type OrgInput } from "./org";

export type { OrgInput } from "./org";

export function createOrg(cfg: Config, input: OrgInput, nowMs = Date.now()) {
  const { db, officeId, enrollToken } = newOrgDb(input, cfg.timezone, nowMs);
  const storage = new Storage(cfg.dbFile);
  storage.save(db);
  storage.close();
  return { officeId, enrollment: { token: enrollToken }, adminLink: enrollLink(`${cfg.origin}${cfg.basePath}`, enrollToken) };
}

/** The organisation described by SYNQ_OFFICE_* and SYNQ_ADMIN_* (all optional). */
export function orgFromEnv(env = process.env): OrgInput {
  const lat = Number(env.SYNQ_OFFICE_LAT), lng = Number(env.SYNQ_OFFICE_LNG);
  const geo = env.SYNQ_OFFICE_LAT && env.SYNQ_OFFICE_LNG && Number.isFinite(lat) && Number.isFinite(lng)
    ? { lat, lng, radiusM: Number(env.SYNQ_OFFICE_RADIUS ?? 250) || 250 } : undefined;
  return {
    officeName: env.SYNQ_OFFICE_NAME?.trim() || "Main office",
    geo,
    admin: {
      name: env.SYNQ_ADMIN_NAME?.trim() || "SYNQ admin",
      code: env.SYNQ_ADMIN_CODE?.trim() || "admin",
      email: env.SYNQ_ADMIN_EMAIL?.trim() || "admin@example.com",
    },
  };
}
