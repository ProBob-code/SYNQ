// Manager dashboard: the team right now, this month, and anything to act on.
import { Link } from "react-router-dom";
import { breaksOf, fmtClock, fmtDay, fmtHours, fmtMonth, monthOf, parseYmd, RULES, ymd, onBreakNow } from "@synq/core";
import { closeMonth, emp, monthFor, pendingDevicesFor, pendingLocationFor, punchesOn, sheetRecord, team, todayStatus } from "@synq/engine";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { ChartFrame, HBars, Legend, REF, SERIES, StackedBars } from "../../components/Charts";
import { Card, PageHead, Person, Pill, Stat } from "../../components/ui";
import { LocationPill } from "../employee/Dashboard";

export default function TeamDashboard() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(15_000);
  const today = ymd(now);
  const month = monthOf(today);
  const people = team(db, user.id);
  const ids = new Set(people.map((p) => p.id));

  // Right now
  const status = people.map((e) => {
    const t = todayStatus(db, e.id, now);
    const ps = punchesOn(db, e.id, today);
    const last = ps[ps.length - 1];
    const state = t.leave?.isLeave && !t.leave.half ? "leave" : t.open ? "in" : onBreakNow(ps, now) ? "break" : ps.length ? "left" : "not-in";
    return { e, t, state, last };
  });
  const by = (s: string) => status.filter((x) => x.state === s);

  // This month
  const rows = people.map((e) => {
    const r = monthFor(db, e.id, month, now);
    const done = r.days.filter((d) => d.date < today);
    const planned = done.reduce((a, d) => a + d.targetMin, 0);
    const worked = done.reduce((a, d) => a + d.workedMin, 0);
    const avgBreak = r.totals.daysWorked ? r.totals.breakMin / r.totals.daysWorked : 0;
    return { e, r, planned, worked, avgBreak, balance: r.totals.owedMin - r.totals.creditMin };
  }).sort((a, b) => b.balance - a.balance); // most owed first

  // Team average day
  const dates = [...new Set(rows.flatMap((x) => x.r.days.filter((d) => d.date <= today && d.targetMin > 0).map((d) => d.date)))].sort();
  const avgDay = dates.map((date) => {
    const ds = rows.map((x) => x.r.days.find((d) => d.date === date)!).filter((d) => d && d.workedMin > 0);
    const n = ds.length || 1;
    return { key: date, label: String(parseYmd(date).getDate()), sub: `${fmtDay(date)} · ${ds.length} present`, values: [Math.round(ds.reduce((a, d) => a + d.workedMin, 0) / n), Math.round(ds.reduce((a, d) => a + d.breakMin, 0) / n)], muted: date === today };
  });

  // To act on
  const since = now - 30 * 86_400_000;
  const loc = (db.locationEvents ?? []).filter((x) => ids.has(x.employeeId) && x.at >= since);
  const outsidePunches = db.punches.filter((p) => ids.has(p.employeeId) && p.at >= since && p.location && p.location.verdict !== "inside" && p.location.verdict !== "not-configured");
  const pendingLeave = db.leaveRequests.filter((r) => r.status === "pending" && (ids.has(r.employeeId) || r.escalatedTo === user.id)).length;
  const { month: closing } = closeMonth(db, now, user.officeId);
  const toApprove = people.filter((e) => sheetRecord(db, e.id, closing).status === "submitted").length;
  const flags = rows.flatMap((x) => [
    ...(x.r.totals.noExitScans > RULES.noExitScanFlagAfter ? [`${x.r.totals.noExitScans} days without checking out`] : []),
    ...(x.avgBreak > 75 ? [`breaks average ${fmtHours(x.avgBreak)} a day`] : []),
    ...(x.r.totals.absentDays ? [`${x.r.totals.absentDays} absent day(s)`] : []),
    ...(x.r.totals.unaccountedDays ? [`${x.r.totals.unaccountedDays} day(s) need action`] : []),
  ].map((f) => ({ e: x.e, f })));

  return (
    <>
      <PageHead title="Team dashboard" sub={`${people.length} people · ${fmtDay(today)}, ${fmtClock(now)}`} actions={<><Link className="btn" to="/team/today">Today & corrections</Link><Link className="btn" to="/team">Month approval</Link></>} />
      <div className="grid g4">
        <Stat label="In now" value={by("in").length} tone="good" sub={by("in").map((x) => x.e.name.split(" ")[0]).join(", ") || "—"} />
        <Stat label="On a break" value={by("break").length} sub={by("break").map((x) => `${x.e.name.split(" ")[0]} since ${fmtClock(x.last!.at)}`).join(", ") || "—"} />
        <Stat label="Not in yet" value={by("not-in").length} tone={by("not-in").length ? "warn" : ""} sub={by("not-in").map((x) => x.e.name.split(" ")[0]).join(", ") || "—"} />
        <Stat label="On leave today" value={by("leave").length} sub={by("leave").map((x) => x.e.name.split(" ")[0]).join(", ") || "—"} />
      </div>
      <div className="grid g4 mt-16">
        <Stat label="Leave requests waiting" value={pendingLeave} tone={pendingLeave ? "warn" : ""} sub={<Link to="/team/leave">Decide</Link>} />
        <Stat label={`${fmtMonth(closing)} to approve`} value={toApprove} tone={toApprove ? "warn" : ""} sub={<Link to="/team">Approve</Link>} />
        <Stat label="Check-ins away from the office" value={loc.filter((x) => x.outcome === "refused").length} tone={loc.length ? "bad" : "good"} sub="last 30 days" />
        <Stat label="Phones & away check-ins to approve" value={pendingDevicesFor(db, user.id).length + pendingLocationFor(db, user.id).length} tone={pendingDevicesFor(db, user.id).length + pendingLocationFor(db, user.id).length ? "warn" : "good"} sub={<Link to="/team/approvals">Review</Link>} />
      </div>

      <div className="grid g2 mt-16">
        <ChartFrame title={`Hours this month — ${fmtMonth(month)}`} sub="Worked so far per person; the tick is the hours planned so far. Most owed first."
          legend={<Legend items={[{ label: "Worked", color: SERIES[0] }, { label: "Planned so far", color: REF }]} />}
          table={<table className="t"><thead><tr><th>Person</th><th className="num">Worked</th><th className="num">Planned</th><th className="num">Owed / in hand</th></tr></thead><tbody>{rows.map((x) => <tr key={x.e.id}><td>{x.e.name}</td><td className="num">{fmtHours(x.worked)}</td><td className="num">{fmtHours(x.planned)}</td><td className="num">{x.balance > 0 ? fmtHours(x.balance) : `+${fmtHours(-x.balance)}`}</td></tr>)}</tbody></table>}>
          <HBars fmt={fmtHours} valueLabel="Worked" markerLabel="Planned so far" rows={rows.map((x) => ({
            key: x.e.id, label: x.e.name, value: x.worked, marker: x.planned,
            badge: x.balance > 0 ? <Pill tone="warn">{fmtHours(x.balance)} owed</Pill> : x.balance < 0 ? <Pill tone="good">+{fmtHours(-x.balance)}</Pill> : <Pill>even</Pill>,
          }))} />
        </ChartFrame>
        <ChartFrame title="Breaks a day (average)" sub="Time between checking out and back in (under 4 h), this month. Over 1 h 15 min is flagged."
          legend={<Legend items={[{ label: "Average breaks a day", color: SERIES[1] }]} />}
          table={<table className="t"><thead><tr><th>Person</th><th className="num">Average a day</th><th className="num">Breaks</th></tr></thead><tbody>{rows.map((x) => <tr key={x.e.id}><td>{x.e.name}</td><td className="num">{fmtHours(x.avgBreak)}</td><td className="num">{x.r.totals.breakCount}</td></tr>)}</tbody></table>}>
          <HBars color={SERIES[1]} fmt={fmtHours} valueLabel="Average breaks a day" maxValue={Math.max(120, ...rows.map((x) => x.avgBreak))}
            rows={[...rows].sort((a, b) => b.avgBreak - a.avgBreak).map((x) => ({ key: x.e.id, label: x.e.name, value: x.avgBreak, note: `${x.r.totals.breakCount} breaks over ${x.r.totals.daysWorked} days`, badge: x.avgBreak > 75 ? <Pill tone="warn">long</Pill> : undefined }))} />
        </ChartFrame>
      </div>

      <div className="mt-16">
        <ChartFrame title="The team's average day" sub="Average worked time and breaks per person present, each day this month."
          legend={<Legend items={[{ label: "Worked", color: SERIES[0] }, { label: "Breaks", color: SERIES[1] }, { label: "8 h target", color: REF, dashed: true }]} />}
          table={<table className="t"><thead><tr><th>Day</th><th className="num">Worked (avg)</th><th className="num">Breaks (avg)</th></tr></thead><tbody>{avgDay.map((d) => <tr key={d.key}><td>{d.sub}</td><td className="num">{fmtHours(d.values[0])}</td><td className="num">{fmtHours(d.values[1])}</td></tr>)}</tbody></table>}>
          {avgDay.length ? <StackedBars fmt={fmtHours} seriesNames={["Worked", "Breaks"]} targetMin={480} targetLabel="8 h" data={avgDay} height={200} /> : <p className="muted small">No working days yet this month.</p>}
        </ChartFrame>
      </div>

      {flags.length > 0 && <div className="mt-16"><Stat label="Things to look at" value={flags.length} tone="warn" sub="see “To look at” below" /></div>}
      <div className="grid g2 mt-16">
        <Card title="Location exceptions" sub="Check-ins held or flagged because the phone was not at the office, or location was off — last 30 days.">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>When</th><th>Where</th><th>Result</th></tr></thead>
              <tbody>
                {loc.length + outsidePunches.length === 0 && <tr><td colSpan={4} className="muted">None — every check-in was at the office.</td></tr>}
                {loc.map((x) => (
                  <tr key={x.id}>
                    <td>{emp(db, x.employeeId)?.name}</td>
                    <td className="nowrap small">{fmtDay(ymd(x.at))} {fmtClock(x.at)}</td>
                    <td><LocationPill loc={x.location} />{x.location.lat !== undefined && <div className="tiny"><a href={`https://www.openstreetmap.org/?mlat=${x.location.lat}&mlon=${x.location.lng}#map=15/${x.location.lat}/${x.location.lng}`} target="_blank" rel="noreferrer">map</a></div>}</td>
                    <td>{x.decision ? <Pill tone={x.decision.approved ? "good" : "bad"}>{x.decision.approved ? "Approved" : "Declined"}</Pill> : x.outcome === "refused" ? <Link to="/team/approvals"><Pill tone="bad">Refused — decide</Pill></Link> : <Pill tone="warn">Allowed, flagged</Pill>}</td>
                  </tr>
                ))}
                {outsidePunches.filter((p) => !loc.some((x) => Math.abs(x.at - p.at) < 1000 && x.employeeId === p.employeeId)).map((p) => (
                  <tr key={p.id}><td>{emp(db, p.employeeId)?.name}</td><td className="nowrap small">{fmtDay(ymd(p.at))} {fmtClock(p.at)}</td><td><LocationPill loc={p.location} /></td><td><Pill tone="warn">Allowed, flagged</Pill></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="To look at" sub="Patterns worth a conversation — not automatic penalties.">
          <div className="list">
            {flags.length === 0 && <div className="empty">Nothing stands out this month.</div>}
            {flags.map(({ e, f }, i) => <div className="li" key={`${e.id}${i}`}><Person name={e.name} sub={f} /></div>)}
          </div>
        </Card>
      </div>

      <div className="mt-16">
        <Card title="Right now">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Status</th><th className="num">Worked today</th><th className="num">Breaks today</th><th>Last check-in / out</th></tr></thead>
              <tbody>
                {status.map(({ e, t, state, last }) => {
                  const b = breaksOf(t.punches);
                  return (
                    <tr key={e.id}>
                      <td><Person name={e.name} sub={e.title} /></td>
                      <td>{state === "in" ? <Pill tone="good">In since {fmtClock(t.since!)}</Pill> : state === "break" ? <Pill tone="warn">On a break since {fmtClock(last!.at)}</Pill> : state === "leave" ? <Pill tone="blue">{t.leave?.code}</Pill> : state === "left" ? <Pill>Left {fmtClock(last!.at)}</Pill> : <Pill>Not in</Pill>}</td>
                      <td className="num">{fmtHours(t.workedMin)}</td>
                      <td className="num">{fmtHours(b.reduce((a, x) => a + x.min, 0))} <span className="muted tiny">({b.length})</span></td>
                      <td>{last ? <span className="small">{last.kind} {fmtClock(last.at)} {last.location ? <LocationPill loc={last.location} /> : null}</span> : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <p className="tiny muted mt-12">Distances are from the office's set location; GPS indoors can be off by tens of metres.</p>
    </>
  );
}
