// The jobs of the inbox (docs/design/part-36.md D3 and 11): `inbox.ingest` on the event
// `inbox.message.staged`, which `stageInbound` writes with every staged message. Listed in
// `registerServerJobs()` (`../jobs/index.ts`); a second call changes nothing.
import { defineJob, jobByName, onEvent } from '@erp/jobs';
import { INBOX_INGEST_JOB, INBOX_MESSAGE_STAGED, ingestStaged } from './ingest.ts';

export { INBOX_INGEST_JOB };

/** Registers the inbox's jobs in this process. */
export function registerInboxJobs(): void {
  if (jobByName(INBOX_INGEST_JOB)) return;
  const job = defineJob({
    name: INBOX_INGEST_JOB,
    queue: 'interactive',
    feature: 'inbox.core',
    handler: (ctx) => ingestStaged(ctx),
  });
  onEvent(INBOX_MESSAGE_STAGED, job);
}
