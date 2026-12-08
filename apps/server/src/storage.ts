// Durable storage in a single SQLite file (Node's built-in node:sqlite — no
// database server to install). The state is kept per collection; only the
// collections a write changed are rewritten, inside one transaction, so a
// crash never leaves half a write on disk.
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { COLLECTIONS, type DB } from "@synq/engine";
import type { Store } from "./host";

const CHUNK = 512 * 1024;

export class Storage implements Store {
  private sql: DatabaseSync;
  private readonly file: string;
  private hashes = new Map<string, string>();

  constructor(file: string) {
    this.file = file;
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); // first start: the data folder may not exist yet
    this.sql = new DatabaseSync(file);
    this.sql.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS collections (name TEXT NOT NULL, chunk INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (name, chunk));
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  load(): DB | null {
    const rows = this.sql.prepare("SELECT name, chunk, json FROM collections ORDER BY name, chunk").all() as { name: string; chunk: number; json: string }[];
    if (!rows.length) return null;
    const parts = new Map<string, string[]>();
    for (const r of rows) (parts.get(r.name) ?? parts.set(r.name, []).get(r.name)!).push(r.json);
    const db: Record<string, unknown> = {};
    for (const [name, chunks] of parts) {
      const text = chunks.join("");
      this.hashes.set(name, hash(text));
      db[name] = JSON.parse(text);
    }
    const v = this.sql.prepare("SELECT value FROM meta WHERE key = 'version'").get() as { value: string } | undefined;
    db.version = Number(v?.value ?? 1);
    db.seededFor = (this.sql.prepare("SELECT value FROM meta WHERE key = 'seededFor'").get() as { value: string } | undefined)?.value ?? "pilot";
    return db as unknown as DB;
  }

  save(db: DB) {
    const changed: [string, string][] = [];
    for (const name of COLLECTIONS) {
      const text = JSON.stringify((db as unknown as Record<string, unknown>)[name] ?? (name === "sapWillReject" ? {} : []));
      const h = hash(text);
      if (this.hashes.get(name) !== h) changed.push([name, text]);
    }
    this.sql.exec("BEGIN IMMEDIATE");
    try {
      const del = this.sql.prepare("DELETE FROM collections WHERE name = ?");
      const ins = this.sql.prepare("INSERT INTO collections (name, chunk, json) VALUES (?, ?, ?)");
      for (const [name, text] of changed) {
        del.run(name);
        for (let i = 0, c = 0; i < text.length || c === 0; i += CHUNK, c++) ins.run(name, c, text.slice(i, i + CHUNK));
      }
      const meta = this.sql.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      meta.run("version", String(db.version));
      meta.run("seededFor", db.seededFor);
      this.sql.exec("COMMIT");
    } catch (e) {
      this.sql.exec("ROLLBACK");
      throw e;
    }
    for (const [name, text] of changed) this.hashes.set(name, hash(text));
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

const hash = (s: string) => createHash("sha1").update(s).digest("hex");
