// The stories of the guard told to a tenant, group by group as the steps of track TAB3 connect them.
// The group `list` is the platform's alone: a tenant's kinds use the platform's list.
import { createTestTenant, grantTenantFeature } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { tellGuardStories } from './guard/tell.ts';
import { TenantGuardHome } from './tenant-guard-home.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

let home: TenantGuardHome;
beforeAll(async () => {
  const tenant = await createTestTenant();
  await grantTenantFeature(tenant.tenantId, 'experiments.core');
  home = new TenantGuardHome(tenant);
});
afterAll(() => home?.close());

tellGuardStories(() => home, 'tenant', ['start', 'arm', 'touch', 'apply', 'watch']);
