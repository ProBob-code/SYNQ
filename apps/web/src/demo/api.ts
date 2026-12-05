// One way to write, in both modes. Pages call `api.<action>(...)` and await it.
// Demo: runs the engine action here. Pilot: POST /api/call/<action>; the
// server decides who you are (session) and the time.
import { runCall, sapFile as demoSapFile, CALLS, type CallArgs, type CallName, type CallResult } from "@synq/engine";
import { getMode, loadPilot, pilotMe } from "./db";
import { now as clockNow } from "./clock";
import { clearSession, sessionUserId } from "./hooks";

export class ApiError extends Error {}

async function call<N extends CallName>(name: N, args: CallArgs<N>): Promise<Awaited<CallResult<N>>> {
  if (getMode() === "demo") {
    return runCall(name, { actorId: sessionUserId(), now: clockNow() }, args) as Awaited<CallResult<N>>;
  }
  const r = await fetch(`./api/call/${name}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ args }),
  });
  const j = await r.json().catch(() => ({ error: `Server error ${r.status}` }));
  if (!r.ok) throw new ApiError(j.error ?? `Server error ${r.status}`);
  await loadPilot(); // show the change straight away
  return j.result;
}

type Api = { [N in CallName]: (...args: CallArgs<N>) => Promise<Awaited<CallResult<N>>> };

export const api = Object.fromEntries(Object.keys(CALLS).map((n) => [n, (...args: unknown[]) => call(n as CallName, args as never)])) as Api;

/** Download the SAP upload file for a month. */
export function downloadSapFile(month: string) {
  if (getMode() === "pilot") {
    location.href = `./api/hr/sap-file/${month}`;
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([demoSapFile(month, clockNow())], { type: "text/csv" }));
  a.download = `sap-attendance-${month}.csv`;
  a.click();
}

export async function signOut() {
  if (getMode() === "pilot") await fetch("./api/auth/signout", { method: "POST", credentials: "same-origin" });
  else clearSession();
  location.hash = "#/login";
  location.reload();
}
