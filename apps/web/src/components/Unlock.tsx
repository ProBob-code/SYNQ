// The phone's own lock: fingerprint, face, PIN or password. With WebAuthn the
// operating system shows the prompt and nothing it checks reaches us. In the
// laptop demo the prompt is simulated.
import { useState } from "react";
import { Icon } from "./ui";
import { createPasskey, realBiometrics, signChallenge, isSimulated } from "../demo/biometric";
import { randomId } from "@synq/core";

type Props =
  | { mode: "create"; userId: string; userName: string; onDone: (credentialId: string) => void; onCancel: () => void }
  | { mode: "sign"; credentialId: string; onDone: () => void; onCancel: () => void };

export function UnlockSheet(props: Props) {
  const [state, setState] = useState<"idle" | "scanning" | "ok" | "pin">("idle");
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const real = realBiometrics() && (props.mode === "create" || !isSimulated(props.credentialId));

  const finish = (cred?: string) => {
    setState("ok");
    setTimeout(() => (props.mode === "create" ? props.onDone(cred ?? `sim-${randomId()}`) : props.onDone()), 450);
  };

  const go = async () => {
    setErr(null);
    setState("scanning");
    if (!real) { setTimeout(() => finish(), 700); return; }
    try {
      if (props.mode === "create") finish(await createPasskey(props.userId, props.userName));
      else { await signChallenge(props.credentialId); finish(); }
    } catch (e) {
      setState("idle");
      setErr(e instanceof Error && e.name === "NotAllowedError" ? "Cancelled — nothing was recorded. Try again." : (e as Error).message);
    }
  };

  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}>
      <div className="sheet">
        <b style={{ fontSize: 16 }}>{props.mode === "create" ? "Create your attendance key" : "Confirm it's you"}</b>
        <p className="muted small">
          {props.mode === "create"
            ? "Use your phone's fingerprint, face, PIN or password. It stays on this phone — SYNQ never sees it."
            : "Unlock with your fingerprint, face, PIN or password to sign this check-in."}
        </p>
        {state !== "pin" ? (
          <>
            <button className={`fp ${state === "scanning" ? "scanning" : ""} ${state === "ok" ? "ok" : ""}`} onClick={go} disabled={state !== "idle"} aria-label="Unlock">
              <Icon name={state === "ok" ? "check" : "fingerprint"} size={40} />
            </button>
            <span className="small muted">{state === "ok" ? "Done" : state === "scanning" ? (real ? "Follow your phone's prompt…" : "Reading…") : real ? "Tap to unlock" : "Tap the sensor (simulated)"}</span>
            {!real && state === "idle" && <button className="btn ghost sm" onClick={() => setState("pin")}>Use phone PIN instead</button>}
          </>
        ) : (
          <>
            <input className="input center mono" style={{ fontSize: 22, letterSpacing: "0.4em", width: 180 }} inputMode="numeric" maxLength={6} autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="••••" type="password" />
            <span className="tiny muted">Simulated phone PIN — checked by the phone, never sent.</span>
            <button className="btn primary" disabled={pin.length < 4} onClick={() => finish()}>Unlock</button>
          </>
        )}
        {err && <p className="small" style={{ color: "var(--bad)" }}>{err}</p>}
        <button className="btn ghost sm" onClick={props.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
