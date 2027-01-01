// What a workspace is owed that was closed and is open again: by staff (`tenants.reopen`), or by its own
// deletion, which closed it at its line and gave it back (`delete.ts`).
import { rebuildPointers } from '@erp/jobs';

/**
 * The events that waited when the tenant was closed: the queue skipped their jobs, so they are sent
 * again, as after a restore. The workspace is open whatever comes of it; `pnpm jobs:rebuild` repeats it.
 * Each half on its own, the tenant's events and the staff side's: a request sends the first as the client
 * role, which is refused (`WRONG_REGION`) for a workspace another region serves, and the staff events of
 * that one are sent all the same. `byReach`: background work (a deletion that gives the workspace back)
 * sends both by the reach of the database (T12H), of every region.
 */
export async function sendWaitingEvents(tenantId: string, byReach = false): Promise<void> {
  for (const role of ['client', 'admin'] as const) {
    const topics = role === 'admin' ? 'staff' : 'tenant';
    try {
      await rebuildPointers(
        byReach
          ? { tenantId, role: 'admin', tenantRole: 'reach', topics }
          : { tenantId, role, ...(role === 'admin' ? { topics } : {}) },
      );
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
