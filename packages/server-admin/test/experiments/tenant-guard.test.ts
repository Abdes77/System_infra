// The stories of the guard told to a tenant, group by group as the steps of track TAB3 connect them.
// The group `list` is the platform's alone: a tenant's kinds use the platform's list.
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll } from 'vitest';
import { tellGuardStories } from './guard/tell.ts';
import { TenantGuardHome } from './tenant-guard-home.ts';

let home: TenantGuardHome;
beforeAll(async () => {
  home = new TenantGuardHome(await createTestTenant());
});
afterAll(() => home?.close());

tellGuardStories(() => home, 'tenant', ['start']);
