// The isolation entries of the two jobs of the tax provider.
//
// `invoicing.tax_retry` (packages/server/src/jobs/invoicing-tax-retry.ts, step T15US08). Its schedule names no record: the job goes by the waits of its tenant alone. So A has
// two due waits, one for a draft of its own and one whose `document_id` is B's draft, and B has a wait
// that is as due. A's run ends both of A's and neither reads nor changes B's; the event that starts it
// names B's and C's ids, which the job does not read.
//
// `invoicing.tax_record` (packages/server/src/jobs/invoicing-tax-record.ts, step T15US10). A and B each
// have a posted invoice the provider calculated the tax of, each for an account of its own. Events of A
// name both, and C's id: A's invoice is recorded in A's account, and nothing is asked for B's.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  documentWrite,
  draftInvoice,
  OK,
  postOutcome,
  put,
} from '../../../db/test/documents/support.ts';
import { setTaxProviderForTests } from '../../src/adapters/tax-provider-choice.ts';
import { fakeTaxProvider } from '../../src/adapters/tax-provider-fake.ts';
import { openWait } from '../../src/invoicing/tax-waits.ts';
import { INVOICING_TAX_RECORD_JOB } from '../../src/jobs/invoicing-tax-record.ts';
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

const ACCOUNT = { a: 'acct_k1TenantA0001', b: 'acct_k1TenantB0001' };
/** What the case of `invoicing.tax_record` holds between its `setup` and its `produced`. */
let recording: { store: string; asked: string[][]; a: string; b: string } | null = null;

/** A posted invoice of the tenant whose tax the fake over `store` calculated for `account`. */
async function calculated(
  { tenantId, entityId, ownerId }: TenantIds,
  store: string,
  account: string,
): Promise<string> {
  const lineId = newId();
  const answer = await fakeTaxProvider({ dir: store }).calculate(account, {
    currency: 'USD',
    taxDate: new Date().toISOString().slice(0, 10),
    customer: {
      line1: '1 Pier',
      city: 'Bayside',
      region: 'CA',
      postalCode: '94110',
      country: 'US',
      exempt: false,
    },
    lines: [{ reference: lineId, amount: 10_000, quantity: '1', taxCode: 'txcd_10000000' }],
  });
  if (!answer.ok) throw new Error(`the fake answered ${answer.detail}`);
  // With SQL, as the posted invoice of the world: its company has no country pack to post it by.
  return inTenant(
    'admin',
    'tenant',
    tenantId,
    async (c) => {
      const owned = { owner_id: ownerId, created_by: ownerId };
      await documentWrite(c, true);
      const id = await draftInvoice(c, tenantId, entityId, {
        ...owned,
        type_id: TYPES.invoice,
        currency: 'USD',
        tax_calculation_ref: answer.calculationId,
        tax_account_ref: account,
      });
      await put(c, 'rt_invoice_line', {
        ...owned,
        tenant_id: tenantId,
        id: lineId,
        type_id: TYPES.line,
        invoice_id: id,
        position: 1,
        net_amount: 10_000,
        net_amount_currency: 'USD',
        posted_tax_code: 'US_ST',
      });
      const outcome = await postOutcome(c, id);
      if (outcome !== OK) throw new Error(`posting the invoice answered ${outcome}`);
      return id;
    },
    true,
  );
}
const transactionOf = async (tenantId: string, id: string) =>
  (
    await sql<{ ref: string | null }>(
      tenantId,
      'select tax_transaction_ref as ref from tenant.rt_invoice where id = $1::uuid',
      [id],
    )
  )[0]?.ref;

export const jobs: JobInputs = {
  [INVOICING_TAX_RECORD_JOB]: {
    // Before B's rows are read: they must be the same after the run of A.
    setup: async ({ a, b }) => {
      const store = await mkdtemp(join(tmpdir(), 'k1-tax-record-'));
      const asked: string[][] = [];
      const fake = fakeTaxProvider({ dir: store });
      setTaxProviderForTests({
        ...fake,
        recordTransaction: (account, r) => {
          asked.push([account, r.reference]);
          return fake.recordTransaction(account, r);
        },
      });
      recording = {
        store,
        asked,
        a: await calculated(a, store, ACCOUNT.a),
        b: await calculated(b, store, ACCOUNT.b),
      };
    },
    events: ({ c }) =>
      [recording?.a ?? '', recording?.b ?? '', c.tenantId].map((id) => ({
        topic: 'invoicing.tax.posted',
        payload: { typeId: TYPES.invoice, id, kind: 'invoice' },
      })),
    produced: async ({ a, b }) => {
      setTaxProviderForTests(null);
      if (recording === null) throw new Error('the case was not set up');
      const { store, asked, ...ids } = recording;
      recording = null;
      await rm(store, { recursive: true, force: true });
      if (JSON.stringify(asked) !== JSON.stringify([[ACCOUNT.a, ids.a]])) {
        throw new Error(`the provider was asked ${JSON.stringify(asked)}`);
      }
      const ref = await transactionOf(a.tenantId, ids.a);
      if (!ref) throw new Error('invoicing.tax_record recorded nothing for A');
      if (await transactionOf(b.tenantId, ids.b)) throw new Error("B's invoice has a transaction");
      return { asked, ref };
    },
  },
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
