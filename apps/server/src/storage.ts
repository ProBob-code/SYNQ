// Durable storage in a single SQLite file (Node's built-in node:sqlite — no
// database server to install). The format and the per-collection writes are in
// chunked.ts, shared with SYNQ on Cloudflare (Durable Object storage).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import type { DB } from "@synq/engine";
import type { Store } from "./host";
import { ChunkedState, SCHEMA } from "./chunked";

export class Storage implements Store {
  private sql: DatabaseSync;
  private readonly file: string;
  private state: ChunkedState;

  constructor(file: string) {
    this.file = file;
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); // first start: the data folder may not exist yet
    this.sql = new DatabaseSync(file);
    this.sql.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    for (const s of SCHEMA) this.sql.exec(s);
    const sql = this.sql;
    this.state = new ChunkedState({
      query: <T,>(q: string, ...params: (string | number)[]) => sql.prepare(q).all(...params) as T[],
      transaction(fn) {
        sql.exec("BEGIN IMMEDIATE");
        try { fn(); sql.exec("COMMIT"); } catch (e) { sql.exec("ROLLBACK"); throw e; }
      },
    });
  }

  load(): DB | null {
    return this.state.load();
  }

  save(db: DB) {
    this.state.save(db);
  }

  /** Consistent online copy of the database file (for backups). */
  backupTo(file: string) {
    this.sql.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }

  close() {
    this.sql.close();
  }

  sizeBytes(): number {
    try { return statSync(this.file).size; } catch { return 0; }
  }

  describe(): string {
    return this.file;
  }
}
