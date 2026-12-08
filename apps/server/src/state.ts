// The live state on SYNQ's own server: the single writer (live.ts) over the SQLite file.
import type { Config } from "./config";
import { startLive, type Live, type LiveOptions } from "./live";
import { Storage } from "./storage";

export type { Live } from "./live";

export function startState(cfg: Config, opts: LiveOptions = {}): Live<Storage> {
  return startLive(new Storage(cfg.dbFile), cfg, opts);
}
