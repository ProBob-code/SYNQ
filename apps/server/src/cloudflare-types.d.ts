// The few Cloudflare Workers APIs cloudflare.ts uses, typed here so the repo needs
// no global Workers types (they clash with Node's). The real module is provided by
// the Workers runtime; esbuild leaves the import as it is.
declare module "cloudflare:workers" {
  export interface SqlStorageCursor<T> {
    toArray(): T[];
  }
  export interface SqlStorage {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlStorageCursor<T>;
    readonly databaseSize: number;
  }
  export interface DurableObjectStorage {
    sql: SqlStorage;
    transactionSync<T>(fn: () => T): T;
    getAlarm(): Promise<number | null>;
    setAlarm(when: number | Date): Promise<void>;
  }
  export interface DurableObjectState {
    storage: DurableObjectStorage;
    blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  }
  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState;
    protected env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }
}

/** The web app, bundled into the Worker by build-cloudflare.mjs: URL path → file. */
declare module "synq:web-files" {
  const files: Record<string, { text?: string; base64?: string }>;
  export default files;
}
