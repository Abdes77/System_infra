// KIMP2b on the fresh tables, made before anything was measured on them: the independent proof of
// the proposal by rules. A wrong field and a wrong type are limited; the shares of right fields and
// types are printed as they are, with `MISSED` under their limit. Only figures: nothing here may
// show a cell, a header or an id of a fresh or held-out table.
import { describe, expect, it } from 'vitest';
import { FRESH } from './fixtures/fresh/index.ts';
import { FIXTURES, HELD_OUT } from './fixtures/index.ts';
import { mapWithPlan } from './map-with-plan.ts';
import { LIMITS, scoreMapping } from './score.ts';
import { scoreTables, type TableScore } from './score-tables.ts';

const atLeast = (share: number, limit: number) =>
  `${share} % (limit ${limit} %)${share < limit ? ' MISSED' : ''}`;
const figures = (score: TableScore) =>
  `KIMP2b fresh tables: right ${atLeast(score.rightShare, LIMITS.right)} ` +
  `(${score.right} of ${score.withField}), wrong ${score.wrongShare} % (${score.wrong}), ` +
  `type ${atLeast(score.typeShare, LIMITS.type)} (${score.typeRight} of ${score.tables})\n`;
const side = (score: TableScore) => ({
  right: score.rightShare,
  wrong: score.wrongShare,
  type: score.typeShare,
  wrongFields: score.wrong,
  wrongTypes: score.wrongTypes,
  openTypes: score.openTypes,
});

describe('the plans of the fresh tables', () => {
  it('fresh: counted as score.ts counts', () => {
    const { all, heldOut } = scoreMapping(mapWithPlan);
    expect(scoreTables(FIXTURES, mapWithPlan)).toMatchObject(all);
    expect(scoreTables(HELD_OUT, mapWithPlan)).toMatchObject(heldOut);
  });

  it('KIMP2b: fresh tables', () => {
    const fresh = scoreTables(FRESH, mapWithPlan);
    const sides = {
      all: side(scoreTables(FIXTURES, mapWithPlan)),
      heldOut: side(scoreTables(HELD_OUT, mapWithPlan)),
      fresh: side(fresh),
    };
    process.stdout.write(`${figures(fresh)}SIDE ${JSON.stringify(sides)}\n`);
    expect(fresh.wrongShare).toBeLessThanOrEqual(LIMITS.wrong);
    // A type whose columns all stayed open: one table may have it, two would be a habit.
    expect(fresh.wrongTypes).toBeLessThanOrEqual(1);
  });
});
