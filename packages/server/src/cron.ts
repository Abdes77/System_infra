// The jobs of the scheduled route (`POST /api/internal/cron`). A job is `{ name, run }`; the
// route calls `run(tenant, budget)` for every job and every tenant, so a later step (the daily
// usage sweep) adds a line to `jobs` and the route stays as it is.
import { type OutboxHandler, processOutbox } from '@erp/db';
import { domainRecheckJob } from './custom-domains.ts';
import { emailDailyJob } from './email/daily.ts';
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
 * The outbox handlers, by topic (a key ending in `.*` takes every topic with that prefix). A row
 * whose topic has no handler is marked processed (docs/contracts/tenancy.md section 5.4).
 */
export const outboxHandlers: Record<string, OutboxHandler> = {};

/** Delivers the due outbox rows of a tenant. */
export function outboxJob(handlers: Record<string, OutboxHandler> = outboxHandlers): CronJob {
  return {
    name: 'outbox',
    async run(tenantId) {
      await processOutbox({ handlers, tenantId });
    },
  };
}

export const jobs: readonly CronJob[] = [
  outboxJob(),
  usageSweepJob(),
  domainRecheckJob(),
  emailDailyJob(),
  recordIndexFillJob(),
];
