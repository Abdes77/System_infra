// The jobs of the product API (docs/design/part-02.md sections 2.8 and 10). One file per job goes
// beside this one and is listed in `registerServerJobs()`. Every entry of `outboxHandlers`
// (`../cron.ts`) becomes the job `on.<key>` on queue `interactive`, called with the argument of
// docs/contracts/tenancy.md §5.4, so a handler written before or after the queue runs unchanged.
import { configureJobs, registerOutboxHandlers } from '@erp/jobs';
import { scrubSecrets } from '../adapters/scrub.ts';
import { outboxHandlers } from '../cron.ts';
import { registerInvitationEmailJob } from './invitation-email.ts';

/**
 * Registers the product's jobs in this process and sets the scrubber of failure messages. Safe to
 * call again: a key of `outboxHandlers` registered before with the same function is skipped, and
 * one added since is registered. A job defined here later is defined only when
 * `jobByName(name)` does not know it yet, so this stays true.
 */
export function registerServerJobs(): void {
  configureJobs({ scrub: scrubSecrets });
  registerInvitationEmailJob();
  registerOutboxHandlers(outboxHandlers);
}
