// Webhook delivery: each event is POSTed as JSON to every SYNQ_WEBHOOK_URL,
// signed so the receiver can prove it came from this SYNQ:
//   X-SYNQ-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>
//   X-SYNQ-Event: <type>      X-SYNQ-Delivery: <event id>
// A failed delivery (network error or non-2xx) is retried with backoff; after the
// last try it is dropped and counted. The product can always catch up from the
// events feed, so nothing depends on a webhook arriving.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SynqEvent } from "./events";

export interface DeliveryLog {
  eventId: string;
  type: string;
  url: string;
  status: "delivered" | "retrying" | "failed";
  attempts: number;
  httpStatus: number | null;
  error: string | null;
  at: number;
}

export function signPayload(secret: string, body: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

/** Checks a signature header (used by the SDKs and the tests). Rejects signatures older than `toleranceSec`. */
export function verifySignature(secret: string, body: string, header: string, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const parts = Object.fromEntries(String(header ?? "").split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(nowSec - t) > toleranceSec) return false;
  const want = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return want.length === parts.v1.length && timingSafeEqual(Buffer.from(want), Buffer.from(parts.v1));
}

export class WebhookDispatcher {
  readonly log: DeliveryLog[] = [];
  readonly totals = { delivered: 0, failed: 0, retried: 0 };
  private pending = 0;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private urls: string[],
    private secret: string,
    private opts: { retryDelaysMs?: number[]; timeoutMs?: number; fetch?: typeof fetch } = {},
  ) {}

  get enabled() { return this.urls.length > 0; }
  get inFlight() { return this.pending; }
  get targets() { return [...this.urls]; }

  send(e: SynqEvent) {
    if (!this.enabled) return;
    const body = JSON.stringify({ id: e.id, seq: e.seq, type: e.type, at: e.at, data: e.data });
    for (const url of this.urls) void this.attempt(url, e, body, 1);
  }

  private record(entry: DeliveryLog) {
    const i = this.log.findIndex((l) => l.eventId === entry.eventId && l.url === entry.url);
    if (i >= 0) this.log.splice(i, 1);
    this.log.unshift(entry);
    if (this.log.length > 100) this.log.length = 100;
  }

  private async attempt(url: string, e: SynqEvent, body: string, n: number): Promise<void> {
    const delays = this.opts.retryDelaysMs ?? [5_000, 30_000, 120_000, 600_000];
    this.pending++;
    let httpStatus: number | null = null;
    let error: string | null = null;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 10_000);
      const r = await (this.opts.fetch ?? fetch)(url, {
        method: "POST",
        headers: {
          "content-type": "application/json", "user-agent": "SYNQ-Webhooks/1",
          "x-synq-event": e.type, "x-synq-delivery": e.id, "x-synq-signature": signPayload(this.secret, body),
        },
        body, signal: ctl.signal,
      }).finally(() => clearTimeout(timer));
      httpStatus = r.status;
      await r.arrayBuffer().catch(() => undefined);
      if (r.ok) {
        this.totals.delivered++;
        this.record({ eventId: e.id, type: e.type, url, status: "delivered", attempts: n, httpStatus, error: null, at: Date.now() });
        return;
      }
      error = `HTTP ${r.status}`;
    } catch (err) {
      error = (err as Error).name === "AbortError" ? "timed out" : (err as Error).message;
    } finally {
      this.pending--;
    }
    if (n <= delays.length) {
      this.totals.retried++;
      this.record({ eventId: e.id, type: e.type, url, status: "retrying", attempts: n, httpStatus, error, at: Date.now() });
      const t = setTimeout(() => { this.timers.delete(t); void this.attempt(url, e, body, n + 1); }, delays[n - 1]);
      this.timers.add(t);
    } else {
      this.totals.failed++;
      this.record({ eventId: e.id, type: e.type, url, status: "failed", attempts: n, httpStatus, error, at: Date.now() });
    }
  }

  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
}
