// The isolation entries of the jobs of the origins (README.md). Every tenant first gets rows of its
// own in all four tables, through its own handle and in the same state: due for every period of
// `origins.keep`, and of the record whose deletion `origins.clean` is told.
//
// `origins.clean` takes `record.deleted { typeId, id }`: A's record, then B's record with the type
// both tenants share and with B's own type, and C's ids. B's and C's origins and receipts must stay.
// `origins.keep` runs on its queued topic with an empty payload (a schedule gives it none): A's old
// rows go, B's and C's, just as old, stay. `produced` is what is left of A in these tables; a run
// that did nothing for A is an error there.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { arrival, asMigrator, insertRows, leftBox, receipt, write } from '../origins/support.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const OLD = '2020-01-01T09:00:00.000Z';
const KEEP_TOPIC = 'job.origins.keep';

async function fill(tenantId: string, typeId: string, recordId: string): Promise<void> {
  const db = getTenantDb(tenantId);
  await write(db, arrival({ typeId, recordId, at: OLD, platform: 'meta' }));
  const named = { type_id: typeId, record_id: recordId, seen_at: OLD, matched: false };
  await insertRows(db, 'ads_lead_receipts', [
    receipt({ ...named, state: 'done', left_box: leftBox }),
    receipt({ ...named, state: 'done', left_box: null }),
    receipt({ ...named, state: 'waiting', record_id: null, left_box: null }),
  ]);
  const form = { id: newId(), platform: 'meta', scope_id: '1', account_id: newId(), name: '' };
  const flags = { ours: false, active: true, reading: true, not_taken: 0 };
  await insertRows(db, 'ads_lead_forms', [
    { ...form, ...flags, seen_at: OLD, created_at: OLD, updated_at: OLD },
  ]);
}

const setup = async ({ a, b, c }: JobCaseIds): Promise<void> => {
  await fill(a.tenantId, a.sharedTypeId, a.recordId);
  await fill(b.tenantId, b.sharedTypeId, b.recordId);
  await fill(c.tenantId, a.sharedTypeId, c.ownerId);
};

/** What is left of A's rows, as text. */
async function left({ a }: JobCaseIds): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (const table of ['record_origins', 'ads_lead_receipts', 'ads_lead_days', 'ads_lead_forms']) {
    rows.push(...(await asMigrator(a.tenantId, `select t::text as row from tenant.${table} t`)));
  }
  return rows;
}

const originsOf = (tenantId: string, recordId: string) =>
  asMigrator(
    tenantId,
    'select 1 from tenant.record_origins where tenant_id = $1::uuid and record_id = $2::uuid',
    [tenantId, recordId],
  );

export const jobs: JobInputs = {
  'origins.clean': {
    setup,
    events: ({ a, b, c }) => [
      { topic: 'record.deleted', payload: { typeId: a.sharedTypeId, id: a.recordId } },
      { topic: 'record.deleted', payload: { typeId: b.sharedTypeId, id: b.recordId } },
      { topic: 'record.deleted', payload: { typeId: b.typeId, id: b.recordId } },
      { topic: 'record.deleted', payload: { typeId: a.sharedTypeId, id: c.ownerId } },
      { topic: 'record.deleted', payload: { typeId: c.tenantId, id: c.ownerId } },
    ],
    produced: async (ids) => {
      const { a } = ids;
      if ((await originsOf(a.tenantId, a.recordId)).length > 0) {
        throw new Error("the origins of A's deleted record are still there");
      }
      return left(ids);
    },
  },
  'origins.keep': {
    setup,
    events: () => [{ topic: KEEP_TOPIC, payload: {} }],
    produced: async (ids) => {
      const { a } = ids;
      if ((await originsOf(a.tenantId, a.recordId)).length > 0) {
        throw new Error("A's old origins are still there");
      }
      return left(ids);
    },
  },
};
