// The stories of a test's figures (TAB2S01b): units measured, totals handed in, and the verdict, told to the tenant home.
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { tellFigureStories } from './figure-stories/tell.ts';
import { type FiguresTenantHome, figuresTenantHome } from './figures-tenant-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let home: FiguresTenantHome;
beforeAll(async () => {
  home = figuresTenantHome(await createTestTenant());
});
afterAll(() => home?.close());

tellFigureStories(() => home, 'tenant', ['units', 'handed', 'verdict']);
