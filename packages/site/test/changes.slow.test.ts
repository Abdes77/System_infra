// The generated cases of `changes.test.ts`, ten times as many (ERP_SLOW_TESTS=1).
import { expect, it } from 'vitest';
import { faults, listFault, makePool, pairFault } from './changes-cases.ts';

const pool = makePool(500);

it('leads from one document to the other for 5,000 generated pairs', () => {
  expect(faults(pool, 5_000, pairFault)).toEqual([]);
}, 600_000);

it('keeps what 5,000 random lists do not name', () => {
  expect(faults(pool, 5_000, listFault)).toEqual([]);
}, 600_000);
