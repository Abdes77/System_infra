// KIMP9, second half: detection, the proposal and applying it over 2,000 generated tables throw
// for none and always give the declared shapes.
import { afterAll, describe, expect, it } from 'vitest';
import { type ColumnProfile, detectColumns, type OpenItem } from '../src/index.ts';
import {
  isOpenItemOf,
  isProfileOf,
  runGeneratedTables,
  TABLE_SEEDS,
  TABLES_PER_SEED,
} from './generate-tables.ts';

describe('generated tables', () => {
  const total = { tables: 0, objects: 0, fields: 0, values: 0, exceptions: 0, badShapes: 0 };
  afterAll(() => {
    console.log(
      `KIMP9 tables: ${total.tables}, objects ${total.objects}, fields ${total.fields}, ` +
        `values ${total.values}, exceptions ${total.exceptions}, bad shapes ${total.badShapes}`,
    );
  });

  for (const seed of TABLE_SEEDS) {
    it(`tables: seed ${seed} gives no exception and no bad shape`, () => {
      const run = runGeneratedTables(TABLES_PER_SEED, seed);
      total.tables += run.tables;
      total.objects += run.objects;
      total.fields += run.fields;
      total.values += run.values;
      total.exceptions += run.exceptions.length;
      total.badShapes += run.badShapes.length;
      expect(run.exceptions.slice(0, 5)).toEqual([]);
      expect(run.badShapes.slice(0, 5)).toEqual([]);
      expect(run.tables).toBe(TABLES_PER_SEED);
      // The run says something about plans and values, not only about tables without a type.
      expect(run.objects * 4).toBeGreaterThanOrEqual(run.tables);
      expect(run.values).toBeGreaterThan(0);
    });
  }

  it('same seed: the same tables give the same answers', () => {
    expect(runGeneratedTables(40, 7)).toEqual(runGeneratedTables(40, 7));
    expect(runGeneratedTables(40, 7)).not.toEqual(runGeneratedTables(40, 8));
  });

  // Without this, a run without a bad shape could be a check that takes anything.
  it('the shape checks refuse what is no answer of detectColumns or proposePlan', () => {
    const table = { name: 'T', columns: ['Amount'], rows: [['1,50'], ['2,75']] };
    const [profile] = detectColumns(table) as [ColumnProfile];
    expect(isProfileOf(table, [profile])).toBe(true);
    expect(isProfileOf(table, [])).toBe(false);
    const bad: Record<string, unknown>[] = [
      { index: 1 },
      { name: 'Other' },
      { filled: 3 },
      { distinct: 3 },
      { kind: 'nope' },
      { confidence: 1.1 },
      { confidence: Number.NaN },
      { examples: ['x'.repeat(81)] },
      { format: { decimal: ';' } },
      { format: { trueValues: 'yes' } },
      { format: { nope: 'x' } },
    ];
    for (const change of bad) {
      const changed = { ...profile, ...change } as ColumnProfile;
      expect(isProfileOf(table, [changed]), JSON.stringify(change)).toBe(false);
    }

    const isOpen = (item: object) => isOpenItemOf([table], item as OpenItem);
    expect(isOpen({ kind: 'type_unknown', table: 'T' })).toBe(true);
    expect(isOpen({ kind: 'date_order', table: 'T', column: 'Amount' })).toBe(true);
    expect(isOpen({ kind: 'date_order', table: 'T' })).toBe(false);
    expect(isOpen({ kind: 'date_order', table: 'T', column: 'Other' })).toBe(false);
    expect(isOpen({ kind: 'nope', table: 'T', column: 'Amount' })).toBe(false);
    expect(isOpen({ kind: 'type_unknown', table: 'Other' })).toBe(false);
  });
});
