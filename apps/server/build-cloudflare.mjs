// `npm run build:cloudflare` — SYNQ for Cloudflare Workers, as one file a product's
// Worker imports (or deploys on its own):
//
//   apps/server/dist/cloudflare/
//     synq-worker.mjs     the Durable Object, synqFetch/synqInfo, and a default Worker — web app included
//     synq-worker.d.mts   TypeScript types
//     synq-route.mjs      just the routing helpers, for backend code that also loads in Node (+ .d.mts)
//     wrangler.jsonc      ready-made config to deploy SYNQ on its own Worker
//     LICENSE, NOTICE
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const here = import.meta.dirname;
const root = resolve(here, "../..");

/** Bundles the Worker with the web app in `webDir` into `outFile` (also used by the tests, with a stand-in web app). */
export async function buildWorker(webDir, outFile) {
  // The web app becomes a module: URL path → text, or base64 for binary files.
  const TEXT = /\.(html|js|mjs|css|json|webmanifest|svg|txt|map)$/i;
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      const path = `/${relative(webDir, full).split(sep).join("/")}`;
      files[path] = TEXT.test(name) ? { text: readFileSync(full, "utf8") } : { base64: readFileSync(full).toString("base64") };
    }
  };
  walk(webDir);
  const webFiles = {
    name: "synq-web-files",
    setup(b) {
      b.onResolve({ filter: /^synq:web-files$/ }, () => ({ path: "web-files", namespace: "synq" }));
      b.onLoad({ filter: /.*/, namespace: "synq" }, () => ({ contents: `export default ${JSON.stringify(files)};`, loader: "js" }));
    },
  };
  await build({
    entryPoints: [join(here, "src", "cloudflare.ts")],
    outfile: outFile,
    bundle: true,
    platform: "neutral",
    mainFields: ["module", "main"],
    conditions: ["workerd", "worker", "import", "default"],
    external: ["cloudflare:*", "node:*"],
    format: "esm",
    target: "es2022",
    minify: false, // readable: people should be able to see what runs in their Worker
    legalComments: "eof",
    plugins: [webFiles],
    banner: { js: "// SYNQ — open-source attendance (Apache-2.0). https://github.com/ProBob-code/SYNQ\n// Built file: edit the sources in apps/server/src, then `npm run build:cloudflare`. Needs the nodejs_compat flag." },
    logLevel: "warning",
  });
}

/** The routing helpers alone (synq-route.mjs): tiny, no Workers-only imports, loads in Node too. */
export async function buildRoute(outFile) {
  await build({
    entryPoints: [join(here, "src", "cloudflare-route.ts")],
    outfile: outFile,
    bundle: true,
    platform: "neutral",
    format: "esm",
    target: "es2022",
    banner: { js: "// SYNQ — open-source attendance (Apache-2.0). https://github.com/ProBob-code/SYNQ\n// Routing to SYNQ on Cloudflare (synqFetch, synqInfo, synqDirectFetch). Built file: edit apps/server/src/cloudflare-route.ts." },
    logLevel: "warning",
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(here, "build-cloudflare.mjs")) {
  const out = join(here, "dist", "cloudflare");
  const web = join(root, "apps", "web", "dist");
  if (!existsSync(join(web, "index.html"))) {
    console.error("Build the web app first: npm run build");
    process.exit(1);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  await buildWorker(web, join(out, "synq-worker.mjs"));
  await buildRoute(join(out, "synq-route.mjs"));
  cpSync(join(here, "src", "cloudflare.d.mts"), join(out, "synq-worker.d.mts"));
  cpSync(join(here, "src", "synq-route.d.mts"), join(out, "synq-route.d.mts"));
  cpSync(join(here, "cloudflare", "wrangler.jsonc"), join(out, "wrangler.jsonc"));
  for (const f of ["LICENSE", "NOTICE"]) if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f));
  const kb = Math.round(statSync(join(out, "synq-worker.mjs")).size / 1024);
  console.log(`SYNQ Cloudflare build: ${out} (synq-worker.mjs ${kb} KB, web app included)`);
}
