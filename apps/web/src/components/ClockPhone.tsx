// The employee's phone: one button. The first tap checks in, the next checks
// out, the next checks in again — the time out in between is a break; out for
// 4 hours or more, and that check-out was the day's check-out. A second tap
// within 3 minutes is ignored. Each tap is confirmed by unlocking the
// phone (fingerprint, face or PIN, checked by the phone itself). Works with no
// network: each tap is signed and saved on the phone, and uploads by itself
// when the network is back. Pilot: the real passkey prompt and the server.
// Demo: a simulated prompt (or the real one on a phone over HTTPS) and the
// in-browser engine, with a switch to take the phone offline.
import { useEffect, useState, useSyncExternalStore } from "react";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { fmtClock, fmtDay, fmtHMin, ymd, MIN, RULES, type ClockIntent, type GeoReading, type GeoError } from "@synq/core";
import { answerKind, clockStatus, demoNetworkOffline, flush, looksOnline, onClockQueue, phoneState, primeFromServer, tap, type ClockAnswer } from "../demo/clockQueue";
import { getLocation } from "../demo/geo";
import { getMode } from "../demo/db";
import { now as demoNow } from "../demo/clock";
import { forgetPhone, type PhoneBinding } from "../demo/phone";
import { realBiometrics, isSimulated } from "../demo/biometric";
import { UnlockSheet } from "./Unlock";
import { AppHeader } from "./Frames";
import { PrivacyNote } from "./Privacy";
import { Icon } from "./ui";

let tick = 0;
const subscribe = (f: () => void) => {
  const off = onClockQueue(() => { tick++; f(); });
  const net = () => { tick++; f(); };
  window.addEventListener("online", net);
  window.addEventListener("offline", net);
  return () => { off(); window.removeEventListener("online", net); window.removeEventListener("offline", net); };
};
const useQueue = () => useSyncExternalStore(subscribe, () => tick);

const INTENT_TEXT: Record<ClockIntent, string> = { tap: "Tap", in: "Check in", break: "Start break", out: "Check out" };
const KIND_TEXT = { in: "Check in", out: "Check out", ignored: "Tap (within 3 min — ignored)", unknown: "Tap (in or out — decided when it uploads)" } as const;
const answerText = (h: ClockAnswer) => { const k = answerKind(h); return k ? KIND_TEXT[k] : INTENT_TEXT[h.intent]; };

export interface ClockPhoneProps {
  binding: PhoneBinding | null;
  /** Shown in the header (the phone does not need to know who it belongs to). */
  personName?: string;
  /** Demo: where the simulated phone is, instead of its GPS. */
  simulatedLocation?: () => { reading?: GeoReading; error?: GeoError };
}

export function ClockPhone({ binding, personName, simulatedLocation }: ClockPhoneProps) {
  useQueue();
  const demo = getMode() === "demo";
  const [busy, setBusy] = useState<null | "locating" | "unlocking">(null);
  const [err, setErr] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | { intent: ClockIntent; geo: { reading?: GeoReading; error?: GeoError } }>(null);
  const [justSaved, setJustSaved] = useState<string | null>(null);
  useEffect(() => { void primeFromServer(binding?.credentialId).then(() => flush()); }, [binding?.credentialId]);
  // Re-check the 3-minute and 4-hour rules as time passes.
  const [, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 15_000); return () => clearInterval(t); }, []);

  if (!binding) {
    return (
      <div className="col gap-12">
        <AppHeader subtitle="Attendance" />
        <Big tone="warn" icon="phone" title="This phone is not registered" detail="Open the employee portal, enter your Employee ID and tap “Register this phone”. Show the code it gives you to your manager to approve it." />
        <a className="btn primary block" href="#/login/employee">Open the employee portal</a>
        <PrivacyNote compact />
      </div>
    );
  }
  if (!demo && !browserSupportsWebAuthn()) return <Big tone="bad" icon="lock" title="This browser cannot use passkeys" detail="Open SYNQ at its https:// company address in Chrome, Safari or Samsung Internet." />;

  const st = phoneState();
  const status = clockStatus();
  const online = looksOnline();
  const simulatedUnlock = demo && !(realBiometrics() && !isSimulated(binding.credentialId));

  const run = async (intent: ClockIntent) => {
    setErr(null);
    setJustSaved(null);
    setBusy("locating");
    // One reading, now. Nothing runs in the background.
    const geo = simulatedLocation ? simulatedLocation() : await getLocation();
    if (simulatedUnlock) { setBusy(null); setSheet({ intent, geo }); return; } // laptop demo: simulated prompt
    await commit(intent, geo, false); // the phone's own prompt
  };
  const commit = async (intent: ClockIntent, geo: { reading?: GeoReading; error?: GeoError }, simulated: boolean) => {
    setBusy("unlocking");
    try {
      const item = await tap({ intent, credentialId: binding.credentialId, location: geo.reading, locationError: geo.error }, { simulatedUnlock: simulated });
      setJustSaved(item.record.nonce);
    } catch (e) {
      const n = (e as Error)?.name;
      setErr(n === "NotAllowedError" ? "Cancelled, or the phone did not confirm it was you. Nothing was saved — try again." : n === "SecurityError" ? "Open SYNQ at its https:// company address for the phone's unlock to work." : (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // The answer to the tap just made, if the server already gave it.
  const answer: ClockAnswer | undefined = justSaved ? status.history.find((h) => h.nonce === justSaved) : undefined;
  const stillQueued = justSaved ? st.pending.find((p) => p.record.nonce === justSaved) : undefined;
  const waitUntil = st.lastAt !== null ? st.lastAt + RULES.doubleScanMs : 0;
  const tooSoon = st.now < waitUntil;
  const backBy = st.outAt !== null ? st.outAt + RULES.dayEndAfterOutMin * MIN : null;

  return (
    <div className="col gap-12">
      <AppHeader subtitle={personName ?? "Attendance"} />
      <NetworkBadge online={online} pending={st.pending.length} />

      <div className="card card-pad col gap-8" style={{ alignItems: "center", textAlign: "center" }}>
        <span className={`pill ${st.open ? "good" : st.onBreak ? "warn" : ""}`} style={{ fontSize: 14 }}>
          {!st.known ? "Status updates once the phone is online" : st.open ? `Checked in${st.since ? ` since ${fmtClock(st.since)}` : ""}` : st.onBreak ? `Out since ${fmtClock(st.outAt!)}` : "Checked out"}
        </span>
        {st.onBreak && backBy !== null && <span className="small muted">A break if you check in by <b>{fmtClock(backBy)}</b>. After that, {fmtClock(st.outAt!)} is your check-out for the day.</span>}
        {status.date === ymd(demo ? demoNow() : Date.now()) && status.syncedAt && <span className="small muted">Worked today: <b>{fmtHMin(status.workedMin)}</b>{st.pending.length ? " (before the check-ins still waiting)" : ""}</span>}
        <div className="col gap-8" style={{ width: "100%", marginTop: 6 }}>
          <button className="btn primary lg block" disabled={!!busy || tooSoon} onClick={() => run("tap")}>
            <Icon name="fingerprint" /> {!st.known ? "Check in / out" : st.open ? "Check out" : st.onBreak ? "Check in (back from break)" : "Check in"}
          </button>
        </div>
        {tooSoon && <span className="small muted">Tapped at {fmtClock(st.lastAt!)}. You can tap again at {fmtClock(waitUntil)} — a double tap never checks you out.</span>}
        {st.open && !tooSoon && <span className="small muted">Going on a break? Check out now and check in when you are back. Out for 4 hours or more counts as the end of your day.</span>}
        <span className="tiny muted">{busy === "locating" ? "Reading your location once…" : busy === "unlocking" ? "Unlock with your fingerprint, face or PIN…" : "Confirm with your fingerprint, face or PIN. Checked by your phone, never sent to SYNQ."}</span>
      </div>

      {err && <div className="notice bad">{err}</div>}
      {answer && <AnswerCard a={answer} />}
      {!answer && stillQueued && (
        <div className="notice warn">
          <div><b>Saved on this phone · {KIND_TEXT[stillQueued.as]} {fmtClock(stillQueued.record.at)}</b>
            <div className="small">{online ? "Uploading…" : "No network right now. It uploads by itself when you are back online — keep the app installed; nothing is lost."}</div></div>
        </div>
      )}

      {st.pending.length > 0 && (
        <div className="card card-pad col gap-4">
          <div className="row between"><b className="small">Waiting to upload · {st.pending.length}</b><button className="btn sm" disabled={!online} onClick={() => void flush()}><Icon name="refresh" size={14} /> Upload now</button></div>
          {st.pending.map((p) => (
            <div className="row between small" key={p.record.nonce}>
              <span>{KIND_TEXT[p.as]} · {fmtDay(ymd(p.record.at))} {fmtClock(p.record.at)}</span>
              <span className="tiny muted">{p.tries ? `tried ${p.tries}×` : "saved"}</span>
            </div>
          ))}
          <span className="tiny muted">Signed by this phone and kept here until SYNQ confirms each one. They are recorded at the time you tapped, not the time they upload.</span>
        </div>
      )}

      {status.history.length > 0 && (
        <div className="card card-pad col gap-4">
          <b className="small">Recent</b>
          {status.history.slice(0, 5).map((h) => (
            <div className="row between small" key={h.nonce} style={{ alignItems: "flex-start" }}>
              <span>{answerText(h)} · {fmtClock(h.at)}{h.offline ? <span className="muted"> · made offline</span> : null}</span>
              <span className={`pill ${h.status === "ok" ? "good" : h.status === "held" ? "warn" : h.status === "refused" ? "bad" : ""}`}>{h.status === "ok" ? "recorded" : h.status === "held" ? "with manager" : h.status === "already" ? "already" : "not accepted"}</span>
            </div>
          ))}
        </div>
      )}

      <a className="btn block" href="#/login/employee">Open my employee portal</a>
      <PrivacyNote compact />
      <p className="tiny muted center">This phone holds your attendance key: {binding.label}</p>
      {!demo && <button className="btn ghost sm" onClick={() => {
        if (st.pending.length) { alert("Some check-ins have not uploaded yet. Connect to the network and let them upload first."); return; }
        if (confirm("Forget this phone's key? You will need to register it again.")) { forgetPhone(); location.reload(); }
      }}>Unregister this phone</button>}

      {sheet && <UnlockSheet mode="sign" credentialId={binding.credentialId} onCancel={() => setSheet(null)} onDone={() => { const s = sheet; setSheet(null); void commit(s.intent, s.geo, true); }} />}
    </div>
  );
}

function NetworkBadge({ online, pending }: { online: boolean; pending: number }) {
  const offlineDemo = demoNetworkOffline();
  if (online && !pending) return <div className="notice good small" style={{ padding: "6px 10px" }}>● Online · everything is uploaded</div>;
  if (online) return <div className="notice small" style={{ padding: "6px 10px" }}>● Online · uploading {pending} saved check-in{pending === 1 ? "" : "s"}…</div>;
  return <div className="notice warn small" style={{ padding: "6px 10px" }}>● Offline{offlineDemo ? " (demo switch)" : ""} · you can still check in and out. {pending ? `${pending} saved on this phone; ` : ""}they upload by themselves when the network is back.</div>;
}

function AnswerCard({ a }: { a: ClockAnswer }) {
  const tone = a.status === "ok" ? "good" : a.status === "refused" ? "bad" : "warn";
  return <Big tone={tone} icon={a.status === "ok" ? "check" : a.status === "refused" ? "x" : "info"} title={a.title} detail={a.detail} />;
}

function Big({ tone, icon, title, detail }: { tone: "good" | "warn" | "bad"; icon: "check" | "x" | "info" | "phone" | "lock"; title: string; detail: string }) {
  return (
    <div className="big-result">
      <div className={`icon ${tone}`}><Icon name={icon} size={34} /></div>
      <h2>{title}</h2>
      <p className="muted">{detail}</p>
    </div>
  );
}
