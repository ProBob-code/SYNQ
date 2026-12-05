import { empName, project, skillEvidence, usualSplit } from "@synq/engine";
import { api } from "../../demo/api";
import { useState } from "react";
import { fmtHours, fmtMonth } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { Card, Field, Notice, PageHead, Pill, Stars, useAction } from "../../components/ui";

export default function Skills() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(60_000);
  const ev = skillEvidence(db, user.id);
  const act = useAction();
  const [skill, setSkill] = useState(db.skillCatalog[0]);
  const [proj, setProj] = useState(usualSplit(db, user.id)[0]?.projectId ?? db.projects[0].id);
  const toConfirm = db.skills.flatMap((s) => s.projects.filter((p) => p.status === "pending" && project(db, p.projectId)?.leadId === user.id).map((p) => ({ s, p })));

  return (
    <>
      <PageHead title="Skill map" sub="Self-rating plus approved project hours as evidence. Only months a manager approved count, so hours cannot be inflated." />
      {toConfirm.length > 0 && (
        <div className="mb-16" style={{ marginBottom: 16 }}>
          <Card title="Skills to confirm as project lead" sub="Once per project, not per day.">
            <div className="list">
              {toConfirm.map(({ s, p }) => (
                <div className="li" key={`${s.employeeId}${s.skill}${p.projectId}`}>
                  <span className="grow"><b>{empName(db, s.employeeId)}</b> used <b>{s.skill}</b> on {project(db, p.projectId)?.name}</span>
                  <button className="btn sm good" onClick={() => act.run(() => api.confirmSkill(s.employeeId, s.skill, p.projectId, true))}>Confirm</button>
                  <button className="btn sm danger" onClick={() => act.run(() => api.confirmSkill(s.employeeId, s.skill, p.projectId, false))}>Decline</button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
      {act.banner}
      <div className="grid g-main mt-8">
        <Card title="My skills" sub="What other teams see: the skill, the hours and the project names — never your daily attendance or leave.">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Skill</th><th>Self-rating</th><th>Evidence</th><th className="num">Approved hours</th></tr></thead>
              <tbody>
                {ev.map((s) => (
                  <tr key={s.skill}>
                    <td><b>{s.skill}</b></td>
                    <td><Stars value={s.selfRating} onChange={(n) => api.setSelfRating(s.skill, n)} /></td>
                    <td>
                      {s.rows.length === 0 && <span className="muted small">Self-rated only, no project hours yet</span>}
                      <div className="col gap-4">
                        {s.rows.map((r) => (
                          <span key={r.projectId} className="small">
                            {fmtHours(r.minutes)} on <b>{project(db, r.projectId)?.name.replace("Project ", "")}</b>
                            {r.from && <span className="muted"> ({fmtMonth(r.from).replace(" 20", " '")}{r.to !== r.from ? ` – ${fmtMonth(r.to).replace(" 20", " '")}` : ""})</span>}{" "}
                            <Pill tone={r.status === "confirmed" ? "good" : r.status === "pending" ? "warn" : "bad"}>{r.status === "confirmed" ? "confirmed by lead" : r.status}</Pill>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="num"><b>{s.totalMin ? fmtHours(s.totalMin) : "—"}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Tag a skill on a project" sub="Once per project. Your project lead confirms it; approved hours then count as evidence.">
          <div className="card-body col gap-12">
            <Field label="Skill"><select className="input" value={skill} onChange={(e) => setSkill(e.target.value)}>{db.skillCatalog.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Project"><select className="input" value={proj} onChange={(e) => setProj(e.target.value)}>{db.projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}</select></Field>
            <button className="btn primary" onClick={() => act.run(() => api.tagSkill(skill, proj), `Sent to ${empName(db, project(db, proj)!.leadId)} to confirm.`)}>Tag skill</button>
            <Notice icon="info">Hours reach a project through your usual split ({usualSplit(db, user.id).map((p) => `${project(db, p.projectId)?.name.replace("Project ", "")} ${p.pct}%`).join(" · ")}), changed with one tap on days that differ.</Notice>
          </div>
        </Card>
      </div>
    </>
  );
}
