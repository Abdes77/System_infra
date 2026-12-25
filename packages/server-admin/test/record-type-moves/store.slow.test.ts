// The speed of the list of the type moves (TS10SS04, Q33.21): a page of 200 over 10,000 rows within
// 200 ms on the build machine. A timed test, so a slow test (`*.slow.test.ts`): it runs only with
// ERP_SLOW_TESTS=1 (vitest.config.ts), on a platform database of its own.
import { RECORD_TYPE_MOVE_STATES } from '@erp/db';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decodeMoveCursor, type MoveCursor } from '../../src/record-type-moves/rules.ts';
import { listMoves, type MoveListInput } from '../../src/record-type-moves/store.ts';
import { SCRATCH_TIMEOUT_MS } from '../staff-roles/scratch.ts';
import { createMoveScratch, type MoveScratch, manyMoves } from './scratch-moves.ts';

const ROWS = 10_000;
const LIMIT = 200;
const LIMIT_MS = 200;

let moves: MoveScratch;

beforeAll(async () => {
  moves = await createMoveScratch('moveslow');
  await moves.plant(manyMoves(ROWS, moves.tenantIds, RECORD_TYPE_MOVE_STATES));
  await moves.sql('analyze platform.record_type_moves');
}, SCRATCH_TIMEOUT_MS);
afterAll(() => moves?.scratch.drop(), SCRATCH_TIMEOUT_MS);

it('a page of 200 over 10,000 rows within 200 ms', async () => {
  const page = (input: Omit<MoveListInput, 'limit'>) =>
    listMoves({ ...input, limit: LIMIT }, moves.scratch.admin);
  // The cursor of the middle: half of the pages read, which is the warm-up too.
  let middle: MoveCursor | null = null;
  for (let read = 0; read < ROWS / 2; read += LIMIT) {
    const { next } = await page({ cursor: middle });
    middle = decodeMoveCursor(next as string);
  }
  expect(middle).not.toBeNull();

  const medians: Record<string, number> = {};
  for (const [name, input] of Object.entries({
    'first page': { cursor: null },
    'middle page': { cursor: middle },
    'one state': { cursor: null, states: ['moved'] as const },
  })) {
    await page(input);
    const times: number[] = [];
    for (let call = 0; call < 5; call++) {
      const start = performance.now();
      const { items } = await page(input);
      times.push(performance.now() - start);
      expect(items).toHaveLength(LIMIT);
    }
    medians[name] = times.sort((a, b) => a - b)[2] as number;
  }
  console.info(`recordTypeMoves list, median ms of 5: ${JSON.stringify(medians)}`);
  for (const [name, median] of Object.entries(medians)) {
    expect(median, name).toBeLessThanOrEqual(LIMIT_MS);
  }
}, 60_000);
