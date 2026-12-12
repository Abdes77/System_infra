// The feature check of a tenant restore (docs/design/part-38.md §2.13; TRST1S08): the tenant
// feature `tenant_restore` starts off and no plan has it, so staff switch it on for one tenant
// with `overrides.setFeature` before any restore of it works. Every path asks it: the staff
// procedures `tenantRestore.*` (by the run's tenant for a run id), the staff job
// `staff.tenant_restore.run` and the command `pnpm tenant:restore` (TRST1S09). The tenant's
// features are those of `platform_api.tenant_runtime`, as `readOverrides` reads them: the plan's
// keys with the tenant's overrides applied.
import { platformApi } from '@erp/db';
import { RestoreError } from './errors.ts';

/** The tenant feature key of a restore. */
export const RESTORE_FEATURE = 'tenant_restore';

/**
 * Throws `RestoreError` `FORBIDDEN` `feature_off` unless the tenant's feature `tenant_restore` is
 * on, and `NOT_FOUND` `tenant_not_found` for a tenant that does not exist.
 */
export async function assertRestoreFeature(tenantId: string): Promise<void> {
  const runtime = await platformApi('admin').tenant_runtime(tenantId);
  if (!runtime) throw new RestoreError('NOT_FOUND', 'tenant_not_found');
  if (!runtime.features.includes(RESTORE_FEATURE)) {
    throw new RestoreError('FORBIDDEN', 'feature_off');
  }
}
