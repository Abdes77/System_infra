// The jobs of purchasing (docs/design/part-17.md 4.3). Listed in `registerServerJobs()`
// (`../jobs/index.ts`); a second call changes nothing.
import { defineJob, type JobDef, jobByName, onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { purchasingReact } from './reaction.ts';
import { PURCHASING_RECALC_JOB, type RecalcOptions, recalcOrders } from './recalc.ts';

export { PURCHASING_RECALC_JOB };

registerRecordReaction('purchasing.recalc', purchasingReact);

/**
 * `purchasing.recalc` on every `record.*` event. On `automation`, as `invoicing.recalc` and for its
 * reason: on `interactive` each write of any record would stand before the AI replies and messages
 * of the tenant, and nobody waits for this job. `gated`: a workspace known to lack
 * `purchasing.orders` queues none.
 */
export function registerPurchasingJobs(options: RecalcOptions = {}): JobDef {
  const known = jobByName(PURCHASING_RECALC_JOB);
  if (known) return known;
  const job = defineJob({
    name: PURCHASING_RECALC_JOB,
    queue: 'automation',
    feature: 'purchasing.orders',
    // It only keeps a draft's derived amounts true to its lines: it asks nobody outside, sends
    // nothing and places nothing, so it goes on for an account that does not pay.
    account: 'records',
    gated: true,
    handler: (ctx) => recalcOrders(ctx, options),
  });
  onEvent('record.*', job);
  return job;
}
