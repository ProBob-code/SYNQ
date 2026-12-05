import { closeMonth, effectiveLop, emp, monthFor, sheetRecord, team } from "@synq/engine";
import { api } from "../../demo/api";
import { useState } from "react";
import { downloadMonthExcel } from "../../excel";
import { Icon } from "../../components/ui";
import { fmtDay, fmtHours, fmtMonth, monthOf, RULES, ymd } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { DayDetail, MonthCalendar, MonthPicker } from "../../components/MonthView";
import { Card, Field, Modal, Notice, PageHead, Person, Pill, SheetPill, useAction } from "../../components/ui";

export default function TeamMonth() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const today = ymd(now);
  const { month: closing, workingDay } = closeMonth(db, now, user.officeId);
  const [month, setMonth] = useState(workingDay <= RULES.lockWorkingDay ? closing : monthOf(today));
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const people = team(db, user.id);
  const rows = people.map((e) => {
    const r = monthFor(db, e.id, month, now);
    const s = sheetRecord(db, e.id, month);
    const flags = r.totals.unaccountedDays + r.totals.absentDays + (r.totals.noExitScans > RULES.noExitScanFlagAfter ? 1 : 0);
    return { e, r, s, flags, lop: effectiveLop(s, r) };
  });
  const clean = rows.filter((x) => x.s.status === "submitted" && x.flags === 0 && x.lop === 0);
  const ended = month < monthOf(today);

  return (
    <>
      <PageHead
        title="Month approval"
        sub="One screen per month: each person's hours, breaks, leave, short days and flags. Approve in one click, or send specific days back with a reason. Nothing reaches SAP unapproved."
        actions={<>
          <MonthPicker value={month} onChange={setMonth} today={today} />
          <button className="btn" onClick={() => downloadMonthExcel(db, people.map((e) => e.id), month, now, "team")}><Icon name="download" size={16} /> Export to Excel</button>
          <button className="btn primary" disabled={!clean.length} onClick={() => act.run(() => api.approveMonth(clean.map((x) => x.e.id), month), (n) => `Approved ${n} month(s).`)}>Approve {clean.length} clean month{clean.length === 1 ? "" : "s"}</button>
        </>}
      />
      {act.banner}
      {ended && workingDay <= RULES.lockWorkingDay && month === closing && <Notice icon="info">Working day {workingDay} of the close: employees review days 1–3, you approve on days 4–5, HR locks on day 6.</Notice>}
      <div className="mt-16">
        <Card title={`${fmtMonth(month)} · ${people.length} people`} sub="Hours count only time checked in. Breaks are the time between checking out and back in, when under 4 hours.">
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr><th>Person</th><th>Status</th><th className="num">Worked</th><th className="num">Planned</th><th className="num">Breaks / day</th><th className="num">Owed / in hand</th><th className="num">LOP</th><th>Flags</th><th /></tr>
              </thead>
              <tbody>
                {rows.map(({ e, r, s, lop }) => {
                  const t = r.totals;
                  const avgBreak = t.daysWorked ? t.breakMin / t.daysWorked : 0;
                  return (
                    <tr key={e.id} className="click" onClick={() => setOpen(e.id)}>
                      <td><Person name={e.name} sub={e.title} /></td>
                      <td><SheetPill status={s.status} />{s.autoSubmitted && <div className="tiny muted">auto-submitted</div>}{s.sentBack.some((b) => !b.resolvedAt) && <div className="tiny" style={{ color: "var(--warn)" }}>days sent back</div>}</td>
                      <td className="num">{fmtHours(t.workedMin)}</td>
                      <td className="num muted">{fmtHours(t.plannedMin)}</td>
                      <td className="num"><span style={{ color: avgBreak > 75 ? "var(--warn)" : undefined, fontWeight: avgBreak > 75 ? 650 : undefined }}>{fmtHours(avgBreak)}</span><div className="tiny muted">{t.daysWorked ? (t.breakCount / t.daysWorked).toFixed(1) : "0"} breaks</div></td>
                      <td className="num">{t.owedMin ? fmtHours(t.owedMin) : t.creditMin ? <span style={{ color: "var(--good)" }}>+{fmtHours(t.creditMin)}</span> : "—"}<div className="tiny muted">+{fmtHours(t.extraMin)} extra</div></td>
                      <td className="num">{lop ? <b style={{ color: "var(--bad)" }}>{lop} d</b> : "—"}{s.lopOverride && <div className="tiny muted">overridden</div>}</td>
                      <td>
                        <div className="row wrap gap-4">
                          {t.absentDays > 0 && <Pill tone="bad">{t.absentDays} absent</Pill>}
                          {t.unaccountedDays > 0 && <Pill tone="warn">{t.unaccountedDays} need action</Pill>}
                          {t.noExitScans > RULES.noExitScanFlagAfter && <Pill tone="warn">{t.noExitScans} no check-out</Pill>}
                          {avgBreak > 75 && <Pill tone="warn">long breaks</Pill>}
                          {t.leaveDays > 0 && <Pill tone="blue">{t.leaveDays} leave</Pill>}
                        </div>
                      </td>
                      <td className="right"><button className="btn sm">Review</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      {open && <ReviewModal employeeId={open} month={month} onClose={() => setOpen(null)} />}
    </>
  );
}

function ReviewModal({ employeeId, month, onClose }: { employeeId: string; month: string; onClose: () => void }) {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const e = emp(db, employeeId)!;
  const r = monthFor(db, employeeId, month, now);
  const s = sheetRecord(db, employeeId, month);
  const [sel, setSel] = useState<string | undefined>();
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [lopDays, setLopDays] = useState(String(effectiveLop(s, r)));
  const [lopReason, setLopReason] = useState("");
  const act = useAction();
  const day = r.days.find((d) => d.date === sel);
  const t = r.totals;
  const editable = s.status === "open" || s.status === "submitted";

  return (
    <Modal wide title={<span className="row"><Person name={e.name} sub={`${fmtMonth(month)} · ${e.code}`} /><SheetPill status={s.status} /></span>} onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn good" disabled={s.status !== "submitted"} onClick={() => act.run(() => api.approveMonth([employeeId], month), "Approved.")}>Approve month</button>
      </>}>
      {act.banner}
      <div className="grid g4">
        <div className="card stat"><div className="label">Worked</div><div className="value" style={{ fontSize: 19 }}>{fmtHours(t.workedMin)}</div><div className="sub">of {fmtHours(t.plannedMin)}</div></div>
        <div className="card stat"><div className="label">Breaks</div><div className="value" style={{ fontSize: 19 }}>{fmtHours(t.breakMin)}</div><div className="sub">{t.breakCount} breaks · {fmtHours(t.daysWorked ? t.breakMin / t.daysWorked : 0)} a day</div></div>
        <div className="card stat"><div className="label">Owed</div><div className="value" style={{ fontSize: 19 }}>{fmtHours(t.owedMin)}</div><div className="sub">{fmtHours(t.shortMin)} short · +{fmtHours(t.extraMin)} extra</div></div>
        <div className="card stat"><div className="label">LOP</div><div className="value" style={{ fontSize: 19 }}>{effectiveLop(s, r)} d</div><div className="sub">{t.absentDays} absent · {t.noExitScans} no check-out</div></div>
      </div>
      <div className="grid g-main">
        <div className="col gap-8">
          <span className="small muted">Click days to inspect; tick them to send back. Dashed = already sent back.</span>
          <MonthCalendar result={r} selected={sel} onSelect={setSel} sentBack={s.sentBack.filter((b) => !b.resolvedAt).map((b) => b.date)} />
        </div>
        <div className="col gap-12">
          {day ? <DayDetail d={day} /> : <p className="small muted">Pick a day.</p>}
          {day && editable && day.state !== "weekend" && day.state !== "future" && (
            <label className="check"><input type="checkbox" checked={picked.includes(day.date)} onChange={(ev) => setPicked(ev.target.checked ? [...picked, day.date] : picked.filter((x) => x !== day.date))} /> Send this day back</label>
          )}
          {editable && (
            <div className="card card-pad col gap-8" style={{ boxShadow: "none" }}>
              <b className="small">Send back {picked.length ? picked.map(fmtDay).join(", ") : "days"}</b>
              <input className="input" placeholder="Reason (required)" value={reason} onChange={(ev) => setReason(ev.target.value)} />
              <button className="btn sm" disabled={!picked.length} onClick={() => act.run(() => { api.sendBack(employeeId, month, picked, reason); setPicked([]); setReason(""); }, "Sent back. The rest of the month stays as it is.")}>Send back</button>
            </div>
          )}
          {editable && (
            <div className="card card-pad col gap-8" style={{ boxShadow: "none" }}>
              <b className="small">LOP before approval</b>
              <span className="tiny muted">Computed: floor(owed / 4 h) × 0.5 + absent days = {t.lopDays}. Overturn it with a reason (outage, approved errand).</span>
              <div className="row">
                <Field label="Days"><input className="input" style={{ width: 80 }} type="number" step="0.5" min="0" value={lopDays} onChange={(ev) => setLopDays(ev.target.value)} /></Field>
                <Field label="Reason"><input className="input" value={lopReason} onChange={(ev) => setLopReason(ev.target.value)} /></Field>
              </div>
              <div className="row">
                <button className="btn sm" onClick={() => act.run(() => api.setLopOverride(employeeId, month, Number(lopDays), lopReason), "LOP updated.")}>Set LOP</button>
                {s.lopOverride && <button className="btn sm ghost" onClick={() => act.run(() => api.setLopOverride(employeeId, month, null, ""), "Back to computed LOP.")}>Use computed</button>}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
