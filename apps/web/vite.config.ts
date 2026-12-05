import { defineConfig, type Plugin, type Connect } from "vite";
import react from "@vitejs/plugin-react";
type SkillmapApi = (db: never, path: string, q: URLSearchParams) => { status: number; body: unknown };
let skillmapApi: SkillmapApi | null = null; // loaded through Vite (the engine is TypeScript source)

const DEMO_SKILLMAP_TOKEN = "demo-skillmap-token";

/**
 * Demo-only shared state: the browser "server" in src/demo keeps its data here
 * so a real phone on the same network and the laptop showing the portals share
 * one copy. In memory only — restarting `npm run dev` starts fresh.
 * The pilot replaces all of this with apps/server (self-hosted Node.js + SQLite).
 */
function demoStatePlugin(): Plugin {
  let rev = 0;
  let state: unknown = null;
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    const url = (req.url ?? "").split("?")[0];
    const sm = url.indexOf("/api/v1/skillmap");
    if (sm >= 0) {
      const out = (code: number, body: unknown) => {
        res.statusCode = code;
        res.setHeader("content-type", "application/json");
        res.setHeader("access-control-allow-origin", "*");
        res.setHeader("access-control-allow-headers", "Authorization, Content-Type");
        res.end(JSON.stringify(body, null, 2));
      };
      if (req.method === "OPTIONS") return out(204, null);
      const q = new URL(req.url ?? "/", "http://x").searchParams;
      const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") || q.get("token");
      if (token !== DEMO_SKILLMAP_TOKEN) return out(401, { error: "Missing or wrong API token." });
      if (!state) return out(503, { error: "Demo data not loaded yet — open the app once." });
      if (!skillmapApi) return out(503, { error: "Starting up — try again in a second." });
      const r = skillmapApi((state as { db: never }).db, url.slice(sm + "/api/v1/skillmap".length) || "/", q);
      return out(r.status, r.body);
    }
    if (!url.endsWith("/__demo/state") && !url.endsWith("/__demo/rev")) return next();
    const send = (code: number, body: unknown) => {
      res.statusCode = code;
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");
      res.end(JSON.stringify(body));
    };
    if (url.endsWith("/rev")) return send(200, { rev });
    if (req.method === "GET") return send(200, { rev, state });
    if (req.method === "DELETE") { state = null; rev++; return send(200, { rev }); }
    if (req.method === "PUT") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        try {
          const { baseRev, state: next } = JSON.parse(raw);
          if (state !== null && baseRev !== rev) return send(409, { rev, state });
          state = next;
          rev++;
          send(200, { rev });
        } catch {
          send(400, { error: "bad json" });
        }
      });
      return;
    }
    next();
  };
  return {
    name: "tr-demo-state",
    configureServer(server) {
      server.middlewares.use(handler);
      server.ssrLoadModule("@synq/engine").then((m) => { skillmapApi = (m as { skillmapApi: SkillmapApi }).skillmapApi; }).catch((e) => console.error(e));
    },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}

export default defineConfig({
  plugins: [react(), demoStatePlugin()],
  base: "./",
  server: { port: 5173, host: true, allowedHosts: true },
  preview: { port: 4173, host: true, allowedHosts: true },
});
