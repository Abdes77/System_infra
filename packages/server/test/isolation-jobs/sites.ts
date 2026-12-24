// The isolation entry of the job `sites.forget` (packages/server/test/isolation-jobs/README.md;
// track TWS1, step S05). It takes `record.deleted` and empties the record's ids out of the tenant's
// website outcomes. A, B and C each hold an outcome of a lead under the very same type and record
// id, and B one more of a record of its own. A's event names the shared record: A's outcome must
// lose it (the control, read in `produced`), B's and C's must not. The other events name B's and
// C's own records and find nothing in A. `produced` is A's outcomes after the run.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobCaseIds, JobInputs } from './types.ts';

const DELETED = 'record.deleted';
const shared = { typeId: newId(), recordId: newId() };

async function inTenant(tenantId: string, text: string, params: unknown[]) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows;
  });
}

/** A website of the tenant with one outcome: a lead, which is the record itself. */
async function seed(tenantId: string, typeId: string, recordId: string): Promise<void> {
  const siteId = newId();
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [tenantId, siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_outcomes
       (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind,
        type_id, record_id, lead_type_id, lead_record_id, consent)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'home', 'contact', 'form', $5::uuid, 'lead',
        $6::uuid, $7::uuid, $6::uuid, $7::uuid, 'denied')`,
    [tenantId, newId(), siteId, newId(), newId(), typeId, recordId],
  );
}

export const jobs: JobInputs = {
  'sites.forget': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seed(b.tenantId, shared.typeId, shared.recordId);
      await seed(b.tenantId, b.typeId, b.recordId);
      await seed(c.tenantId, shared.typeId, shared.recordId);
    },
    prepare: async ({ a }) => {
      await seed(a.tenantId, shared.typeId, shared.recordId);
    },
    events: ({ b, c }) => [
      { topic: DELETED, payload: { typeId: shared.typeId, id: shared.recordId, version: 2 } },
      { topic: DELETED, payload: { typeId: b.typeId, id: b.recordId, version: 2 } },
      {
        topic: DELETED,
        payload: { typeId: b.typeId, id: b.recordId, version: 2, tenantId: b.tenantId },
      },
      { topic: DELETED, payload: { typeId: c.tenantId, id: c.ownerId, version: 2 } },
    ],
    produced: async ({ a }) => {
      const rows = await inTenant(
        a.tenantId,
        `select type_id, record_id, lead_type_id, lead_record_id from tenant.site_outcomes
          where tenant_id = $1::uuid`,
        [a.tenantId],
      );
      const emptied = rows.filter((r) => Object.values(r).every((v) => v === null));
      if (rows.length !== 1 || emptied.length !== 1) {
        throw new Error(`sites.forget: ${emptied.length} of ${rows.length} outcomes of A emptied`);
      }
      return rows;
    },
  },
};
