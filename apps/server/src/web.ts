// The SYNQ site on Node: site.ts with the web app's files read from its folder.
// Used by SYNQ's own server (main.ts) and when SYNQ runs inside a product's Node
// server (embed.ts), where the headers apply to SYNQ's pages only.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import type { Hono } from "hono";
import { contentType, createSiteFrom } from "./site";

export { mountAt } from "./site";

export interface SiteOptions {
  /** Folder of the built web app (apps/web/dist). */
  webDist: string;
  /** Origins allowed to show SYNQ in an <iframe>. */
  embedOrigins: string[];
}

export function createSite(api: Hono, opts: SiteOptions): Hono {
  const { webDist, embedOrigins } = opts;
  const indexFile = join(webDist, "index.html");
  const root = normalize(webDist + sep);
  return createSiteFrom(api, {
    indexHtml: existsSync(indexFile) ? readFileSync(indexFile, "utf8") : "",
    embedOrigins,
    missingHint: `Web app not built (${webDist}). Run "npm run build" first.`,
    file(path) {
      let rel: string;
      try { rel = decodeURIComponent(path); } catch { return null; }
      const full = normalize(join(webDist, rel));
      if (!full.startsWith(root)) return null; // no ../ out of the web folder
      try { if (!statSync(full).isFile()) return null; } catch { return null; }
      return { body: readFileSync(full), type: contentType(full), immutable: full.slice(root.length).split(/[/\\]/)[0] === "assets" };
    },
  });
}
