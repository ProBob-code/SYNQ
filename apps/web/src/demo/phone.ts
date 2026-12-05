// What this phone remembers: only which passkey it holds. No name, no PIN,
// no fingerprint — the server works out who it is from the passkey.
const KEY = "synq.phone.v1";

export interface PhoneBinding {
  credentialId: string;
  label: string;
  /** Shown to the manager to approve this phone; forgotten once the phone signs in. */
  pairingCode?: string;
}

export function phoneBinding(): PhoneBinding | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function savePhoneBinding(b: PhoneBinding) {
  localStorage.setItem(KEY, JSON.stringify(b));
}

export function forgetPhone() {
  localStorage.removeItem(KEY);
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? (ua.match(/Android [^;]+; ([^;)]+)/)?.[1]?.trim() ?? "Android phone") : /Windows/.test(ua) ? "Windows PC" : /Mac/.test(ua) ? "Mac" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /CriOS|Chrome/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : /Firefox/.test(ua) ? "Firefox" : "Browser";
  return `${os} · ${br}`;
}
