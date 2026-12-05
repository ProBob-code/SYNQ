// Phone and sign-in screens for the real pilot. The browser's WebAuthn
// prompt is the phone's own lock (fingerprint, face, PIN or password);
// the server verifies the signature and decides in or out.
import { useEffect, useState } from "react";
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { fmtClock } from "@synq/core";
import { savePhoneBinding, deviceLabel } from "../demo/phone";
import { loadPilot } from "../demo/db";
import { deviceDetails, geoPayload, getLocation } from "../demo/geo";
import { PrivacyNote } from "./Privacy";
import { AppHeader } from "./Frames";
import { Icon } from "./ui";

async function post<T>(path: string, body: unknown): Promise<{ ok: boolean; status: number; json: T & { error?: string } }> {
  const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({ error: `Server error ${r.status}` })) };
}

const friendly = (e: unknown) => {
  const err = e as Error;
  if (err?.name === "NotAllowedError") return "Cancelled, or the phone did not confirm it was you. Nothing was recorded — try again.";
  if (err?.name === "InvalidStateError") return "This device is already registered.";
  if (err?.name === "SecurityError") return "This page must be opened over HTTPS at the company address for the phone's unlock to work.";
  return err?.message ?? String(e);
};

function Result({ tone, icon, title, detail }: { tone: "good" | "warn" | "bad"; icon: "check" | "x" | "info" | "phone" | "lock" | "door"; title: string; detail?: string }) {
  return (
    <div className="big-result">
      <div className={`icon ${tone}`}><Icon name={icon} size={36} /></div>
      <h2>{title}</h2>
      {detail && <p className="muted">{detail}</p>}
    </div>
  );
}

function NoWebAuthn() {
  return <Result tone="bad" icon="lock" title="This browser cannot use passkeys" detail={window.isSecureContext ? "Update the phone's browser (Chrome, Safari or Samsung Internet), then try again." : "Open SYNQ at its https:// company address — passkeys only work over HTTPS."} />;
}

// ───────────── sign in (managers, HR, admins, and anyone opening their timesheet) ─────────────

export function SignIn({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      const o = await (await fetch("./api/auth/options", { cache: "no-store" })).json();
      const response = await startAuthentication({ optionsJSON: o.options });
      const r = await post("./api/auth/verify", { challengeId: o.challengeId, response });
      if (!r.ok) throw new Error(r.json.error);
      await loadPilot();
      onDone();
    } catch (e) {
      setErr(friendly(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--bg)" }}>
      <div className="card card-pad col gap-16" style={{ width: "min(420px, 100%)", alignItems: "center", textAlign: "center", padding: 32 }}>
        <AppHeader subtitle="Attendance & work hours" />
        <h1 style={{ fontSize: 22 }}>Sign in</h1>
        <p className="muted small">Use the passkey the IT admin registered for you — your phone, or this computer's Windows Hello / Touch ID. On a computer you can also choose “use a phone” and scan the code it shows.</p>
        {!browserSupportsWebAuthn() ? <NoWebAuthn /> : <button className="btn primary lg block" disabled={busy} onClick={go}><Icon name="fingerprint" /> {busy ? "Waiting for your device…" : "Sign in with passkey"}</button>}
        {err && <div className="notice bad" style={{ textAlign: "left" }}>{err}</div>}
        <p className="tiny muted">Not registered yet? Ask the IT admin — they register you once, with you present.</p>
      </div>
    </div>
  );
}

// ───────────── register a phone or computer with the admin's one-time code ─────────────

export function PilotEnroll({ token }: { token: string }) {
  const [info, setInfo] = useState<{ name: string; code: string; purpose: "phone" | "computer"; expiresAt: number; challengeId: string; options: never } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [state, setState] = useState<"intro" | "busy" | "done">("intro");
  useEffect(() => {
    fetch(`./api/enroll/${token}`, { cache: "no-store" }).then(async (r) => {
      const j = await r.json();
      if (!r.ok) setErr(j.error);
      else setInfo(j);
    });
  }, [token]);

  if (!browserSupportsWebAuthn()) return <NoWebAuthn />;
  if (err && !info) return <Result tone="bad" icon="x" title="Registration code not valid" detail={err} />;
  if (!info) return <p className="muted">Loading…</p>;
  if (state === "done") {
    return (
      <div className="col gap-12">
        <Result tone="good" icon="check" title={info.purpose === "phone" ? "Phone registered" : "Computer registered"}
          detail={info.purpose === "phone" ? `${info.name.split(" ")[0]}, this phone is now your attendance key. Open SYNQ on it and tap Check in — it works even with no network.` : "You can now sign in to SYNQ on this computer."} />
        <a className="btn primary block" href={info.purpose === "phone" ? "#/phone" : "#/me"}>Open SYNQ</a>
        <PrivacyNote />
      </div>
    );
  }
  const go = async () => {
    setState("busy");
    setErr(null);
    try {
      const where = getLocation(); // asked while the person unlocks
      const response = await startRegistration({ optionsJSON: info.options });
      const [geo, details] = await Promise.all([where, deviceDetails()]);
      const r = await post<{ credentialId: string }>(`./api/enroll/${token}`, { challengeId: info.challengeId, response, label: deviceLabel(), details, ...geoPayload(geo) });
      if (!r.ok) throw new Error(r.json.error);
      if (info.purpose === "phone") savePhoneBinding({ credentialId: r.json.credentialId, label: deviceLabel() });
      await loadPilot().catch(() => false); // registering also signs you in
      setState("done");
    } catch (e) {
      setErr(friendly(e));
      setState("intro");
    }
  };
  return (
    <div className="col gap-12">
      <AppHeader subtitle={info.purpose === "phone" ? "Register this phone" : "Register this computer"} />
      <div className="card card-pad col gap-4">
        <span className="tiny muted">Registering for</span>
        <b style={{ fontSize: 18 }}>{info.name}</b>
        <span className="small muted">{info.code} · code valid until {fmtClock(info.expiresAt)}</span>
      </div>
      <PrivacyNote />
      {err && <div className="notice bad">{err}</div>}
      <button className="btn primary lg block" disabled={state === "busy"} onClick={go}><Icon name="fingerprint" /> {state === "busy" ? "Follow your device's prompt…" : info.purpose === "phone" ? "Create my attendance key" : "Create my sign-in key"}</button>
    </div>
  );
}
