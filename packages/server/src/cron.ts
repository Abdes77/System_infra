// The jobs of the scheduled route (`POST /api/internal/cron`). A job is `{ name, run }`; the
// route calls `run(tenant, budget)` for every job and every tenant, so a later step (the daily
// usage sweep) adds a line to `jobs` and the route stays as it is.
import { type OutboxHandler, processOutbox } from '@erp/db';
import { applyPolicy } from './auth/index.ts';
import { billingAdvanceJob } from './billing/advance-job.ts';
import { domainRecheckJob } from './custom-domains.ts';
import { domainDeactivated, domainExpired, domainFailing } from './domain-events.ts';
import { emailDailyJob } from './email/daily.ts';
import { feedExpireJob } from './feed/expire-job.ts';
import { fxFetchJob } from './money/fx-fetch.ts';
import { staffAccessStarted } from './staff-access.ts';
import { usageSweepJob } from './usage-sweep.ts';

/** The time one call of the route may still use. */
export interface Budget {
  remainingMs(): number;
  expired(): boolean;
}

export interface CronJob {
  name: string;
  /**
   * True when the work is the deployment's and `run` ignores its tenant: such a job also runs, once
   * and with an empty id, in a call whose sweep visited no tenant (a region without an active one).
   */
  perDeployment?: boolean;
  run(tenantId: string, budget: Budget): Promise<void>;
}

/**
 * The outbox handlers, by topic (a key ending in `.*` takes every topic with that prefix, a key
 * `job.<name>` the jobs queued as `<name>`). Each entry runs on the job queue as the job
 * `on.<key>` (`registerServerJobs`, docs/contracts/tenancy.md sections 5.4 and 5.5); an event
 * no job takes is settled.
 */
export const outboxHandlers: Record<string, OutboxHandler> = {
  'staff_access.started': staffAccessStarted,
  'domains.expired': domainExpired,
  'domains.failing': domainFailing,
  'domains.deactivated': domainDeactivated,
  // The tenant's sign-in policy changed (`signin.policySet`): applied again to its sessions, so a
  // stop between the commit and the procedure's own apply loses nothing. Only the event's tenant.
  'signin.policy_changed': async (event) => {
    await applyPolicy(event.tenantId);
  },
};

/** The rows one batch of the outbox job claims. */
export const OUTBOX_BATCH = 50;

/**
 * Delivers the due outbox rows of a tenant with `processOutbox`: batch after batch while a batch
 * comes back full and the call's budget lasts. A row whose handler failed is moved later by
 * `processOutbox`, so the loop never takes it again. Not in `jobs`: the job queue delivers events
 * now, and running both would deliver twice. Kept for its tests.
 */
export function outboxJob(
  handlers: Record<string, OutboxHandler> = outboxHandlers,
  batchSize: number = OUTBOX_BATCH,
): CronJob {
  return {
    name: 'outbox',
    async run(tenantId, budget) {
      for (;;) {
        const { processed, failed } = await processOutbox({ handlers, tenantId, batchSize });
        if (processed + failed < batchSize || budget.expired()) return;
      }
    },
  };
}

export const jobs: readonly CronJob[] = [
  usageSweepJob(),
  domainRecheckJob(),
  emailDailyJob(),
  billingAdvanceJob(),
  // The rates fetch stays the last entry (packages/server/test/money/fx-fetch.test.ts).
  feedExpireJob(),
  fxFetchJob(),
];
