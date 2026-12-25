// The jobs of the outgoing webhooks (docs/design/part-09.md section 5), listed in
// `registerServerJobs()` (`../jobs/index.ts`); a second call changes nothing. `webhooks.fanout`
// takes the topic of every event of `events.ts` that can be subscribed to; an event defined later
// subscribes itself. `webhooks.deliver` is queued by name, `webhooks.cleanup` by its daily
// schedule. The mail about a pause is the outbox handler `pause-alert.ts`.
import { registerWebhooksCleanupJob } from '../jobs/webhooks-cleanup.ts';
import { registerWebhooksDeliverJob } from '../jobs/webhooks-deliver.ts';
import { registerWebhooksFanoutJob } from '../jobs/webhooks-fanout.ts';

/** Registers the jobs of the outgoing webhooks in this process. */
export function registerWebhookJobs(): void {
  registerWebhooksFanoutJob();
  registerWebhooksDeliverJob();
  registerWebhooksCleanupJob();
}
