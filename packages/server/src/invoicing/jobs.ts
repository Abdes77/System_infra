// The jobs of invoicing (docs/design/part-15.md 4.6). Listed in `registerServerJobs()`
// (`../jobs/index.ts`); a second call changes nothing.
import { defineJob, type JobDef, jobByName, onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { registerInvoicingTaxRecordJob } from '../jobs/invoicing-tax-record.ts';
import { registerInvoicingTaxRetryJob } from '../jobs/invoicing-tax-retry.ts';
import { invoicingReact } from './reaction.ts';
import { INVOICING_RECALC_JOB, type RecalcOptions, recalcInvoices } from './recalc.ts';

export { INVOICING_RECALC_JOB };

registerRecordReaction('invoicing.recalc', invoicingReact);

/**
 * `invoicing.tax_retry` with its schedule (`../jobs/invoicing-tax-retry.ts`),
 * `invoicing.tax_record` on every posting with a provider's tax (`../jobs/invoicing-tax-record.ts`), and
 * `invoicing.recalc` on every `record.*` event; its own continuation starts it too. On `automation`,
 * as the other jobs that take every record event: on `interactive` each write of any record would
 * stand before the AI replies and messages of the tenant, and nobody waits for this job. `gated`:
 * a workspace known to lack `invoicing.core` queues none (T15US05a, KINB9).
 */
export function registerInvoicingJobs(options: RecalcOptions = {}): JobDef {
  // Before the return below, each with its own question: no job hides that another is missing.
  registerInvoicingTaxRetryJob(options);
  registerInvoicingTaxRecordJob(options);
  const known = jobByName(INVOICING_RECALC_JOB);
  if (known) return known;
  const job = defineJob({
    name: INVOICING_RECALC_JOB,
    queue: 'automation',
    feature: 'invoicing.core',
    // It only keeps a draft's derived amounts true to its lines, as the formula jobs do: it asks
    // nobody outside, sends nothing and never posts, so it goes on for an account that does not pay.
    account: 'records',
    gated: true,
    handler: (ctx) => recalcInvoices(ctx, options),
  });
  onEvent('record.*', job);
  return job;
}
