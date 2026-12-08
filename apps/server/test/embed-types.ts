// Compile-time only (npm run typecheck): the hand-written synq-server.d.mts must
// describe embed.ts exactly, in both directions.
import type * as Declared from "../src/embed.d.mts";
import type * as Source from "../src/embed";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const ok = <T extends true>() => {};

ok<Same<Declared.SynqServerOptions, Source.SynqServerOptions>>();
ok<Same<Declared.SynqServer, Source.SynqServer>>();
ok<Same<typeof Declared.createSynqServer, typeof Source.createSynqServer>>();
ok<Same<ReturnType<typeof Declared.readSynqEnv>, ReturnType<typeof Source.readSynqEnv>>>();
