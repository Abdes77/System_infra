// The jobs of the inbox (docs/design/part-36.md D3, D9, D11 and 11): `inbox.ingest` on the event
// `inbox.message.staged`, which `stageInbound` writes with every staged message, the schedule
// `inbox.email.poll` (every 60 seconds, for every tenant with `inbox.email`), which reads the
// email channels' mailboxes, and `inbox.send`, queued by `queueOutbound` (`job.inbox.send`). Listed in `registerServerJobs()` (`../jobs/index.ts`); a second call
// changes nothing.
import { defineJob, defineSchedule, jobByName, onEvent } from '@erp/jobs';
import { INBOX_EMAIL_POLL_JOB, POLL_EVERY_SECONDS, pollEmail } from './email/poll.ts';
import { INBOX_INGEST_JOB, INBOX_MESSAGE_STAGED, ingestStaged } from './ingest.ts';
import { INBOX_SEND_JOB, sendJob } from './send/job.ts';

export { INBOX_EMAIL_POLL_JOB, INBOX_INGEST_JOB, INBOX_SEND_JOB };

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
}
