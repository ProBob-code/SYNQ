import { useEffect, useState, type ReactNode } from "react";
import type { DayState, SheetStatus } from "@synq/core";

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

type IconName = keyof typeof ICONS;
const ICONS = {
  menu: <><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h16" /></>,
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  leave: <><path d="M4 20c4-1 6-4 7-8 1 4 3 7 7 8" /><circle cx="11" cy="6" r="2.5" /></>,
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  phone: <><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18h2" /></>,
  team: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.3 3-5 6-5s5.4 1.7 6 5" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.2c2.7.2 4.4 1.9 5 4.8" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <><path d="M6 6l12 12M18 6 6 18" /></>,
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>,
  send: <><path d="M21 3 10 14" /><path d="m21 3-7 18-4-7-7-4z" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  door: <><path d="M5 21V4a1 1 0 0 1 1-1h9l4 2v16" /><path d="M3 21h18" /><circle cx="12.5" cy="12" r=".8" fill="currentColor" /></>,
  qr: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" /></>,
  log: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  bell: <><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>,
  sap: <><path d="M4 7h16v10H4z" /><path d="M8 11h8M8 14h5" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  warn: <><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  fingerprint: <><path d="M7.5 18.5c1-2 1.5-4 1.5-6.5a3 3 0 0 1 6 0c0 1 0 2-.2 3" /><path d="M12 12c0 3-.6 5.6-2 8" /><path d="M5 15c.6-1.1.9-2.1.9-3a6.1 6.1 0 0 1 9.5-5" /><path d="M18 9.5c.3.8.5 1.6.5 2.5 0 2.5-.4 4.7-1.2 6.5" /><path d="M14.5 21c.6-1 1-2.1 1.3-3.3" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  download: <><path d="M12 4v11m-5-5 5 5 5-5" /><path d="M4 20h16" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 3v5h5" /><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 21v-5h-5" /></>,
  play: <path d="M7 4v16l13-8z" />,
} as const;

export function Pill({ tone = "", children }: { tone?: "" | "good" | "warn" | "bad" | "blue" | "violet" | "dark"; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

export const DAY_STATE: Record<DayState, { label: string; tone: "" | "good" | "warn" | "bad" | "blue" | "violet"; color: string }> = {
  present: { label: "Present", tone: "good", color: "#1f8a5c" },
  remote: { label: "Remote", tone: "good", color: "#3d8b5a" },
  leave: { label: "On leave", tone: "blue", color: "#2563a8" },
  holiday: { label: "Holiday", tone: "violet", color: "#6d4fb3" },
  absent: { label: "Absent", tone: "bad", color: "#c03a2b" },
  unaccounted: { label: "Needs action", tone: "warn", color: "#b7791f" },
  excused: { label: "Excused", tone: "", color: "#677385" },
  weekend: { label: "Weekend", tone: "", color: "#b0b7c3" },
  today: { label: "Today", tone: "blue", color: "#2563a8" },
  future: { label: "—", tone: "", color: "#d3d9e1" },
};

export function DayPill({ state }: { state: DayState }) {
  const s = DAY_STATE[state];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export const SHEET_STATUS: Record<SheetStatus, { label: string; tone: "" | "good" | "warn" | "bad" | "blue" | "violet" | "dark" }> = {
  open: { label: "Open", tone: "" },
  submitted: { label: "Submitted", tone: "blue" },
  approved: { label: "Approved", tone: "good" },
  locked: { label: "Locked", tone: "violet" },
  sent: { label: "Sent to SAP", tone: "dark" },
};

export function SheetPill({ status }: { status: SheetStatus }) {
  const s = SHEET_STATUS[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

const AV = ["#2563a8", "#1f8a5c", "#b7791f", "#6d4fb3", "#c03a2b", "#0f7c8c", "#8a4f9e", "#4f6d2f"];
export function Avatar({ name, size }: { name: string; size?: "lg" }) {
  const ini = name.split(" ").map((p) => p[0]).slice(0, 2).join("");
  const c = AV[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AV.length];
  return <span className={`avatar ${size ?? ""}`} style={{ background: c }}>{ini}</span>;
}

export function Person({ name, sub }: { name: string; sub?: ReactNode }) {
  return (
    <div className="person">
      <Avatar name={name} />
      <div className="grow"><b>{name}</b>{sub && <small>{sub}</small>}</div>
    </div>
  );
}

export function Stat({ label, value, sub, tone = "" }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "" | "good" | "warn" | "bad" }) {
  return (
    <div className={`card stat ${tone}`}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Card({ title, sub, actions, children, pad = false }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; pad?: boolean }) {
  return (
    <div className="card">
      {(title || actions) && (
        <div className="card-head">
          <div>{typeof title === "string" ? <h2>{title}</h2> : title}{sub && <p>{sub}</p>}</div>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {pad ? <div className="card-body">{children}</div> : children}
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

export function Notice({ tone = "", icon = "info", children }: { tone?: "" | "warn" | "bad" | "good"; icon?: IconName; children: ReactNode }) {
  return <div className={`notice ${tone}`}><Icon name={icon} size={16} /><div>{children}</div></div>;
}

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog">
        <div className="modal-head"><h2>{title}</h2><button className="btn ghost sm" onClick={onClose}><Icon name="x" size={16} /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small className="muted small">{hint}</small>}</label>;
}

export function Stars({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  return (
    <span className="stars">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" className={n <= value ? "on" : ""} onClick={() => onChange?.(n)} disabled={!onChange} aria-label={`${n} of 5`}>★</button>
      ))}
    </span>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => <button key={o.value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Wrap a server call: show its plain-words error, or a success message. Works with sync and async calls. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => T | Promise<T>, success?: string | ((r: T) => string)): Promise<T | undefined> => {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      const r = await fn();
      if (success) setOk(typeof success === "function" ? success(r) : success);
      return r;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  const banner = (
    <>
      {error && <Notice tone="bad" icon="warn">{error}</Notice>}
      {ok && <Notice tone="good" icon="check">{ok}</Notice>}
    </>
  );
  return { run, error, ok, busy, banner, clear: () => { setError(null); setOk(null); } };
}

export function SplitBar({ parts, names }: { parts: { projectId: string; pct: number }[]; names: (id: string) => string }) {
  const colors = ["#2563a8", "#1f8a5c", "#b7791f", "#6d4fb3"];
  return (
    <div className="split-bar">
      {parts.map((p, i) => (
        <div key={p.projectId} style={{ width: `${p.pct}%`, background: colors[i % colors.length] }} title={`${names(p.projectId)} ${p.pct}%`}>
          {p.pct >= 25 ? `${names(p.projectId)} ${p.pct}%` : `${p.pct}%`}
        </div>
      ))}
    </div>
  );
}
