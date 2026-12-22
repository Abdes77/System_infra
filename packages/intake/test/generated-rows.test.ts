// KIMP9, first half: `applyPlan` over generated rows throws for none and always gives the shape
// of an `AppliedRow`.
import { afterAll, describe, expect, it } from 'vitest';
import { applyPlan } from '../src/index.ts';
import {
  createRandom,
  generatePlan,
  generateRow,
  isAppliedRow,
  runGeneratedRows,
} from './generate.ts';
import { goodPlan } from './plan-samples.ts';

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

  // Without this, a run without a bad shape could be a check that takes anything.
  it('the shape check refuses what is no answer of applyPlan', () => {
    const row = (values: object, more: object = {}) => ({
      sourceId: null,
      values: Object.assign(Object.create(null), values),
      issues: [],
      skip: false,
      ...more,
    });
    const deal = goodPlan().objects[2];
    const money = { amount: 5, currency: 'SEK' };
    const issue = { to: 'amount', column: 'Amount', value: 'x', code: 'invalid_money' };
    const good = row({ amount: money, close_date: '2024-02-29' }, { issues: [issue] });
    expect(isAppliedRow(good)).toBe(true);
    expect(isAppliedRow(good, deal)).toBe(true);

    const bad: Record<string, unknown> = {
      'no object': null,
      'values with a prototype': { ...row({}), values: {} },
      'a member too many': row({}, { extra: 1 }),
      'a blank id': row({}, { sourceId: ' ' }),
      'an empty text': row({ name: '' }),
      'no number': row({ name: Number.NaN }),
      'half a unit': row({ amount: { ...money, amount: 0.5 } }),
      'an unsafe amount': row({ amount: { ...money, amount: 2 ** 53 } }),
      'no currency': row({ amount: { ...money, currency: 'XQZ' } }),
      'a list as currency': row({ amount: { ...money, currency: ['SEK'] } }),
      'two options in one': row({ stage: { option: { optionId: 'a', newOption: 'b' } } }),
      'an issue too long': row({}, { issues: [{ ...issue, value: 'x'.repeat(81) }] }),
      'an unknown code': row({}, { issues: [{ ...issue, code: 'nope' }] }),
      'an undefined column': row({}, { issues: [{ ...issue, column: undefined }] }),
    };
    for (const [what, answer] of Object.entries(bad)) {
      expect(isAppliedRow(answer), what).toBe(false);
      expect(isAppliedRow(answer, deal), what).toBe(false);
    }
    // Only the object tells these from a text.
    const wrongForTheField: object[] = [
      { close_date: '2024-02-30' },
      { close_date: '29/02/2024' },
      { last_call: '2024-01-31' },
      { last_call: '2024-13-01T00:00:00.000Z' },
      { last_call: '2024-01-31T24:00:00.000Z' },
      { last_call: '2024-01-31T25:00:00.000Z' },
      { nobody: 'x' },
    ];
    for (const values of wrongForTheField) {
      expect(isAppliedRow(row(values), deal), JSON.stringify(values)).toBe(false);
    }
  });
});
