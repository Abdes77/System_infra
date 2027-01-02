// The jobs of the scheduled route (`POST /api/internal/cron`). A job is `{ name, run }`; the
// route calls `run(tenant, budget)` for every job and every tenant, so a later step (the daily
// usage sweep) adds a line to `jobs` and the route stays as it is.
import { type OutboxHandler, platformApi, processOutbox } from '@erp/db';
import { adsManagersJob } from './advertising/transport/managers-job.ts';
import { applyPolicy, applySsoRequired } from './auth/index.ts';
import { billingAdvanceJob } from './billing/advance-job.ts';
import { meterReportJob } from './billing/meter-job.ts';
import { domainRecheckJob } from './custom-domains.ts';
import { domainDeactivated, domainExpired, domainFailing } from './domain-events.ts';
import { domainNotesJob } from './domain-notes.ts';
import { domainReleaseJob } from './domain-release.ts';
import { emailDailyJob } from './email/daily.ts';
import { tenantExported } from './export-notice.ts';
import { feedExpireJob } from './feed/expire-job.ts';
import { fxFetchJob } from './money/fx-fetch.ts';
import { siteDomainRules } from './sites/domains.ts';
import { doorCleanJob } from './sites/door/clean-job.ts';
import { SSO_METHOD } from './sso/connections.ts';
import { staffAccessStarted } from './staff-access.ts';
import { usageSweepJob } from './usage-sweep.ts';
import { webhookPauseAlert } from './webhooks/pause-alert.ts';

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
  'tenant.exported': tenantExported,
  'domains.expired': domainExpired,
  'domains.failing': domainFailing,
  'domains.deactivated': domainDeactivated,
  // The tenant's sign-in policy changed (`signin.policySet`): applied again to its sessions, so a
  // stop between the commit and the procedure's own apply loses nothing. Only the event's tenant.
  'signin.policy_changed': async (event) => {
    await applyPolicy(event.tenantId);
  },
  // A single sign-on connection stopped being active, or now names another identity provider
  // (`./sso/connections.ts`): the sessions made through single sign-on end. Only the event's
  // tenant; what the payload names is not read.
  'sso.connection.disabled': async (event) => {
    await platformApi().signin_sessions_end_method(event.tenantId, SSO_METHOD);
  },
  // A domain became verified, or a connection became active: where the tenant's stored policy
  // requires company sign-on, the other sessions of the people it binds by now end. Only the
  // event's tenant; what the payload names is not read.
  'sso.domain.verify': async (event) => {
    await applySsoRequired(event.tenantId);
  },
  'sso.connection.activated': async (event) => {
    await applySsoRequired(event.tenantId);
  },
  // The platform paused a webhook (`webhooks.deliver`): its administrators are told by mail.
  'webhook.pause': webhookPauseAlert,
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
  domainRecheckJob({ more: siteDomainRules() }),
  domainReleaseJob(),
  domainNotesJob(),
  emailDailyJob(),
  billingAdvanceJob(),
  meterReportJob(),
  doorCleanJob(),
  feedExpireJob(),
  adsManagersJob(),
  // The rates fetch stays the last entry (packages/server/test/money/fx-fetch.test.ts).
  fxFetchJob(),
];
