import { closeMonth, effectiveLop, emp, empName, monthFor, sheetRecord } from "@synq/engine";
import { api, downloadSapFile } from "../../demo/api";
import { useState } from "react";
import { fmtDate, fmtDateTime, fmtDay, fmtHours, fmtMonth, monthOf, RULES, ymd } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { getMode, pilotMe } from "../../demo/db";
import { MonthPicker } from "../../components/MonthView";
import { Card, Field, Icon, Notice, PageHead, Person, Pill, SheetPill, SHEET_STATUS, useAction } from "../../components/ui";
import type { SheetStatus } from "@synq/core";


export function MonthClose() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const today = ymd(now);
  const { month: closing, workingDay } = closeMonth(db, now);
  const [month, setMonth] = useState(closing);
  const act = useAction();
  const people = db.employees.filter((e) => e.active);
  const rows = people.map((e) => ({ e, s: sheetRecord(db, e.id, month), r: monthFor(db, e.id, month, now) }));
  const count = (st: SheetStatus) => rows.filter((x) => x.s.status === st).length;
  const adj = db.adjustments.filter((a) => a.inMonth === monthOf(today));
  const fileOnly = getMode() === "pilot" && pilotMe()?.config.sapMode !== "simulated";

  return (
    <>
      <PageHead
        title="Month close"
        sub="Employees review on working days 1–3, managers approve on 4–5, HR locks on day 6, then the system sends attendance, leave and LOP to SAP. Locked months never change."
        actions={<>
          <MonthPicker value={month} onChange={setMonth} today={today} />
          <button className="btn" onClick={() => downloadSapFile(month)}><Icon name="download" size={16} /> SAP upload file</button>
          <button className="btn primary" disabled={!count("approved")} onClick={() => act.run(() => api.lockMonth(month), (n) => `Locked ${n} month(s). Hours flow into the skill map.`)}><Icon name="lock" size={16} /> Lock {count("approved")} approved</button>
          {!fileOnly && <button className="btn good" disabled={!count("locked")} onClick={() => act.run(() => api.sendToSap(month), (o) => `SAP: ${o.accepted} accepted, ${o.rejected} rejected${o.skipped ? `, ${o.skipped} already posted` : ""}.`)}><Icon name="send" size={16} /> Send {count("locked")} to SAP</button>}
        </>}
      />
      {act.banner}
      {fileOnly && count("locked") > 0 && (
        <div className="card card-pad col gap-8 mt-8">
          <b>{count("locked")} locked month(s) ready for SAP</b>
          <p className="small muted">The SAP connection is not set up yet (decision 1). 1 · Download the SAP upload file. 2 · Upload it in SAP. 3 · Record SAP's reference here — each person's month is then marked as sent and can never be posted twice.</p>
          <MarkUploaded month={month} />
        </div>
      )}
      {month === closing && <Notice icon="info">Today is working day {workingDay} of the {fmtMonth(month)} close.{workingDay < RULES.lockWorkingDay ? ` Locking is normally on day ${RULES.lockWorkingDay}; the demo lets you lock any approved month now.` : ""}</Notice>}
      <div className="grid g4 mt-16" style={{ gridTemplateColumns: "repeat(5, minmax(0,1fr))" }}>
        {(["open", "submitted", "approved", "locked", "sent"] as SheetStatus[]).map((st) => (
          <div key={st} className="card stat"><div className="label">{SHEET_STATUS[st].label}</div><div className="value">{count(st)}</div><div className="sub">of {rows.length}</div></div>
        ))}
      </div>
      <div className="mt-16">
        <Card title={`${fmtMonth(month)} · everyone`}>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Manager</th><th>Status</th><th className="num">Worked</th><th className="num">Breaks</th><th className="num">Leave</th><th className="num">LOP</th><th>SAP</th></tr></thead>
              <tbody>
                {rows.map(({ e, s, r }) => {
                  const log = db.sapLog.find((l) => l.employeeId === e.id && l.month === month);
                  return (
                    <tr key={e.id}>
                      <td><Person name={e.name} sub={`${e.code} · SAP ${e.sapPernr}`} /></td>
                      <td className="small">{empName(db, e.managerId)}</td>
                      <td><SheetPill status={s.status} /></td>
                      <td className="num">{fmtHours(s.snapshot?.workedMin ?? r.totals.workedMin)}</td>
                      <td className="num muted">{fmtHours(r.totals.breakMin)}</td>
                      <td className="num">{r.totals.leaveDays || "—"}</td>
                      <td className="num">{effectiveLop(s, r) || "—"}</td>
                      <td>{log ? <Pill tone={log.status === "accepted" ? "good" : "bad"}>{log.status === "accepted" ? `doc ${log.sapDocNo}` : "rejected"}</Pill> : <span className="muted small">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <div className="mt-16">
        <Card title="Late corrections carried into this month" sub="A correction after the lock is never an edit: it becomes an adjustment line here, pointing at the day it corrects.">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Corrects</th><th className="num">Time</th><th>Reason</th><th>By</th></tr></thead>
              <tbody>
                {adj.length === 0 && <tr><td colSpan={5} className="muted">None. (A manager adding time to a locked month creates one.)</td></tr>}
                {adj.map((a) => <tr key={a.id}><td>{empName(db, a.employeeId)}</td><td>{fmtDay(a.forDate)}</td><td className="num">+{fmtHours(a.minutes)}</td><td>{a.reason}</td><td className="small muted">{empName(db, a.by)} · {fmtDateTime(a.at)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}

export function SapSync() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const act = useAction();
  const accepted = new Set(db.sapLog.filter((l) => l.status === "accepted").map((l) => l.sendKey));
  const rejected = db.sapLog.filter((l) => l.status === "rejected" && !accepted.has(l.sendKey));
  return (
    <>
      <PageHead title="SAP sync" sub="Every send is logged: when, who triggered it, what was sent, and SAP's answer. Each employee-month has one send key, so a retry after a timeout can never post twice." />
      {act.banner}
      {rejected.length > 0 && (
        <Card title={`Rejected by SAP · ${rejected.length}`} sub="In plain words, not in a log file.">
          <div className="list">
            {rejected.map((l) => (
              <div className="li" key={l.id} style={{ alignItems: "flex-start" }}>
                <Icon name="warn" />
                <div className="grow"><b>{empName(db, l.employeeId)} · {fmtMonth(l.month)}</b><p className="small">{l.response}</p><span className="tiny muted mono">send key {l.sendKey}</span></div>
                <button className="btn sm primary" onClick={() => act.run(async () => { await api.markSapFixed(l.employeeId, l.month); return api.sendToSap(l.month); }, (o) => `Resent: ${o.accepted} accepted, ${o.rejected} rejected.`)}>Fixed — resend</button>
              </div>
            ))}
          </div>
        </Card>
      )}
      <div className="mt-16">
        <Card title="Send log" sub="Connection: SAP-format file now; SuccessFactors OData or ECC/S4 infotypes 2001/2002 once the SAP team confirms (decision 1).">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Sent</th><th>Person</th><th>Month</th><th>Send key</th><th className="num">Rows</th><th>Payload</th><th>Answer</th><th>By</th></tr></thead>
              <tbody>
                {db.sapLog.slice(0, 80).map((l) => (
                  <tr key={l.id}>
                    <td className="nowrap small">{fmtDateTime(l.sentAt)}</td>
                    <td>{empName(db, l.employeeId)}</td>
                    <td>{fmtMonth(l.month)}</td>
                    <td className="mono">{l.sendKey}</td>
                    <td className="num">{l.rows}</td>
                    <td className="mono muted">{l.payloadHash}</td>
                    <td>{l.status === "accepted" ? <Pill tone="good">accepted · {l.sapDocNo}</Pill> : <Pill tone="bad">rejected</Pill>}</td>
                    <td className="small muted">{l.triggeredBy === "system" ? "system" : empName(db, l.triggeredBy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}

export function LeaveTypes() {
  const db = useDb();
  const { user } = useSession();
  const act = useAction();
  return (
    <>
      <PageHead title="Leave types" sub="Set by HR here, not written into the code — a policy change is a settings change. Quotas are examples to replace with company policy." />
      {act.banner}
      <Card>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Type</th><th>Paid</th><th>When it can be applied</th><th>Notice (days)</th><th>After (days)</th><th>Approval</th><th>Quota / year</th><th>SAP code</th></tr></thead>
            <tbody>
              {db.leaveTypes.map((t) => (
                <tr key={t.id}>
                  <td><span className="row"><span className="dot" style={{ background: t.color }} /><b>{t.name}</b> <span className="muted">{t.code}</span></span></td>
                  <td>{t.isLeave ? (t.paid ? "Yes" : "No") : "Not leave"}</td>
                  <td className="small muted" style={{ maxWidth: 260 }}>{t.rule}</td>
                  <td><input className="input" style={{ width: 64 }} type="number" min="0" value={t.applyBeforeDays} onChange={(e) => act.run(() => api.updateLeaveType(t.id, { applyBeforeDays: Number(e.target.value) }))} /></td>
                  <td><input className="input" style={{ width: 64 }} type="number" min="0" value={t.applyAfterDays} onChange={(e) => act.run(() => api.updateLeaveType(t.id, { applyAfterDays: Number(e.target.value) }))} /></td>
                  <td>
                    <select className="input" value={t.approval} onChange={(e) => act.run(() => api.updateLeaveType(t.id, { approval: e.target.value as typeof t.approval }))}>
                      <option value="manager">Manager</option><option value="manager-after">Manager, after the fact</option><option value="hr">HR</option>
                    </select>
                  </td>
                  <td>{t.annualQuota === null ? <span className="muted">per policy</span> : <input className="input" style={{ width: 70 }} type="number" min="0" value={t.annualQuota} onChange={(e) => act.run(() => api.updateLeaveType(t.id, { annualQuota: Number(e.target.value) }))} />}</td>
                  <td><input className="input mono" style={{ width: 80 }} value={t.sapCode} onChange={(e) => act.run(() => api.updateLeaveType(t.id, { sapCode: e.target.value }))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export function Holidays() {
  const db = useDb();
  const { user } = useSession();
  const [office, setOffice] = useState(db.offices[0].id);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const act = useAction();
  const list = db.holidays.filter((h) => h.officeId === office).sort((a, b) => a.date.localeCompare(b.date));
  return (
    <>
      <PageHead title="Holidays" sub="Each office has its own calendar. A holiday makes the day's target 0, and leave never counts it." actions={<select className="input" value={office} onChange={(e) => setOffice(e.target.value)}>{db.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>} />
      {act.banner}
      <div className="grid g-main">
        <Card title={db.offices.find((o) => o.id === office)!.name}>
          <div className="list">
            {list.map((h) => (
              <div className="li" key={h.date}><b style={{ width: 120 }}>{fmtDate(h.date)}</b><span className="grow">{h.name}</span><button className="btn sm ghost" onClick={() => act.run(() => api.removeHoliday(office, h.date))}>Remove</button></div>
            ))}
          </div>
        </Card>
        <Card title="Add a holiday">
          <div className="card-body col gap-12">
            <Field label="Date"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <button className="btn primary" onClick={() => act.run(() => { api.addHoliday(office, date, name); setName(""); }, "Added.")}>Add</button>
          </div>
        </Card>
      </div>
    </>
  );
}

export { emp };

// ───────────── Opening leave balances ─────────────

export function LeaveBalances() {
  const db = useDb();
  const act = useAction();
  const [q, setQ] = useState("");
  const types = db.leaveTypes.filter((t) => t.isLeave && t.annualQuota !== null);
  const people = db.employees.filter((e) => e.active && `${e.name} ${e.code}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const bal = (employeeId: string, typeId: string) => Math.round(db.ledger.filter((l) => l.employeeId === employeeId && l.typeId === typeId).reduce((t, l) => t + l.days, 0) * 100) / 100;
  const [edit, setEdit] = useState<Record<string, string>>({});
  const key = (e: string, t: string) => `${e}|${t}`;
  const save = async (employeeId: string, typeId: string) => {
    const v = edit[key(employeeId, typeId)];
    if (v === undefined || v === "") return;
    const r = await act.run(() => api.setOpeningBalance(employeeId, typeId, Number(v)), `${empName(db, employeeId)}: balance set to ${v}.`);
    if (r !== undefined) setEdit((x) => { const n = { ...x }; delete n[key(employeeId, typeId)]; return n; });
  };
  return (
    <>
      <PageHead title="Leave balances" sub="Enter each person's balance on the day the pilot starts, from HR's current records. Each change is a ledger line with your name — nothing is overwritten. Monthly accruals (e.g. PL +1.5) are added automatically on the 1st." actions={<input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />} />
      {act.banner}
      <Card>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Person</th>{types.map((t) => <th key={t.id} className="num">{t.code}</th>)}</tr></thead>
            <tbody>
              {people.map((e) => (
                <tr key={e.id}>
                  <td><Person name={e.name} sub={e.code} /></td>
                  {types.map((t) => (
                    <td key={t.id} className="num">
                      <input className="input num" style={{ width: 78 }} type="number" step="0.5" min="0"
                        value={edit[key(e.id, t.id)] ?? String(bal(e.id, t.id))}
                        onChange={(x) => setEdit({ ...edit, [key(e.id, t.id)]: x.target.value })}
                        onBlur={() => save(e.id, t.id)}
                        onKeyDown={(x) => { if (x.key === "Enter") (x.target as HTMLInputElement).blur(); }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function MarkUploaded({ month }: { month: string }) {
  const [ref, setRef] = useState("");
  const act = useAction();
  return (
    <div className="col gap-8">
      <div className="row wrap">
        <input className="input" style={{ width: 260 }} placeholder="SAP upload reference (batch / session)" value={ref} onChange={(e) => setRef(e.target.value)} />
        <button className="btn good" onClick={() => act.run(() => api.markSapUploaded(month, ref), (n) => `Recorded: ${n} month(s) uploaded to SAP.`)}><Icon name="check" size={16} /> Mark as uploaded</button>
      </div>
      {act.banner}
    </div>
  );
}
