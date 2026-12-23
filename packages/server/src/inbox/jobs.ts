// The jobs of the inbox (docs/design/part-36.md D3, D9, D11 and 11): `inbox.ingest` on the event
// `inbox.message.staged`, which `stageInbound` writes with every staged message, the schedule
// `inbox.email.poll` (every 60 seconds, for every tenant with `inbox.email`), which reads the
// email channels' mailboxes, and `inbox.send`, queued by `queueOutbound` (`job.inbox.send`). Listed in `registerServerJobs()` (`../jobs/index.ts`); a second call
// changes nothing. The schedules `inbox.sweep` (every 300 seconds, `sweep.ts`) and
// `inbox.routes.reconcile` (daily, `routes.ts`) run for every tenant with `inbox.core` on the
// queue `automation`. TINB3S06: `inbox.reply` (queue `interactive`, feature `inbox.ai.reply`,
// `ai/reply/job.ts`) on the event `inbox.message.stored` and its own topic `job.inbox.reply`.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { INBOX_REPLY_JOB, replyJob } from './ai/reply/job.ts';
import { INBOX_EMAIL_POLL_JOB, POLL_EVERY_SECONDS, pollEmail } from './email/poll.ts';
import { INBOX_INGEST_JOB, INBOX_MESSAGE_STAGED, ingestStaged } from './ingest.ts';
import { INBOX_ROUTES_RECONCILE_JOB, RECONCILE_EVERY_SECONDS, reconcileRoutes } from './routes.ts';
import { INBOX_SEND_JOB, sendJob } from './send/job.ts';
import { INBOX_SWEEP_JOB, SWEEP_EVERY_SECONDS, sweepInbox } from './sweep.ts';

export {
  INBOX_EMAIL_POLL_JOB,
  INBOX_INGEST_JOB,
  INBOX_REPLY_JOB,
  INBOX_ROUTES_RECONCILE_JOB,
  INBOX_SEND_JOB,
  INBOX_SWEEP_JOB,
};

/** Registers the inbox's jobs in this process. */
export function registerInboxJobs(): void {
  if (!jobByName(INBOX_INGEST_JOB)) {
    const job = defineJob({
      name: INBOX_INGEST_JOB,
      queue: 'interactive',
      feature: 'inbox.core',
      handler: (ctx) => ingestStaged(ctx),
    });
    onEvent(INBOX_MESSAGE_STAGED, job);
  }
  if (!jobByName(INBOX_EMAIL_POLL_JOB)) {
    const poll = defineJob({
      name: INBOX_EMAIL_POLL_JOB,
      queue: 'automation',
      feature: 'inbox.email',
      handler: (ctx) => pollEmail(ctx),
    });
    defineSchedule({ name: INBOX_EMAIL_POLL_JOB, job: poll, everySeconds: POLL_EVERY_SECONDS });
  }
  // Queue `interactive`, feature `inbox.core`; started by its own topic `job.inbox.send`.
  sendJob();
  // Queue `interactive`, feature `inbox.ai.reply`; `inbox.message.stored` and `job.inbox.reply`.
  replyJob();
  if (!jobByName(INBOX_SWEEP_JOB)) {
    const sweep = defineJob({
      name: INBOX_SWEEP_JOB,
      queue: 'automation',
      feature: 'inbox.core',
      handler: (ctx) => sweepInbox(ctx),
    });
    defineSchedule({
      name: INBOX_SWEEP_JOB,
      job: sweep,
      everySeconds: SWEEP_EVERY_SECONDS,
      mayWait: true,
    });
  }
  if (!jobByName(INBOX_ROUTES_RECONCILE_JOB)) {
    const reconcile = defineJob({
      name: INBOX_ROUTES_RECONCILE_JOB,
      queue: 'automation',
      feature: 'inbox.core',
      handler: (ctx) => reconcileRoutes(ctx),
    });
    defineSchedule({
      name: INBOX_ROUTES_RECONCILE_JOB,
      job: reconcile,
      everySeconds: RECONCILE_EVERY_SECONDS,
    });
  }
}
