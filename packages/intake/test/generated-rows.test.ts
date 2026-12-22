// KIMP9, first half: `applyPlan` over generated rows throws for none and always gives the shape
// of an `AppliedRow`.
import { afterAll, describe, expect, it } from 'vitest';
import { applyPlan } from '../src/index.ts';
import { createRandom, generatePlan, generateRow, runGeneratedRows } from './generate.ts';

const ROWS = 500;
const SEEDS = [4001, 4002, 4003, 4004, 4005, 4006, 4007, 4008, 4009, 4010];

describe('generated rows', () => {
  const total = { rows: 0, texts: 0, read: 0, exceptions: 0, badShapes: 0 };
  afterAll(() => {
    console.log(
      `KIMP9 rows: ${total.rows}, texts ${total.texts}, read ${total.read}, ` +
        `exceptions ${total.exceptions}, bad shapes ${total.badShapes}`,
    );
  });

  for (const seed of SEEDS) {
    it(`rows: seed ${seed} gives no exception and no bad shape`, () => {
      const run = runGeneratedRows(ROWS, seed);
      total.rows += run.rows;
      total.texts += run.texts;
      total.read += run.read;
      total.exceptions += run.exceptions.length;
      total.badShapes += run.badShapes.length;
      expect(run.exceptions.slice(0, 5)).toEqual([]);
      expect(run.badShapes.slice(0, 5)).toEqual([]);
      expect(run.rows).toBe(ROWS);
      // Most texts are read, so that the run says something about values and not only issues.
      expect(run.texts).toBeGreaterThan(ROWS);
      expect(run.read * 3).toBeGreaterThanOrEqual(run.texts);
    });
  }

  const sample = (seed: number) => {
    const random = createRandom(seed);
    return Array.from({ length: 20 }, () => {
      const plan = generatePlan(random);
      const row = generateRow(random, plan);
      return { plan, row, applied: applyPlan(plan.object, plan.columns, row, plan.options) };
    });
  };

  it('the same seed gives the same plans, rows and answers', () => {
    expect(sample(7)).toEqual(sample(7));
    expect(sample(7)).not.toEqual(sample(8));
    expect(runGeneratedRows(100, 7)).toEqual(runGeneratedRows(100, 7));
  });
});
