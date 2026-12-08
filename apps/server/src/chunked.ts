// The organisation's data in SQLite, one collection per set of rows. Only the
// collections a write changed are rewritten, inside one transaction, so a crash
// never leaves half a write. Values are cut into 512 KB chunks (Durable Objects
// allow 2 MB per value). Host-neutral: the host supplies the SQLite connection
// (Node: node:sqlite, storage.ts; Cloudflare: Durable Object storage, cloudflare.ts).
import { createHash } from "node:crypto";
import { COLLECTIONS, type DB } from "@synq/engine";

const CHUNK = 512 * 1024;

export interface SqlPort {
  /** Run a statement and return its rows. */
  query<T = Record<string, unknown>>(sql: string, ...params: (string | number)[]): T[];
  /** Run `fn` as one transaction: everything or nothing. */
  transaction(fn: () => void): void;
}

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS collections (name TEXT NOT NULL, chunk INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (name, chunk))",
  "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
];

export class ChunkedState {
  private hashes = new Map<string, string>();
  constructor(private sql: SqlPort) {}

  load(): DB | null {
    const rows = this.sql.query<{ name: string; chunk: number; json: string }>("SELECT name, chunk, json FROM collections ORDER BY name, chunk");
    if (!rows.length) return null;
    const parts = new Map<string, string[]>();
    for (const r of rows) (parts.get(r.name) ?? parts.set(r.name, []).get(r.name)!).push(r.json);
    const db: Record<string, unknown> = {};
    for (const [name, chunks] of parts) {
      const text = chunks.join("");
      this.hashes.set(name, hash(text));
      db[name] = JSON.parse(text);
    }
    db.version = Number(this.getMeta("version") ?? 1);
    db.seededFor = this.getMeta("seededFor") ?? "pilot";
    return db as unknown as DB;
  }

  save(db: DB) {
    const changed: [string, string][] = [];
    for (const name of COLLECTIONS) {
      const text = JSON.stringify((db as unknown as Record<string, unknown>)[name] ?? (name === "sapWillReject" ? {} : []));
      if (this.hashes.get(name) !== hash(text)) changed.push([name, text]);
    }
    this.sql.transaction(() => {
      for (const [name, text] of changed) {
        this.sql.query("DELETE FROM collections WHERE name = ?", name);
        for (let i = 0, c = 0; i < text.length || c === 0; i += CHUNK, c++) {
          this.sql.query("INSERT INTO collections (name, chunk, json) VALUES (?, ?, ?)", name, c, text.slice(i, i + CHUNK));
        }
      }
      this.setMeta("version", String(db.version));
      this.setMeta("seededFor", db.seededFor);
    });
    for (const [name, text] of changed) this.hashes.set(name, hash(text));
  }

  getMeta(key: string): string | undefined {
    return this.sql.query<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)[0]?.value;
  }

  setMeta(key: string, value: string) {
    this.sql.query("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
  }
}

const hash = (s: string) => createHash("sha1").update(s).digest("hex");
