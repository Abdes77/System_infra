// Every case of the source kit (KIMP20 to KIMP22) for the source `monday`, against the made-up
// monday.com of fakes/monday.ts. The figures go to .tmp/intake-sources/monday.json.
import { closeConnections } from '@erp/db/testing';
import { afterAll, vi } from 'vitest';
import { getIntakeSource } from '../../../src/intake/sources/index.ts';
import { mondayFake } from './fakes/monday.ts';
import { sourceCases } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const monday = getIntakeSource('monday');
if (monday === undefined) throw new Error('the source monday is not registered');

sourceCases(monday, mondayFake);
