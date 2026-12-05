// What SYNQ keeps and never keeps, in one place: shown when a phone is
// registered, on the phone screen (link), on the public privacy page and on
// the admin's "Data we keep" page. Keep it true to the code: if the code
// changes what is collected, change this text in the same commit.
import { Icon } from "./ui";
import { LegalLinks } from "./LegalDoc";

export const NEVER_COLLECTED = [
  "Your fingerprint, face or any other biometric. Your phone checks it itself and only tells SYNQ “verified”.",
  "Your phone PIN, pattern or password, and the private half of your passkey. They never leave the phone.",
  "Your location in the background. SYNQ reads it once, only at the moment you tap to check in or out, and at registration. There is no tracking during the day, after work, or on days off.",
  "Your location on an approved work-from-home or on-duty day.",
  "Your exact position on a normal check-in at the office: only “at the office” and the distance are kept.",
  "Where your phone was when you registered it: only how far it was from the office.",
  "Your phone number, contacts, photos, camera, microphone, other apps or browsing.",
];

export const COLLECTED: [string, string][] = [
  ["Name, Employee ID, SAP number, office, manager", "Who the hours belong to; payroll in SAP"],
  ["A public key for your phone, its model, OS and browser", "Check that a check-in was signed by your registered phone. Useless to anyone else."],
  ["Each check-in and check-out time (breaks are the gaps between them)", "Hours, breaks, LOP, the monthly timesheet"],
  ["At each check-in / out: “at the office” or not, and the distance", "Confirm attendance was at the office"],
  ["Exact position only for a check-in away from the office", "So your manager can approve it (for example a client visit), then it serves as the record of that decision"],
  ["Leave requests and balances", "Leave and payroll"],
  ["Audit log: who changed what, and when", "Disputes and audits"],
];

export function PrivacyNote({ compact }: { compact?: boolean }) {
  return (
    <div className="card card-pad col gap-4 small">
      <div className="row"><Icon name="shield" size={16} /><b>Your privacy</b></div>
      <div className="row mt-4"><Icon name="x" size={14} /><span className="muted"><b>Never</b> your fingerprint, face, PIN or password. Your phone checks them and never shares them.</span></div>
      <div className="row"><Icon name="x" size={14} /><span className="muted"><b>No tracking.</b> Location is read once, only when you tap to check in or out. Nothing runs in the background.</span></div>
      {!compact && <div className="row"><Icon name="x" size={14} /><span className="muted">No location on approved work-from-home days. No contacts, photos or phone number.</span></div>}
      <div className="row mt-4"><Icon name="check" size={14} /><span className="muted">Kept: your check-in / out times, whether you were at the office, and this phone's model and public key.</span></div>
      <LegalLinks />
    </div>
  );
}

/** The full notice: public, no sign-in needed (linked from the phone, the sign-in page and registration). */
export function PrivacyNotice() {
  return (
    <div className="col gap-16">
      <div className="card card-pad col gap-8">
        <b>Never collected</b>
        {NEVER_COLLECTED.map((x) => <div className="row" key={x} style={{ alignItems: "flex-start" }}><span style={{ color: "var(--bad)" }}><Icon name="x" size={16} /></span><span className="small">{x}</span></div>)}
      </div>
      <div className="card card-pad col gap-8">
        <b>What is kept, and why</b>
        {COLLECTED.map(([a, b]) => <div className="row" key={a} style={{ alignItems: "flex-start" }}><span style={{ color: "var(--good)" }}><Icon name="check" size={16} /></span><div><b className="small">{a}</b><div className="small muted">{b}</div></div></div>)}
      </div>
      <div className="card card-pad col gap-8 small">
        <b>Who sees it</b>
        <span className="muted">You see all of your own data. Your manager sees your team's attendance, leave and check-ins away from the office. HR sees attendance, leave and payroll data for everyone. IT administrators manage people and phones; they do not see attendance. Other colleagues see only your name, Employee ID, title, office and manager, and the skill map (your skills and the approved hours per project). They never see your check-in times, location or leave.</span>
        <b className="mt-8">Where it is kept</b>
        <span className="muted">Only on your organisation's own SYNQ server. No cloud service, no advertising, no sale or sharing outside the organisation. Approved monthly totals go to payroll, and approved project hours can feed the organisation's skills platform.</span>
        <b className="mt-8">When you are offline</b>
        <span className="muted">A check-in made with no network is saved on your phone, signed by its passkey, and uploaded when the network is back. It holds only that check-in (time, what you tapped, and the one location reading), and is removed from the phone once the server has it.</span>
        <b className="mt-8">Your rights</b>
        <span className="muted">You can ask HR to see, correct or explain any of your data, and to remove a phone you no longer use. Questions or complaints go to HR, who involve the company's data-protection contact.</span>
      </div>
      <p className="tiny muted">This summary describes what the SYNQ software does. The policy below is a draft until HR and legal approve it and set the retention periods.</p>
    </div>
  );
}
