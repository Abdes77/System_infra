// The stories of a test's figures (TAB2S01b): units measured, totals handed in, and the verdict, told to the platform home.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { tellFigureStories } from './figure-stories/tell.ts';
import { type FiguresPlatformHome, figuresPlatformHome } from './figures-platform-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let home: FiguresPlatformHome;
beforeAll(() => {
  home = figuresPlatformHome();
});
afterAll(() => home.close());

tellFigureStories(() => home, 'platform', ['units', 'handed', 'verdict']);
