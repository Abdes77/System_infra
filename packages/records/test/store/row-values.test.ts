// The one mapping from values to their places (step TS10BS06). Pure: no database. That the write
// paths send the same statements as before it is shown by `write-statements.test.ts`.
import { describe, expect, it } from 'vitest';
import type { FieldDef, RecordTypeDef, ValuesPatch } from '../../src/contract.ts';
import { columnOfField, columnSets, elementSets, rowValues } from '../../src/store/row-values.ts';
import { sampleSchema } from '../../src/testing.ts';

const typeIn = (storage: 'json' | 'table'): RecordTypeDef =>
  sampleSchema().types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldOf = (type: RecordTypeDef, key: string): FieldDef =>
  type.fields.find((f) => f.key === key) as FieldDef;

const table = typeIn('table');
const json = typeIn('json');
const money = fieldOf(table, 'money');

const withColumn = (column: string): RecordTypeDef => ({
  ...table,
  fields: table.fields.map((f) => (f.id === money.id ? { ...f, column } : f)),
});

describe('row values', () => {
  it('a field outside the type is refused', () => {
    const patch = { '0190a5e1-0000-7000-8000-00000000ffff': 'x' } as ValuesPatch;
    for (const type of [table, json]) {
      expect(() => rowValues(type, patch, true)).toThrow(/has no field/);
      expect(() => rowValues(type, patch, false, true)).toThrow(/has no field/);
    }
  });

  it('a column name outside the pattern is refused', () => {
    for (const column of ['a; drop table x', 'Amount', '1a', '', `a${'b'.repeat(63)}`]) {
      const type = withColumn(column);
      const field = fieldOf(type, 'money');
      expect(() => columnOfField(type, field)).toThrow(/no valid column/);
      expect(() => rowValues(type, { [field.id]: null }, false)).toThrow(/no valid column/);
      expect(() => elementSets(type, [field])).toThrow(/no valid column/);
    }
    // A `json` type has no columns, whatever a field names.
    expect(columnOfField(json, { ...money, column: 'Amount' })).toBeNull();
  });

  it('money takes two columns and one cast each', () => {
    const column = money.column as string;
    const patch = { [money.id]: { amount: 5, currency: 'EUR' } };
    const { columns } = rowValues(table, patch, false);
    expect(columns).toEqual([
      { column, cast: 'bigint', value: 5 },
      { column: `${column}_currency`, cast: 'text', value: 'EUR' },
    ]);
    const params: unknown[] = ['first'];
    expect(columnSets(columns, params)).toEqual([
      `${column} = $2::bigint`,
      `${column}_currency = $3::text`,
    ]);
    expect(params).toEqual(['first', 5, 'EUR']);
    expect(rowValues(table, { [money.id]: null }, false).columns.map((c) => c.value)).toEqual([
      null,
      null,
    ]);
    const element = elementSets(table, [money]);
    expect(element.sets).toEqual([
      `${column} = (e.x -> 'v' ->> 0)::bigint`,
      `${column}_currency = (e.x -> 'v' ->> 1)::text`,
    ]);
    expect(element.valuesOf(patch)).toEqual([5, 'EUR']);
    expect(element.valuesOf({})).toEqual([null, null]);
  });

  it('a cleared long text leaves both columns', () => {
    const long = fieldOf(json, 'long_text');
    const cleared = rowValues(json, { [long.id]: null }, true);
    expect(cleared).toMatchObject({ cleared: [long.id], json: {}, long: {}, jsonColumn: 'data' });
    const set = rowValues(json, { [long.id]: 'A' }, true);
    expect(set).toMatchObject({ cleared: [], json: {}, long: { [long.id]: 'A' } });
    // The legacy layout has no `data_long`: the value stays with the others.
    expect(rowValues(json, { [long.id]: null }, false).json).toEqual({ [long.id]: null });
  });

  it('only a computed write refuses a jsonb or uuid column', () => {
    for (const key of ['multi_choice', 'reference']) {
      const field = fieldOf(table, key);
      expect(columnOfField(table, field)).not.toBeNull();
      expect(rowValues(table, { [field.id]: null }, false).columns).toHaveLength(1);
      expect(() => rowValues(table, { [field.id]: null }, false, true)).toThrow(
        /has no computed type/,
      );
    }
  });
});
