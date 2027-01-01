// `personalData.export` (track TUP2, autobuild/SPEC.md Q47.210): what members of a workspace wrote
// for themselves, for a person who asks what is stored about them: every member's own values on one
// record (a customer asks), or everything one member made for themselves (a member asks). It is the
// third named exception to "no staff answer holds record data"
// (`test/overrides/no-record-data.test.ts`), because the workspace's admins cannot see these notes
// and must not learn from us that there are any.
//
// So nothing that is written tells whether there was something: the tenant's own log gets its row
// `staff_access.export` before anything is read, on every request and so on every page, with the
// procedure and the staff member's name alone; the staff log gets the ids that were asked for, no
// count and not the `cursor`, which only a second page has (`UNKEPT_INPUT`, ../audit.ts). An unknown
// record, an unknown member and one without anything are one answer.
//
// The checks are those of `tenants.export`. An answer is a page of at most 1 MB; `next` is the
// `cursor` of the page after it.
import type { PersonalData } from '@erp/api-contract-admin';
import { authDb, type TenantDb, ValidationError } from '@erp/db';
import { personalOnRecord } from '@erp/records';
import { exportPersonal } from '@erp/server';
import { hasOpenRestoreRun } from '../lifecycle/delete.ts';
import { deletionRunning, OTHER_REGION, servedElsewhere } from '../lifecycle/operations.ts';
import { staffTenantDb } from '../tenant-access.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const personalDataExport = impl.personalData.export.handler(
  async ({ input, context, errors }) => {
    const member = 'userId' in input ? { userId: input.userId.toLowerCase() } : null;
    const record =
      'userId' in input
        ? null
        : { typeId: input.typeId.toLowerCase(), recordId: input.recordId.toLowerCase() };
    const tenantId = input.tenantId.toLowerCase();
    const issues = Object.entries({ tenantId, ...member, ...record })
      .filter(([, id]) => !UUID.test(id))
      .map(([path]) => ({ path, code: 'invalid_id' }));
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
    const [tenant] = await authDb('admin').query<{ region: string }>(
      'select region from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    if (!tenant) throw errors.NOT_FOUND();
    if (servedElsewhere(tenant.region)) throw errors.CONFLICT({ data: { reason: OTHER_REGION } });
    if (await deletionRunning(tenantId)) {
      throw errors.CONFLICT({ data: { reason: 'deletion_running' } });
    }
    if (await hasOpenRestoreRun(tenantId, authDb('admin'), { real: true })) {
      throw errors.CONFLICT({ data: { reason: 'restore_open' } });
    }
    const page = { cursor: input.cursor ?? null };
    const read = async (db: TenantDb): Promise<PersonalData> => {
      if (member) return { kind: 'member', ...(await exportPersonal(db, member.userId, page)) };
      const { typeId, recordId } = record as NonNullable<typeof record>;
      return { kind: 'record', ...(await personalOnRecord(db, typeId, recordId, page)) };
    };
    // The tenant's row first: when it cannot be written nothing is read.
    const db = await staffTenantDb(context, tenantId, 'export', 'admin');
    const answer = await read(db).catch((error: unknown) => {
      if (error instanceof ValidationError) {
        throw errors.VALIDATION({ data: { issues: [...error.issues] } });
      }
      throw error;
    });
    await context.audit.record(undefined, {
      target: `tenant:${tenantId}`,
      detail: { ...member, ...record },
    });
    return answer;
  },
);
