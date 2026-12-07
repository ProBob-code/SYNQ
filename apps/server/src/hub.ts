// The integration hub: turns committed writes into events, keeps the feed,
// sends webhooks, and holds what monitoring reports (job runs, start time).
import type { DB } from "@synq/engine";
import type { Config } from "./config";
import { diffEvents, EventFeed, type SynqEvent } from "./events";
import { WebhookDispatcher } from "./webhooks";

export interface JobRun { lastRun: number; ok: boolean; result: string }

export interface Hub {
  feed: EventFeed;
  webhooks: WebhookDispatcher;
  jobs: Record<string, JobRun>;
  startedAt: number;
  lastBackup: { at: number; file: string } | null;
  onCommit: (prev: DB, next: DB) => void;
  emit: (type: string, data: Record<string, unknown>) => SynqEvent;
  stop: () => void;
}

export function createHub(cfg: Pick<Config, "webhookUrls" | "webhookSecret">, opts: { now?: () => number; retryDelaysMs?: number[]; fetch?: typeof fetch } = {}): Hub {
  const now = opts.now ?? (() => Date.now());
  const feed = new EventFeed();
  const webhooks = new WebhookDispatcher(cfg.webhookUrls, cfg.webhookSecret, { retryDelaysMs: opts.retryDelaysMs, fetch: opts.fetch });
  feed.onEvent((e) => webhooks.send(e));
  const hub: Hub = {
    feed, webhooks, jobs: {}, startedAt: Date.now(), lastBackup: null,
    onCommit: (prev, next) => { for (const e of diffEvents(prev, next, now())) feed.push(e); },
    emit: (type, data) => feed.push({ type, at: now(), data }),
    stop: () => webhooks.stop(),
  };
  return hub;
}
