// Full-screen routes opened on a phone (no app shell).
// Demo: the in-browser engine plays the server. Pilot: real passkeys + server.
import { useParams } from "react-router-dom";
import { useDb } from "../demo/hooks";
import { getMode } from "../demo/db";
import { deviceByCredential, emp } from "@synq/engine";
import { EnrollFlow, simulatedGeo } from "../components/PhoneApp";
import { PilotEnroll } from "../components/PilotPhone";
import { ClockPhone } from "../components/ClockPhone";
import { AppHeader, PhoneScreen, isPhoneSized } from "../components/Frames";
import { phoneBinding } from "../demo/phone";
import { PrivacyNotice } from "../components/Privacy";
import { LEGAL_DOCS, LegalDoc, type LegalDocId } from "../components/LegalDoc";

const pilot = () => getMode() === "pilot";
/** Demo on a real phone over HTTPS: use the phone's real GPS instead of the simulated one. */
const realGeo = () => isPhoneSized() && window.isSecureContext && "geolocation" in navigator;

export function PhoneHomePage() {
  return <PhoneScreen url={`${location.host}/phone`}>{pilot() ? <ClockPhone binding={phoneBinding()} /> : <DemoPhoneHome />}</PhoneScreen>;
}

function DemoPhoneHome() {
  const db = useDb();
  const binding = phoneBinding();
  const d = binding ? deviceByCredential(db, binding.credentialId) : undefined;
  const person = d ? emp(db, d.employeeId) : undefined;
  const office = db.offices.find((o) => o.id === person?.officeId);
  return <ClockPhone binding={d && !d.revokedAt ? binding : null} personName={person?.name} simulatedLocation={realGeo() ? undefined : () => simulatedGeo("office", office?.geo)} />;
}

export function EnrollPage() {
  const { token = "" } = useParams();
  return (
    <PhoneScreen url={`${location.host}/enroll`}>
      {pilot() ? <PilotEnroll token={token} /> : <EnrollFlow token={token} />}
    </PhoneScreen>
  );
}

/** Privacy policy, Terms of use, Safety measures: public, no sign-in. */
export function LegalPage({ doc }: { doc: LegalDocId }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)", padding: 20 }}>
      <div className="col gap-16" style={{ maxWidth: 820, margin: "0 auto" }}>
        <AppHeader subtitle={LEGAL_DOCS[doc].title} />
        <div className="row wrap gap-8">
          {(Object.keys(LEGAL_DOCS) as LegalDocId[]).map((k) => <a key={k} className={`btn sm ${k === doc ? "primary" : ""}`} href={LEGAL_DOCS[k].path}>{LEGAL_DOCS[k].title}</a>)}
        </div>
        {doc === "privacy" && (
          <details className="card card-pad">
            <summary><b>At a glance</b> — what is never collected, and what is kept</summary>
            <div className="mt-8"><PrivacyNotice /></div>
          </details>
        )}
        <div className="card card-pad"><LegalDoc id={doc} /></div>
        <a className="btn" href="#/phone">Back</a>
      </div>
    </div>
  );
}

export const PrivacyPage = () => <LegalPage doc="privacy" />;
