// Compile-time only (npm run typecheck): the hand-written synq-route.d.mts and
// synq-worker.d.mts must describe the sources exactly.
import type * as Route from "../src/synq-route.d.mts";
import type * as Worker from "../src/cloudflare.d.mts";
import type * as Source from "../src/cloudflare-route";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const ok = <T extends true>() => {};

ok<Same<Route.SynqRouteOptions, Source.SynqRouteOptions>>();
ok<Same<Route.SynqOrgInfo, Source.SynqOrgInfo>>();
ok<Same<Route.SynqNamespace, Source.SynqNamespace>>();
ok<Same<typeof Route.synqFetch, typeof Source.synqFetch>>();
ok<Same<typeof Route.synqInfo, typeof Source.synqInfo>>();
ok<Same<typeof Route.synqDirectFetch, typeof Source.synqDirectFetch>>();
// synq-worker.mjs re-exports the route helpers.
ok<Same<typeof Worker.synqFetch, typeof Source.synqFetch>>();
