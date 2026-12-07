import { buildSeed, closeMonth, jobAutoCheckout, jobAutoSubmit, jobEscalate, jobNoShowCheck, jobWeeklyNudge, pendingDevicesFor, pendingLocationFor, team } from "@synq/engine";
import { api } from "../demo/api";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { fmtClock, fmtDay, ymd, HOUR, MIN, type Notification } from "@synq/core";
import { setSessionUser, useDb, useNow, useSession } from "../demo/hooks";
import { advance, resetOffset, scenario, setScenario, clockOffset, SCENARIOS, type Scenario } from "../demo/clock";
import { resetDb, isShared, getMode, mutate } from "../demo/db";
import { getLocation } from "../demo/geo";
import { signOut } from "../demo/api";
import { now as clockNow } from "../demo/clock";
import { realBiometrics, setRealBiometrics, webauthnAvailable } from "../demo/biometric";
import { Avatar, Icon } from "./ui";
import { ThemeToggle } from "../theme";

function NavItem({ to, icon, children, badge }: { to: string; icon: Parameters<typeof Icon>[0]["name"]; children: ReactNode; badge?: number }) {
  return (
    <NavLink to={to} end className={({ isActive }) => (isActive ? "active" : "")}>
      <Icon name={icon} /> {children} {!!badge && <span className="badge">{badge}</span>}
    </NavLink>
  );
}

export function Layout() {
  const db = useDb();
  const { user, has, portal } = useSession();
  const now = useNow(1000);

  // Scheduled jobs run from the desktop shell in the demo (the pilot server runs its own).
  const demo = getMode() === "demo";
  useEffect(() => {
    if (getMode() !== "demo") return; // the pilot server runs its own jobs
    const h = setInterval(() => jobAutoCheckout(clockNow()), 5000);
    jobAutoCheckout(clockNow());
    return () => clearInterval(h);
  }, []);

  const myTeam = team(db, user.id).map((e) => e.id);
  const pendingLeave = db.leaveRequests.filter((r) => r.status === "pending" && (myTeam.includes(r.employeeId) || r.escalatedTo === user.id)).length;
  const { month } = closeMonth(db, now);
  const toApprove = db.monthSheets.filter((s) => s.month === month && s.status === "submitted" && myTeam.includes(s.employeeId)).length;
  const toLock = db.monthSheets.filter((s) => s.month === month && s.status === "approved").length;
  const sapRejected = db.sapLog.filter((l) => l.status === "rejected" && !db.sapLog.some((x) => x.sendKey === l.sendKey && x.status === "accepted")).length;
  const phonesWaiting = pendingDevicesFor(db, user.id).length + pendingLocationFor(db, user.id).length;
  const unregistered = db.employees.filter((e) => e.active && e.hasSmartphone && !db.devices.some((d) => d.employeeId === e.id && !d.revokedAt)).length;

  const [navOpen, setNavOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setNavOpen(false), [loc.pathname]);
  const isManager = has("manager") || has("admin");

  return (
    <div className={`shell${navOpen ? " nav-open" : ""}`}>
      <div className="nav-backdrop" onClick={() => setNavOpen(false)} />
      <aside className="sidebar">
        <div className="brand">
          <img src="./synq-logo.png" alt="SYNQ" />
          <div><b>SYNQ</b><span>{portal === "manager" ? "Manager portal" : "Employee portal"}</span></div>
        </div>
        <nav className="nav nav-group">
          <div className="nav-label">Me</div>
          <NavItem to="/me/dashboard" icon="chart">My dashboard</NavItem>
          <NavItem to="/me" icon="clock">Today</NavItem>
          <NavItem to="/me/month" icon="calendar">My month</NavItem>
          <NavItem to="/me/leave" icon="leave">Leave</NavItem>
          <NavItem to="/me/skills" icon="star">Skill map</NavItem>
        </nav>
        {has("manager") && (
          <nav className="nav nav-group">
            <div className="nav-label">My team</div>
            <NavItem to="/team/dashboard" icon="chart">Team dashboard</NavItem>
            <NavItem to="/team/approvals" icon="phone" badge={phonesWaiting}>Approvals</NavItem>
            <NavItem to="/team" icon="team" badge={toApprove}>Month approval</NavItem>
            <NavItem to="/team/leave" icon="leave" badge={pendingLeave}>Leave requests</NavItem>
            <NavItem to="/team/today" icon="clock">Today & corrections</NavItem>
          </nav>
        )}
        {has("hr") && (
          <nav className="nav nav-group">
            <div className="nav-label">HR</div>
            <NavItem to="/hr/close" icon="lock" badge={toLock}>Month close</NavItem>
            <NavItem to="/hr/sap" icon="sap" badge={sapRejected}>SAP sync</NavItem>
            <NavItem to="/hr/leave-types" icon="settings">Leave types</NavItem>
            <NavItem to="/hr/balances" icon="leave">Leave balances</NavItem>
            <NavItem to="/hr/holidays" icon="calendar">Holidays</NavItem>
            <NavItem to="/projects" icon="star">Projects & splits</NavItem>
          </nav>
        )}
        {has("admin") && (
          <nav className="nav nav-group">
            <div className="nav-label">Admin</div>
            <NavItem to="/admin/people" icon="user" badge={unregistered}>People & phones</NavItem>
            {!has("manager") && <NavItem to="/team/approvals" icon="phone" badge={phonesWaiting}>Phone approvals</NavItem>}
            <NavItem to="/admin/offices" icon="shield">Offices & locations</NavItem>
            {!has("hr") && <NavItem to="/projects" icon="star">Projects & splits</NavItem>}
            <NavItem to="/admin/privacy" icon="shield">Data we keep</NavItem>
            <NavItem to="/admin/api" icon="send">Skills API</NavItem>
            <NavItem to="/admin/system" icon="chart">System</NavItem>
            <NavItem to="/admin/audit" icon="log">Audit log</NavItem>
          </nav>
        )}
        <nav className="nav nav-group">
          <div className="nav-label">Everyone</div>
          <NavItem to="/skills" icon="search">Find people by skill</NavItem>
          <NavItem to="/phone" icon="phone">Check in on this phone</NavItem>
          {demo && portal === "manager" && <NavItem to="/phone-demo" icon="phone">Phone demo (offline too)</NavItem>}
          {demo && portal === "manager" && <NavItem to="/overview" icon="chart">The proposal</NavItem>}
        </nav>
        <div className="only-sm" style={{ padding: "0 10px" }}><ThemeToggle /></div>
        <button className="btn sm only-sm" style={{ margin: "0 10px" }} onClick={() => signOut()}>Sign out</button>
        <div className="sidebar-foot">{demo ? <>Demo build · data is fictional{isShared() ? " · shared with phones" : ""}</> : <>SYNQ · open source</>}</div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn only-sm" aria-label="Menu" onClick={() => setNavOpen(true)}><Icon name="menu" size={22} /></button>
          <span className="only-sm topbar-brand"><img src="./synq-logo.png" alt="" /> SYNQ</span>
          <span className="clock hide-sm">{fmtDay(ymd(now))} · {fmtClock(now)}{demo && (scenario() !== "live" || clockOffset()) ? <span className="pill warn" style={{ marginLeft: 8 }}>demo clock</span> : null}</span>
          <div className="grow" />
          <span className="hide-sm"><ThemeToggle /></span>
          <Bell />
          {demo ? <UserSwitcher /> : <PilotUser />}
          <button className="btn sm ghost hide-sm" onClick={() => signOut()}>Sign out</button>
        </header>
        <main className="content"><Outlet /></main>
      </div>
      <nav className="tabbar">
        <NavLink to="/me" end><Icon name="clock" /><span>Today</span></NavLink>
        <NavLink to="/me/dashboard" end><Icon name="chart" /><span>My hours</span></NavLink>
        <a href="#/phone" className="tab-scan"><Icon name="fingerprint" /><span>Check in</span></a>
        <NavLink to="/me/leave" end><Icon name="leave" /><span>Leave</span></NavLink>
        {isManager ? <NavLink to="/team/dashboard" end><Icon name="team" /><span>Team</span></NavLink> : <NavLink to="/me/skills" end><Icon name="star" /><span>Skills</span></NavLink>}
      </nav>
      <Toaster userId={user.id} />
      {demo && <DemoPanel />}
    </div>
  );
}

/** Demo: the presenter can switch person within the same portal (the pilot uses real sign-in). */
function UserSwitcher() {
  const db = useDb();
  const { user, portal } = useSession();
  const nav = useNavigate();
  const roleOf = (r: string[]) => (r.includes("admin") ? "IT admin" : r.includes("hr") ? "HR" : r.includes("manager") ? "Manager" : "Employee");
  const groups = portal === "manager" ? (["Manager", "HR", "IT admin"] as const) : (["Employee", "Manager", "HR", "IT admin"] as const);
  return (
    <label className="row" title="Demo: switch person (the pilot signs in with Employee ID + passkey)">
      <Avatar name={user.name} />
      <div className="hide-sm" style={{ lineHeight: 1.1 }}><span className="tiny muted">{portal === "manager" ? "Manager portal" : "Employee portal"} · {user.code}</span></div>
      <select className="input" value={user.id} onChange={(e) => { setSessionUser(e.target.value); nav("/"); }} style={{ maxWidth: 230 }}>
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {db.employees.filter((e) => roleOf(e.roles) === g && e.active).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function Bell() {
  const db = useDb();
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const mine = db.notifications.filter((n) => n.employeeId === user.id);
  const unread = mine.filter((n) => !n.read).length;
  return (
    <div style={{ position: "relative" }}>
      <button className="btn ghost" onClick={() => { setOpen(!open); if (!open && unread) api.markAllRead(); }} aria-label="Notifications">
        <Icon name="bell" />{unread > 0 && <span className="pill bad" style={{ padding: "0 6px" }}>{unread}</span>}
      </button>
      {open && (
        <div className="card" style={{ position: "absolute", right: 0, top: 44, width: 360, maxHeight: 440, overflow: "auto", zIndex: 50, boxShadow: "var(--shadow-lg)" }}>
          <div className="card-head"><h3>Notifications</h3><span className="tiny muted">phone · Teams · email</span></div>
          {mine.length === 0 && <div className="empty">Nothing yet.</div>}
          <div className="list">
            {mine.slice(0, 30).map((n) => (
              <div className="li" key={n.id} style={{ alignItems: "flex-start" }}>
                <Icon name={n.channel === "push" ? "phone" : n.channel === "teams" ? "team" : "send"} size={16} />
                <div className="grow"><b className="small">{n.title}</b><p className="small muted">{n.body}</p><span className="tiny muted">{fmtDay(ymd(n.at))} {fmtClock(n.at)} · {n.channel}</span></div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Toaster({ userId }: { userId: string }) {
  const db = useDb();
  const seen = useRef<Set<string> | null>(null);
  const [toasts, setToasts] = useState<Notification[]>([]);
  useEffect(() => {
    const mine = db.notifications.filter((n) => n.employeeId === userId && !n.read);
    if (!seen.current) { seen.current = new Set(db.notifications.map((n) => n.id)); return; }
    const fresh = mine.filter((n) => !seen.current!.has(n.id));
    fresh.forEach((n) => seen.current!.add(n.id));
    if (fresh.length) {
      setToasts((t) => [...fresh, ...t].slice(0, 4));
      fresh.forEach((n) => setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 7000));
    }
  });
  useEffect(() => { seen.current = null; }, [userId]);
  return (
    <div className="toasts">
      {toasts.map((n) => (
        <div className="toast" key={n.id}>
          <div className="app" style={{ background: "var(--navy)" }}><img src="./synq-logo.png" width={22} height={22} alt="" /></div>
          <div className="grow"><div className="meta">SYNQ · {n.channel === "push" ? "now" : n.channel}</div><b>{n.title}</b><p>{n.body}</p></div>
        </div>
      ))}
    </div>
  );
}

function DemoPanel() {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [, force] = useState(0);
  const say = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 4000); };
  const nav = useNavigate();
  const sc = scenario();
  const switchScenario = async (s: Scenario) => {
    setScenario(s);
    await resetDb(() => buildSeed(clockNow(), s));
    force((x) => x + 1);
    say(`Scenario: ${SCENARIOS[s].label}`);
  };
  return (
    <div className="demo-fab">
      {open && (
        <div className="demo-panel">
          <div className="row between"><b>Demo controls</b><button className="btn sm" onClick={() => setOpen(false)}>Close</button></div>
          <div className="col gap-4">
            <h4>Scenario</h4>
            <select className="input" value={sc} onChange={(e) => switchScenario(e.target.value as Scenario)}>
              {(Object.keys(SCENARIOS) as Scenario[]).map((s) => <option key={s} value={s}>{SCENARIOS[s].label}</option>)}
            </select>
            <span className="hint">{SCENARIOS[sc].hint}</span>
          </div>
          <div className="col gap-4">
            <h4>Clock</h4>
            <div className="row wrap">
              <button className="btn sm" onClick={() => { advance(15 * MIN); jobAutoCheckout(clockNow()); }}>+15 min</button>
              <button className="btn sm" onClick={() => { advance(HOUR); jobAutoCheckout(clockNow()); }}>+1 hour</button>
              <button className="btn sm" onClick={() => { advance(3 * HOUR); jobAutoCheckout(clockNow()); }}>+3 hours</button>
              <button className="btn sm" onClick={() => resetOffset()}>Reset</button>
            </div>
          </div>
          <div className="col gap-4">
            <h4>Run a scheduled job now</h4>
            <div className="row wrap">
              <button className="btn sm" onClick={() => say(`No-show check flagged ${jobNoShowCheck(clockNow())} day(s)`)}>No-show check</button>
              <button className="btn sm" onClick={() => say(`Auto-submitted ${jobAutoSubmit(clockNow())} month(s)`)}>Auto-submit (day 3)</button>
              <button className="btn sm" onClick={() => say(`Escalated ${jobEscalate(clockNow())} request(s)`)}>Leave escalation</button>
              <button className="btn sm" onClick={() => say(`Sent ${jobWeeklyNudge(clockNow())} nudge(s)`)}>Weekly nudge</button>
            </div>
          </div>
          <div className="col gap-4">
            <h4>Demo on real phones</h4>
            <button className="btn sm" onClick={async () => {
              say("Finding this device's location…");
              const g = await getLocation(20_000);
              if (!g.reading) { say(`Could not get the location (${g.error}). Allow location for this page.`); return; }
              const here = { lat: Math.round(g.reading.lat * 1e6) / 1e6, lng: Math.round(g.reading.lng * 1e6) / 1e6, radiusM: Math.max(250, Math.min(1000, g.reading.accuracyM * 3)) };
              mutate((d) => d.offices.forEach((o) => { o.geo = here; o.locationPolicy = "enforce"; }));
              say(`Offices moved here (±${here.radiusM} m). Phones checking in in this room will pass the location check.`);
            }}>Put the office where I am</button>
            <span className="hint">Phones use their real GPS when they open the demo over HTTPS. Press this once in the meeting room so their check-ins pass (or move away to show one going to the manager).</span>
            <h4>Unlock prompt on this computer</h4>
            <label className="check"><input type="checkbox" checked={realBiometrics()} disabled={!webauthnAvailable()} onChange={(e) => { setRealBiometrics(e.target.checked); force((x) => x + 1); }} /> Use real Windows Hello / Touch ID</label>
            <span className="hint">Real phones over HTTPS always use their own fingerprint, face or PIN.</span>
          </div>
          <div className="row wrap">
            <button className="btn sm" onClick={() => nav("/phone-demo")}>Phone demo</button>
            <button className="btn sm" onClick={async () => { await resetDb(() => buildSeed(clockNow(), sc)); say("Demo data reset"); }}>Reset demo data</button>
          </div>
          {msg && <div className="hint" style={{ color: "#7fd1ae" }}>{msg}</div>}
        </div>
      )}
      <button onClick={() => setOpen(!open)}><Icon name="play" size={14} /> Demo</button>
    </div>
  );
}

function PilotUser() {
  const { user, portal } = useSession();
  const role = user.roles.includes("admin") ? "IT admin" : user.roles.includes("hr") ? "HR" : user.roles.includes("manager") ? "Manager" : "Employee";
  return (
    <div className="row">
      <Avatar name={user.name} />
      <div className="hide-sm" style={{ lineHeight: 1.2 }}><b className="small">{user.name}</b><div className="tiny muted">{portal === "manager" ? `${role} · manager portal` : "Employee portal"} · {user.code}</div></div>
    </div>
  );
}
