import type { ReactNode } from "react";
import { fmtClock } from "@synq/core";
import { useNow } from "../demo/hooks";
import { Brand, ThemeToggle } from "../theme";

/** A phone outline on desktop; on a real phone the content fills the screen. */
export function PhoneFrame({ children, url }: { children: ReactNode; url?: string }) {
  const now = useNow(10_000);
  return (
    <div className="phone">
      <div className="phone-screen">
        <div className="phone-notch" />
        <div className="phone-status"><span>{fmtClock(now)}</span><span>5G ▮▮▮ 82%</span></div>
        {url && <div className="phone-url">🔒 {url}</div>}
        {children}
      </div>
    </div>
  );
}

export const isPhoneSized = () => window.matchMedia("(max-width: 520px)").matches;

/** Real phones get the content full-screen; desktops see it inside a phone frame. */
export function PhoneScreen({ children, url }: { children: ReactNode; url?: string }) {
  if (isPhoneSized()) return <div style={{ minHeight: "100vh", background: "var(--bg)", display: "flex", flexDirection: "column" }}><div className="phone-body" style={{ position: "relative" }}>{children}</div></div>;
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--bg)" }}>
      <PhoneFrame url={url}><div className="phone-body">{children}</div></PhoneFrame>
    </div>
  );
}

export function TabletFrame({ children }: { children: ReactNode }) {
  return <div className="tablet"><div className="tablet-screen">{children}</div></div>;
}

export function AppHeader({ subtitle }: { subtitle?: string }) {
  return (
    <div className="row between" style={{ padding: "4px 0" }}>
      <Brand size={30} word={16} sub={subtitle} />
      <ThemeToggle />
    </div>
  );
}
