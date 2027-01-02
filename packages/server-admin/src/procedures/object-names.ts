// `tenants.objectNames` of the staff API (T12HS11): the names of objects of a tenant's configuration, for a
// page that holds their ids. The staff task of the same name reads them in the tenant
// (`../staff-tasks/kinds/object-names.ts`); the request opens no tenant database.
import type { ObjectNames } from '../staff-tasks/kinds/object-names.ts';
import { knownTenant } from '../staff-tasks/kinds/tenant.ts';
import { runStaffTask } from '../staff-tasks/request.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const tenantsObjectNames = impl.tenants.objectNames.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.tenantId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
    }
    const tenantId = input.tenantId.toLowerCase();
    // What is no id names nothing, and is not kept in the task.
    const ids = [...new Set(input.ids)].filter((id) => UUID.test(id));
    // A repeated call waits for its task, whose tenant may be gone by now.
    if (context.staffTask === undefined) await knownTenant({ tenantId });
    return runStaffTask<ObjectNames>(context, 'tenants.objectNames', tenantId, { tenantId, ids });
  },
);
