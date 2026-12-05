import { useEffect, useState, useSyncExternalStore } from "react";
import { emp } from "@synq/engine";
import type { Employee, Role } from "@synq/core";
import { getDb, getMode, getVersion, pilotMe, subscribe, type DB } from "./db";
import { now } from "./clock";

/** Re-render when the store changes, without needing data (phone screens). */
export function useStoreTick() {
  useSyncExternalStore(subscribe, getVersion);
}

export function useDb(): DB {
  useSyncExternalStore(subscribe, getVersion);
  return getDb();
}

/** The clock, re-rendering every `everyMs`. Demo: the demo clock. Pilot: real time. */
export function useNow(everyMs = 1000): number {
  const [t, setT] = useState(now());
  useEffect(() => {
    const h = setInterval(() => setT(now()), everyMs);
    // Demo clock changes (scenario switch, fast-forward) and new data show at once.
    const off = subscribe(() => setT(now()));
    return () => { clearInterval(h); off(); };
  }, [everyMs]);
  return t;
}

// Demo: the signed-in user and portal live in sessionStorage, so a phone tab and
// a phone tab can be different people. Pilot: the server session (passkey sign-in).
const SKEY = "synq.session.user";
const PKEY = "synq.session.portal";
const sessionListeners = new Set<() => void>();
const ping = () => sessionListeners.forEach((l) => l());

export type PortalKind = "employee" | "manager";

export function sessionUserId(): string {
  if (getMode() === "pilot") return pilotMe()?.user.id ?? "";
  return sessionStorage.getItem(SKEY) ?? "";
}

export function sessionPortal(): PortalKind {
  if (getMode() === "pilot") return pilotMe()?.portal ?? "employee";
  return (sessionStorage.getItem(PKEY) as PortalKind) || "employee";
}

export function isSignedIn(): boolean {
  return !!sessionUserId();
}

export function setSession(id: string, portal: PortalKind) {
  sessionStorage.setItem(SKEY, id);
  sessionStorage.setItem(PKEY, portal);
  ping();
}

/** Demo only: switch person within the same portal (the presenter's shortcut). */
export function setSessionUser(id: string) {
  sessionStorage.setItem(SKEY, id);
  ping();
}

export function clearSession() {
  sessionStorage.removeItem(SKEY);
  sessionStorage.removeItem(PKEY);
  ping();
}

export function useSession(): { user: Employee; portal: PortalKind; has: (r: Role) => boolean } {
  const db = useDb();
  const id = useSyncExternalStore((l) => { sessionListeners.add(l); return () => sessionListeners.delete(l); }, sessionUserId);
  const portal = sessionPortal();
  const user = emp(db, id) ?? pilotMe()?.user ?? db.employees[0];
  // In the employee portal everyone is "just an employee", whatever their roles.
  return { user, portal, has: (r) => (portal === "employee" ? r === "employee" : user.roles.includes(r)) };
}
