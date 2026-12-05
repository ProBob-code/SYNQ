// Skills API (/api/v1/skillmap/*) — read-only feed of approved project
// hours for any skills / resourcing platform. Pure: takes the state, returns status + body.
// Callers check the bearer token. Contract: docs/openapi.yaml.
import type { DB } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;

export function skillmapApi(db: DB, path: string, query: URLSearchParams): { status: number; body: unknown } {
  const emp = (id: string) => db.employees.find((e) => e.id === id)!;
  const proj = (id: string) => db.projects.find((p) => p.id === id)!;
  const sheet = (employeeId: string, month: string) => db.monthSheets.find((s) => s.employeeId === employeeId && s.month === month);
  // Only months a manager approved and HR locked count (plus imported history).
  const final = (h: { employeeId: string; month: string; source: string }) => h.source === "imported" || ["locked", "sent"].includes(sheet(h.employeeId, h.month)?.status ?? "");
  const hours = db.projectHours.filter(final).filter((h) => emp(h.employeeId) && proj(h.projectId));
  const q = (k: string) => query.get(k) ?? undefined;
  const badMonth = (v?: string) => v !== undefined && !/^\d{4}-\d{2}$/.test(v);
  const lockedAt = (employeeId: string, month: string) => {
    const t = sheet(employeeId, month)?.lockedAt;
    return t ? new Date(t).toISOString() : null;
  };

  if (path === "/months") {
    const months = [...new Set(db.monthSheets.map((s) => s.month))].sort().reverse();
    return {
      status: 200,
      body: {
        data: months.map((m) => {
          const ss = db.monthSheets.filter((s) => s.month === m);
          const fin = ss.filter((s) => s.status === "locked" || s.status === "sent");
          const last = Math.max(0, ...fin.map((s) => s.lockedAt ?? 0));
          return { month: m, final: fin.length === ss.length, finalEmployees: fin.length, employees: ss.length, lastLockedAt: last ? new Date(last).toISOString() : null };
        }),
      },
    };
  }
  if (path === "/employees") {
    return {
      status: 200,
      body: { data: db.employees.map((e) => ({ code: e.code, sapPernr: e.sapPernr, name: e.name, email: e.email, title: e.title, office: db.offices.find((o) => o.id === e.officeId)?.name ?? null, managerCode: db.employees.find((m) => m.id === e.managerId)?.code ?? null, active: e.active })) },
    };
  }
  if (path === "/projects") {
    return { status: 200, body: { data: db.projects.map((p) => ({ code: p.code, name: p.name, from: p.from, to: p.to, leadCode: db.employees.find((e) => e.id === p.leadId)?.code ?? null })) } };
  }
  if (path === "/project-hours") {
    if (badMonth(q("since")) || badMonth(q("until"))) return { status: 400, body: { error: "since / until must be YYYY-MM" } };
    const since = q("since") ?? "0000-00";
    const until = q("until") ?? "9999-12";
    const ec = q("employeeCode");
    const pc = q("projectCode");
    const data = hours
      .filter((h) => h.month >= since && h.month <= until)
      .filter((h) => (!ec || emp(h.employeeId).code === ec) && (!pc || proj(h.projectId).code === pc))
      .sort((a, b) => a.month.localeCompare(b.month) || emp(a.employeeId).code.localeCompare(emp(b.employeeId).code))
      .map((h) => ({
        employeeCode: emp(h.employeeId).code, sapPernr: emp(h.employeeId).sapPernr, employeeName: emp(h.employeeId).name,
        projectCode: proj(h.projectId).code, projectName: proj(h.projectId).name, month: h.month,
        approvedHours: round2(h.minutes / 60), source: h.source, lockedAt: lockedAt(h.employeeId, h.month),
      }));
    return { status: 200, body: { data } };
  }
  let m = path.match(/^\/employees\/([^/]+)\/hours$/);
  if (m) {
    const e = db.employees.find((x) => x.code === decodeURIComponent(m![1]));
    if (!e) return { status: 404, body: { error: "Employee not found." } };
    if (badMonth(q("since"))) return { status: 400, body: { error: "since must be YYYY-MM" } };
    const since = q("since") ?? "0000-00";
    const by = new Map<string, { projectCode: string; projectName: string; approvedHours: number; from: string; to: string; months: { month: string; approvedHours: number }[] }>();
    for (const h of hours.filter((x) => x.employeeId === e.id && x.month >= since).sort((a, b) => a.month.localeCompare(b.month))) {
      const p = proj(h.projectId);
      const row = by.get(p.code) ?? { projectCode: p.code, projectName: p.name, approvedHours: 0, from: h.month, to: h.month, months: [] };
      row.approvedHours = round2(row.approvedHours + h.minutes / 60);
      row.to = h.month;
      row.months.push({ month: h.month, approvedHours: round2(h.minutes / 60) });
      by.set(p.code, row);
    }
    return { status: 200, body: { employeeCode: e.code, data: [...by.values()] } };
  }
  m = path.match(/^\/projects\/([^/]+)\/actuals$/);
  if (m) {
    const p = db.projects.find((x) => x.code === decodeURIComponent(m![1]));
    if (!p) return { status: 404, body: { error: "Project not found." } };
    const by = new Map<string, { employeeCode: string; employeeName: string; approvedHours: number; from: string; to: string }>();
    for (const h of hours.filter((x) => x.projectId === p.id)) {
      const e = emp(h.employeeId);
      const row = by.get(e.code) ?? { employeeCode: e.code, employeeName: e.name, approvedHours: 0, from: h.month, to: h.month };
      row.approvedHours = round2(row.approvedHours + h.minutes / 60);
      if (h.month < row.from) row.from = h.month;
      if (h.month > row.to) row.to = h.month;
      by.set(e.code, row);
    }
    return { status: 200, body: { projectCode: p.code, data: [...by.values()].sort((a, b) => b.approvedHours - a.approvedHours) } };
  }
  return { status: 404, body: { error: "Unknown endpoint. See docs/skills-api.md" } };
}
