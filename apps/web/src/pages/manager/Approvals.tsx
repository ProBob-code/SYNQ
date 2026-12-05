// Phone approvals: phones registered from the employee portal wait here until
// the person's manager (or IT) approves them — ideally with the person present.
import { useState } from "react";
import { emp, pendingDevicesFor, pendingLocationFor } from "@synq/engine";
import { distanceM, fmtClock, fmtDateTime, fmtDay, fmtDistance, ymd } from "@synq/core";
import { LocationPill } from "../employee/Dashboard";
import { useDb, useSession } from "../../demo/hooks";
import { api } from "../../demo/api";
import { Card, Empty, Icon, Notice, PageHead, Person, Pill, useAction } from "../../components/ui";

export default function PhoneApprovals() {
  const db = useDb();
  const { user } = useSession();
  const act = useAction();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const pending = pendingDevicesFor(db, user.id).sort((a, b) => a.createdAt - b.createdAt);
  const [locReasons, setLocReasons] = useState<Record<string, string>>({});
  const awayScans = pendingLocationFor(db, user.id).sort((a, b) => b.at - a.at);
  const decidedLoc = (db.locationEvents ?? []).filter((x) => x.decision?.by === user.id).sort((a, b) => b.decision!.at - a.decision!.at).slice(0, 8);
  const recent = db.devices.filter((d) => d.approvedBy === user.id || (d.revokedBy === user.id && d.revokeReason?.startsWith("Not approved"))).sort((a, b) => (b.approvedAt ?? b.revokedAt ?? 0) - (a.approvedAt ?? a.revokedAt ?? 0)).slice(0, 10);

  return (
    <>
      <PageHead title="Approvals" sub="New phones, and check-ins away from the office. Until you approve a phone it cannot sign in or clock in. To approve, type the code shown on the person's phone — with them in front of you; never accept it by chat or email. A scan refused for location counts only if you approve it." />
      {act.banner}
      <Card title={`Waiting for you · ${pending.length}`}>
        {pending.length === 0 && <Empty>No phones waiting.</Empty>}
        <div className="list">
          {pending.map((d) => {
            const e = emp(db, d.employeeId)!;
            const office = db.offices.find((o) => o.id === e.officeId);
            const loc = d.registeredAt?.location; // only in rows from before coordinates stopped being kept
            const dist = d.registeredAt?.distanceM ?? (loc && office?.geo ? distanceM(office.geo, loc) : undefined);
            const x = d.details ?? {};
            return (
              <div className="li" key={d.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ width: 230 }}><Person name={e.name} sub={`${e.code} · ${e.title}`} /></div>
                <div className="grow col gap-4 small" style={{ minWidth: 260 }}>
                  <span><Icon name="phone" size={14} /> <b>{[x.model, x.os, x.browser].filter(Boolean).join(" · ") || d.label}</b></span>
                  <span className="muted">Passkey: {x.authenticator ?? "—"} · {x.userVerified ? <Pill tone="good">verified by the phone's biometric / PIN</Pill> : <Pill tone="warn">verification not reported</Pill>}</span>
                  <span className="muted">Registered {fmtDateTime(d.createdAt)} · {dist !== undefined && office?.geo ? <b style={{ color: dist > (office.geo.radiusM + 150) ? "var(--warn)" : "var(--good)" }}>{fmtDistance(dist)} from {office.name}</b> : <>location {d.registeredAt?.locationError ?? (office?.geo ? "not shared" : "not checked (office location not set)")}</>}</span>
                </div>
                <div className="col gap-4" style={{ width: 250 }}>
                  {d.pairingHash && <input className="input mono" inputMode="numeric" autoComplete="off" maxLength={7} placeholder="6-digit code on their phone" aria-label="Pairing code from their phone" value={codes[d.id] ?? ""} onChange={(ev) => setCodes({ ...codes, [d.id]: ev.target.value.replace(/\D/g, "").slice(0, 6) })} />}
                  <input className="input" placeholder="Reason (needed to turn down)" value={reasons[d.id] ?? ""} onChange={(ev) => setReasons({ ...reasons, [d.id]: ev.target.value })} />
                  <div className="row">
                    <button className="btn sm good grow" disabled={!!d.pairingHash && (codes[d.id] ?? "").length !== 6} title={d.pairingHash ? "Type the code shown on their phone first" : undefined} onClick={() => act.run(() => api.decideDevice(d.id, true, "", codes[d.id] ?? ""), `${e.name.split(" ")[0]}'s phone approved — they can sign in and scan now.`)}>Approve</button>
                    <button className="btn sm danger grow" onClick={() => act.run(() => api.decideDevice(d.id, false, reasons[d.id] ?? ""), "Turned down.")}>Turn down</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      <div className="mt-16">
        <Card title={`Check-ins waiting for you · ${awayScans.length}`} sub="Kept, but counting only if you approve: made away from the office or with location off, or uploaded from a phone's offline queue after the month was locked. Approve when there is a reason (client site, GPS drift) — it is then recorded at the time it was made, with your reason.">
          {awayScans.length === 0 && <Empty>Nothing waiting.</Empty>}
          <div className="list">
            {awayScans.map((x) => {
              const e = emp(db, x.employeeId)!;
              const ent = db.entrances.find((n) => n.id === x.entranceId);
              const what = x.intent === "in" ? "Check in" : x.intent === "break" ? "Start break" : x.intent === "out" ? "Check out" : null;
              return (
                <div className="li" key={x.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                  <div style={{ width: 230 }}><Person name={e.name} sub={e.code} /></div>
                  <div className="grow col gap-4 small" style={{ minWidth: 260 }}>
                    <span><b>{fmtDay(ymd(x.at))} {fmtClock(x.at)}</b> · {what ?? ent?.name ?? "—"}{x.offline ? <Pill tone="warn">made offline, uploaded {fmtDateTime(x.offline.syncedAt)}</Pill> : null}</span>
                    {x.cause === "locked-month" && <span className="muted">The month was already locked when this arrived: add it as an adjustment (Today & corrections → add time), then decline this with a note.</span>}
                    <span><LocationPill loc={x.location} />{x.location.lat !== undefined && <> · <a href={`https://www.openstreetmap.org/?mlat=${x.location.lat}&mlon=${x.location.lng}#map=16/${x.location.lat}/${x.location.lng}`} target="_blank" rel="noreferrer">see on map</a></>}</span>
                  </div>
                  <div className="col gap-4" style={{ width: 250 }}>
                    <input className="input" placeholder="Reason (e.g. client site visit)" value={locReasons[x.id] ?? ""} onChange={(ev) => setLocReasons({ ...locReasons, [x.id]: ev.target.value })} />
                    <div className="row">
                      <button className="btn sm good grow" onClick={() => act.run(() => api.decideLocation(x.id, true, locReasons[x.id] ?? ""), `${e.name.split(" ")[0]}'s check-in approved and recorded.`)}>Approve</button>
                      <button className="btn sm danger grow" onClick={() => act.run(() => api.decideLocation(x.id, false, locReasons[x.id] ?? ""), "Declined.")}>Decline</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {decidedLoc.length > 0 && <div className="list mt-8">{decidedLoc.map((x) => <div className="li small" key={x.id}><span className="grow">{emp(db, x.employeeId)?.name} · {fmtDay(ymd(x.at))} {fmtClock(x.at)} — {x.decision!.reason}</span>{x.decision!.approved ? <Pill tone="good">approved</Pill> : <Pill tone="bad">declined</Pill>}</div>)}</div>}
        </Card>
      </div>
      <div className="mt-16">
        <Notice icon="shield">Approving a new phone retires the person's old one. No fingerprint or face data reaches SYNQ — the phone only reports that it verified the person.</Notice>
      </div>
      {recent.length > 0 && (
        <div className="mt-16">
          <Card title="Recently decided by you">
            <div className="list">
              {recent.map((d) => <div className="li" key={d.id}><span className="grow">{emp(db, d.employeeId)?.name} · {d.label}</span>{d.approvedAt ? <Pill tone="good">approved {fmtDateTime(d.approvedAt)}</Pill> : <Pill tone="bad">{d.revokeReason}</Pill>}</div>)}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
