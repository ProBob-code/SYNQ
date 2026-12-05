import { closeMonth, effectiveLop, empName, monthFor, project, sheetRecord, splitFor } from "@synq/engine";
import { api } from "../../demo/api";
import { useState } from "react";
import { Link } from "react-router-dom";
import { fmtDay, fmtMonth, monthOf, ymd } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { DayDetail, MonthCalendar, MonthPicker, StatusFlow, TotalsRow } from "../../components/MonthView";
import { Card, Icon, Notice, PageHead, SheetPill, SplitBar, useAction } from "../../components/ui";
import { downloadMonthExcel } from "../../excel";

export default function MyMonth() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const today = ymd(now);
  const { month: closing, workingDay } = closeMonth(db, now, user.officeId);
  const inClose = workingDay <= 6 && sheetRecord(db, user.id, closing).status !== "sent";
  const [month, setMonth] = useState(inClose ? closing : monthOf(today));
  const r = monthFor(db, user.id, month, now);
  const sheet = sheetRecord(db, user.id, month);
  const [sel, setSel] = useState<string | undefined>();
  const day = r.days.find((d) => d.date === sel);
  const act = useAction();
  const openBack = sheet.sentBack.filter((b) => !b.resolvedAt);
  const pname = (id: string) => project(db, id)?.name.replace("Project ", "") ?? id;
  const ended = month < monthOf(today);

  return (
    <>
      <PageHead
        title="My month"
        sub="Your timesheet, filled from your check-ins, leave and holidays. Check it, fix what is open, then submit."
        actions={<><MonthPicker value={month} onChange={(m) => { setMonth(m); setSel(undefined); }} today={today} /><button className="btn" onClick={() => downloadMonthExcel(db, [user.id], month, now, user.code)}><Icon name="download" size={16} /> Excel</button><SheetPill status={sheet.status} /></>}
      />
      <div className="col gap-16">
        <StatusFlow status={sheet.status} />
        {act.banner}
        {openBack.length > 0 && (
          <Notice tone="warn" icon="warn">
            <b>{empName(db, openBack[0].by)} sent back {openBack.length} day(s):</b> {openBack.map((b) => `${fmtDay(b.date)} — ${b.reason}`).join("; ")}. Fix them and submit again; the rest of the month stays as it is.
          </Notice>
        )}
        {ended && sheet.status === "open" && (
          <Notice icon="info">
            {fmtMonth(month)} has ended. Review it by working day 3 — unsubmitted months submit themselves at the end of day 3.
            {r.totals.unaccountedDays > 0 && <> <b>{r.totals.unaccountedDays} day(s) need action first.</b> <Link to="/me/leave">Apply leave</Link> or ask your manager to add your time.</>}
          </Notice>
        )}
        <TotalsRow r={r} lop={effectiveLop(sheet, r)} />
        {sheet.lopOverride && <Notice icon="info">Your manager set LOP to {sheet.lopOverride.days} day(s): {sheet.lopOverride.reason}</Notice>}
        <div className="grid g-main">
          <Card title={fmtMonth(month)} sub="Click a day for its check-ins. ⚑ = left without checking out." actions={ended && sheet.status === "open" ? <button className="btn primary" onClick={() => act.run(() => api.submitMonth(month), "Submitted. Your manager approves it on working days 4–5.")}>Submit month</button> : undefined}>
            <div className="card-body"><MonthCalendar result={r} selected={sel} onSelect={setSel} sentBack={openBack.map((b) => b.date)} /></div>
          </Card>
          <Card title={day ? "Day" : "Pick a day"}>
            <div className="card-body col gap-12">
              {!day && <p className="muted small">Select a day in the calendar to see its check-ins, hours and project split.</p>}
              {day && <DayDetail d={day} />}
              {day && day.workedMin > 0 && (
                <div className="col gap-8">
                  <div className="divider" />
                  <b className="small">Project split</b>
                  <SplitBar parts={splitFor(db, user.id, day.date).split} names={pname} />
                  {sheet.status === "open" && (
                    <div className="row wrap">
                      <button className="btn sm" onClick={() => act.run(() => api.setDaySplit(day.date, null))}>Usual</button>
                      {db.projects.map((p) => <button key={p.id} className="btn sm" onClick={() => act.run(() => api.setDaySplit(day.date, [{ projectId: p.id, pct: 100 }]), `${fmtDay(day.date)} → ${p.name}`)}>All {pname(p.id)}</button>)}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
