import { useState } from "react";
import { Card, Icon, Notice, PageHead, Pill } from "../../components/ui";

const TOKEN = "demo-skillmap-token";

const ENDPOINTS = [
  { path: "/project-hours?since=2026-03", title: "Approved hours per person × project × month", note: "The main feed. Filters: since, until (YYYY-MM), employeeCode, projectCode." },
  { path: "/employees/40010105/hours", title: "One person's approved hours by project", note: "Evidence for the skill page: totals, first/last month, monthly breakdown." },
  { path: "/projects/P-24017/actuals", title: "Project actuals", note: "Hours spent per person on a project, without asking anyone." },
  { path: "/months", title: "Which months are final", note: "Poll this (or take the month.locked webhook) and re-pull hours when a month turns final." },
  { path: "/employees", title: "People", note: "Codes, SAP numbers, manager — to match your own user records." },
  { path: "/projects", title: "Projects", note: "Codes come from SAP project / cost codes." },
];

export default function ApiPage() {
  const base = `${location.origin}${location.pathname.replace(/\/$/, "")}/api/v1/skillmap`.replace(/\/index\.html/, "");
  const [out, setOut] = useState<{ path: string; status: number; body: string } | null>(null);
  const run = async (path: string) => {
    const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    const text = await r.text();
    setOut({ path, status: r.status, body: text.length > 6000 ? `${text.slice(0, 6000)}\n…` : text });
  };
  return (
    <>
      <PageHead
        title="Skills API"
        sub="Any skills, resourcing or HR platform can pull approved project hours from here and use them as evidence on each skill — read-only, server-to-server."
      />
      <div className="grid g-main">
        <div className="col gap-16">
          <Card title="Endpoints" sub="GET only · JSON · Authorization: Bearer <token>">
            <div className="list">
              {ENDPOINTS.map((e) => (
                <div className="li" key={e.path} style={{ alignItems: "flex-start" }}>
                  <Pill tone="good">GET</Pill>
                  <div className="grow">
                    <div className="mono" style={{ wordBreak: "break-all" }}>/api/v1/skillmap{e.path}</div>
                    <b className="small">{e.title}</b>
                    <div className="small muted">{e.note}</div>
                  </div>
                  <button className="btn sm" onClick={() => run(e.path)}><Icon name="play" size={14} /> Try</button>
                </div>
              ))}
            </div>
          </Card>
          {out && (
            <Card title={<span className="row"><span className="mono small">GET …{out.path}</span><Pill tone={out.status === 200 ? "good" : "bad"}>{out.status}</Pill></span>}>
              <pre className="mono" style={{ margin: 0, padding: 16, maxHeight: 460, overflow: "auto", background: "#0f1720", color: "#d7e3f0", borderRadius: "0 0 12px 12px", fontSize: 12 }}>{out.body}</pre>
            </Card>
          )}
        </div>
        <div className="col gap-16">
          <Card title="Connection" pad>
            <dl className="kv small">
              <dt>Base URL</dt><dd className="mono" style={{ wordBreak: "break-all" }}>{base}</dd>
              <dt>Token (demo)</dt><dd className="mono">{TOKEN}</dd>
              <dt>Pilot server</dt><dd>Same paths on your SYNQ server; the token is printed by <span className="mono">npm run setup</span> (in <span className="mono">data/config.json</span>)</dd>
            </dl>
            <pre className="mono tiny" style={{ background: "var(--surface-2)", padding: 10, borderRadius: 8, whiteSpace: "pre-wrap", marginTop: 12 }}>{`curl -H "Authorization: Bearer ${TOKEN}" \\\n  "${base}/employees/40010105/hours"`}</pre>
          </Card>
          <Notice icon="shield">
            <b>Never exposed:</b> daily check-ins, breaks, short days, leave or LOP. Other teams see only the skill, the hours and the project names. Only months a manager approved and HR locked are returned, so hours cannot be inflated.
          </Notice>
          <Card title="What the consuming platform does" pad>
            <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
              <li>Keeps skills, self-ratings and the per-project skill tags (confirmed by the project lead).</li>
              <li>Pulls <span className="mono">/project-hours</span> nightly, or when <span className="mono">/months</span> shows a newly final month.</li>
              <li>Evidence for a skill = approved hours on the projects where that skill is confirmed.</li>
              <li>Links people by <span className="mono">employeeCode</span> (or SAP number / email).</li>
            </ol>
            <p className="small muted mt-8">Full contract: <span className="mono">docs/skills-api.md</span> and <span className="mono">docs/openapi.yaml</span>.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
