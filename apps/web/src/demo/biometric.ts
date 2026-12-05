// Passkeys. On a real phone (HTTPS) the demo uses WebAuthn: the phone asks for
// its fingerprint, face, PIN or password and creates / uses a key that never
// leaves it. On a laptop the prompt is simulated unless switched on in the
// demo panel (then Windows Hello / Touch ID is used).
// (The demo does not verify signatures; the pilot server in apps/server does.)

const KEY = "synq.realBiometrics";

/** "1" = always real, "0" = always simulated, unset = real on phones/tablets where WebAuthn works. */
export const realBiometrics = () => {
  const v = localStorage.getItem(KEY);
  if (v === "1") return webauthnAvailable();
  if (v === "0") return false;
  return webauthnAvailable() && matchMedia("(pointer: coarse)").matches;
};
export const setRealBiometrics = (on: boolean) => localStorage.setItem(KEY, on ? "1" : "0");
export const webauthnAvailable = () => typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;

const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const b64u = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Phone setup: fingerprint REQUIRED, key lives only on the device. */
export async function createPasskey(userId: string, userName: string): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: rand(32),
      rp: { name: "SYNQ" },
      user: { id: new TextEncoder().encode(userId), name: userName, displayName: userName },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
      timeout: 60_000,
      attestation: "none",
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was created.");
  return b64u(cred.rawId);
}

/** Every scan: the phone signs a one-time challenge after the fingerprint. */
export async function signChallenge(credentialId: string): Promise<void> {
  const allow = isSimulated(credentialId) ? [] : [{ type: "public-key" as const, id: fromB64u(credentialId) }];
  const res = await navigator.credentials.get({ publicKey: { challenge: rand(32), allowCredentials: allow, userVerification: "required", timeout: 60_000 } });
  if (!res) throw new Error("Fingerprint was not confirmed.");
}

export const isSimulated = (credentialId: string) => credentialId.startsWith("cred") || credentialId.startsWith("sim");
