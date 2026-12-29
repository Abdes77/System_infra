// The speed of `recordTypeMoves.list` through the staff API (TS10SS05, Q33.21): 200 of 10,000 rows
// within 200 ms on the build machine. A timed test, so a slow test (`*.slow.test.ts`): it runs only
// with ERP_SLOW_TESTS=1 (vitest.config.ts), on a platform database of its own.
import { RECORD_TYPE_MOVE_STATES } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { adminTestApp } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS } from '../staff-roles/scratch.ts';
import { createMoveScratch, type MoveScratch, manyMoves } from './scratch-moves.ts';

const db = vi.hoisted(() => ({ env: undefined as Record<string, string> | undefined }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...[role, env]: Parameters<typeof real.authDb>) => real.authDb(role, env ?? db.env),
  };
});

const ROWS = 10_000;
const LIMIT = 200;
const LIMIT_MS = 200;

let moves: MoveScratch;

beforeAll(async () => {
  moves = await createMoveScratch('moveprocslow');
  db.env = moves.scratch.env;
  await moves.plant(manyMoves(ROWS, moves.tenantIds, RECORD_TYPE_MOVE_STATES));
  await moves.sql('analyze platform.record_type_moves');
}, SCRATCH_TIMEOUT_MS);
afterAll(() => moves?.scratch.drop(), SCRATCH_TIMEOUT_MS);

it('recordTypeMoves.list answers 200 of 10,000 rows within 200 ms', async () => {
  const app = adminTestApp({
    session: { staffId: newId(), roleKey: 'support', secondFactor: true },
  });
  const times: number[] = [];
  // The first call is the warm-up.
  for (let call = 0; call < 6; call++) {
    const start = performance.now();
    const res = await app.call('recordTypeMoves.list', { limit: LIMIT });
    if (call > 0) times.push(performance.now() - start);
    expect(res.status).toBe(200);
    expect((res.data as { items: unknown[] }).items).toHaveLength(LIMIT);
  }
  const median = times.sort((a, b) => a - b)[2] as number;
  console.info(`KTS10S1 recordTypeMoves.list: ${median.toFixed(1)} ms`);
  expect(median).toBeLessThanOrEqual(LIMIT_MS);
}, 60_000);
