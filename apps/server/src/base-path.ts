// The path SYNQ is served under. Host-neutral and dependency-free (used by synq-route.mjs too).
/** "/synq/" → "/synq"; "" or "/" → "" (served at the root). Refuses anything that is not a plain path. */
export function cleanBasePath(p: string): string {
  const s = p.trim().replace(/\/+$/, "");
  if (s && !/^(\/[A-Za-z0-9._~-]+)+$/.test(s)) throw new Error(`Base path must look like /synq, not "${p}".`);
  return s;
}
