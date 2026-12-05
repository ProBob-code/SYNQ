import { approvedLeaveByDate, emp, holidaySet, punchesOn, team, todayStatus } from "@synq/engine";
import { api } from "../../demo/api";
import { useState } from "react";
import { addDays, breaksOf, fmtClock, fmtDay, fmtHours, isWorkingDay, ymd, onBreakNow } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { DayTimeline, TimelineLegend } from "../../components/Timeline";
import { Card, Field, Modal, Notice, PageHead, Person, Pill, useAction } from "../../components/ui";

export default function TeamToday() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(5000);
  const [date, setDate] = useState(ymd(now));
  const [add, setAdd] = useState<{ employeeId: string; date: string } | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const [excuse, setExcuse] = useState<{ employeeId: string; date: string } | null>(null);
  const act = useAction();
  const people = team(db, user.id);
  const isToday = date === ymd(now);

  // Days that need action across the team (last 10 days).
  const open: { employeeId: string; date: string }[] = [];
  for (const e of people) {
    const hol = holidaySet(db, e.officeId);
    const lv = approvedLeaveByDate(db, e.id);
    for (let d = addDays(ymd(now), -10); d < ymd(now); d = addDays(d, 1)) {
      if (!isWorkingDay(d, hol) || lv.has(d) || punchesOn(db, e.id, d).length) continue;
      if (db.dayFlags.some((f) => f.employeeId === e.id && f.date === d && f.kind === "excused")) continue;
      open.push({ employeeId: e.id, date: d });
    }
  }

  return (
    <>
      <PageHead
        title="Today & corrections"
        sub="The actual day behind the totals: when each person came in, every break, and when they left. Corrections are never silent — each needs a reason and is logged."
        actions={<><button className="btn sm" onClick={() => setDate(addDays(date, -1))}>←</button><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><button className="btn sm" onClick={() => setDate(addDays(date, 1))} disabled={isToday}>→</button></>}
      />
      {act.banner}
      <Card title={`${fmtDay(date)}${isToday ? " — live" : ""}`} actions={<TimelineLegend />}>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th style={{ width: 230 }}>Person</th><th>Day</th><th className="num">Worked</th><th className="num">Breaks</th><th className="num">On premises</th><th /></tr></thead>
            <tbody>
              {people.map((e) => {
                const ps = punchesOn(db, e.id, date);
                const st = todayStatus(db, e.id, isToday ? now : new Date(`${date}T23:59:00`).getTime());
                const br = breaksOf(ps);
                const first = ps.find((p) => p.kind === "in");
                const last = ps[ps.length - 1];
                const span = first ? ((last.kind === "in" && isToday ? now : last.at) - first.at) / 60000 : 0;
                const onBreak = isToday && onBreakNow(ps, now);
                return (
                  <tr key={e.id}>
                    <td>
                      <Person name={e.name} sub={
                        st.leave ? <Pill tone="blue">{st.leave.code}</Pill>
                          : !ps.length ? (isToday ? "Not in" : "No check-ins")
                          : st.open ? <span style={{ color: "var(--good)" }}>In since {fmtClock(st.since!)}</span>
                          : onBreak ? <span style={{ color: "var(--warn)" }}>Out since {fmtClock(last.at)}</span>
                          : `Left ${fmtClock(last.at)}`
                      } />
                    </td>
                    <td style={{ minWidth: 280 }}>{ps.length ? <DayTimeline punches={ps} date={date} nowMs={isToday ? now : undefined} compact /> : <span className="tiny muted">{!e.hasSmartphone ? "No smartphone — add time" : "—"}</span>}</td>
                    <td className="num"><b>{fmtHours(st.workedMin)}</b><div className="tiny muted">of {fmtHours(st.targetMin)}</div></td>
                    <td className="num"><span style={{ color: br.reduce((a, b) => a + b.min, 0) > 75 ? "var(--warn)" : undefined }}>{fmtHours(br.reduce((a, b) => a + b.min, 0))}</span><div className="tiny muted">{br.length} break{br.length === 1 ? "" : "s"}</div></td>
                    <td className="num">{span ? fmtHours(span) : "—"}</td>
                    <td className="right nowrap">
                      <button className="btn sm" onClick={() => setAdd({ employeeId: e.id, date })}>Add time</button>
                      {ps.length > 0 && <button className="btn sm ghost" onClick={() => setVoiding(e.id)}>Check-ins</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid g2 mt-16">
        <Card title="Days that need action" sub="Working days with no check-in and no leave. After 3 working days they become Absent (1 day LOP) unless you act.">
          <div className="list">
            {open.length === 0 && <div className="empty">Nothing open.</div>}
            {open.map((o) => (
              <div className="li" key={`${o.employeeId}${o.date}`}>
                <span className="grow"><b>{emp(db, o.employeeId)!.name}</b> · {fmtDay(o.date)}</span>
                <button className="btn sm" onClick={() => setAdd(o)}>Add time</button>
                <button className="btn sm ghost" onClick={() => setExcuse(o)}>Excuse</button>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Team phones" sub="Phones are registered by the IT admin. You can remove a lost one.">
          <div className="list">
            {people.map((e) => {
              const d = db.devices.find((x) => x.employeeId === e.id && !x.revokedAt);
              return (
                <div className="li" key={e.id}>
                  <span className="grow">{e.name}</span>
                  {d ? <><span className="small muted">{d.label}</span><button className="btn sm danger" onClick={() => { const r = prompt(`Why remove ${e.name}'s ${d.label}?`, "Lost phone"); if (r) act.run(() => api.revokePhone(d.id, r), "Removed. The admin registers the new phone."); }}>Remove</button></>
                    : <Pill tone="warn">{e.hasSmartphone ? "Not registered" : "No smartphone"}</Pill>}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {add && <AddTimeModal {...add} onClose={() => setAdd(null)} />}
      {excuse && <ExcuseModal {...excuse} onClose={() => setExcuse(null)} />}
      {voiding && (
        <Modal title={`${emp(db, voiding)!.name} — check-ins on ${fmtDay(date)}`} onClose={() => setVoiding(null)}>
          <Notice icon="info">Check-ins are never edited or deleted. Voiding keeps the row, marks it void, and records who and why.</Notice>
          {act.banner}
          <div className="list">
            {db.punches.filter((p) => p.employeeId === voiding && ymd(p.at) === date).sort((a, b) => a.at - b.at).map((p) => (
              <div className="li" key={p.id} style={{ padding: "8px 0" }}>
                <span className="grow" style={{ textDecoration: p.voidedAt ? "line-through" : undefined }}>{p.kind.toUpperCase()} {fmtClock(p.at)} · {p.source}{p.reason ? ` — ${p.reason}` : ""}</span>
                {p.voidedAt ? <Pill>void: {p.voidReason}</Pill> : <button className="btn sm danger" onClick={() => { const r = prompt("Reason for voiding this check-in?"); if (r) act.run(() => api.voidPunch(p.id, r), "Voided."); }}>Void</button>}
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

function AddTimeModal({ employeeId, date, onClose }: { employeeId: string; date: string; onClose: () => void }) {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const [inT, setIn] = useState("09:00");
  const [outT, setOut] = useState("17:30");
  const [reason, setReason] = useState(emp(db, employeeId)?.hasSmartphone ? "" : "No smartphone — time from the visitor register");
  const act = useAction();
  return (
    <Modal title={`Add time — ${emp(db, employeeId)!.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { const r = await act.run(() => api.addTime(employeeId, date, inT, outT, reason)); if (r) { if (r === "adjustment") alert("That month is locked — this went in as an adjustment line in the current month."); onClose(); } }}>Add</button></>}>
      <p className="small muted">{fmtDay(date)}. Recorded as a manager correction with your name and the reason — never silently.</p>
      <div className="grid g2">
        <Field label="In"><input className="input" type="time" value={inT} onChange={(e) => setIn(e.target.value)} /></Field>
        <Field label="Out"><input className="input" type="time" value={outT} onChange={(e) => setOut(e.target.value)} /></Field>
      </div>
      <Field label="Reason (required)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Tablet was down, client visit…" /></Field>
      {act.banner}
    </Modal>
  );
}

function ExcuseModal({ employeeId, date, onClose }: { employeeId: string; date: string; onClose: () => void }) {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <Modal title={`Excuse ${fmtDay(date)} — ${emp(db, employeeId)!.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { if ((await act.run(() => api.excuseDay(employeeId, date, reason).then(() => true))) === true) onClose(); }}>Excuse — no LOP</button></>}>
      <Field label="Reason (required)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="System outage, approved errand…" /></Field>
      {act.banner}
    </Modal>
  );
}
