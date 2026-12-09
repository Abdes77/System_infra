// The jobs of the scheduled route (`POST /api/internal/cron`). A job is `{ name, run }`; the
// route calls `run(tenant, budget)` for every job and every tenant, so a later step (the daily
// usage sweep) adds a line to `jobs` and the route stays as it is.
import { type OutboxHandler, processOutbox } from '@erp/db';
import { domainRecheckJob } from './custom-domains.ts';
import { emailDailyJob } from './email/daily.ts';
import { fxFetchJob } from './money/fx-fetch.ts';
import { recordIndexFillJob } from './record-index-fill.ts';
import { usageSweepJob } from './usage-sweep.ts';

/** The time one call of the route may still use. */
export interface Budget {
  remainingMs(): number;
  expired(): boolean;
}

export interface CronJob {
  name: string;
  run(tenantId: string, budget: Budget): Promise<void>;
}

/**
 * The outbox handlers, by topic (a key ending in `.*` takes every topic with that prefix, a key
 * `job.<name>` the jobs queued as `<name>`). Each entry runs on the job queue as the job
 * `on.<key>` (`registerServerJobs`, docs/contracts/tenancy.md sections 5.4 and 5.5); an event
 * no job takes is settled.
 */
export const outboxHandlers: Record<string, OutboxHandler> = {};

/**
 * Delivers the due outbox rows of a tenant with `processOutbox`. Not in `jobs`: the job queue
 * delivers events now, and running both would deliver twice. Kept for its tests.
 */
export function outboxJob(handlers: Record<string, OutboxHandler> = outboxHandlers): CronJob {
  return {
    name: 'outbox',
    async run(tenantId) {
      await processOutbox({ handlers, tenantId });
    },
  };
}

export const jobs: readonly CronJob[] = [
  usageSweepJob(),
  domainRecheckJob(),
  emailDailyJob(),
  recordIndexFillJob(),
  fxFetchJob(),
];
