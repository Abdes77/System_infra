// The stories of how a unit gets into the totals and of totals handed in (TAB2S01b), told to the tenant home.
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll } from 'vitest';
import { tellFigureStories } from './figure-stories/tell.ts';
import { type FiguresTenantHome, figuresTenantHome } from './figures-tenant-home.ts';

let home: FiguresTenantHome;
beforeAll(async () => {
  home = figuresTenantHome(await createTestTenant());
});
afterAll(() => home?.close());

tellFigureStories(() => home, 'tenant', ['units', 'handed']);
