// KIMP9, second half: detection, the proposal and applying it over 2,000 generated tables throw
// for none and always give the declared shapes.
import { afterAll, describe, expect, it } from 'vitest';
import { runGeneratedTables, TABLE_SEEDS, TABLES_PER_SEED } from './generate-tables.ts';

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
});
