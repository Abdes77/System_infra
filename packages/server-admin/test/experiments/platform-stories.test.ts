// The 20 life stories and the 8 stories of the units (TAB1S02), told to the platform home.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { type PlatformHome, platformHome } from './platform-home.ts';
import { tellStories } from './stories/tell.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let home: PlatformHome;
beforeAll(() => {
  home = platformHome();
});
afterAll(() => home.close());

tellStories(() => home, 'platform', ['life', 'units']);
