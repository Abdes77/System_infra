// `tenants.export` (docs/ARCHITECTURE.md section 13; docs/design/part-11.md 4.6, T11FS07):
// everything one tenant has, as a `.tar.gz` of format 2 in the ops store. The procedure checks the
// tenant as before (an id that is no UUID: `VALIDATION`; an unknown tenant: `NOT_FOUND`), creates
// an operation of kind `export` requested by the staff member (`CONFLICT` `operation_open` while
// one of the tenant is queued or running; `CONFLICT` `deletion_running` while its deletion runs),
// runs it in the request for up to EXPORT_REQUEST_BUDGET_MS (`runOperationInline`; the tick goes on
// with a larger tenant) and answers `{ operationId }`.
// The file is downloaded through `lifecycle.exportLink` once the operation is `done`. What the
// archive holds and how it is written is the runner's (`../lifecycle/export.ts`). It keeps its
// staff audit row, which names the operation. Before the operation exists it writes the tenant's
// own log row (`staff_access.export`, through `staffTenantDb`): when that cannot be written there is
// no operation, so neither this request nor the tick reads anything of the tenant (fail closed).
import { authDb } from '@erp/db';
import { deletionRunning } from '../lifecycle/export.ts';
import { createOperation, LifecycleError, type Operation } from '../lifecycle/operations.ts';
import { runOperationInline } from '../lifecycle/tick.ts';
import { staffTenantDb } from '../tenant-access.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long the request runs the export before it leaves the rest to the tick. */
export const EXPORT_REQUEST_BUDGET_MS = 8_000;

export const tenantsExport = impl.tenants.export.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const tenantId = input.tenantId.toLowerCase();
  const [tenant] = await authDb('admin').query<{ id: string }>(
    'select id::text as id from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) throw errors.NOT_FOUND();
  // A tenant being deleted is not exported (its rows are going).
  if (await deletionRunning(tenantId)) {
    throw errors.CONFLICT({ data: { reason: 'deletion_running' } });
  }
  // The tenant's own log row first. The database it hands out is not used here: the runner opens the
  // tenant itself, on the same admin role or on a branch, in this request and in later ticks.
  await staffTenantDb(context, tenantId, 'export', 'admin');
  let operation: Operation;
  try {
    // Due at this process's time, in milliseconds: the database's `now()` has microseconds and
    // could be later than the inline run's own time read right after.
    operation = await createOperation(tenantId, 'export', {
      requestedBy: context.staff.staffId,
      notBefore: new Date(),
    });
  } catch (error) {
    if (error instanceof LifecycleError && error.code === 'operation_open') {
      throw errors.CONFLICT({ data: { reason: 'operation_open' } });
    }
    throw error;
  }
  await runOperationInline(operation.id, EXPORT_REQUEST_BUDGET_MS);
  await context.audit.record(undefined, {
    target: `tenant:${tenantId}`,
    detail: { operationId: operation.id },
  });
  return { operationId: operation.id };
});
