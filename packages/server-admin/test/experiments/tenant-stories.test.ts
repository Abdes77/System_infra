// The 20 life stories, the 2 stories of the index row and the 6 of the units a tenant has (TAB1S02),
// told to the tenant home.
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { tellStories } from './stories/tell.ts';
import { type TenantHome, tenantHome } from './tenant-home.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

let home: TenantHome;
beforeAll(async () => {
  home = tenantHome(await createTestTenant());
});
afterAll(() => home?.close());

tellStories(() => home, 'tenant', ['life', 'index', 'units']);
