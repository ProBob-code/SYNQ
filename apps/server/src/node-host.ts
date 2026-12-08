// The Node host: SYNQ's own server (`npm start`, Docker, `synq serve`).
import { getConnInfo } from "@hono/node-server/conninfo";
import type { HostInfo, Store } from "./host";

export function nodeHost(store?: Store): HostInfo {
  return {
    clientAddress: (c) => { try { return getConnInfo(c).remote.address; } catch { return undefined; } },
    runtime: () => `Node ${process.version}`,
    memoryMb: () => Math.round(process.memoryUsage().rss / 1048576),
    store,
  };
}
