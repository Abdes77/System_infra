// `recordStorage.tenant` of the staff API (docs/design/part-02.md section 4, T02B "Staff"): which storage
// layout one tenant's records use, how many live records each record type holds and which indexed fields
// are still being filled. The staff task of the same name reads it in the tenant
// (`../staff-tasks/kinds/record-storage.ts`, T12H); no request opens a tenant database.
import type { TenantStorage } from '../staff-tasks/kinds/record-storage.ts';
import { knownTenant } from '../staff-tasks/kinds/tenant.ts';
import { runStaffTask } from '../staff-tasks/request.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const recordStorageTenant = impl.recordStorage.tenant.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.tenantId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
    }
    const tenantId = input.tenantId.toLowerCase();
    // A repeated call waits for its task, whose tenant may be gone by now.
    if (context.staffTask === undefined) await knownTenant({ tenantId });
    return runStaffTask<TenantStorage>(context, 'recordStorage.tenant', tenantId, { tenantId });
  },
);
