import { useEffect, useState } from "react";
import { liveCounts } from "@synq/engine";
import { fmtDateTime } from "@synq/core";
import { getMode } from "../../demo/db";
import { useDb, useNow } from "../../demo/hooks";
import { Card, Icon, Notice, PageHead, Pill, Stat } from "../../components/ui";

// ───────────── System: health, jobs, backups, integration and webhooks ─────────────

interface JobRun { lastRun: number; ok: boolean; result: string }
interface Delivery { eventId: string; type: string; url: string; status: "delivered" | "retrying" | "failed"; attempts: number; httpStatus: number | null; error: string | null; at: number }
interface SystemStatus {
  mode: "server" | "demo";
  version: number; node: string; startedAt: number; uptimeSec: number; serverNow: number; timezone: string; origin: string;
  db: { file: string; bytes: number }; memoryMb: number;
  lastBackup: { at: number; file: string } | null;
  jobs: Record<string, JobRun>;
  counts: ReturnType<typeof liveCounts>;
  integration: {
    tokenSet: boolean; metricsPublic: boolean; embedOrigins: string[]; lastEventSeq: number;
    webhooks: { enabled: boolean; targets: string[]; inFlight: number; delivered: number; failed: number; retried: number; recent: Delivery[] };
  };
}

const JOB_NAMES: Record<string, string> = {
  "auto-checkout": "Close forgotten check-outs",
  "auto-submit": "Submit month sheets",
  accrual: "Monthly leave accrual",
  escalate: "Escalate waiting approvals",
  "no-show": "No-show check",
  nudge: "Weekly reminder",
  backup: "Database backup",
};

const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const fmtUptime = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
};

/** In the demo there is no server: show what the page looks like with sample jobs and deliveries. */
function demoStatus(counts: ReturnType<typeof liveCounts>, nowMs: number): SystemStatus {
  const ago = (min: number) => nowMs - min * 60_000;
  return {
    mode: "demo", version: 1, node: "—", startedAt: ago(3 * 60 + 12), uptimeSec: (3 * 60 + 12) * 60, serverNow: nowMs, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, origin: location.origin,
    db: { file: "data/synq.db", bytes: 412_000 }, memoryMb: 74,
    lastBackup: { at: ago(95), file: "data/backups/synq-sample.db" },
    jobs: {
      "auto-checkout": { lastRun: ago(4), ok: true, result: "0 closed" },
      escalate: { lastRun: ago(4), ok: true, result: "nothing waiting" },
      "no-show": { lastRun: ago(64), ok: true, result: "2 reminders" },
      backup: { lastRun: ago(95), ok: true, result: "saved" },
    },
    counts,
    integration: {
      tokenSet: true, metricsPublic: false, embedOrigins: [], lastEventSeq: 42,
      webhooks: {
        enabled: true, targets: ["https://your-product.example/hooks/synq"], inFlight: 0, delivered: 41, failed: 0, retried: 2,
        recent: [
          { eventId: "evt_sample3", type: "attendance.checked_in", url: "https://your-product.example/hooks/synq", status: "delivered", attempts: 1, httpStatus: 204, error: null, at: ago(2) },
          { eventId: "evt_sample2", type: "device.pending", url: "https://your-product.example/hooks/synq", status: "delivered", attempts: 3, httpStatus: 204, error: null, at: ago(31) },
          { eventId: "evt_sample1", type: "person.created", url: "https://your-product.example/hooks/synq", status: "delivered", attempts: 1, httpStatus: 204, error: null, at: ago(58) },
        ],
      },
    },
  };
}

export default function SystemPage() {
  const db = useDb();
  const now = useNow(5000);
  const pilot = getMode() === "pilot";
  const [live, setLive] = useState<SystemStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!pilot) return;
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch("./api/admin/system", { credentials: "same-origin" });
        if (!r.ok) throw new Error(`The server answered ${r.status}`);
        if (!stop) { setLive(await r.json()); setErr(null); }
      } catch (e) { if (!stop) setErr((e as Error).message); }
    };
    void load();
    const t = setInterval(load, 10_000);
    return () => { stop = true; clearInterval(t); };
  }, [pilot]);

  const s = pilot ? live : demoStatus(liveCounts(db, now), now);
  const base = `${location.origin}${location.pathname.replace(/\/(index\.html)?$/, "")}`;

  if (!s) return <><PageHead title="System" />{err ? <Notice tone="bad" icon="warn">Could not load the system status: {err}</Notice> : <p className="muted">Loading…</p>}</>;

  const k = s.counts;
  const wh = s.integration.webhooks;
  const jobs = Object.entries(s.jobs).sort((a, b) => b[1].lastRun - a[1].lastRun);
  const jobsFailing = jobs.filter(([, j]) => !j.ok).length;
  const backupAgeH = s.lastBackup ? (s.serverNow - s.lastBackup.at) / 3_600_000 : null;

  return (
    <>
      <PageHead
        title="System"
        sub="Is SYNQ healthy, are its jobs running, and is your product receiving events? Refreshes every 10 seconds."
        actions={<Pill tone={err ? "bad" : "good"}>{err ? "Unreachable" : "Running"}</Pill>}
      />
      {s.mode === "demo" && <Notice icon="info">Demo mode: the counts are live from the demo data; jobs, backups and webhook deliveries are samples. On a real server this page reads <code>/api/admin/system</code>.</Notice>}
      {err && <Notice tone="bad" icon="warn">Last refresh failed: {err}. Showing the previous answer.</Notice>}

      <div className="grid g4" style={{ marginTop: 16 }}>
        <Stat label="Checked in now" value={k.presentNow} sub={`${k.onBreakNow} on a break · ${k.peopleActive} people`} tone="good" />
        <Stat label="Check-ins today" value={k.punchesToday} sub={k.autoClosedToday ? `${k.autoClosedToday} closed automatically` : "none auto-closed"} />
        <Stat label="Waiting for a decision" value={k.devicesPending + k.leavePending + k.locationPending} sub={`${k.devicesPending} phones · ${k.leavePending} leave · ${k.locationPending} location`} tone={k.devicesPending + k.leavePending + k.locationPending ? "warn" : ""} />
        <Stat label="Webhooks delivered" value={wh.delivered} sub={wh.enabled ? `${wh.failed} failed · ${wh.retried} retried` : "no webhook URL set"} tone={wh.failed ? "bad" : ""} />
      </div>

      <div className="grid g-main" style={{ marginTop: 16 }}>
        <div className="col gap-16">
          <Card title="Scheduled jobs" sub={jobsFailing ? `${jobsFailing} failing` : "All jobs ran without errors"}>
            {jobs.length === 0 ? <p className="muted" style={{ padding: "0 16px 16px" }}>No job has run yet. They start a minute after the server.</p> : (
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Job</th><th>Last run</th><th>Result</th><th /></tr></thead>
                  <tbody>
                    {jobs.map(([name, j]) => (
                      <tr key={name}>
                        <td>{JOB_NAMES[name] ?? name}</td>
                        <td>{fmtDateTime(j.lastRun)}</td>
                        <td className="muted">{j.result}</td>
                        <td><Pill tone={j.ok ? "good" : "bad"}>{j.ok ? "OK" : "Failed"}</Pill></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Webhook deliveries" sub={wh.enabled ? wh.targets.join(", ") : "Set SYNQ_WEBHOOK_URL to send events to your product"}>
            {wh.recent.length === 0 ? <p className="muted" style={{ padding: "0 16px 16px" }}>Nothing sent yet.</p> : (
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Event</th><th>When</th><th>Tries</th><th>Answer</th></tr></thead>
                  <tbody>
                    {wh.recent.map((d) => (
                      <tr key={`${d.eventId}-${d.url}`}>
                        <td><code>{d.type}</code></td>
                        <td>{fmtDateTime(d.at)}</td>
                        <td>{d.attempts}</td>
                        <td>
                          <Pill tone={d.status === "delivered" ? "good" : d.status === "retrying" ? "warn" : "bad"}>
                            {d.status === "delivered" ? `Delivered ${d.httpStatus ?? ""}` : d.status === "retrying" ? "Retrying" : "Failed"}
                          </Pill>
                          {d.error && <div className="muted" style={{ fontSize: 12 }}>{d.error}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="col gap-16">
          <Card title="Server" pad>
            <dl className="kv">
              <dt>Up for</dt><dd>{fmtUptime(s.uptimeSec)}</dd>
              <dt>Data version</dt><dd>{s.version}</dd>
              <dt>Database</dt><dd>{fmtBytes(s.db.bytes)}</dd>
              <dt>Memory</dt><dd>{s.memoryMb} MB</dd>
              <dt>Node</dt><dd>{s.node}</dd>
              <dt>Time zone</dt><dd>{s.timezone}</dd>
              <dt>Last backup</dt>
              <dd>
                {s.lastBackup ? fmtDateTime(s.lastBackup.at) : "None yet"}{" "}
                {backupAgeH !== null && backupAgeH > 26 && <Pill tone="warn">over a day old</Pill>}
              </dd>
            </dl>
          </Card>

          <Card title="Connect your product" pad>
            <div className="col">
              <div className="row"><Icon name={s.integration.tokenSet ? "check" : "x"} size={16} /> Integration token {s.integration.tokenSet ? "set" : "missing"}</div>
              <div className="row"><Icon name={wh.enabled ? "check" : "x"} size={16} /> Webhooks {wh.enabled ? `to ${wh.targets.length} URL${wh.targets.length === 1 ? "" : "s"}` : "off"}</div>
              <div className="row"><Icon name="info" size={16} /> Last event #{s.integration.lastEventSeq}</div>
              <div className="row"><Icon name="chart" size={16} /> Metrics {s.integration.metricsPublic ? "public" : "need the token"}</div>
              {s.integration.embedOrigins.length > 0 && <div className="row"><Icon name="shield" size={16} /> Can be embedded by {s.integration.embedOrigins.join(", ")}</div>}
              <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>Your product's backend calls (bearer token):</div>
              <code style={{ fontSize: 12, wordBreak: "break-all" }}>{base}/api/v1/integration</code>
              <div className="muted" style={{ fontSize: 13 }}>Prometheus / uptime checks:</div>
              <code style={{ fontSize: 12, wordBreak: "break-all" }}>{base}/metrics</code>
              <code style={{ fontSize: 12, wordBreak: "break-all" }}>{base}/api/health</code>
              <a className="muted" style={{ fontSize: 13 }} href="https://github.com/ProBob-code/SYNQ/blob/main/docs/integrate.md" target="_blank" rel="noreferrer">How to add SYNQ to your product →</a>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
