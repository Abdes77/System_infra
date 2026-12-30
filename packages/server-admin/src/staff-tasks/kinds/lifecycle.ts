// The staff tasks `lifecycle.exportLink` and `lifecycle.archiveLink` (track T12H). The file behind such
// a link is the tenant's data, so the tenant's own log says each time that staff got one. That row is all
// these tasks are for, and the runner writes it before the work: nothing of the tenant is opened here.
// The request (`../../procedures/lifecycle.ts`) signs the link once its task is done.
//
// The input names the operation or the file; the tenant is read from its row, for the log row and again
// when the work begins. A row that names another tenant by then is not found, and there is no link.
import { authDb } from '@erp/db';
import { getOperation } from '../../lifecycle/operations.ts';
import type { StaffTenantAccess } from '../access-log.ts';
import { contractErrors as errors } from '../errors.ts';
import { registerStaffTaskKind } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

/** The tenant whose export the operation is; null when it is none. */
async function ofExport({ operationId }: { operationId: string }): Promise<string | null> {
  const operation = await getOperation(operationId);
  return operation?.kind === 'export' ? operation.tenantId : null;
}

/** The tenant of a retained file that was not removed; null when there is none. */
async function ofArchive({ archiveId }: { archiveId: string }): Promise<string | null> {
  const [row] = await authDb('admin').query<{ tenant_id: string }>(
    `select tenant_id::text as tenant_id from platform.retained_archives
      where id = $1::uuid and removed_at is null`,
    [archiveId],
  );
  return row?.tenant_id ?? null;
}

function links<I>(
  name: string,
  access: StaffTenantAccess,
  ownerOf: (input: I) => Promise<string | null>,
): void {
  registerStaffTaskKind<I, { ok: true }>({
    name,
    permission: 'tenants.write',
    access,
    mode: 'write',
    async tenantOf(input) {
      const tenantId = await ownerOf(input);
      if (tenantId === null) throw errors.NOT_FOUND();
      return knownTenant({ tenantId });
    },
    async run(input, context) {
      const now = await ownerOf(input);
      if (now?.toLowerCase() !== loggedTenant(context)) throw errors.NOT_FOUND();
      return { output: { ok: true } };
    },
  });
}

links('lifecycle.exportLink', 'export', ofExport);
links('lifecycle.archiveLink', 'audit_read', ofArchive);
