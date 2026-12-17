// Helpers of the staff workspace's tests (track T19W): tenants with and without the tenant
// entitlement `staff`, and workspace hostnames, which lie outside TENANT_DOMAIN.
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';

/** A workspace hostname of its own: `work-<unique>.example.test`. */
export const workspaceHostname = (): string => `${unique('work-')}.example.test`;

/** A tenant with one owner; `staff` switches the entitlement on (by override) or leaves it off. */
export async function seedWorkspaceTenant(
  staff: boolean,
): Promise<SeededTenant & { owner: string }> {
  const owner = `${unique('owner')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('ws'), plan: 'standard', users: [owner] });
  if (staff) await overrideFeatures(tenant.tenantId, { staff: true });
  return { ...tenant, owner };
}
