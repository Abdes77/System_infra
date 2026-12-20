// Which candidate `planList` takes when a filter holds both an `eq`/`in` part and a range (review
// of step T02BS12): the `eq`/`in` part, wherever it stands, so a query that was a lookup before
// ranges existed stays one. Pure: no database.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ExprNode,
  type IndexPlanQuery,
  planList,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { sampleSchema } from '../src/testing.ts';

const flagged: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map((field) => ({ ...field, indexed: true })),
  })),
};
const type = flagged.types.find((t) => t.storage === 'json') as RecordTypeDef;
const f = (key: string): string => {
  const field = type.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const cmp = (key: string, op: string, value: unknown): ExprNode =>
  ({ op, left: { field: f(key) }, right: { value } }) as ExprNode;
const plan = (args: ExprNode[], ready: string[], sort: IndexPlanQuery['sort'] = []) =>
  planList(flagged, {
    typeId: type.id,
    filter: { v: 1, root: { op: 'and', args } },
    sort,
    ready: new Set(ready.map(f)),
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('planList with ranges', () => {
  it('takes an eq or in part before a range that comes earlier in the filter', () => {
    const range = [cmp('date', 'gte', '2026-01-05'), cmp('date', 'lt', '2026-03-05')];
    const eq = cmp('choice', 'eq', 'todo');
    const got = plan([...range, eq], ['date', 'choice']);
    expect(got.plan).toBe('lookup');
    expect(got.lookup?.field.id).toBe(f('choice'));
    expect(got.lookup?.values).toEqual(['todo']);
    expect(got.lookup?.range).toBeNull();

    const isIn: ExprNode = {
      op: 'in',
      left: { field: f('text') },
      right: [{ value: 'alpha' }, { value: 'beta' }],
    };
    expect(plan([cmp('number', 'gt', 3), isIn], ['number', 'text']).lookup?.field.id).toBe(
      f('text'),
    );
  });

  it('takes the range when no eq or in part has a ready field', () => {
    const args = [cmp('number', 'gt', 3), cmp('number', 'lte', 9), cmp('choice', 'eq', 'todo')];
    const got = plan(args, ['number']);
    expect(got.plan).toBe('lookup');
    expect(got.lookup?.field.id).toBe(f('number'));
    expect(got.lookup?.values).toBeNull();
    expect(got.lookup?.range).toEqual([
      { op: 'gt', value: 3 },
      { op: 'lte', value: 9 },
    ]);
  });

  it('keeps the walk candidate beside the lookup, and the scan with RECORD_INDEX=off', () => {
    const sort = [{ field: f('number'), dir: 'asc' as const }];
    const got = plan([cmp('date', 'gt', '2026-01-05')], ['date', 'number'], sort);
    expect(got.lookup?.field.id).toBe(f('date'));
    expect(got.walk?.field.id).toBe(f('number'));
    vi.stubEnv('RECORD_INDEX', 'off');
    expect(plan([cmp('date', 'gt', '2026-01-05')], ['date']).plan).toBe('scan');
  });
});
