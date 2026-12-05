import { emp, empName, locationPolicyOf } from "@synq/engine";
import { distanceM, fmtDistance, GEO_ERROR_TEXT, type LocationPolicy } from "@synq/core";
import { getLocation } from "../../demo/geo";
import { api } from "../../demo/api";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { fmtClock, fmtDate, fmtDateTime, ymd, type Role } from "@synq/core";
import { useDb, useNow, useSession } from "../../demo/hooks";
import { EnrollFlow } from "../../components/PhoneApp";
import { getMode } from "../../demo/db";
import { PhoneFrame } from "../../components/Frames";
import { COLLECTED, NEVER_COLLECTED } from "../../components/Privacy";
import { Card, Field, Icon, Modal, Notice, PageHead, Person, Pill, Seg, Stat, useAction } from "../../components/ui";

// ───────────── People & phones ─────────────

export function People() {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(5000);
  const act = useAction();
  const [q, setQ] = useState("");
  const [enroll, setEnroll] = useState<{ employeeId: string; token: string; code: string; expiresAt: number; purpose: "phone" | "computer" } | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [showDevice, setShowDevice] = useState<string | null>(null);
  const issue = async (employeeId: string, purpose: "phone" | "computer") => {
    const r = await act.run(() => api.issueEnrollment(employeeId, purpose));
    if (r) setEnroll({ employeeId, purpose, ...r });
  };
  const people = db.employees.filter((e) => `${e.name} ${e.code}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const phoneOf = (id: string) => db.devices.find((d) => d.employeeId === id && !d.revokedAt && (d.kind ?? "phone") === "phone");
  const computersOf = (id: string) => db.devices.filter((d) => d.employeeId === id && !d.revokedAt && d.kind === "computer");
  const active = db.employees.filter((e) => e.active);
  const registered = active.filter((e) => phoneOf(e.id)).length;

  return (
    <>
      <PageHead
        title="People & phones"
        sub="Register each person once, then register their phone with a one-time code while they stand in front of you. Until then their check-ins are refused."
        actions={<><input className="input" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn" onClick={() => setImporting(true)}><Icon name="download" size={16} /> Import CSV</button><button className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Register a person</button></>}
      />
      {act.banner}
      <div className="grid g4">
        <Stat label="Active people" value={active.length} />
        <Stat label="Phones registered" value={registered} tone="good" sub={`${Math.round((registered / Math.max(1, active.length)) * 100)}% ready to check in`} />
        <Stat label="Not registered yet" value={active.filter((e) => !phoneOf(e.id) && e.hasSmartphone).length} tone="warn" sub="cannot check in until registered" />
        <Stat label="No smartphone" value={active.filter((e) => !e.hasSmartphone).length} sub="manager adds their time" />
      </div>
      <div className="mt-16">
        <Card>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Office</th><th>Manager</th><th>Roles</th><th>Phone</th><th /></tr></thead>
              <tbody>
                {people.map((e) => {
                  const d = phoneOf(e.id);
                  const old = db.devices.filter((x) => x.employeeId === e.id && x.revokedAt).sort((a, b) => b.revokedAt! - a.revokedAt!)[0];
                  return (
                    <tr key={e.id} className={e.active ? "" : "dim"}>
                      <td><Person name={e.name} sub={`${e.code} · ${e.title}`} /></td>
                      <td className="small">{db.offices.find((o) => o.id === e.officeId)?.name}</td>
                      <td className="small">{empName(db, e.managerId)}</td>
                      <td><div className="row wrap gap-4">{e.roles.filter((r) => r !== "employee").map((r) => <Pill key={r} tone="violet">{r}</Pill>)}</div></td>
                      <td>
                        {!e.active ? <Pill>Deactivated</Pill>
                          : d ? <><Pill tone="good">Registered</Pill><div className="tiny muted"><button className="btn ghost sm" style={{ padding: 0, fontSize: 11.5, color: "var(--brand-2)", fontWeight: 500 }} onClick={() => setShowDevice(d.id)}>{d.label}</button> · {fmtDate(ymd(d.approvedAt ?? d.createdAt))}{computersOf(e.id).length ? ` · ${computersOf(e.id).length} computer key(s)` : ""}</div></>
                          : !e.hasSmartphone ? <Pill>No smartphone</Pill>
                          : <><Pill tone="warn">Not registered</Pill>{old && <div className="tiny muted">old phone removed: {old.revokeReason}</div>}</>}
                      </td>
                      <td className="right nowrap">
                        {e.active && <button className={`btn sm ${d ? "" : "primary"}`} onClick={() => issue(e.id, "phone")}>{d ? "Replace phone" : "Register phone"}</button>}
                        {e.active && <button className="btn sm ghost" title="A sign-in key for a computer (Windows Hello / Touch ID). It cannot clock in." onClick={() => issue(e.id, "computer")}>+ Computer key</button>}
                        <button className="btn sm ghost" onClick={() => setEditing(e.id)}>Edit</button>
                        {d && <button className="btn sm danger" onClick={() => { const r = prompt(`Why remove ${e.name}'s ${d.label}?`, "Lost phone"); if (r) act.run(() => api.revokePhone(d.id, r), "Phone removed — its scans are refused from now on."); }}>Remove phone</button>}
                        {e.id !== user.id && <button className="btn sm ghost" onClick={() => act.run(() => api.setEmployeeActive(e.id, !e.active), e.active ? `${e.name} deactivated — their next check-in is refused.` : "Reactivated.")}>{e.active ? "Deactivate" : "Reactivate"}</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      {enroll && <EnrollModal {...enroll} onClose={() => setEnroll(null)} />}
      {adding && <RegisterModal onClose={() => setAdding(false)} onRegistered={(id) => { setAdding(false); void issue(id, "phone"); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
      {editing && <EditModal employeeId={editing} onClose={() => setEditing(null)} />}
      {showDevice && <DeviceModal deviceId={showDevice} onClose={() => setShowDevice(null)} />}
    </>
  );
}

function EnrollModal({ employeeId, token, code, expiresAt, purpose, onClose }: { employeeId: string; token: string; code: string; expiresAt: number; purpose: "phone" | "computer"; onClose: () => void }) {
  const db = useDb();
  const now = useNow(1000);
  const [img, setImg] = useState("");
  const [simulate, setSimulate] = useState(false);
  const demo = getMode() === "demo";
  const url = `${location.origin}${location.pathname}#/enroll/${token}`;
  const en = db.enrollments.find((x) => x.token === token);
  const e = emp(db, employeeId)!;
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 240 }).then(setImg); }, [url]);
  const left = Math.max(0, expiresAt - now);
  const localhost = ["localhost", "127.0.0.1"].includes(location.hostname);

  return (
    <Modal wide title={purpose === "phone" ? `Register ${e.name}'s phone` : `Register a computer sign-in key for ${e.name}`} onClose={onClose} footer={<button className="btn" onClick={onClose}>{en?.usedAt ? "Done" : "Close"}</button>}>
      {en?.usedAt ? (
        <Notice tone="good" icon="check"><b>Registered.</b> {e.name.split(" ")[0]}'s phone is now their attendance key. They can open SYNQ on it and tap Check in straight away.</Notice>
      ) : (
        <Notice icon="info">With {e.name.split(" ")[0]} in front of you: they scan this code with their phone camera, then unlock with their fingerprint, face, PIN or password. One use, expires in {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}.</Notice>
      )}
      <div className="row top gap-24 wrap">
        <div className="col" style={{ alignItems: "center" }}>
          {img && <img src={img} width={240} height={240} alt="Registration QR" style={{ opacity: en?.usedAt || !left ? 0.25 : 1 }} />}
          <div className="kiosk-digits" style={{ fontSize: 26 }}>{code.slice(0, 3)} {code.slice(3)}</div>
          <span className="tiny muted">registration code</span>
          <a className="small" href={url} target="_blank" rel="noreferrer">Open link in a new tab</a>
        </div>
        <div className="col gap-12 grow" style={{ minWidth: 260 }}>
          <b>What happens on the phone</b>
          <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>The camera opens the link — no app to install.</li>
            <li>The phone shows {e.name.split(" ")[0]}'s name and asks to unlock.</li>
            <li>The phone creates a passkey that never leaves it. We store only its public half.</li>
            <li>Any old phone for {e.name.split(" ")[0]} stops working.</li>
          </ol>
          {localhost && purpose === "phone" && <Notice tone="warn" icon="warn">This page is open on “localhost”, which a phone cannot reach. Open SYNQ at its company https:// address{demo ? ", or use the simulated phone below" : ""}.</Notice>}
          {purpose === "computer" && <Notice icon="info">Open the link on the computer {e.name.split(" ")[0]} will use and unlock with Windows Hello / Touch ID. A computer key signs in only — it cannot clock in.</Notice>}
          {demo && !en?.usedAt && <button className="btn" onClick={() => setSimulate(!simulate)}><Icon name="phone" size={16} /> {simulate ? "Hide" : "Simulate"} the phone here</button>}
        </div>
        {simulate && !en?.usedAt && (
          <div style={{ transform: "scale(0.82)", transformOrigin: "top left", height: 570 }}>
            <PhoneFrame url={`${location.host}/enroll`}><div className="phone-body"><EnrollFlow token={token} simulateBinding /></div></PhoneFrame>
          </div>
        )}
      </div>
    </Modal>
  );
}

function RegisterModal({ onClose, onRegistered }: { onClose: () => void; onRegistered: (id: string) => void }) {
  const db = useDb();
  const { user } = useSession();
  const now = useNow(10_000);
  const act = useAction();
  const managers = db.employees.filter((e) => e.roles.includes("manager") && e.active);
  const [f, setF] = useState({ name: "", code: "", sapPernr: "", email: "", title: "", officeId: db.offices[0].id, managerId: managers[0]?.id ?? null, roles: [] as Role[] });
  const set = (k: keyof typeof f, v: unknown) => setF({ ...f, [k]: v });
  const toggle = (r: Role) => set("roles", f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r]);
  return (
    <Modal title="Register a person" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { const id = await act.run(() => api.registerEmployee(f)); if (id) onRegistered(id); }}>Register & set up phone</button></>}>
      <p className="small muted">Only what attendance and SAP need. In production this comes from HR / SSO, so it is typed once, not twice.</p>
      <div className="grid g2">
        <Field label="Full name"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="Employee code"><input className="input" value={f.code} onChange={(e) => set("code", e.target.value)} placeholder="40019999" /></Field>
        <Field label="SAP personnel no."><input className="input" value={f.sapPernr} onChange={(e) => set("sapPernr", e.target.value)} /></Field>
        <Field label="Company email (SSO)"><input className="input" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="Job title"><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} /></Field>
        <Field label="Office"><select className="input" value={f.officeId} onChange={(e) => set("officeId", e.target.value)}>{db.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <Field label="Manager"><select className="input" value={f.managerId ?? ""} onChange={(e) => set("managerId", e.target.value || null)}>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Extra roles">
          <div className="row wrap">{(["manager", "hr", "admin"] as Role[]).map((r) => <label key={r} className="check small"><input type="checkbox" checked={f.roles.includes(r)} onChange={() => toggle(r)} />{r}</label>)}</div>
        </Field>
      </div>
      {act.banner}
    </Modal>
  );
}

// ───────────── Data we keep ─────────────

export function Privacy() {
  const db = useDb();
  return (
    <>
      <PageHead title="Data we keep" sub="What SYNQ stores, what it never stores, and why. Employees see the same notice at #/privacy (no sign-in needed), linked from their phone and from registration." />
      <div className="grid g2">
        <Card title="Never collected" sub="Checked inside the employee's own phone, or simply not read.">
          <div className="list">
            {NEVER_COLLECTED.map((x) => (
              <div className="li" key={x} style={{ alignItems: "flex-start" }}><span style={{ color: "var(--bad)" }}><Icon name="x" size={16} /></span><span className="small">{x}</span></div>
            ))}
          </div>
        </Card>
        <Card title="Stored — and why" sub="Only what attendance, leave and SAP need.">
          <div className="list">
            {COLLECTED.map(([a, b]) => (
              <div className="li" key={a} style={{ alignItems: "flex-start" }}><span style={{ color: "var(--good)" }}><Icon name="check" size={16} /></span><div><b className="small">{a}</b><div className="small muted">{b}</div></div></div>
            ))}
          </div>
        </Card>
      </div>
      <div className="mt-16">
        <Card title="Registered phones" sub="Exactly what the server holds for each phone: a public key (useless to anyone else) and the model.">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Phone label</th><th>Public key (stored)</th><th>Registered</th><th>Status</th></tr></thead>
              <tbody>
                {db.devices.slice().sort((a, b) => b.createdAt - a.createdAt).map((d) => (
                  <tr key={d.id} className={d.revokedAt ? "dim" : ""}>
                    <td>{empName(db, d.employeeId)}</td>
                    <td>{d.label}</td>
                    <td className="mono">{d.publicKey ? `${d.publicKey.slice(0, 22)}…` : "kept on the server only"}</td>
                    <td className="small">{fmtDateTime(d.approvedAt ?? d.createdAt)} by {empName(db, d.approvedBy)}</td>
                    <td>{d.revokedAt ? <Pill>removed — {d.revokeReason}</Pill> : <Pill tone="good">active</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <p className="tiny muted mt-12">There is no biometric data to leak: phones never release fingerprints or face data to websites (WebAuthn). Location is personal data too: it is read once per check-in, never in the background, kept as “at the office” plus a distance except for check-ins away from the office, and shown only to the person, their manager and HR. The formal privacy notice, retention periods and legal basis (India DPDP Act 2023; GDPR where it applies) are for HR and legal — see docs/privacy.md.</p>
      <p className="small mt-8">Full documents (drafts for HR and legal, shown to everyone without sign-in): <a href="#/privacy">Privacy policy</a> · <a href="#/terms">Terms of use</a> · <a href="#/safety">Safety measures</a>. Edit them in <code className="mono">docs/legal/</code>.</p>
    </>
  );
}

// ───────────── Audit ─────────────

export function Audit() {
  const db = useDb();
  const [q, setQ] = useState("");
  const rows = db.audit.filter((a) => `${a.action} ${a.detail} ${empName(db, a.actorId)}`.toLowerCase().includes(q.toLowerCase())).slice(0, 300);
  return (
    <>
      <PageHead title="Audit log" sub="Every write: who, what, when, from which device. Nothing is ever rewritten." actions={<input className="input" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />} />
      <Card>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th><th>Device</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap small">{fmtDate(ymd(a.at))} {fmtClock(a.at)}</td>
                  <td className="nowrap">{a.actorId === "system" ? <Pill>system</Pill> : empName(db, a.actorId)}</td>
                  <td className="mono">{a.action}</td>
                  <td className="small">{a.detail}</td>
                  <td className="small muted">{a.device ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

// ───────────── Import, edit ─────────────

const CSV_TEMPLATE = "name,code,sap_pernr,email,title,office,manager_code,roles,smartphone\nNew Joiner,40019999,40019999,new.joiner@company.com,Operations,c4,DANIEL,,yes\n";

function ImportModal({ onClose }: { onClose: () => void }) {
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<{ added: number; problems: string[] } | null>(null);
  const act = useAction();
  const file = async (f: File | undefined) => { if (f) setCsv(await f.text()); };
  return (
    <Modal wide title="Import the pilot team (CSV)" onClose={onClose}
      footer={<><a className="btn" href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`} download="synq-people-template.csv">Download template</a><button className="btn" onClick={onClose}>Close</button><button className="btn primary" disabled={!csv.trim() || act.busy} onClick={async () => { const r = await act.run(() => api.importEmployees(csv)); if (r) setResult(r); }}>Import</button></>}>
      <p className="small muted">Columns: <span className="mono">name, code, sap_pernr, email, title, office, manager_code, roles, smartphone</span>. Managers can be in the same file. Roles: <span className="mono">manager</span>, <span className="mono">hr</span>, <span className="mono">admin</span> (separate with ;). People already registered are skipped. Then register each person's phone.</p>
      <input type="file" accept=".csv,text/csv" onChange={(e) => file(e.target.files?.[0])} />
      <textarea className="input mono" style={{ minHeight: 180, fontSize: 12 }} placeholder={CSV_TEMPLATE} value={csv} onChange={(e) => setCsv(e.target.value)} />
      {act.banner}
      {result && <Notice tone={result.problems.length ? "warn" : "good"} icon={result.problems.length ? "warn" : "check"}><b>{result.added} added.</b>{result.problems.length > 0 && <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>}</Notice>}
    </Modal>
  );
}

function EditModal({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const db = useDb();
  const e = emp(db, employeeId)!;
  const act = useAction();
  const [f, setF] = useState({ name: e.name, code: e.code, sapPernr: e.sapPernr, email: e.email, title: e.title, officeId: e.officeId, managerId: e.managerId, roles: e.roles.filter((r) => r !== "employee") as Role[], hasSmartphone: e.hasSmartphone });
  const set = (k: keyof typeof f, v: unknown) => setF({ ...f, [k]: v });
  const managers = db.employees.filter((x) => x.active && x.id !== employeeId);
  const save = async () => {
    const ok = await act.run(async () => { await api.updateEmployee(employeeId, f); return true; });
    if (ok) onClose();
  };
  return (
    <Modal title={`Edit ${e.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="grid g2">
        <Field label="Full name"><input className="input" value={f.name} onChange={(x) => set("name", x.target.value)} /></Field>
        <Field label="Employee code"><input className="input" value={f.code} onChange={(x) => set("code", x.target.value)} /></Field>
        <Field label="SAP personnel no."><input className="input" value={f.sapPernr} onChange={(x) => set("sapPernr", x.target.value)} /></Field>
        <Field label="Company email"><input className="input" value={f.email} onChange={(x) => set("email", x.target.value)} /></Field>
        <Field label="Job title"><input className="input" value={f.title} onChange={(x) => set("title", x.target.value)} /></Field>
        <Field label="Office"><select className="input" value={f.officeId} onChange={(x) => set("officeId", x.target.value)}>{db.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <Field label="Manager"><select className="input" value={f.managerId ?? ""} onChange={(x) => set("managerId", x.target.value || null)}><option value="">— none —</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Roles"><div className="row wrap">{(["manager", "hr", "admin"] as Role[]).map((r) => <label key={r} className="check small"><input type="checkbox" checked={f.roles.includes(r)} onChange={() => set("roles", f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r])} />{r}</label>)}</div></Field>
      </div>
      <label className="check small"><input type="checkbox" checked={f.hasSmartphone} onChange={(x) => set("hasSmartphone", x.target.checked)} /> Has a smartphone (if not, the manager adds their time)</label>
      {act.banner}
    </Modal>
  );
}

// ───────────── Projects & usual splits ─────────────

export function Projects() {
  const db = useDb();
  const act = useAction();
  const now = useNow(60_000);
  const [p, setP] = useState({ code: "", name: "", from: ymd(now), leadId: "" });
  const [who, setWho] = useState<string | null>(null);
  const people = db.employees.filter((e) => e.active).sort((a, b) => a.name.localeCompare(b.name));
  const splitOf = (id: string) => db.allocations.find((a) => a.employeeId === id)?.split ?? [];
  const pname = (id: string) => db.projects.find((x) => x.id === id)?.name ?? id;
  const add = async () => {
    const id = await act.run(() => api.addProject(p), "Project added.");
    if (id) setP({ code: "", name: "", from: ymd(now), leadId: "" });
  };
  return (
    <>
      <PageHead title="Projects & usual splits" sub="Register each project once (codes from SAP), then each person's usual split. Every day's hours are split that way unless the person changes that day with one tap. Approved months turn into skill-map evidence." />
      {act.banner}
      <div className="grid g-main">
        <Card title={`Projects · ${db.projects.length}`}>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Code</th><th>Name</th><th>From</th><th>Lead</th><th className="num">People</th></tr></thead>
              <tbody>
                {db.projects.length === 0 && <tr><td colSpan={5} className="muted">No projects yet.</td></tr>}
                {db.projects.map((x) => <tr key={x.id}><td className="mono">{x.code}</td><td><b>{x.name}</b></td><td>{x.from}</td><td>{empName(db, x.leadId)}</td><td className="num">{db.allocations.filter((a) => a.split.some((s) => s.projectId === x.id)).length}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Add a project" sub="The project lead confirms which skills people used on it.">
          <div className="card-body col gap-12">
            <Field label="Project / cost code (from SAP)"><input className="input mono" value={p.code} onChange={(e) => setP({ ...p, code: e.target.value })} placeholder="P-24017" /></Field>
            <Field label="Name"><input className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
            <Field label="Start date"><input className="input" type="date" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /></Field>
            <Field label="Project lead"><select className="input" value={p.leadId} onChange={(e) => setP({ ...p, leadId: e.target.value })}><option value="">— choose —</option>{people.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
            <button className="btn primary" onClick={add}>Add project</button>
          </div>
        </Card>
      </div>
      <div className="mt-16">
        <Card title="Usual split per person">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Person</th><th>Usual split</th><th /></tr></thead>
              <tbody>
                {people.map((e) => (
                  <tr key={e.id}>
                    <td><Person name={e.name} sub={e.code} /></td>
                    <td>{splitOf(e.id).length ? splitOf(e.id).map((s) => `${pname(s.projectId)} ${s.pct}%`).join(" · ") : <span className="muted small">Not set — hours will not count as skill evidence</span>}</td>
                    <td className="right"><button className="btn sm" disabled={!db.projects.length} onClick={() => setWho(e.id)}>Set split</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      {who && <SplitModal employeeId={who} onClose={() => setWho(null)} />}
    </>
  );
}

function SplitModal({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const db = useDb();
  const act = useAction();
  const current = db.allocations.find((a) => a.employeeId === employeeId)?.split ?? [];
  const [pct, setPct] = useState<Record<string, number>>(Object.fromEntries(db.projects.map((x) => [x.id, current.find((c) => c.projectId === x.id)?.pct ?? 0])));
  const total = Object.values(pct).reduce((t, v) => t + (v || 0), 0);
  const save = async () => {
    const parts = Object.entries(pct).filter(([, v]) => v > 0).map(([projectId, v]) => ({ projectId, pct: v }));
    const ok = await act.run(async () => { await api.setUsualSplit(employeeId, parts); return true; });
    if (ok) onClose();
  };
  return (
    <Modal title={`Usual split — ${empName(db, employeeId)}`} onClose={onClose}
      footer={<><span className="small" style={{ marginRight: "auto", color: total === 100 ? "var(--good)" : "var(--warn)" }}>Total {total}%</span><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={total !== 100} onClick={save}>Save</button></>}>
      {db.projects.map((x) => (
        <div key={x.id} className="row">
          <span className="grow">{x.name} <span className="muted mono small">{x.code}</span></span>
          <input className="input num" style={{ width: 90 }} type="number" min={0} max={100} step={5} value={pct[x.id] || ""} onChange={(e) => setPct({ ...pct, [x.id]: Number(e.target.value) })} /> %
        </div>
      ))}
      {act.banner}
    </Modal>
  );
}

// ───────────── Offices & locations ─────────────

const POLICY_TEXT: Record<LocationPolicy, string> = {
  off: "Location is not asked for.",
  record: "Each check-in is checked against the circle; ones away from the office are flagged for the manager but counted.",
  enforce: "Check-ins away from the office circle (or with location off) are kept but count only when the manager approves them.",
};

export function Offices() {
  const db = useDb();
  const act = useAction();
  const [name, setName] = useState("");
  return (
    <>
      <PageHead title="Offices & locations" sub="Each office's place on the map. When someone taps Check in or Check out, their phone reads its position once and it is checked against these circles (any office counts). Nothing is read in the background." />
      {act.banner}
      <div className="col gap-16">
        {db.offices.map((o) => <OfficeCard key={o.id} officeId={o.id} />)}
        <Card title="Add an office" pad>
          <div className="row wrap">
            <input className="input" placeholder="City · Building, floor" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary" onClick={async () => { if (await act.run(() => api.addOffice(name), "Office added — now set its location.")) setName(""); }}>Add office</button>
          </div>
        </Card>
      </div>
    </>
  );
}

function OfficeCard({ officeId }: { officeId: string }) {
  const db = useDb();
  const o = db.offices.find((x) => x.id === officeId)!;
  const act = useAction();
  const [lat, setLat] = useState(o.geo ? String(o.geo.lat) : "");
  const [lng, setLng] = useState(o.geo ? String(o.geo.lng) : "");
  const [radius, setRadius] = useState(String(o.geo?.radiusM ?? 250));
  const [policy, setPolicy] = useState<LocationPolicy>(locationPolicyOf(o));
  const [finding, setFinding] = useState<string | null>(null);
  const here = async () => {
    setFinding("Finding this device's location…");
    const g = await getLocation(20_000);
    if (g.reading) {
      setLat(g.reading.lat.toFixed(6));
      setLng(g.reading.lng.toFixed(6));
      setFinding(`Found, ±${g.reading.accuracyM} m. Stand in the middle of the office for the best result.`);
    } else setFinding(GEO_ERROR_TEXT[g.error]);
  };
  const save = () => act.run(() => api.setOfficeLocation(o.id, lat && lng ? { lat: Number(lat), lng: Number(lng), radiusM: Number(radius) } : null, policy), "Saved.");
  const officeOf = (p: { officeId?: string; entranceId: string | null }) => p.officeId ?? db.entrances.find((e) => e.id === p.entranceId)?.officeId;
  const recent = db.punches.filter((p) => p.location && officeOf(p) === o.id).slice(-200);
  const inside = recent.filter((p) => p.location?.verdict === "inside").length;
  const people = new Set(db.employees.filter((e) => e.officeId === o.id).map((e) => e.id));
  const refused = (db.locationEvents ?? []).filter((x) => people.has(x.employeeId) && x.outcome === "refused").length;
  return (
    <Card title={o.name} sub={`${people.size} people based here`}
      actions={<Pill tone={policy === "enforce" ? "good" : policy === "record" ? "warn" : ""}>{policy === "enforce" ? "Manager approves check-ins away" : policy === "record" ? "Recording only" : "Location off"}</Pill>}>
      <div className="card-body grid g2">
        <div className="col gap-12">
          <div className="row wrap" style={{ alignItems: "flex-end" }}>
            <Field label="Latitude"><input className="input mono" style={{ width: 140 }} value={lat} onChange={(e) => setLat(e.target.value)} placeholder="13.010800" /></Field>
            <Field label="Longitude"><input className="input mono" style={{ width: 140 }} value={lng} onChange={(e) => setLng(e.target.value)} placeholder="80.212500" /></Field>
            <Field label="Radius (m)"><input className="input num" style={{ width: 90 }} type="number" min={50} max={5000} step={25} value={radius} onChange={(e) => setRadius(e.target.value)} /></Field>
          </div>
          <div className="row wrap">
            <button className="btn" onClick={here}><Icon name="door" size={16} /> Use my current location</button>
            {lat && lng && <a className="btn ghost sm" href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`} target="_blank" rel="noreferrer">Check on the map</a>}
          </div>
          {finding && <span className="small muted">{finding}</span>}
          <Field label="When someone checks in away from the office">
            <Seg value={policy} onChange={setPolicy} options={[{ value: "enforce", label: "Manager approves" }, { value: "record", label: "Record & flag" }, { value: "off", label: "Off" }]} />
          </Field>
          <span className="small muted">{POLICY_TEXT[policy]}</span>
          <div><button className="btn primary" onClick={save}>Save</button></div>
          {act.banner}
        </div>
        <div className="col gap-8 small">
          <b>Recent check-ins here</b>
          <dl className="kv">
            <dt>At the office</dt><dd>{inside} of {recent.length} recent check-ins with a location</dd>
            <dt>Sent to managers (away / location off)</dt><dd>{refused}</dd>
          </dl>
          <p className="muted">GPS inside buildings can be off by tens of metres, so the phone's reported accuracy (up to 150 m) is added to the radius. A reading vaguer than 1 km is treated as unknown.</p>
          <p className="muted">Fake-GPS apps exist, so location is a check, not proof. Each check-in is also signed by the person's own registered phone after its fingerprint, face or PIN, and managers see check-ins made offline marked as such.</p>
        </div>
      </div>
    </Card>
  );
}

// ───────────── Device details (recorded at registration) ─────────────

export function DeviceModal({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const db = useDb();
  const d = db.devices.find((x) => x.id === deviceId)!;
  const e = emp(db, d.employeeId)!;
  const office = db.offices.find((o) => o.id === e.officeId);
  const loc = d.registeredAt?.location; // only in rows from before coordinates stopped being kept
  const dist = d.registeredAt?.distanceM ?? (loc && office?.geo ? distanceM(office.geo, loc) : undefined);
  const x = d.details ?? {};
  return (
    <Modal title={`${e.name} — ${d.kind === "computer" ? "computer key" : "phone"}`} onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <dl className="kv">
        <dt>Employee ID</dt><dd className="mono">{e.code}</dd>
        <dt>Name</dt><dd>{e.name}</dd>
        <dt>Office</dt><dd>{office?.name}</dd>
        <dt>Device</dt><dd>{[x.model, x.os, x.browser].filter(Boolean).join(" · ") || d.label}</dd>
        {x.screen && <><dt>Screen</dt><dd>{x.screen}{x.language ? ` · ${x.language}` : ""}</dd></>}
        <dt>Passkey held by</dt><dd>{x.authenticator ?? "—"}{x.credentialDeviceType ? <span className="muted"> · {x.credentialDeviceType === "multiDevice" ? "synced passkey" : "stays on this device"}</span> : null}</dd>
        <dt>Identity check</dt><dd>{x.userVerified ? <Pill tone="good">Verified by the device's biometric or PIN</Pill> : <Pill tone="warn">Not reported</Pill>}</dd>
        <dt>Registered</dt><dd>{fmtDateTime(d.approvedAt ?? d.createdAt)} by {empName(db, d.approvedBy)}</dd>
        <dt>Registered at</dt><dd>{dist !== undefined && office ? <>{fmtDistance(dist)} from {office.name} <span className="muted">(± {d.registeredAt?.accuracyM ?? Math.round(loc?.accuracyM ?? 0)} m · exact position not kept)</span></> : d.registeredAt?.locationError ? <span className="muted">Location not shared ({d.registeredAt.locationError})</span> : "—"}</dd>
        <dt>Status</dt><dd>{d.revokedAt ? <Pill>Removed — {d.revokeReason}</Pill> : <Pill tone="good">Active</Pill>}</dd>
      </dl>
      <Notice icon="shield">No biometric data is stored or received. The device checks the fingerprint, face or PIN itself and only reports that the check passed — SYNQ keeps that yes/no and a public key.</Notice>
    </Modal>
  );
}
