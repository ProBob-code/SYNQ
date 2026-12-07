// SYNQ client for your product's backend (Node 18+, Deno, Bun — no dependencies).
// Copy this file into your project (`synq init` does it for you).
//
//   import { createSynq, verifyWebhook } from "./synq.mjs";
//   const synq = createSynq({ url: process.env.SYNQ_URL, token: process.env.SYNQ_INTEGRATION_TOKEN });
//   await synq.upsertPerson("u-42", { name: "Ada Lovelace", email: "ada@example.com", manager: "u-7" });
//   const { url } = await synq.signInLink("u-42");   // redirect the user's browser here
//
// Docs: https://github.com/ProBob-code/SYNQ/blob/main/docs/integrate.md
import { createHmac, timingSafeEqual } from "node:crypto";

export class SynqError extends Error {
  constructor(message, status, body) { super(message); this.name = "SynqError"; this.status = status; this.body = body; }
}

/**
 * @param {{ url: string, token: string, fetch?: typeof fetch, timeoutMs?: number }} opts
 */
export function createSynq({ url, token, fetch: f = globalThis.fetch, timeoutMs = 15_000 }) {
  if (!url || !token) throw new Error("createSynq needs { url, token } — SYNQ_URL and SYNQ_INTEGRATION_TOKEN.");
  const base = String(url).replace(/\/$/, "");

  async function call(method, path, body) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await f(`${base}${path}`, {
        method, signal: ctl.signal,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await r.text();
      let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
      if (!r.ok) throw new SynqError(json?.error ?? `SYNQ answered ${r.status}`, r.status, json);
      return json;
    } finally { clearTimeout(t); }
  }
  const enc = encodeURIComponent;

  return {
    /** Is this the right SYNQ and token? Returns version, live counts and webhook stats. */
    status: () => call("GET", "/api/v1/integration/status"),

    /** Create or update one person. `code` is your stable user id. Fields: name, email, title, office, manager (code), roles, active, smartphone, payrollId. */
    upsertPerson: (code, fields) => call("PUT", `/api/v1/integration/people/${enc(code)}`, fields ?? {}),
    /** Create or update many people in order (managers first). */
    syncPeople: (people) => call("POST", "/api/v1/integration/people/sync", { people }),
    getPerson: (code) => call("GET", `/api/v1/integration/people/${enc(code)}`),
    listPeople: () => call("GET", "/api/v1/integration/people").then((r) => r.people),
    /** The person leaves: access and phone removed at once. History is kept. */
    deactivatePerson: (code) => call("DELETE", `/api/v1/integration/people/${enc(code)}`),

    /**
     * A one-time link (60 s) that signs the user in to SYNQ. Redirect their browser to `url`.
     * @param {string} code
     * @param {{ portal?: "employee" | "manager", path?: string }} [opts] path e.g. "/me", "/team/dashboard", "/me/leave"
     */
    signInLink: (code, opts = {}) => call("POST", "/api/v1/integration/sso", { code, ...opts }),

    /** Who is in, on a break, left, not in or on leave right now. */
    presence: () => call("GET", "/api/v1/integration/presence"),
    /** Daily rows (worked, breaks, first in, last out, leave) for YYYY-MM-DD dates, up to 92 days. */
    attendance: (from, to, code) => call("GET", `/api/v1/integration/attendance?from=${enc(from)}&to=${enc(to)}${code ? `&code=${enc(code)}` : ""}`),

    /** Events after a sequence number — poll this if SYNQ cannot reach your webhook URL. */
    events: (after = 0, limit = 100) => call("GET", `/api/v1/integration/events?after=${after}&limit=${limit}`),
    /** Sends a "ping" event to your webhook URL(s). */
    testWebhook: () => call("POST", "/api/v1/integration/webhooks/test"),
  };
}

/**
 * Check that a webhook really came from your SYNQ. Pass the raw body string and the
 * X-SYNQ-Signature header. Returns the parsed event, or null if the signature is wrong or too old.
 */
export function verifyWebhook(rawBody, signatureHeader, secret, toleranceSec = 300) {
  const parts = Object.fromEntries(String(signatureHeader ?? "").split(",").map((p) => p.split("=", 2)));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceSec) return null;
  const want = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  if (want.length !== parts.v1.length || !timingSafeEqual(Buffer.from(want), Buffer.from(parts.v1))) return null;
  try { return JSON.parse(rawBody); } catch { return null; }
}
