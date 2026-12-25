// The stories of a test's figures (TAB2S01b): units measured, totals handed in, and the verdict, told to the tenant home.
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll } from 'vitest';
import { tellFigureStories } from './figure-stories/tell.ts';
import { type FiguresTenantHome, figuresTenantHome } from './figures-tenant-home.ts';

let home: FiguresTenantHome;
beforeAll(async () => {
  home = figuresTenantHome(await createTestTenant());
});
afterAll(() => home?.close());

tellFigureStories(() => home, 'tenant', ['units', 'handed', 'verdict']);
