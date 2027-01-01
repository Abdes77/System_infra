// What a workspace is owed that was closed and is open again: by staff (`tenants.reopen`), or by its own
// deletion, which closed it at its line and gave it back (`delete.ts`).
import { rebuildPointers } from '@erp/jobs';

/**
 * The events that waited when the tenant was closed: the queue skipped their jobs, so they are sent
 * again, as after a restore. The workspace is open whatever comes of it; `pnpm jobs:rebuild` repeats it.
 * Each role on its own: the client role is refused (`WRONG_REGION`) for a workspace another region
 * serves, and the staff events of that one are sent all the same.
 */
export async function sendWaitingEvents(tenantId: string): Promise<void> {
  for (const role of ['client', 'admin'] as const) {
    try {
      await rebuildPointers({ tenantId, role, ...(role === 'admin' ? { topics: 'staff' } : {}) });
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      console.error('tenants.reopen_events_failed', {
        tenantId,
        role,
        code: typeof code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'error',
      });
    }
  }
}
