// Light / dark theme. Default follows the device; the choice is remembered.
import { useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";
const KEY = "synq.theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export const themePref = (): ThemePref => (localStorage.getItem(KEY) as ThemePref) || "system";
export const resolvedTheme = (p = themePref()): "light" | "dark" => (p === "system" ? (media().matches ? "dark" : "light") : p);

export function applyTheme(p = themePref()) {
  const t = resolvedTheme(p);
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#081118" : "#0e2430");
}

export function setThemePref(p: ThemePref) {
  localStorage.setItem(KEY, p);
  applyTheme(p);
  window.dispatchEvent(new Event("synq-theme"));
}

media().addEventListener?.("change", () => { if (themePref() === "system") applyTheme(); });

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(themePref());
  useEffect(() => {
    const on = () => setPref(themePref());
    window.addEventListener("synq-theme", on);
    return () => window.removeEventListener("synq-theme", on);
  }, []);
  return { pref, resolved: resolvedTheme(pref), set: setThemePref };
}

const Sun = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" /></svg>;
const Moon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2z" /></svg>;
const Auto = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" /></svg>;

export function ThemeToggle() {
  const { pref, set } = useTheme();
  return (
    <div className="theme-toggle" role="group" aria-label="Theme">
      <button className={pref === "light" ? "on" : ""} onClick={() => set("light")} title="Light"><Sun /></button>
      <button className={pref === "dark" ? "on" : ""} onClick={() => set("dark")} title="Dark"><Moon /></button>
      <button className={pref === "system" ? "on" : ""} onClick={() => set("system")} title="Same as this device"><Auto /></button>
    </div>
  );
}

/** SYNQ logo + wordmark. */
export function Brand({ size = 34, word = 18, sub }: { size?: number; word?: number; sub?: string }) {
  return (
    <span className="brand-lockup">
      <img src="./synq-logo.png" width={size} height={size} alt="SYNQ" />
      <span style={{ lineHeight: 1.1 }}>
        <span className="word" style={{ fontSize: word }}>SYNQ</span>
        {sub && <span className="tiny muted" style={{ display: "block", letterSpacing: "0.02em" }}>{sub}</span>}
      </span>
    </span>
  );
}
