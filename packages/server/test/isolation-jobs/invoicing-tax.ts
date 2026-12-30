// The isolation entry of the job `invoicing.tax_retry` (packages/server/src/jobs/invoicing-tax-retry.ts,
// step T15US08). Its schedule names no record: the job goes by the waits of its tenant alone. So A has
// two due waits, one for a draft of its own and one whose `document_id` is B's draft, and B has a wait
// that is as due. A's run ends both of A's and neither reads nor changes B's; the event that starts it
// names B's and C's ids, which the job does not read.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { openWait } from '../../src/invoicing/tax-waits.ts';
import { INVOICING_TAX_RETRY_JOB } from '../../src/jobs/invoicing-tax-retry.ts';
import { sql, TYPES } from '../invoicing/support.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { JobInputs } from './types.ts';

/** Opens a wait of the tenant for the document `documentId`, due since an hour. */
const dueWait = ({ tenantId, entityId, ownerId }: TenantIds, documentId: string) =>
  commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: 'k1-invoicing-tax' },
    action: 'k1.tax_wait',
    object: { kind: 'record', id: documentId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      openWait(tx, {
        documentId,
        legalEntityId: entityId,
        principal: { kind: 'user', userId: ownerId, roleId: null },
        commandId: newId(),
        exchangeRate: null,
        expectedTotal: null,
        contentHash: 'a1'.repeat(32),
        issue: 'provider_unavailable',
        now: new Date(Date.now() - 3_600_000),
      }),
    audit: () => ({}),
    events: () => [{ topic: 'k1.tax_wait', payload: {} }],
  });

const waitsOf = (tenantId: string) =>
  sql<{ state: string; last_issue: string }>(
    tenantId,
    'select state, last_issue from tenant.invoicing_tax_waits order by last_issue',
  );

export const jobs: JobInputs = {
  [INVOICING_TAX_RETRY_JOB]: {
    // Before B's rows are read: they must be the same after the run of A.
    setup: async ({ b }) => {
      await dueWait(b, b.invoiceId);
    },
    prepare: async ({ a, b }) => {
      await overrideFeatures(a.tenantId, { 'finance.tax_provider': true, 'invoicing.core': true });
      await dueWait(a, a.invoiceId);
      await dueWait(a, b.invoiceId);
    },
    events: ({ a, b, c }) => [
      { topic: `job.${INVOICING_TAX_RETRY_JOB}`, payload: {} },
      ...[a, b, c].map(({ tenantId }, i) => ({
        topic: `job.${INVOICING_TAX_RETRY_JOB}`,
        payload: { tenantId, typeId: TYPES.invoice, id: [a, b, b][i]?.invoiceId ?? '' },
      })),
    ],
    produced: async ({ a, b }) => {
      const waits = await waitsOf(a.tenantId);
      // The draft of the world is not the one of the hash; B's is none of A's.
      const ended = [
        { state: 'done', last_issue: 'changed' },
        { state: 'done', last_issue: 'deleted' },
      ];
      if (JSON.stringify(waits) !== JSON.stringify(ended)) {
        throw new Error(`the waits of A: ${JSON.stringify(waits)}`);
      }
      const [ofB] = await waitsOf(b.tenantId);
      if (ofB?.state !== 'waiting') throw new Error('the wait of B is not open any more');
      return waits;
    },
  },
};
