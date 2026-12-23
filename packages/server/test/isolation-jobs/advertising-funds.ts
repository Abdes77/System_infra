// The isolation entry of `advertising.funds` (packages/server/test/isolation-jobs/README.md;
// autobuild/SPEC.md Q41.518, step TADYS10): the schedule runs on its queued topic
// `job.advertising.funds` with an empty payload (a schedule gives it none and the job reads none),
// here once with an empty payload and once each with B's and C's ids in it. The job reads the
// funding, the charges and the ledger of the run's tenant only (`ctx.db`) and writes there only.
// `prepare` gives A a budget in force, a renewal of this month with an invoice, and no first charge,
// so that a run has an invoice to read and a try to make. Stripe is not there in this suite, so each
// of its calls fails: a try that fails is an answer (`done`), an invoice that cannot be read fails
// the run (`failed`), and the retry finds nothing due. Either way nothing of B or C is read or
// changed, and the run produces nothing outside the tenant tables.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { lockFunding, saveFunding } from '../../src/advertising/funds/book.ts';
import { insertCharge, monthOf, saveCharge } from '../../src/advertising/funds/charges.ts';
import { changeFunds, fundsActor } from '../../src/advertising/funds/deps.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.advertising.funds';

export const jobs: JobInputs = {
  'advertising.funds': {
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: b.tenantId, recordId: b.recordId } },
      { topic: TOPIC, payload: { tenantId: c.tenantId } },
    ],
    prepare: async ({ a }) => {
      const now = new Date();
      const month = monthOf(now);
      await changeFunds(getTenantDb(a.tenantId), fundsActor(), {
        action: 'advertising.funds.test',
        apply: async (tx) => {
          await lockFunding(tx);
          await saveFunding(tx, {
            budgetMinor: 100_000,
            wantedMinor: 100_000,
            currency: 'EUR',
            renew: true,
            agreedAt: now,
            agreedBy: a.ownerId,
            agreedFeeBp: 1_500,
            agreedBudgetMinor: 100_000,
          });
          const { charge } = await insertCharge(
            tx,
            {
              purpose: 'renewal',
              month,
              throughMonth: month,
              budgetMinor: 100_000,
              mediaMinor: 100_000,
              feeBp: 1_500,
              currency: 'EUR',
            },
            now,
          );
          await saveCharge(tx, charge.id, { stripeInvoiceId: `in_isolation_${newId()}` });
        },
      });
    },
    outcomes: ['done', 'failed'],
  },
};
