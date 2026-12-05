import { emp, project, skillEvidence } from "@synq/engine";
import { useState } from "react";
import { Link } from "react-router-dom";
import { addMonths, fmtClock, fmtHours, monthOf, ymd, outKind } from "@synq/core";
import { useDb, useNow } from "../../demo/hooks";
import { PhoneFrame } from "../../components/Frames";
import { simulatedGeo, type DemoGeo } from "../../components/PhoneApp";
import { ClockPhone } from "../../components/ClockPhone";
import { demoNetworkOffline, queued, setDemoNetworkOffline } from "../../demo/clockQueue";
import { now as clockNow } from "../../demo/clock";
import { Card, Field, Icon, Notice, PageHead, Person, Pill, Seg, Stars } from "../../components/ui";

// ───────────── Find people by skill ─────────────

export function SkillSearch() {
  const db = useDb();
  const now = useNow(60_000);
  const [skill, setSkill] = useState("Kubernetes");
  const [minH, setMinH] = useState(200);
  const since = addMonths(monthOf(ymd(now)), -24);
  const results = db.employees
    .filter((e) => e.active)
    .map((e) => ({ e, ev: skillEvidence(db, e.id, since).find((s) => s.skill === skill) }))
    .filter((x) => x.ev)
    .sort((a, b) => b.ev!.totalMin - a.ev!.totalMin);
  const passing = results.filter((x) => x.ev!.totalMin >= minH * 60);
  return (
    <>
      <PageHead title="Find people by skill" sub="A shortlist backed by real work, not self-description. Other teams see only the skill, the hours and the project names — never attendance, short days or leave." />
      <Card>
        <div className="card-body row wrap gap-16" style={{ alignItems: "flex-end" }}>
          <Field label="Skill"><select className="input" value={skill} onChange={(e) => setSkill(e.target.value)}>{db.skillCatalog.map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="At least (approved hours, last 2 years)"><input className="input" type="number" step="20" value={minH} onChange={(e) => setMinH(Number(e.target.value))} /></Field>
          <span className="muted small">“People with {skill} and at least {minH} approved hours in the last two years” → <b>{passing.length}</b></span>
        </div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Person</th><th>Self-rating</th><th>Evidence</th><th className="num">Approved hours</th></tr></thead>
            <tbody>
              {results.length === 0 && <tr><td colSpan={4} className="muted">Nobody has tagged {skill} yet.</td></tr>}
              {results.map(({ e, ev }) => (
                <tr key={e.id} className={ev!.totalMin >= minH * 60 ? "" : "dim"}>
                  <td><Person name={e.name} sub={e.title} /></td>
                  <td><Stars value={ev!.selfRating} /></td>
                  <td className="small">{ev!.rows.length ? ev!.rows.map((r) => `${fmtHours(r.minutes)} on ${project(db, r.projectId)?.name.replace("Project ", "")}${r.status !== "confirmed" ? ` (${r.status})` : ""}`).join(" · ") : "Self-rated only"}</td>
                  <td className="num"><b>{ev!.totalMin ? fmtHours(ev!.totalMin) : "—"}</b>{ev!.totalMin >= minH * 60 && <> <Pill tone="good">match</Pill></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

// ───────────── Phone demo: check in by unlocking the phone, online or offline ─────────────

export function PhoneDemo() {
  const db = useDb();
  useNow(2000);
  const holders = db.employees.filter((e) => e.active && db.devices.some((d) => d.employeeId === e.id && d.approvedAt && !d.revokedAt && (d.kind ?? "phone") === "phone"));
  const [holder, setHolder] = useState(holders[0]?.id ?? "");
  const [geoMode, setGeoMode] = useState<DemoGeo>("office");
  const [, force] = useState(0);
  const device = db.devices.find((d) => d.employeeId === holder && d.approvedAt && !d.revokedAt && (d.kind ?? "phone") === "phone");
  const person = emp(db, holder);
  const office = db.offices.find((o) => o.id === person?.officeId);
  const offline = demoNetworkOffline();
  const waiting = queued().filter((q) => q.record.credentialId === device?.credentialId).length;
  const today = db.punches.filter((p) => p.employeeId === holder && !p.voidedAt && ymd(p.at) === ymd(clockNow())).sort((a, b) => a.at - b.at);
  return (
    <>
      <PageHead
        title="Phone demo"
        sub="An employee's phone with one button: tap to check in, tap to check out, tap to check in again — the gap is a break (out 4 hours or more ends the day). Each tap is confirmed by unlocking the phone. Switch the network off: the phone keeps working and saves each tap; switch it back on and they upload by themselves, at the times they were made."
        actions={<select className="input" value={holder} onChange={(e) => setHolder(e.target.value)}>{holders.map((e) => <option key={e.id} value={e.id}>{e.name}'s phone</option>)}</select>}
      />
      <div className="row wrap gap-24" style={{ alignItems: "flex-start" }}>
        <PhoneFrame url={`${location.host}/phone`}>
          <ClockPhone key={holder} binding={device ? { credentialId: device.credentialId, label: device.label } : null} personName={person?.name} simulatedLocation={() => simulatedGeo(geoMode, office?.geo)} />
        </PhoneFrame>
        <div className="col gap-16" style={{ maxWidth: 420 }}>
          <Card title="Network">
            <div className="card-body col gap-8">
              <Seg value={offline ? "off" : "on"} onChange={(v) => { setDemoNetworkOffline(v === "off"); force((x) => x + 1); }} options={[{ value: "on", label: "Online" }, { value: "off", label: "No network" }]} />
              <span className="tiny muted">{offline ? `Offline: check-ins are signed and saved on the phone${waiting ? ` (${waiting} waiting)` : ""}. Use the Demo clock to move time on, then switch back on.` : "Online: each check-in uploads at once."}</span>
            </div>
          </Card>
          <Card title="Where the phone is">
            <div className="card-body col gap-8">
              <Seg value={geoMode} onChange={setGeoMode} options={[{ value: "office", label: "At the office" }, { value: "away", label: "3 km away" }, { value: "off", label: "Location off" }]} />
              <span className="tiny muted">Read once, at the tap. Away or off: the check-in is kept and sent to the manager to approve (Approvals).</span>
            </div>
          </Card>
          <Card title={`What the server has for ${person?.name.split(" ")[0] ?? "—"} today`}>
            <div className="card-body col gap-4 small">
              {today.length === 0 && <span className="muted">Nothing yet.</span>}
              {today.map((p) => <div key={p.id} className="row between"><span>{p.kind === "in" ? "In" : outKind(today, p) === "break" ? "Out (break)" : "Out"} · {fmtClock(p.at)}</span><span className="tiny muted">{p.source === "auto" ? "closed automatically" : p.offline ? "made offline" : p.source === "remote" ? "remote" : p.source === "manager" ? "by manager" : "phone"}</span></div>)}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

// ───────────── The proposal (opening slide for the demo) ─────────────

export function Overview() {
  const phases = [
    ["Discovery, HR sign-off", 1, 2], ["Clock-in, breaks, location", 3, 6], ["Leave and absence", 7, 9], ["Month close, SAP file", 10, 12],
    ["Hours into skills", 13, 14], ["Pilot beside the old system", 15, 18], ["Rollout by office", 19, 22],
  ] as const;
  const script = [
    ["Admin registers a person and their phone", "/admin/people"],
    ["Unlock the phone → in; break; back; out — also with no network", "/phone-demo"],
    ["Employee: today, breaks, balance, nudge", "/me"],
    ["Manager: the real day behind the 8 hours", "/team/today"],
    ["Manager: approve the month, send days back", "/team"],
    ["HR: lock, send to SAP, fix a rejection", "/hr/close"],
    ["Skill map: hours as evidence; referral search", "/skills"],
  ];
  return (
    <>
      <div className="kpi-hero">
        <h1>SYNQ — open-source attendance without RFID</h1>
        <p className="mt-8" style={{ maxWidth: 820 }}>Replace RFID card readers and the manual monthly timesheet with one free, self-hosted web app. Staff check in by unlocking their own phone, even with no network. Hours fill the timesheet, the manager approves once a month, the approved month goes to SAP — and the same hours become evidence of skills.</p>
        <div className="grid g4 mt-24">
          <div className="stat"><div className="label">Time freed a year</div><div className="value">≈ 3,600 h</div><div className="sub">Estimate for a 200-person office</div></div>
          <div className="stat"><div className="label">Hardware at the door</div><div className="value">None</div><div className="sub">No readers, no cards — staff use their own phones</div></div>
          <div className="stat"><div className="label">Hosting</div><div className="value">Your server</div><div className="sub">Self-hosted Node.js · one SQLite file · no cloud</div></div>
          <div className="stat"><div className="label">Biometric data stored</div><div className="value">None</div><div className="sub">Fingerprint / PIN never leave the phone</div></div>
        </div>
      </div>
      <div className="grid g2 mt-16">
        <Card title="Demo script" sub="Seven stops, about ten minutes.">
          <div className="list">
            {script.map(([t, to], i) => (
              <Link key={to} to={to} className="li" style={{ color: "inherit" }}>
                <span className="pill dark">{i + 1}</span><span className="grow">{t}</span><Icon name="arrow" size={16} />
              </Link>
            ))}
          </div>
        </Card>
        <Card title="Suggested rollout · 22 weeks, one gate" sub="Pilot from week 15; go / no-go at the end of week 18.">
          <div className="card-body gantt">
            {phases.map(([n, a, b]) => (
              <div key={n} style={{ display: "contents" }}>
                <span className="small">{n} <span className="muted tiny">wk {a}–{b}</span></span>
                <div className="track"><i className={n.startsWith("Pilot") ? "gate" : ""} style={{ left: `${((a - 1) / 22) * 100}%`, width: `${((b - a + 1) / 22) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="card-body" style={{ paddingTop: 0 }}>
            <p className="small muted">Gate: pilot hours match the old system's for the same days, every pilot manager approves the month in under 15 minutes, and HR's SAP upload needs no manual fixes.</p>
          </div>
        </Card>
      </div>
      <div className="mt-16">
        <Card title="Default rules" sub="Each one is a default you can change for your organisation.">
          <div className="table-wrap">
            <table className="t">
              <tbody>
                {[
                  ["Check in, start a break, check out on the phone; time on a break does not count", "8 h of time actually checked in; the manager sees breaks and time on premises"],
                  ["Who registers phones?", "The IT admin, once per person, with a one-time code (replaces manager approval)"],
                  ["Is there an 8-hour cut-off?", "No — every hour checked in counts; extra hours cover short days anywhere in the month. A forgotten check-out is closed after 12 h and credited 8 h only — replaced by the real one if it was made offline and uploads later"],
                  ["Shortfall → LOP", "Every full 4 h = half a day; under 4 h written off"],
                  ["Payroll export?", "A SAP-format upload file ships today; other payroll connectors are welcome contributions"],
                ].map(([a, b]) => <tr key={a}><td><b className="small">{a}</b></td><td className="small muted">{b}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
