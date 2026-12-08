// SYNQ inside a product's own Node server (embed.ts): one port, SYNQ under /synq,
// the product's other routes untouched.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSynqServer, readSynqEnv, type SynqServer } from "../src/embed";

// A tiny stand-in for the built web app, so the test needs no `npm run build` first.
const WEB = mkdtempSync(join(tmpdir(), "synq-web-"));
mkdirSync(join(WEB, "assets"));
writeFileSync(join(WEB, "index.html"), '<!doctype html><html><head><script type="module" src="./assets/index-test.js"></script></head><body><div id="root"></div></body></html>');
writeFileSync(join(WEB, "assets", "index-test.js"), "console.log('synq');");
let synq: SynqServer;
let server: Server;
let base: string;
const logs: string[] = [];
const tzBefore = process.env.TZ;

beforeAll(async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "synq-embed-"));
  server = createServer((req, res) => {
    // The product: its own routes, then SYNQ for /synq/*.
    if (req.url === "/") { res.end("product home"); return; }
    synq.handle(req, res, () => { res.statusCode = 404; res.end("product 404"); });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  synq = await createSynqServer({
    dataDir, origin: base, timezone: "Asia/Kolkata", webDist: WEB, jobs: false, log: (m) => logs.push(m),
    firstStart: { officeName: "Acme HQ", admin: { name: "Ada Admin", code: "ada", email: "ada@acme.test" } },
  });
});
afterAll(() => { synq?.close(); server?.close(); });

const get = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { redirect: "manual", ...init });

describe("SYNQ inside a product's server", () => {
  it("creates the organisation on first start and generates its secrets", () => {
    expect(logs.join("\n")).toMatch(/first start: created "Acme HQ" with admin Ada Admin/);
    expect(logs.join("\n")).toContain(`${base}/synq/#/enroll/`);
    expect(synq.url).toBe(`${base}/synq`);
    expect(synq.integrationToken).toMatch(/^synq_int_/);
  });

  it("serves SYNQ under /synq and leaves the product's routes alone", async () => {
    expect(await (await get("/")).text()).toBe("product home");
    expect((await get("/elsewhere")).status).toBe(404);
    const redirect = await get("/synq");
    expect(redirect.status).toBe(301);
    expect(redirect.headers.get("location")).toBe("/synq/");
    const page = await get("/synq/");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<div id=\"root\">");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect((await get("/")).headers.get("content-security-policy")).toBeNull(); // SYNQ's headers stay on SYNQ's pages
    const health = await (await get("/synq/api/health")).json();
    expect(health.ok).toBe(true);
  });

  it("serves the web app's files with the right types", async () => {
    const html = await (await get("/synq/")).text();
    const js = html.match(/src="\.?\/?(assets\/[^"]+\.js)"/)![1];
    const r = await get(`/synq/${js}`);
    expect(r.headers.get("content-type")).toMatch(/javascript/);
    expect(r.headers.get("cache-control")).toContain("immutable");
    expect((await get("/synq/../../package.json")).status).not.toBe(500);
    expect(await (await get("/synq/%2e%2e/%2e%2e/package.json")).text()).not.toContain("\"workspaces\"");
  });

  it("the integration API works through the product's port, and sign-in links point under /synq", async () => {
    const auth = { authorization: `Bearer ${synq.integrationToken}`, "content-type": "application/json" };
    const put = await get("/synq/api/v1/integration/people/dev", { method: "PUT", headers: auth, body: JSON.stringify({ name: "Dev Patel", manager: "ada" }) });
    expect(put.status).toBe(201);
    const sso = await (await get("/synq/api/v1/integration/sso", { method: "POST", headers: auth, body: JSON.stringify({ code: "dev" }) })).json();
    expect(sso.url.startsWith(`${base}/synq/api/sso/`)).toBe(true);
    const hop = await get(new URL(sso.url).pathname);
    expect(hop.status).toBe(302);
    const cookie = hop.headers.get("set-cookie")!;
    expect(cookie).toMatch(/Path=\/synq/); // the product's own cookies and SYNQ's never mix
    const state = await (await get("/synq/api/state", { headers: { cookie: cookie.split(";")[0] } })).json();
    expect(state.user.code).toBe("dev");
  });

  it("fetch() works for fetch-style servers too", async () => {
    const r = await synq.fetch(new Request(`${base}/synq/api/health`));
    expect((await r.json()).ok).toBe(true);
  });

  it("never touches the process's time zone", () => {
    expect(process.env.TZ).toBe(tzBefore);
  });

  it("only one SYNQ per process", async () => {
    await expect(createSynqServer({ dataDir: mkdtempSync(join(tmpdir(), "synq-embed-2-")), origin: base })).rejects.toThrow(/already running/);
  });

  it("reads a synq/.env written by `synq init --embedded`", () => {
    const dir = mkdtempSync(join(tmpdir(), "synq-env-"));
    const file = join(dir, ".env");
    writeFileSync(file, [
      "SYNQ_URL=https://app.example.com/synq", "SYNQ_DATA_DIR=data", "SYNQ_TIMEZONE=Europe/Madrid",
      "SYNQ_INTEGRATION_TOKEN=synq_int_x", "SYNQ_WEBHOOK_URL=https://app.example.com/hooks/synq", "SYNQ_OFFICE_NAME=Madrid",
    ].join("\n"));
    const o = readSynqEnv(file);
    expect(o).toMatchObject({ origin: "https://app.example.com", basePath: "/synq", timezone: "Europe/Madrid", dataDir: join(dir, "data"), webhookUrls: ["https://app.example.com/hooks/synq"] });
    expect(o.secrets?.integrationToken).toBe("synq_int_x");
    expect(o.firstStart?.officeName).toBe("Madrid");
    expect(readFileSync(file, "utf8")).toContain("SYNQ_URL"); // unchanged
  });
});
