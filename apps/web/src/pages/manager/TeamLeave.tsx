import { describeDates, empName, leaveType, team, whoIsOff } from "@synq/engine";
import { api } from "../../demo/api";
import { useState } from "react";
import { balance, fmtDateTime, weekOf } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { Card, Empty, PageHead, Person, Pill, useAction } from "../../components/ui";

export default function TeamLeave() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(30_000);
  const act = useAction();
  const ids = team(db, user.id).map((e) => e.id);
  const pending = db.leaveRequests.filter((r) => r.status === "pending" && (ids.includes(r.employeeId) || r.escalatedTo === user.id)).sort((a, b) => a.createdAt - b.createdAt);
  const decided = db.leaveRequests.filter((r) => r.status !== "pending" && ids.includes(r.employeeId)).sort((a, b) => (b.decidedAt ?? b.createdAt) - (a.decidedAt ?? a.createdAt)).slice(0, 12);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  return (
    <>
      <PageHead title="Leave requests" sub="See who else is off that week before deciding. Turning down needs a reason. Unanswered for 48 hours, a request goes to your manager." />
      {act.banner}
      <Card title={`Waiting for you · ${pending.length}`}>
        {pending.length === 0 && <Empty>Nothing waiting.</Empty>}
        <div className="list">
          {pending.map((r) => {
            const t = leaveType(db, r.typeId);
            const [w0, w1] = weekOf(r.from);
            const others = whoIsOff(db, ids, w0, r.to > w1 ? r.to : w1, r.id);
            const bal = balance(db.ledger, r.employeeId, r.typeId);
            const ageH = Math.floor((now - r.createdAt) / 3600_000);
            return (
              <div className="li" key={r.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ width: 220 }}><Person name={empName(db, r.employeeId)} sub={`asked ${ageH < 1 ? "just now" : `${ageH} h ago`}`} /></div>
                <div className="grow col gap-4" style={{ minWidth: 260 }}>
                  <div className="row wrap"><Pill tone="blue">{t.code}</Pill><b>{describeDates(r.from, r.to, r.halfDay)}</b><span className="muted">· {r.days} day{r.days === 1 ? "" : "s"}</span>{ageH >= 48 && <Pill tone="warn">over 48 h</Pill>}{r.escalatedTo === user.id && <Pill tone="violet">escalated to you</Pill>}</div>
                  {r.note && <span className="small muted">“{r.note}”</span>}
                  {t.annualQuota !== null && <span className="small">Balance {bal} → <b>{bal - r.days}</b> after</span>}
                  <span className="small">{others.length ? <>Also off that week: {others.map((o) => `${empName(db, o.employeeId).split(" ")[0]} (${leaveType(db, o.typeId).code} ${describeDates(o.from, o.to, o.halfDay)}${o.status === "pending" ? ", pending" : ""})`).join(", ")}</> : <span className="muted">Nobody else in the team is off that week.</span>}</span>
                </div>
                <div className="col gap-4" style={{ width: 240 }}>
                  <input className="input" placeholder="Reason (needed to turn down)" value={reasons[r.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [r.id]: e.target.value })} />
                  <div className="row">
                    <button className="btn sm good grow" onClick={() => act.run(() => api.decideLeave(r.id, true, reasons[r.id] ?? ""), "Approved.")}>Approve</button>
                    <button className="btn sm danger grow" onClick={() => act.run(() => api.decideLeave(r.id, false, reasons[r.id] ?? ""), "Turned down.")}>Turn down</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      <div className="mt-16">
        <Card title="Recently decided">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Type</th><th>Dates</th><th>Status</th><th>Decided</th></tr></thead>
              <tbody>
                {decided.map((r) => (
                  <tr key={r.id}><td>{empName(db, r.employeeId)}</td><td>{leaveType(db, r.typeId).code}</td><td>{describeDates(r.from, r.to, r.halfDay)}</td><td><Pill tone={r.status === "approved" ? "good" : r.status === "rejected" ? "bad" : ""}>{r.status}</Pill></td><td className="small muted">{r.decidedAt ? `${empName(db, r.decidedBy)} · ${fmtDateTime(r.decidedAt)}` : "—"}{r.decisionReason ? ` — ${r.decisionReason}` : ""}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
