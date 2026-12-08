// `npm run build:embedded` — SYNQ as one file a product can drop into its own Node server:
//
//   apps/server/dist/embedded/
//     synq-server.mjs     the whole server (API, passkeys, jobs, storage) — no dependencies
//     synq-server.d.mts   TypeScript types
//     web/                the web app (built by `npm run build`)
//     LICENSE, NOTICE
//
// `synq init --embedded` copies this folder into <product>/synq/server/.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const here = import.meta.dirname;
const root = resolve(here, "../..");
const out = join(here, "dist", "embedded");
const web = join(root, "apps", "web", "dist");
if (!existsSync(join(web, "index.html"))) {
  console.error('Build the web app first: npm run build');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [join(here, "src", "embed.ts")],
  outfile: join(out, "synq-server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  minify: false, // readable: people should be able to see what runs in their server
  legalComments: "eof",
  banner: { js: "// SYNQ — open-source attendance (Apache-2.0). https://github.com/ProBob-code/SYNQ\n// Built file: edit the sources in apps/server/src, then `npm run build:embedded`.\nimport { createRequire as __synqRequire } from \"node:module\"; const require = __synqRequire(import.meta.url);" },
  logLevel: "warning",
});
cpSync(join(here, "src", "embed.d.mts"), join(out, "synq-server.d.mts"));
cpSync(web, join(out, "web"), { recursive: true });
for (const f of ["LICENSE", "NOTICE"]) if (existsSync(join(root, f))) cpSync(join(root, f), join(out, f));
const kb = Math.round(statSync(join(out, "synq-server.mjs")).size / 1024);
console.log(`SYNQ embedded build: ${out} (synq-server.mjs ${kb} KB + web app)`);
