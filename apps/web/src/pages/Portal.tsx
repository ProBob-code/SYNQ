// Sign-in: two portals.
//  • Employee portal — Employee ID + the phone's fingerprint / face / PIN. A new
//    phone is registered here and works once the manager approves it.
//  • Manager portal — managers, HR and IT only.
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { canUseManagerPortal, findEmployeeByCode, requestDeviceRegistration, type Portal } from "@synq/engine";
import { randomId } from "@synq/core";
import { getDb, getMode, loadPilot, startPilotPolling } from "../demo/db";
import { setSession } from "../demo/hooks";
import { now as clockNow } from "../demo/clock";
import { deviceDetails, geoPayload, getLocation } from "../demo/geo";
import { deviceLabel, phoneBinding, savePhoneBinding } from "../demo/phone";
import { isSimulated, realBiometrics } from "../demo/biometric";
import { UnlockSheet } from "../components/Unlock";
import { Brand, ThemeToggle } from "../theme";
import { Icon } from "../components/ui";

async function post<T>(path: string, body: unknown) {
  const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, json: (await r.json().catch(() => ({}))) as T & { error?: string } };
}
const friendly = (e: unknown) => {
  const err = e as Error;
  if (err?.name === "NotAllowedError") return "Cancelled, or the device did not confirm it was you. Try again.";
  if (err?.name === "InvalidStateError") return "This phone is already registered — sign in instead.";
  if (err?.name === "SecurityError") return "Open SYNQ at its https:// address — passkeys only work over HTTPS.";
  return err?.message ?? String(e);
};

export default function PortalPage() {
  const { portal: p } = useParams();
  const nav = useNavigate();
  const [portal, setPortal] = useState<Portal>(p === "manager" ? "manager" : "employee");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notRegistered, setNotRegistered] = useState(false);
  const [pending, setPending] = useState<{ name: string; approver: string; pairingCode?: string } | null>(null);
  const [unlock, setUnlock] = useState<null | { mode: "sign"; credentialId: string; employeeId: string } | { mode: "create"; employeeId: string; name: string }>(null);
  const demo = getMode() === "demo";
  useEffect(() => { setErr(null); setNotRegistered(false); }, [portal, code]);

  const done = (pt: Portal) => nav(pt === "manager" ? "/" : "/", { replace: true });

  // ── sign in ──
  const signIn = async () => {
    setErr(null);
    if (!code.trim()) { setErr("Enter your Employee ID."); return; }
    if (demo) {
      const db = getDb();
      const e = findEmployeeByCode(db, code);
      if (!e || !e.active) { setErr("That Employee ID is not in SYNQ. Check it, or ask HR / IT."); return; }
      if (portal === "manager" && !canUseManagerPortal(e.roles)) { setErr("This Employee ID cannot use the manager portal. Use the employee portal."); return; }
      const devices = db.devices.filter((d) => d.employeeId === e.id && !d.revokedAt);
      const approved = devices.filter((d) => d.approvedAt);
      if (!approved.length) {
        if (devices.length) { const b = phoneBinding(); if (b?.pairingCode) setPending({ name: "", approver: "Your manager", pairingCode: b.pairingCode }); else setErr("Your manager has not approved this phone yet. Ask them to approve it in the manager portal."); }
        else { setErr("No phone registered for this Employee ID yet."); setNotRegistered(true); }
        return;
      }
      const mine = phoneBinding();
      const d = approved.find((x) => x.credentialId === mine?.credentialId) ?? approved.find((x) => isSimulated(x.credentialId));
      if (!d) { setErr("This device does not hold this person's key. Sign in on their registered phone."); return; }
      setUnlock({ mode: "sign", credentialId: d.credentialId, employeeId: e.id });
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(`./api/auth/options?code=${encodeURIComponent(code.trim())}&portal=${portal}`, { cache: "no-store" });
      const o = await r.json();
      if (!r.ok) {
        const b = phoneBinding();
        if (o.pending && b?.pairingCode) { setPending({ name: "", approver: "Your manager", pairingCode: b.pairingCode }); return; }
        setErr(o.error); setNotRegistered(!!o.notRegistered); return;
      }
      const response = await startAuthentication({ optionsJSON: o.options });
      const v = await post<{ portal: Portal }>("./api/auth/verify", { challengeId: o.challengeId, response });
      if (!v.ok) throw new Error(v.json.error);
      const b = phoneBinding();
      if (b?.pairingCode) savePhoneBinding({ credentialId: b.credentialId, label: b.label });
      await loadPilot();
      startPilotPolling();
      done(portal);
    } catch (e) {
      setErr(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  // ── register this phone (employee portal) ──
  const register = async () => {
    setErr(null);
    if (!code.trim()) { setErr("Enter your Employee ID."); return; }
    if (demo) {
      const e = findEmployeeByCode(getDb(), code);
      if (!e || !e.active) { setErr("That Employee ID is not in SYNQ yet. Ask HR or IT to add you."); return; }
      setUnlock({ mode: "create", employeeId: e.id, name: e.name });
      return;
    }
    setBusy(true);
    try {
      const where = getLocation();
      const o = await post<{ challengeId: string; options: never; name: string }>("./api/portal/register/options", { employeeCode: code.trim() });
      if (!o.ok) throw new Error(o.json.error);
      const response = await startRegistration({ optionsJSON: o.json.options });
      const [geo, details] = await Promise.all([where, deviceDetails()]);
      const v = await post<{ credentialId: string; approver: string; name: string; pairingCode: string }>("./api/portal/register/verify", { challengeId: o.json.challengeId, response, label: deviceLabel(), details, ...geoPayload(geo) });
      if (!v.ok) throw new Error(v.json.error);
      savePhoneBinding({ credentialId: v.json.credentialId, label: deviceLabel(), pairingCode: v.json.pairingCode });
      setPending({ name: v.json.name, approver: v.json.approver, pairingCode: v.json.pairingCode });
    } catch (e) {
      setErr(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const demoUnlockDone = async (credentialId?: string) => {
    const u = unlock!;
    setUnlock(null);
    if (u.mode === "sign") {
      const b = phoneBinding();
      if (b?.pairingCode) savePhoneBinding({ credentialId: b.credentialId, label: b.label });
      setSession(u.employeeId, portal);
      done(portal);
      return;
    }
    try {
      const geo = window.isSecureContext ? await getLocation() : null;
      const details = await deviceDetails();
      const cred = credentialId ?? `sim-${randomId()}`;
      const r = requestDeviceRegistration(code, deviceLabel(), cred, clockNow(), undefined, 0, {
        details: { ...details, authenticator: realBiometrics() ? "Platform authenticator" : "Simulated (demo)", userVerified: true },
        location: geo?.reading, locationError: geo?.error,
      });
      savePhoneBinding({ credentialId: cred, label: deviceLabel(), pairingCode: r.pairingCode });
      setPending({ name: r.name, approver: r.approver, pairingCode: r.pairingCode });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const quick = (c: string, pt: Portal) => { setPortal(pt); setCode(c); };

  return (
    <div className="portal-bg">
      <div className="card portal-card card-glow" style={{ position: "relative" }}>
        <div className="row between"><Brand size={44} word={24} sub="Attendance · work hours · skill map" /><ThemeToggle /></div>
        {pending ? (
          <div className="col gap-12" style={{ textAlign: "center", alignItems: "center", padding: "12px 0" }}>
            <div className="big-result" style={{ padding: 0 }}><div className="icon warn"><Icon name="phone" size={34} /></div><h2>Waiting for approval</h2></div>
            <p className="muted">{pending.name ? `${pending.name.split(" ")[0]}, this` : "This"} phone is registered. <b>{pending.approver}</b> approves it by typing this code — show it to them in person. Never send it by chat or email, and never read it to someone who calls you.</p>
            {pending.pairingCode && <div className="mono" aria-label="Pairing code" style={{ fontSize: 40, fontWeight: 700, letterSpacing: "0.18em", padding: "6px 0" }}>{pending.pairingCode.slice(0, 3)} {pending.pairingCode.slice(3)}</div>}
            <p className="muted small">Once approved, open SYNQ on this phone and tap Check in — it unlocks with your fingerprint, face or PIN, and works offline too.</p>
            <button className="btn block" onClick={() => setPending(null)}>Back to sign in</button>
          </div>
        ) : (
          <>
            <div className="portal-tabs">
              <button className={portal === "employee" ? "on" : ""} onClick={() => setPortal("employee")}>Employee portal<small>Your hours, leave, check-ins</small></button>
              <button className={portal === "manager" ? "on" : ""} onClick={() => setPortal("manager")}>Manager portal<small>Team, approvals, HR, IT</small></button>
            </div>
            <label className="field">
              <span>Employee ID</span>
              <input className="input" style={{ fontSize: 16, padding: "10px 12px" }} autoComplete="username" placeholder="e.g. 40010105" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === "Enter" && signIn()} />
            </label>
            {!browserSupportsWebAuthn() && !demo ? (
              <div className="notice bad">This browser cannot use passkeys. Open SYNQ at its https:// address in Chrome, Safari, Edge or Samsung Internet.</div>
            ) : (
              <button className="btn primary lg block" disabled={busy} onClick={signIn}><Icon name="fingerprint" /> {busy ? "Follow your device's prompt…" : "Sign in with fingerprint / PIN"}</button>
            )}
            {err && <div className="notice bad">{err}</div>}
            {portal === "employee" && (
              <div className="col gap-4" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <span className="small muted">{notRegistered ? "Register this phone to your Employee ID:" : "First time on this phone?"}</span>
                <button className="btn block" disabled={busy} onClick={register}><Icon name="phone" size={16} /> Register this phone</button>
                <span className="tiny muted">Your phone creates a key unlocked by your own fingerprint, face or PIN — SYNQ never sees them. Your manager approves the phone before it can clock in. Location is read once at each check-in / out — never in the background.</span>
                <span className="tiny muted">By registering this phone you accept the <a href="#/terms">Terms of use</a> and confirm you have read the <a href="#/privacy">Privacy policy</a> and <a href="#/safety">Safety measures</a>.</span>
              </div>
            )}
            {portal === "manager" && <span className="tiny muted">For managers, HR and IT. Your manager-portal access comes with your role; sign in with your approved phone or computer key.</span>}
            <span className="tiny muted center"><a href="#/privacy">Privacy policy</a> · <a href="#/terms">Terms of use</a> · <a href="#/safety">Safety measures</a></span>
            {demo && (
              <div className="col gap-4" style={{ borderTop: "1px dashed var(--line-2)", paddingTop: 10 }}>
                <span className="tiny muted">Demo — try:</span>
                <div className="row wrap gap-4">
                  <button className="btn sm" onClick={() => quick("40010105", "employee")}>Meera · 40010105 (register a phone)</button>
                  <button className="btn sm" onClick={() => quick("40010101", "employee")}>Vikram · 40010101 (employee)</button>
                  <button className="btn sm" onClick={() => quick("DANIEL", "manager")}>Daniel (manager)</button>
                </div>
                <a className="btn sm" href="#/phone"><Icon name="phone" size={14} /> Check in on this phone</a>
              </div>
            )}
          </>
        )}
        {unlock && (
          <UnlockSheet
            {...(unlock.mode === "sign"
              ? { mode: "sign" as const, credentialId: unlock.credentialId, onDone: () => demoUnlockDone(), onCancel: () => setUnlock(null) }
              : { mode: "create" as const, userId: unlock.employeeId, userName: unlock.name, onDone: (cred: string) => demoUnlockDone(cred), onCancel: () => setUnlock(null) })}
          />
        )}
      </div>
      {demo && <p className="tiny muted center" style={{ position: "fixed", bottom: 12, left: 0, right: 0 }}>Demo build · fictional data</p>}
    </div>
  );
}
