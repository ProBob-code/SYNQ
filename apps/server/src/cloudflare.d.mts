// Types for synq-worker.mjs (SYNQ on Cloudflare Workers): the Durable Object, plus
// everything in synq-route.mjs. Checked against cloudflare.ts by test/cloudflare-types.ts.
import type { SynqNamespace, SynqOrgInfo, SynqRouteOptions } from "./synq-route.mjs";

export * from "./synq-route.mjs";

/** The Durable Object class: export it from your Worker and bind it (wrangler: durable_objects + new_sqlite_classes). */
export declare class SynqOrg {
  constructor(ctx: unknown, env: unknown);
  fetch(request: Request): Promise<Response>;
  info(options: SynqRouteOptions): Promise<SynqOrgInfo>;
  runJobs(): Promise<void>;
  alarm(): Promise<void>;
}

/** SYNQ on its own Worker (wrangler.jsonc next to this file). */
declare const worker: { fetch(request: Request, env: { SYNQ: SynqNamespace } & Record<string, unknown>): Promise<Response> };
export default worker;
