// Demo pieces of the employee's phone: registering it with the admin's
// one-time code, and where the simulated phone says it is. Checking in and out
// is the ClockPhone component. The phone keeps only which passkey it holds;
// the server finds the person from the passkey.
import { deviceByCredential, emp, enrollPhone, enrollmentInfo, type ScanGeo } from "@synq/engine";
import { useEffect, useState } from "react";
import { fmtClock, type GeoReading } from "@synq/core";
import { useDb, useNow } from "../demo/hooks";
import { now as clockNow } from "../demo/clock";
import { deviceLabel, phoneBinding, savePhoneBinding, type PhoneBinding } from "../demo/phone";
import { UnlockSheet } from "./Unlock";
import { getLocation } from "../demo/geo";
import { AppHeader } from "./Frames";
import { PrivacyNote } from "./Privacy";
import { Icon } from "./ui";

export function useBoundPerson(credentialId: string | null | undefined) {
  const db = useDb();
  if (!credentialId) return null;
  const d = deviceByCredential(db, credentialId);
  if (!d) return null;
  return { device: d, person: emp(db, d.employeeId)! };
}

// ───────────── where the simulated phone is ─────────────

export type DemoGeo = "office" | "away" | "off";
/** Demo: where the simulated phone says it is. */
export function simulatedGeo(mode: DemoGeo, office?: { lat: number; lng: number }): ScanGeo {
  const o = office ?? { lat: 13.0108, lng: 80.2125 };
  if (mode === "off") return { error: "denied" };
  if (mode === "away") return { reading: { lat: o.lat + 0.029, lng: o.lng + 0.021, accuracyM: 14, at: clockNow() } };
  return { reading: { lat: o.lat + 0.0002, lng: o.lng - 0.0001, accuracyM: 16, at: clockNow() } };
}

function Result({ tone, icon, title, detail }: { tone: "good" | "warn" | "bad"; icon: "check" | "x" | "info" | "phone" | "lock"; title: string; detail: string }) {
  return (
    <div className="big-result">
      <div className={`icon ${tone}`}><Icon name={icon} size={36} /></div>
      <h2>{title}</h2>
      <p className="muted">{detail}</p>
    </div>
  );
}

// ───────────── registration ─────────────

export function EnrollFlow({ token, onDone, simulateBinding }: { token: string; onDone?: (b: PhoneBinding) => void; simulateBinding?: boolean }) {
  const [realLocation, setRealLocation] = useState<GeoReading | undefined>();
  useEffect(() => {
    if (!simulateBinding && window.isSecureContext) getLocation().then((g) => g.reading && setRealLocation(g.reading));
  }, [simulateBinding]);
  useDb();
  const now = useNow(1000);
  const [stage, setStage] = useState<"intro" | "unlock" | "done">("intro");
  const [error, setError] = useState<string | null>(null);
  const info = enrollmentInfo(token, now);
  const [doneFor, setDoneFor] = useState<string | null>(null);

  if (stage === "done") {
    return (
      <div className="col gap-12">
        <div className="big-result">
          <div className="icon good"><Icon name="check" size={36} /></div>
          <h2>Phone registered</h2>
          <p className="muted">{doneFor}, this phone is now your attendance key. Open SYNQ on it and tap Check in — that's all.</p>
        </div>
        <PrivacyNote />
      </div>
    );
  }
  if (!info.ok) return <Result tone="bad" icon="x" title="Registration code not valid" detail={info.message} />;

  return (
    <div className="col gap-12">
      <AppHeader subtitle="Register this phone" />
      <div className="card card-pad col gap-8">
        <span className="tiny muted">Registering for</span>
        <b style={{ fontSize: 18 }}>{info.name}</b>
        <span className="small muted">{info.code} · code expires {fmtClock(info.expiresAt)}</span>
      </div>
      <PrivacyNote />
      {error && <div className="notice bad">{error}</div>}
      <button className="btn primary lg block" onClick={() => setStage("unlock")}><Icon name="fingerprint" /> Create my attendance key</button>
      {stage === "unlock" && (
        <UnlockSheet
          mode="create"
          userId={info.employeeId}
          userName={info.name}
          onCancel={() => setStage("intro")}
          onDone={(credentialId) => {
            try {
              const label = deviceLabel();
              const os = /Android/.test(navigator.userAgent) ? "Android" : /iPhone/.test(navigator.userAgent) ? "iOS" : /Windows/.test(navigator.userAgent) ? "Windows" : "Unknown";
              enrollPhone(info.token, label, credentialId, clockNow(), undefined, 0, {
                details: { userAgent: navigator.userAgent, os, browser: label.split(" · ")[1], model: label.split(" · ")[0], screen: `${screen.width}×${screen.height}`, language: navigator.language, authenticator: "Simulated (demo)", userVerified: true },
                location: realLocation ?? simulatedGeo("office").reading,
              });
              const b = { credentialId, label };
              if (!simulateBinding) savePhoneBinding(b);
              onDone?.(b);
              setDoneFor(info.name.split(" ")[0]);
              setStage("done");
            } catch (e) {
              setError((e as Error).message);
              setStage("intro");
            }
          }}
        />
      )}
    </div>
  );
}

export { phoneBinding };
