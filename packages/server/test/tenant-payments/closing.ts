// Closing a workspace and beginning its deletion, as the tests of tenant payments need it (step
// TWS9F1S01): the rows the staff app writes (`lifecycle/operations.ts`, `lifecycle/delete.ts`).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

export const setStatus = (tenantId: string, status: 'active' | 'closed') =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenants
          set status = $2, closed_at = case when $2 = 'closed' then now() end
        where id = $1::uuid`,
      [tenantId, status],
    ),
  );

/** A deletion of the tenant that stands where its cursor says. */
export async function plantDeletion(
  tenantId: string,
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled',
  cursor: Record<string, unknown>,
): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
       values ($1::uuid, $2::uuid, 'delete', $3, $4::text::jsonb)`,
      [newId(), tenantId, state, JSON.stringify(cursor)],
    ),
  );
}

export const dropDeletions = (tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]),
  );

/** The mark of the line, as `beginRemoval` writes it. The deletion may still take it back. */
export const MARKED = { phase: 'objects', removalStartedAt: '2026-12-25T10:00:00.000Z' };
/** Past it: the tenant's database is closed, and the files that go are counted. */
export const LINE = { ...MARKED, filesRemoved: 0 };
