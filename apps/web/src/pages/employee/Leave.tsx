import { describeDates, empName, leaveBalances, leaveType, previewLeave } from "@synq/engine";
import { api } from "../../demo/api";
import { useState } from "react";
import { addDays, fmtDate, fmtDateTime, ymd } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { Card, Field, Notice, PageHead, Pill, useAction } from "../../components/ui";

const STATUS_TONE = { pending: "warn", approved: "good", rejected: "bad", cancelled: "" } as const;

export default function Leave() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(30_000);
  const today = ymd(now);
  const [typeId, setTypeId] = useState("pl");
  const [from, setFrom] = useState(addDays(today, 7));
  const [to, setTo] = useState(addDays(today, 7));
  const [half, setHalf] = useState(false);
  const [note, setNote] = useState("");
  const act = useAction();
  const pv = previewLeave(user.id, typeId, from, to, half, now);
  const t = leaveType(db, typeId);
  const mine = db.leaveRequests.filter((r) => r.employeeId === user.id).sort((a, b) => b.createdAt - a.createdAt);
  const [showLedger, setShowLedger] = useState<string | null>(null);

  return (
    <>
      <PageHead title="Leave" sub="Pick a type and dates; you see the balance before and after. Leave counts working days using your office's holiday calendar." />
      <div className="grid g4">
        {leaveBalances(db, user.id).filter((b) => b.type.annualQuota !== 0 || b.balance).map((b) => (
          <div className="card stat" key={b.type.id} style={{ cursor: "pointer" }} onClick={() => setShowLedger(showLedger === b.type.id ? null : b.type.id)}>
            <div className="label row"><span className="dot" style={{ background: b.type.color }} />{b.type.name}</div>
            <div className="value">{b.balance}</div>
            <div className="sub">{b.pending ? `${b.pending} pending · ` : ""}{b.usedThisYear} used this year · see ledger</div>
          </div>
        ))}
      </div>
      {showLedger && (
        <div className="mt-16">
          <Card title={`${leaveType(db, showLedger).name} — ledger`} sub="Balances are a ledger, not a number: every change is a line; nothing is edited or deleted.">
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>When</th><th>What</th><th>Note</th><th className="num">Days</th><th className="num">Running</th></tr></thead>
                <tbody>
                  {(() => {
                    let run = 0;
                    return db.ledger.filter((l) => l.employeeId === user.id && l.typeId === showLedger).sort((a, b) => a.at - b.at).map((l) => {
                      run = Math.round((run + l.days) * 100) / 100;
                      return <tr key={l.id}><td className="nowrap">{fmtDate(ymd(l.at))}</td><td><Pill>{l.reason}</Pill></td><td className="muted">{l.note}</td><td className="num">{l.days > 0 ? `+${l.days}` : l.days}</td><td className="num"><b>{run}</b></td></tr>;
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
      <div className="grid g-main mt-16">
        <Card title="My requests">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Type</th><th>Dates</th><th className="num">Days</th><th>Status</th><th /></tr></thead>
              <tbody>
                {mine.length === 0 && <tr><td colSpan={5} className="muted">No requests yet.</td></tr>}
                {mine.map((r) => (
                  <tr key={r.id}>
                    <td><span className="row"><span className="dot" style={{ background: leaveType(db, r.typeId).color }} />{leaveType(db, r.typeId).code}</span></td>
                    <td>{describeDates(r.from, r.to, r.halfDay)}{r.note && <div className="tiny muted">{r.note}</div>}</td>
                    <td className="num">{r.days}</td>
                    <td>
                      <Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill>
                      {r.decidedBy && <div className="tiny muted">{empName(db, r.decidedBy)}{r.decisionReason ? ` — ${r.decisionReason}` : ""}</div>}
                      {r.escalatedTo && r.status === "pending" && <div className="tiny muted">Waited 48 h → sent to {empName(db, r.escalatedTo)}</div>}
                    </td>
                    <td className="right">{(r.status === "pending" || (r.status === "approved" && r.from > today)) && <button className="btn sm" onClick={() => act.run(() => api.cancelLeave(r.id), "Cancelled.")}>Cancel</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Apply">
          <div className="card-body col gap-12">
            <Field label="Type">
              <select className="input" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                {db.leaveTypes.map((x) => <option key={x.id} value={x.id}>{x.name}{x.paid ? "" : " (unpaid)"}</option>)}
              </select>
            </Field>
            <p className="tiny muted">{t.rule} · approved by {t.approval === "hr" ? "HR" : t.approval === "manager-after" ? "your manager, after the fact" : "your manager"}</p>
            <div className="grid g2">
              <Field label="From"><input className="input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to || half) setTo(e.target.value); }} /></Field>
              <Field label="To"><input className="input" type="date" value={to} disabled={half} onChange={(e) => setTo(e.target.value)} /></Field>
            </div>
            <label className="check"><input type="checkbox" checked={half} onChange={(e) => { setHalf(e.target.checked); setTo(from); }} /> Half day (target becomes 4 h)</label>
            <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.code === "BL" ? "No reason needed" : ""} /></Field>
            <div className="card" style={{ background: "var(--surface-2)", boxShadow: "none" }}>
              <div className="card-body row between">
                <div><div className="tiny muted">Working days</div><b style={{ fontSize: 18 }}>{pv.days}</b></div>
                {pv.after !== null ? (<>
                  <div><div className="tiny muted">Balance now</div><b style={{ fontSize: 18 }}>{pv.before}</b></div>
                  <div><div className="tiny muted">After</div><b style={{ fontSize: 18, color: pv.after < 0 ? "var(--bad)" : undefined }}>{pv.after}</b></div>
                </>) : <div className="small muted">{t.isLeave ? "No quota for this type" : "Not leave — counts as present"}</div>}
              </div>
            </div>
            {pv.needsCert && <Notice tone="warn">A medical certificate is needed for more than {t.certificateAfterDays} days.</Notice>}
            {!pv.check.ok && <Notice tone="warn" icon="warn">{pv.check.reason}</Notice>}
            {act.banner}
            <button className="btn primary" disabled={!pv.check.ok} onClick={() => act.run(() => api.requestLeave({ typeId, from, to, halfDay: half, note }), "Sent to your manager.")}>Request {pv.days} day{pv.days === 1 ? "" : "s"}</button>
            <p className="tiny muted">Requested {fmtDateTime(now)}. Unanswered for 48 hours, it goes to your manager's manager.</p>
          </div>
        </Card>
      </div>
    </>
  );
}
