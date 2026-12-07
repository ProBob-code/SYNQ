import { StrictMode, Suspense, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import "./styles.css";
import { applyTheme } from "./theme";
applyTheme();
import { buildSeed } from "@synq/engine";
import type { Role } from "@synq/core";
import { detectMode, getMode, initDemo, loadPilot, pilotMe, startPilotPolling } from "./demo/db";
import { now, scenario } from "./demo/clock";
import { isSignedIn, useSession } from "./demo/hooks";
import { Layout } from "./components/Layout";
import PortalPage from "./pages/Portal";
import PhoneApprovals from "./pages/manager/Approvals";
import Today from "./pages/employee/Today";
import EmployeeDashboard from "./pages/employee/Dashboard";
import TeamDashboard from "./pages/manager/TeamDashboard";
import MyMonth from "./pages/employee/MyMonth";
import Leave from "./pages/employee/Leave";
import Skills from "./pages/employee/Skills";
import TeamMonth from "./pages/manager/TeamMonth";
import TeamLeave from "./pages/manager/TeamLeave";
import TeamToday from "./pages/manager/TeamToday";
import { Holidays, LeaveBalances, LeaveTypes, MonthClose, SapSync } from "./pages/hr/Hr";
import { Audit, Offices, People, Privacy, Projects } from "./pages/admin/Admin";
import ApiPage from "./pages/admin/ApiPage";
import SystemPage from "./pages/admin/System";
import { PhoneDemo, Overview, SkillSearch } from "./pages/shared/Shared";
import { EnrollPage, LegalPage, PhoneHomePage, PrivacyPage } from "./pages/phone";

function Guard({ role, roles, children }: { role?: Role; roles?: Role[]; children: ReactNode }) {
  const { has } = useSession();
  // A hidden menu item is a courtesy; the server-side check is the control.
  const ok = role ? has(role) : (roles ?? []).some(has);
  return ok ? <>{children}</> : <div className="notice bad">This page is not available for your role.</div>;
}


/** Where "/" goes after sign-in: manager portal → the team; employee portal → my dashboard. */
function Home() {
  const { has, portal } = useSession();
  if (portal === "manager") return <Navigate to={has("manager") ? "/team/dashboard" : has("hr") ? "/hr/close" : "/admin/people"} replace />;
  return <Navigate to="/me/dashboard" replace />;
}

/** Everything inside the app shell needs a portal sign-in (Employee ID + passkey). */
function SignedIn({ children }: { children: ReactNode }) {
  const [checked, setChecked] = useState(false);
  const pilot = getMode() === "pilot";
  // A session may have started since the page loaded (e.g. right after registering a key).
  useEffect(() => {
    if (pilot && !pilotMe()) loadPilot().then((ok) => { if (ok) startPilotPolling(); setChecked(true); }).catch(() => setChecked(true));
    else setChecked(true);
  }, [pilot]);
  if (!checked) return null;
  if (pilot ? !pilotMe() : !isSignedIn()) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function App() {
  const demo = getMode() === "demo";
  return (
    <HashRouter>
      <Routes>
        {/* Phone and tablet screens: no app shell, no sign-in */}
        <Route path="/phone" element={<PhoneHomePage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<LegalPage doc="terms" />} />
        <Route path="/safety" element={<LegalPage doc="safety" />} />
        <Route path="/enroll/:token" element={<EnrollPage />} />
        <Route path="/login" element={<PortalPage />} />
        <Route path="/login/:portal" element={<PortalPage />} />

        <Route element={<SignedIn><Layout /></SignedIn>}>
          <Route path="/" element={<Home />} />
          {demo && <Route path="/overview" element={<Overview />} />}
          <Route path="/me" element={<Today />} />
          <Route path="/me/dashboard" element={<EmployeeDashboard />} />
          <Route path="/team/dashboard" element={<Guard role="manager"><TeamDashboard /></Guard>} />
          <Route path="/me/month" element={<MyMonth />} />
          <Route path="/me/leave" element={<Leave />} />
          <Route path="/me/skills" element={<Skills />} />
          <Route path="/team" element={<Guard role="manager"><TeamMonth /></Guard>} />
          <Route path="/team/leave" element={<Guard role="manager"><TeamLeave /></Guard>} />
          <Route path="/team/approvals" element={<Guard roles={["manager", "admin"]}><PhoneApprovals /></Guard>} />
          <Route path="/team/today" element={<Guard role="manager"><TeamToday /></Guard>} />
          <Route path="/hr/close" element={<Guard role="hr"><MonthClose /></Guard>} />
          <Route path="/hr/sap" element={<Guard role="hr"><SapSync /></Guard>} />
          <Route path="/hr/leave-types" element={<Guard role="hr"><LeaveTypes /></Guard>} />
          <Route path="/hr/balances" element={<Guard role="hr"><LeaveBalances /></Guard>} />
          <Route path="/hr/holidays" element={<Guard role="hr"><Holidays /></Guard>} />
          <Route path="/projects" element={<Guard roles={["hr", "admin"]}><Projects /></Guard>} />
          <Route path="/admin/people" element={<Guard role="admin"><People /></Guard>} />
          <Route path="/admin/offices" element={<Guard roles={["admin", "hr"]}><Offices /></Guard>} />
          <Route path="/admin/privacy" element={<Guard role="admin"><Privacy /></Guard>} />
          <Route path="/admin/api" element={<Guard role="admin"><ApiPage /></Guard>} />
          <Route path="/admin/system" element={<Guard roles={["admin", "hr"]}><SystemPage /></Guard>} />
          <Route path="/admin/audit" element={<Guard roles={["admin", "hr"]}><Audit /></Guard>} />
          <Route path="/skills" element={<SkillSearch />} />
          {demo && <Route path="/phone-demo" element={<PhoneDemo />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}

async function boot() {
  if ((await detectMode()) === "pilot") {
    // Offline: no session data, but the phone screen (#/phone) still works and queues check-ins.
    if (await loadPilot().catch(() => false)) startPilotPolling();
    registerOfflineShell();
  } else {
    await initDemo(() => buildSeed(now(), scenario()));
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Suspense fallback={null}><App /></Suspense>
    </StrictMode>,
  );
}

/** Keep the app itself on the phone so it opens with no network (pilot, HTTPS only). */
function registerOfflineShell() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register("./sw.js").catch(() => { /* the app still works online */ });
}

boot();
