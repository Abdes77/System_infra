// The isolation entry of `checklists.subject_gone` (TPREP1S09; see README.md), which takes
// `record.deleted` and queues itself for 30 days later. Tenants A and B each have a checklist on a
// record with the same type and the same id, of which no row is left, so it is gone for long: A's run
// comes at once and removes A's. B's stays as it is, although a statement without the tenant would hit
// it; so do B's checklist on B's own record and what the ids of C name. `produced` proves that A's went
// and that A's record which is there kept its own.
import { newId } from '@erp/db/id';
import { asTableOwner } from '../isolation/world.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobInputs } from './types.ts';

/** The record: the same id in A and B. */
const GONE = newId();
/** A's checklist on it. */
const OF_A = newId();

/** A checklist like the tenant's first one, on `GONE`. */
async function seed(
  t: Pick<TenantIds, 'tenantId' | 'checklistId' | 'sharedTypeId'>,
  id: string,
): Promise<void> {
  await asTableOwner(
    t.tenantId,
    `insert into tenant.checklists (tenant_id, id, template_version_id, title)
     select tenant_id, $3::uuid, template_version_id, title from tenant.checklists
      where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, t.checklistId, id],
  );
  await asTableOwner(
    t.tenantId,
    `insert into tenant.checklist_subjects (tenant_id, type_id, record_id, checklist_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
    [t.tenantId, t.sharedTypeId, GONE, id],
  );
}

export const jobs: JobInputs = {
  'checklists.subject_gone': {
    setup: ({ b }) => seed(b, newId()),
    prepare: ({ a }) => seed(a, OF_A),
    events: ({ a, b, c }) => {
      const subjects = [
        { typeId: a.sharedTypeId, id: GONE },
        // There: its checklists stay.
        { typeId: a.sharedTypeId, id: a.recordId },
        { typeId: b.sharedTypeId, id: b.recordId },
        { typeId: b.typeId, id: b.recordId },
        { typeId: c.tenantId, id: c.ownerId },
      ];
      return ['record.deleted', 'job.checklists.subject_gone'].flatMap((topic) =>
        subjects.map((payload) => ({ topic, payload })),
      );
    },
    produced: async ({ a }) => {
      const left = await asTableOwner(
        a.tenantId,
        `select checklist_id::text as id, record_id::text as "recordId"
           from tenant.checklist_subjects where record_id = any($1::uuid[])`,
        [[GONE, a.recordId]],
      );
      if (left.some(({ id }) => id === OF_A)) throw new Error("A's checklist was not removed");
      if (!left.some(({ id }) => id === a.checklistId)) {
        throw new Error("the checklist on A's record that is there was removed");
      }
      return left;
    },
  },
};
