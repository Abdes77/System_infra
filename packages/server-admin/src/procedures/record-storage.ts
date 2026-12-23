// `recordStorage.tenant` (docs/design/part-02.md section 4, T02B "Staff"): which storage layout one
// tenant's records use, how many live records each record type holds (the rows the job
// `records.counts` wrote) and which indexed fields are still being filled. One read transaction of
// that tenant's database; no record value is read and nothing is written. The type keys come from
// the tenant's published configuration (its pinned templates and its own document), the way
// `tenant-config.ts` resolves it; a type that is not in it has the key `null`.
import { ConfigConflictError, effectiveConfig } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { authDb } from '@erp/db';
import { staffTenantDb } from '../tenant-access.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const iso = (value: Date | string): string => new Date(value).toISOString();
const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The key of each record type of the published configuration, by type id; empty before one exists. */
async function typeKeys(tenantId: string): Promise<Map<string, string>> {
  try {
    const loaded = await loadConfigInput(tenantId);
    const { objects } = effectiveConfig(loaded);
    return new Map(objects.filter((o) => o.kind === 'record_type').map((o) => [o.id, o.key]));
  } catch (error) {
    if (error instanceof ConfigConflictError) return new Map();
    throw error;
  }
}

export const recordStorageTenant = impl.recordStorage.tenant.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.tenantId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
    }
    const tenantId = input.tenantId;
    const [tenant] = await authDb('admin').query(
      'select 1 from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    if (!tenant) throw errors.NOT_FOUND();

    const db = await staffTenantDb(context, tenantId, 'storage_read', 'admin');
    const state = await db.read(async (tx) => ({
      records: tx.storage.records,
      counts: await tx.query<{
        type_id: string;
        live_count: string | number;
        counted_at: Date | string;
      }>('select type_id::text as type_id, live_count, counted_at from tenant.record_counts'),
      filling: await tx.query<{ type_id: string; field_id: string; created_at: Date | string }>(
        `select type_id::text as type_id, field_id::text as field_id, created_at
         from tenant.record_index_fields where not ready order by created_at, type_id, field_id`,
      ),
    }));
    const keys = await typeKeys(tenantId);

    const types = state.counts
      .map((c) => ({
        typeId: c.type_id,
        key: keys.get(c.type_id) ?? null,
        count: Number(c.live_count),
        countedAt: iso(c.counted_at),
      }))
      .sort((a, b) => {
        if (a.key !== b.key) {
          if (a.key === null) return 1;
          if (b.key === null) return -1;
          return order(a.key, b.key);
        }
        return order(a.typeId, b.typeId);
      });
    return {
      records: state.records,
      types,
      filling: state.filling.map((f) => ({
        typeId: f.type_id,
        fieldId: f.field_id,
        createdAt: iso(f.created_at),
      })),
    };
  },
);
