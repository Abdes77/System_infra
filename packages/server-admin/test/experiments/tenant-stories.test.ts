// The 20 life stories, the 2 stories of the index row and the 6 of the units a tenant has (TAB1S02),
// told to the tenant home.
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { tellStories } from './stories/tell.ts';
import { type TenantHome, tenantHome } from './tenant-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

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
