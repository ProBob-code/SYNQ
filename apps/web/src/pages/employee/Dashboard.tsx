// Employee dashboard: how my month is going, at a glance.
import { Link } from "react-router-dom";
import { addMonths, fmtClock, fmtDay, fmtDistance, fmtHours, fmtMonth, monthOf, parseYmd, ymd, workingDaysLeftInMonth, outKind } from "@synq/core";
import { holidaySet, leaveBalances, monthFor, todayStatus } from "@synq/engine";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { ChartFrame, HBars, Legend, PartsBar, REF, SERIES, StackedBars } from "../../components/Charts";
import { Card, DAY_STATE, PageHead, Pill, Stat } from "../../components/ui";

export default function EmployeeDashboard() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(30_000);
  const today = ymd(now);
  const month = monthOf(today);
  const r = monthFor(db, user.id, month, now);
  const t = todayStatus(db, user.id, now);
  const tt = r.totals;
  const done = r.days.filter((d) => d.date < today);
  const plannedSoFar = done.reduce((a, d) => a + d.targetMin, 0);
  const workedSoFar = done.reduce((a, d) => a + d.workedMin, 0);
  const balance = tt.owedMin - tt.creditMin; // + owed, − in hand
  const daysLeft = workingDaysLeftInMonth(today, holidaySet(db, user.officeId)) + (t.working ? 1 : 0);
  const avgBreak = tt.daysWorked ? tt.breakMin / tt.daysWorked : 0;
  const days = r.days.filter((d) => d.state !== "weekend" && d.state !== "future" && (d.date <= today));
  const counts = {
    present: r.days.filter((d) => d.state === "present" || d.state === "remote" || (d.state === "today" && d.workedMin > 0)).length,
    leave: r.days.filter((d) => d.state === "leave").length,
    holiday: r.days.filter((d) => d.state === "holiday").length,
    absent: tt.absentDays,
    unaccounted: tt.unaccountedDays,
  };
  // Months since this person's first recorded hours (no empty months from before the system).
  const firstPunch = db.punches.filter((p) => p.employeeId === user.id).reduce((m, p) => Math.min(m, p.at), Infinity);
  const firstMonth = Number.isFinite(firstPunch) ? monthOf(ymd(firstPunch)) : month;
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).filter((m) => m >= firstMonth);
  const trend = months.map((m) => {
    const x = monthFor(db, user.id, m, now);
    return { key: m, label: fmtMonth(m).slice(0, 3), sub: fmtMonth(m), worked: x.totals.workedMin, planned: m === month ? plannedSoFar : x.totals.plannedMin };
  });
  const scans = db.punches.filter((p) => p.employeeId === user.id && !p.voidedAt && p.at <= now).sort((a, b) => b.at - a.at).slice(0, 8);
  const refused = (db.locationEvents ?? []).filter((x) => x.employeeId === user.id).slice(0, 5);

  return (
    <>
      <PageHead title="My dashboard" sub={`${fmtMonth(month)} so far — every hour you are checked in counts; breaks don't.`} actions={<Link className="btn" to="/me">Today</Link>} />
      <div className="grid g4">
        <Stat label="Worked this month" value={fmtHours(workedSoFar + t.workedMin)} sub={`of ${fmtHours(plannedSoFar + t.targetMin)} planned so far`} />
        <Stat label={balance > 0 ? "Owed this month" : "Hours in hand"} value={balance > 0 ? fmtHours(balance) : balance < 0 ? `+${fmtHours(-balance)}` : "Even"} tone={balance > 0 ? "warn" : "good"} sub={`${daysLeft} working day${daysLeft === 1 ? "" : "s"} left`} />
        <Stat label="Breaks a day (average)" value={fmtHours(avgBreak)} sub={`${tt.breakCount} breaks over ${tt.daysWorked} day${tt.daysWorked === 1 ? "" : "s"}`} />
        <Stat label="Leave left" value={leaveBalances(db, user.id).filter((b) => b.type.annualQuota).map((b) => `${b.balance} ${b.type.code}`).join(" · ") || "—"} sub="privilege · casual · sick" />
      </div>

      <div className="mt-16">
        <ChartFrame title="My days this month" sub="Time on premises each day: worked (counts) and breaks (does not count). The dashed line is the 8-hour target."
          legend={<Legend items={[{ label: "Worked", color: SERIES[0] }, { label: "Breaks", color: SERIES[1] }, { label: "8 h target", color: REF, dashed: true }]} />}
          table={<table className="t"><thead><tr><th>Day</th><th>State</th><th className="num">Worked</th><th className="num">Breaks</th><th className="num">On premises</th></tr></thead><tbody>{days.map((d) => <tr key={d.date}><td>{fmtDay(d.date)}</td><td>{DAY_STATE[d.state].label}</td><td className="num">{fmtHours(d.workedMin)}</td><td className="num">{fmtHours(d.breakMin)}</td><td className="num">{fmtHours(d.spanMin)}</td></tr>)}</tbody></table>}>
          {days.length ? (
            <StackedBars fmt={fmtHours} seriesNames={["Worked", "Breaks"]} targetMin={480} targetLabel="8 h"
              data={days.map((d) => ({ key: d.date, label: String(parseYmd(d.date).getDate()), sub: `${fmtDay(d.date)} · ${DAY_STATE[d.state].label}`, values: [d.workedMin, d.breakMin], muted: d.state === "today", note: d.leave ? d.leave.name : d.holidayName }))} />
          ) : <p className="muted small">No working days yet this month.</p>}
        </ChartFrame>
      </div>

      <div className="grid g2 mt-16">
        <ChartFrame title="Recent months" sub="Hours worked; the tick is the hours planned (so far, for this month)."
          legend={<Legend items={[{ label: "Worked", color: SERIES[0] }, { label: "Planned", color: REF }]} />}
          table={<table className="t"><thead><tr><th>Month</th><th className="num">Worked</th><th className="num">Planned</th></tr></thead><tbody>{trend.map((m) => <tr key={m.key}><td>{m.sub}</td><td className="num">{fmtHours(m.worked)}</td><td className="num">{fmtHours(m.planned)}</td></tr>)}</tbody></table>}>
          <HBars fmt={fmtHours} valueLabel="Worked" markerLabel="Planned" rows={trend.map((m) => ({ key: m.key, label: m.sub, value: m.worked, marker: m.planned }))} />
        </ChartFrame>
        <Card title="This month's days">
          <div className="card-body col gap-16">
            <PartsBar parts={[
              { label: "Present", value: counts.present, color: DAY_STATE.present.color },
              { label: "On leave", value: counts.leave, color: DAY_STATE.leave.color },
              { label: "Holiday", value: counts.holiday, color: DAY_STATE.holiday.color },
              { label: "Needs action", value: counts.unaccounted, color: DAY_STATE.unaccounted.color },
              { label: "Absent", value: counts.absent, color: DAY_STATE.absent.color },
            ]} />
            {counts.unaccounted > 0 && <p className="small" style={{ color: "var(--warn)" }}>{counts.unaccounted} day(s) have no attendance and no leave. <Link to="/me/leave">Apply leave</Link> or ask your manager to add your time.</p>}
            <dl className="kv small">
              <dt>Short days</dt><dd>{r.days.filter((d) => d.shortMin > 0).length} · {fmtHours(tt.shortMin)}</dd>
              <dt>Extra hours</dt><dd>{fmtHours(tt.extraMin)}</dd>
              <dt>Left without checking out</dt><dd>{tt.noExitScans}</dd>
            </dl>
          </div>
        </Card>
      </div>

      <div className="grid g2 mt-16">
        <Card title="Recent check-ins" sub="With the location check made at each one.">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>When</th><th>What</th><th>Where</th><th>Location</th></tr></thead>
              <tbody>
                {scans.length === 0 && <tr><td colSpan={4} className="muted">No check-ins yet.</td></tr>}
                {scans.map((p) => (
                  <tr key={p.id}>
                    <td className="nowrap">{fmtDay(ymd(p.at))} {fmtClock(p.at)}</td>
                    <td>{p.kind === "in" ? "In" : outKind(scans, p) === "break" ? "Break" : "Out"}{p.source !== "scan" ? <span className="muted"> · {p.source === "auto" ? "closed by system" : p.source}</span> : null}{p.offline ? <span className="muted"> · made offline</span> : null}</td>
                    <td className="small">{p.source === "remote" ? "Remote" : db.offices.find((o) => o.id === p.officeId)?.name ?? db.entrances.find((e) => e.id === p.entranceId)?.name ?? "—"}</td>
                    <td><LocationPill loc={p.location} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Check-ins sent to your manager" sub="Away from the office, or with location off — your manager approves or declines them.">
          <div className="list">
            {refused.length === 0 && <div className="empty">None.</div>}
            {refused.map((x) => (
              <div className="li" key={x.id}><span className="grow small">{fmtDay(ymd(x.at))} {fmtClock(x.at)}</span><LocationPill loc={x.location} /></div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

export function LocationPill({ loc }: { loc?: { verdict: string; distanceM?: number; error?: string } }) {
  if (!loc) return <span className="muted small">—</span>;
  switch (loc.verdict) {
    case "inside": return <Pill tone="good">✓ At the office{loc.distanceM !== undefined ? ` · ${fmtDistance(loc.distanceM)}` : ""}</Pill>;
    case "outside": return <Pill tone="bad">✕ {fmtDistance(loc.distanceM ?? 0)} away</Pill>;
    case "vague": return <Pill tone="warn">! Location too rough</Pill>;
    case "missing": return <Pill tone="warn">! Location {loc.error === "denied" ? "turned off" : "unavailable"}</Pill>;
    default: return <Pill>Recorded</Pill>;
  }
}
