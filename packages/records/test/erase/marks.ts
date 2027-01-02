// What the later walk over the history does to the rows of before an erasure (design part 12, T12I
// section 3), by hand: each value of the named fields becomes the mark, on both sides; the keys stay.
// The audit rows of the record are treated alike, in both tables of the log.
import type { TestTenant } from '@erp/db';
import { inTenant } from '../../../db/test/contract/support.ts';
import { ERASED } from '../../src/store/erase.ts';

/** Marks `fieldIds` in every history row of a record; answers how many rows it changed. */
export const markHistory = (
  tenant: Pick<TestTenant, 'tenantId' | 'target'>,
  typeId: string,
  recordId: string,
  fieldIds: readonly string[],
): Promise<number> =>
  // As the owner of the table: no role of the app may change a history row.
  inTenant(
    'migrator',
    tenant.target,
    tenant.tenantId,
    async (c) =>
      (
        await c.query(
          `update tenant.record_versions v
              set changes = (select jsonb_object_agg(c.key, case when c.key = any($4::text[])
                                      then $5::jsonb else c.value end) from jsonb_each(v.changes) c)
            where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
              and v.changes ?| $4::text[]
            returning v.version`,
          [tenant.tenantId, typeId, recordId, fieldIds, JSON.stringify([ERASED, ERASED])],
        )
      ).length,
    true,
  );

/** As `markHistory`, in every audit row of the record's own writes. */
export const markAudit = (
  tenant: Pick<TestTenant, 'tenantId' | 'target'>,
  recordId: string,
  fieldIds: readonly string[],
): Promise<number> =>
  inTenant(
    'migrator',
    tenant.target,
    tenant.tenantId,
    async (c) => {
      let changed = 0;
      for (const table of ['tenant.audit_log', 'tenant.audit_log_v2']) {
        const rows = await c.query(
          `update ${table} a
              set detail = jsonb_set(a.detail, '{changes}',
                    (select jsonb_object_agg(c.key, case when c.key = any($3::text[])
                              then $4::jsonb else c.value end) from jsonb_each(a.detail -> 'changes') c))
            where a.tenant_id = $1::uuid and a.object_kind = 'record' and a.object_id = $2
              and a.detail -> 'changes' ?| $3::text[]
            returning a.id`,
          [tenant.tenantId, recordId, fieldIds, JSON.stringify([ERASED, ERASED])],
        );
        changed += rows.length;
      }
      return changed;
    },
    true,
  );
