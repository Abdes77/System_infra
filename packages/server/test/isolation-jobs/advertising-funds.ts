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
//
// The entry of `advertising.funds-closeout` (step TADYS11b) is the same on its own topic. Its job works
// only without the key, so `prepare` takes the key from A, whose plan has it, and leaves A stopped 40
// days ago with an unpaid charge, which the run voids, and paid money that is due back, which it tries
// to refund: Stripe fails there, before anything is booked, so such a run ends `failed`.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { bookEntry, lockFunding, saveFunding } from '../../src/advertising/funds/book.ts';
import {
  insertCharge,
  monthOf,
  saveCharge,
  unpaidCharges,
} from '../../src/advertising/funds/charges.ts';
import { changeFunds, FUNDS_FEATURE, fundsActor } from '../../src/advertising/funds/deps.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const TOPIC = 'job.advertising.funds';
const CLOSEOUT_TOPIC = 'job.advertising.funds-closeout';

const eventsOn =
  (topic: string) =>
  ({ b, c }: JobCaseIds) => [
    { topic, payload: {} },
    { topic, payload: { tenantId: b.tenantId, recordId: b.recordId } },
    { topic, payload: { tenantId: c.tenantId } },
  ];

/** Gives A the key or takes it away, whatever its plan has. */
const setKey = (tenantId: string, isOn: boolean) =>
  withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, jsonb_build_object($2::text, $3::boolean))
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, FUNDS_FEATURE, isOn],
    ),
  );

export const jobs: JobInputs = {
  'advertising.funds': {
    events: eventsOn(TOPIC),
    prepare: async ({ a }) => {
      await setKey(a.tenantId, true);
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
  'advertising.funds-closeout': {
    events: eventsOn(CLOSEOUT_TOPIC),
    prepare: async ({ a }) => {
      await setKey(a.tenantId, false);
      const now = new Date();
      const month = monthOf(now);
      const stoppedAt = new Date(now.getTime() - 40 * 86_400_000);
      await changeFunds(getTenantDb(a.tenantId), fundsActor(), {
        action: 'advertising.funds.test',
        apply: async (tx) => {
          await lockFunding(tx);
          // What the entry above left has an invoice, and that cannot be read here.
          for (const { id } of await unpaidCharges(tx)) {
            await saveCharge(tx, id, { state: 'void', nextAt: null });
          }
          const raise = async () => {
            const { charge } = await insertCharge(
              tx,
              {
                purpose: 'raise',
                month,
                throughMonth: month,
                budgetMinor: 100_000,
                mediaMinor: 100_000,
                feeBp: 1_500,
                currency: 'EUR',
              },
              now,
            );
            return charge.id;
          };
          const chargeId = await raise();
          const stripeInvoiceId = `in_isolation_${newId()}`;
          await saveCharge(tx, chargeId, {
            state: 'paid',
            nextAt: null,
            taxMinor: 0,
            paidAt: now,
            syncedAt: now,
            stripeInvoiceId,
          });
          await bookEntry(tx, {
            sourceKey: `paid:${stripeInvoiceId}`,
            kind: 'received',
            mediaMinor: 100_000,
            feeMinor: 15_000,
            taxMinor: 0,
            currency: 'EUR',
            accountId: null,
            day: null,
            chargeId,
            note: null,
          });
          await raise();
          await saveFunding(tx, {
            currency: 'EUR',
            renew: false,
            budgetMinor: null,
            wantedMinor: null,
            stoppedAt,
            refundAfter: stoppedAt,
          });
        },
      });
    },
    // The control: the unpaid charge of A is void, so the run did its work.
    produced: async ({ a }) => {
      const unpaid = await getTenantDb(a.tenantId).read((tx) => unpaidCharges(tx));
      if (unpaid.length > 0) throw new Error('advertising.funds-closeout did nothing for A');
      return [];
    },
    outcomes: ['done', 'failed'],
  },
};
