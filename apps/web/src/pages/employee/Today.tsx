import { holidaySet, leaveBalances, monthFor, project, splitFor, todayStatus, usualSplit } from "@synq/engine";
import { api } from "../../demo/api";
import { Link } from "react-router-dom";
import { fmtClock, fmtHMin, fmtHours, fmtMonth, lopDays, monthOf, nudgeText, workingDaysLeftInMonth, writtenOffMin, RULES, outKind } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { Card, Icon, Notice, PageHead, Pill, SplitBar, useAction } from "../../components/ui";
import { DayTimeline, TimelineLegend } from "../../components/Timeline";
import { breaksOf } from "@synq/core";

function Ring({ worked, target, limit }: { worked: number; target: number; limit: number }) {
  const R = 92, C = 2 * Math.PI * R;
  const max = Math.max(limit, target, 1);
  const p = Math.min(1, worked / max);
  const tgt = target / max;
  return (
    <svg width="210" height="210" viewBox="0 0 210 210">
      <circle cx="105" cy="105" r={R} style={{ stroke: "var(--grey-soft)" }} strokeWidth="14" fill="none" />
      {limit > target && <circle cx="105" cy="105" r={R} style={{ stroke: "var(--warn-soft)" }} strokeWidth="14" fill="none" strokeDasharray={`${C * (1 - tgt)} ${C}`} strokeDashoffset={-C * tgt} />}
      <circle cx="105" cy="105" r={R} strokeWidth="14" fill="none" strokeLinecap="round" strokeDasharray={`${C * p} ${C}`} style={{ transition: "stroke-dasharray 0.6s", stroke: worked >= target && target > 0 ? "var(--good)" : "var(--teal)" }} />
    </svg>
  );
}

export default function Today() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(1000);
  const t = todayStatus(db, user.id, now);
  const month = monthFor(db, user.id, monthOf(t.date), now);
  const hol = holidaySet(db, user.officeId);
  const daysLeft = workingDaysLeftInMonth(t.date, hol) + (t.working ? 1 : 0);
  // Month balance including today's extra so far: + owed, − hours in hand.
  const live = t.owedBeforeMin - Math.max(0, t.workedMin - t.targetMin);
  const owed = Math.max(0, live);
  const credit = Math.max(0, -live);
  const device = db.devices.find((d) => d.employeeId === user.id && !d.revokedAt);
  const split = splitFor(db, user.id, t.date);
  const usual = usualSplit(db, user.id);
  const act = useAction();
  const pname = (id: string) => project(db, id)?.name.replace("Project ", "") ?? id;
  const shortDays = month.days.filter((d) => d.shortMin > 0).length;
  const projectedLop = lopDays(owed, month.totals.absentDays);

  return (
    <>
      <PageHead
        title={`Good ${new Date(now).getHours() < 12 ? "morning" : new Date(now).getHours() < 17 ? "afternoon" : "evening"}, ${user.name.split(" ")[0]}`}
        sub="Your hours fill the timesheet by themselves. Nothing to type — just check it."
        actions={<a className="btn" href="#/phone"><Icon name="fingerprint" size={16} /> Check in on my phone</a>}
      />
      {!device && <Notice tone="warn" icon="phone">Your phone is not registered, so you cannot check in yet. Register it from the employee portal; your manager approves it.</Notice>}
      <div className="grid g-main mt-16">
        <div className="col gap-16">
          <Card title="Today" sub={t.holidayName ? `Holiday — ${t.holidayName}` : t.leave ? `${t.leave.name}${t.leave.half ? " (half day)" : ""}` : t.working ? "A working day" : "Weekend"}
            actions={<Pill tone={t.open ? "good" : ""}>{t.open ? `In since ${fmtClock(t.since!)}` : t.punches.length ? "Checked out" : "Not in yet"}</Pill>}>
            <div className="card-body row gap-24 wrap">
              <div className="ring-wrap">
                <Ring worked={t.workedMin} target={t.targetMin} limit={Math.max(t.targetMin, t.workedMin)} />
                <div className="ring-center">
                  <span className="big">{fmtHMin(t.workedMin).replace(" min", "")}</span>
                  <span className="small muted">of {fmtHours(t.targetMin || 0)} today</span>
                </div>
              </div>
              <div className="col gap-12 grow" style={{ minWidth: 240 }}>
                <dl className="kv">
                  <dt>Today's target</dt><dd>{fmtHours(t.targetMin)}</dd>
                  {t.open && t.targetAt && <><dt>Target reached at</dt><dd>{fmtClock(t.targetAt)} <span className="muted">· stay longer and it counts towards the month</span></dd></>}
                  {t.workedMin > t.targetMin && t.targetMin > 0 && <><dt>Extra today</dt><dd style={{ color: "var(--good)" }}>+{fmtHours(t.workedMin - t.targetMin)}</dd></>}
                  {t.open && t.safetyOutAt && <><dt>Forgot to check out?</dt><dd className="muted">Closed at {fmtClock(t.safetyOutAt)}, credited {fmtHours(t.targetMin)}</dd></>}
                </dl>
                <div>
                  <div className="small muted" style={{ fontWeight: 600, marginBottom: 6 }}>Check-ins today</div>
                  {t.punches.length === 0 && <div className="small muted">None yet. Open SYNQ on your phone and tap Check in.</div>}
                  <div className="row wrap">
                    {t.punches.map((p) => (
                      <Pill key={p.id} tone={p.kind === "in" ? "good" : p.source === "auto" ? "warn" : ""}>
                        {p.kind === "in" ? "In" : outKind(t.punches, p) === "break" ? "Break" : "Out"} {fmtClock(p.at)}{p.source === "auto" ? " · no check-out" : p.source === "manager" ? " · by manager" : p.source === "remote" ? " · remote" : ""}{p.offline ? " · made offline" : ""}
                      </Pill>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <div className="card-body col gap-8" style={{ borderTop: "1px solid var(--line)" }}>
              <div className="row between wrap">
                <b className="small">Your day</b>
                <span className="small muted">{(() => { const b = breaksOf(t.punches); return `${b.length} break${b.length === 1 ? "" : "s"} · ${fmtHours(b.reduce((a, x) => a + x.min, 0))} away — breaks don't count towards the 8 h`; })()}</span>
              </div>
              <DayTimeline punches={t.punches} date={t.date} nowMs={now} />
              <TimelineLegend />
              <p className="tiny muted">One button on your phone: tap to check in, tap again to check out. Stepping out for lunch or an errand? Check out, and check in when you are back — under 4 hours is a break; 4 hours or more, and that check-out ends your day. A second tap within 3 minutes is ignored. No network? It still works and uploads later.</p>
            </div>
          </Card>

          <Card title="Today's project split" sub="Your usual split applies by default. Change it only when today was different — one tap.">
            <div className="card-body col gap-12">
              {split.split.length ? <SplitBar parts={split.split} names={pname} /> : <span className="muted small">No projects assigned.</span>}
              {act.banner}
              <div className="row wrap">
                <button className={`btn sm ${!split.changed ? "primary" : ""}`} onClick={() => act.run(() => api.setDaySplit(t.date, null))}>Usual ({usual.map((p) => `${pname(p.projectId)} ${p.pct}%`).join(" · ")})</button>
                {db.projects.map((p) => (
                  <button key={p.id} className={`btn sm ${split.changed && split.split.length === 1 && split.split[0].projectId === p.id ? "primary" : ""}`} onClick={() => act.run(() => api.setDaySplit(t.date, [{ projectId: p.id, pct: 100 }]), `Today goes to ${p.name}.`)}>
                    All {pname(p.id)}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>

        <div className="col gap-16">
          <Card title={`${fmtMonth(monthOf(t.date))} balance`} sub="Short days add to it; extra hours on any day take from it.">
            <div className="card-body col gap-12">
              <div className="row between">
                <div><div className="small muted">{credit ? "Hours in hand" : "Owed this month"}</div><div style={{ fontSize: 28, fontWeight: 700, color: owed ? "var(--warn)" : "var(--good)" }} className="num">{credit ? `+${fmtHours(credit)}` : owed ? fmtHours(owed) : "Nothing"}</div></div>
                <div className="right"><div className="small muted">Working days left</div><div style={{ fontSize: 22, fontWeight: 650 }}>{daysLeft}</div></div>
              </div>
              <Notice tone={owed ? "warn" : "good"} icon={owed ? "info" : "check"}>{credit ? `You are ${fmtHours(credit)} ahead this month — that covers a shorter day later.` : nudgeText(owed, daysLeft)}</Notice>
              <dl className="kv small">
                <dt>Short days so far</dt><dd>{shortDays} · {fmtHours(month.totals.shortMin)}</dd>
                <dt>Extra hours worked</dt><dd>{fmtHours(month.totals.extraMin + Math.max(0, t.workedMin - t.targetMin))}</dd>
                <dt>LOP if nothing changes</dt><dd>{projectedLop ? `${projectedLop} day${projectedLop === 1 ? "" : "s"}` : "None"}{writtenOffMin(owed) > 0 && <span className="muted"> · {fmtHours(writtenOffMin(owed))} would be written off</span>}</dd>
              </dl>
              <p className="tiny muted">There is no 8-hour cut-off: every hour you are checked in counts, so a longer day covers a short one — before or after it — in the same month. Every full 4 h still owed at month end = half a day of LOP.</p>
            </div>
          </Card>

          <Card title="Leave left" actions={<Link className="btn sm" to="/me/leave">Apply</Link>}>
            <div className="list">
              {leaveBalances(db, user.id).filter((b) => b.type.annualQuota).map((b) => (
                <div className="li" key={b.type.id}>
                  <span className="dot" style={{ background: b.type.color }} />
                  <span className="grow">{b.type.name}</span>
                  <b className="num">{b.balance}</b>
                  {b.pending > 0 && <Pill tone="warn">{b.pending} pending</Pill>}
                </div>
              ))}
            </div>
          </Card>

          <Card title="My phone">
            <div className="card-body col gap-8 small">
              {device ? (
                <>
                  <div className="row"><Icon name="phone" size={16} /><b>{device.label}</b><Pill tone="good">Registered</Pill></div>
                  <span className="muted">Registered by the IT admin. Your fingerprint, face or PIN never leaves the phone — we keep only its public key.</span>
                </>
              ) : (
                <span className="muted">Not registered. Ask the IT admin.</span>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
