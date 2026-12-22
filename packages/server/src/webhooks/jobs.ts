// The jobs of the outgoing webhooks (docs/design/part-09.md section 5), listed in
// `registerServerJobs()` (`../jobs/index.ts`); a second call changes nothing. `webhooks.fanout`
// takes the topic of every event of `events.ts` that can be subscribed to; an event defined later
// subscribes itself.
import { registerWebhooksFanoutJob } from '../jobs/webhooks-fanout.ts';

/** Registers the jobs of the outgoing webhooks in this process. */
export function registerWebhookJobs(): void {
  registerWebhooksFanoutJob();
}
