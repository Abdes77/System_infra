// `tenants.export` (docs/ARCHITECTURE.md section 13; docs/design/part-11.md 4.6, T11FS07):
// everything one tenant has, as a `.tar.gz` of format 2 in the ops store. The procedure checks the
// tenant as before (an id that is no UUID: `VALIDATION`; an unknown tenant: `NOT_FOUND`; one that
// another region than the control plane's serves: `CONFLICT` `other_region`, because its files are
// in its own region's object store and an archive without them would look whole), creates
// an operation of kind `export` requested by the staff member (`CONFLICT` `operation_open` while
// one of the tenant is queued or running; `CONFLICT` `deletion_running` while its deletion runs
// and `restore_open` while a real restore of it is open)
// after the tenant's own log row `staff_access.export` (`staffTenantDb`, T12GS02: when it cannot be
// written there is no operation and nothing is read), runs it in the request for up to EXPORT_REQUEST_BUDGET_MS (`runOperationInline`; the tick goes on
// with a larger tenant) and answers `{ operationId }`.
// The file is downloaded through `lifecycle.exportLink` once the operation is `done`. What the
// archive holds and how it is written is the runner's (`../lifecycle/export.ts`). It keeps its
// staff audit row, which names the operation.
import { authDb } from '@erp/db';
import { hasOpenRestoreRun, withoutRestoreRun } from '../lifecycle/delete.ts';
import {
  createOperation,
  deletionRunning,
  LifecycleError,
  type Operation,
  OTHER_REGION,
  servedElsewhere,
} from '../lifecycle/operations.ts';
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
  const [tenant] = await authDb('admin').query<{ region: string }>(
    'select region from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) throw errors.NOT_FOUND();
  if (servedElsewhere(tenant.region)) throw errors.CONFLICT({ data: { reason: OTHER_REGION } });
  // A tenant being deleted is not exported (its rows are going).
  if (await deletionRunning(tenantId)) {
    throw errors.CONFLICT({ data: { reason: 'deletion_running' } });
  }
  // A tenant being restored neither: the export would mix rows from before and after.
  if (await hasOpenRestoreRun(tenantId, authDb('admin'), { real: true })) {
    throw errors.CONFLICT({ data: { reason: 'restore_open' } });
  }
  // Before the operation exists, because the tick may run it at once. The runner opens the tenant
  // itself (`../lifecycle/export.ts`), also in a later slice without a staff request.
  await staffTenantDb(context, tenantId, 'export', 'admin');
  let operation: Operation;
  try {
    // Due at this process's time, in milliseconds: the database's `now()` has microseconds and
    // could be later than the inline run's own time read right after.
    const made = await withoutRestoreRun(tenantId, { real: true }, (tx) =>
      createOperation(
        tenantId,
        'export',
        { requestedBy: context.staff.staffId, notBefore: new Date() },
        { db: tx },
      ),
    );
    // A restore was started since the look above.
    if (made.open) throw errors.CONFLICT({ data: { reason: 'restore_open' } });
    operation = made.value;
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
