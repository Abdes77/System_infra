// `suggestIndex(view, query)` (step T02BS12, design part-02 2.18): the fields of a list query whose
// ready index would let the plan find its page through the index instead of the scan. Pure: no
// database, no flag, no state row, and `RECORD_INDEX` does not matter.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Expr,
  type ExprNode,
  type IndexPlanQuery,
  type RecordTypeDef,
  type SchemaView,
  suggestIndex,
} from '../src/index.ts';
import { sampleSchema } from '../src/testing.ts';

const type = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
const other = sampleSchema().types.find((t) => t.storage === 'table') as RecordTypeDef;
const f = (key: string): string => {
  const field = type.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
/** The sample schema without any `indexed` flag: suggestions do not depend on flags. */
const plain: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map(({ indexed: _i, ...field }) => field),
  })),
};

const cmp = (key: string, op: string, value: unknown): ExprNode =>
  ({ op, left: { field: f(key) }, right: { value } }) as ExprNode;
const and = (...args: ExprNode[]): ExprNode => ({ op: 'and', args });
const filter = (root: ExprNode): Expr => ({ v: 1, root });
const query = (parts: Partial<IndexPlanQuery>): IndexPlanQuery => ({
  typeId: type.id,
  filter: null,
  sort: [],
  ...parts,
});
const suggest = (parts: Partial<IndexPlanQuery>, view: SchemaView = plain) =>
  suggestIndex(view, query(parts));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('suggestIndex names', () => {
  it('a field of a top-level eq or in part, for every type the index keeps', () => {
    const cases: [string, unknown][] = [
      ['number', 5],
      ['date', '2026-01-05'],
      ['date_time', '2026-01-05T10:00:00.000Z'],
      ['choice', 'todo'],
      ['reference', '0190a5e0-0000-7000-8000-00000000b001'],
      ['user', '0190a5e0-0000-7000-8000-00000000a001'],
      ['text', 'alpha'],
      ['email', 'a@example.test'],
      ['phone', '+4930123'],
      ['url', 'https://example.test'],
    ];
    for (const [key, value] of cases) {
      expect(suggest({ filter: filter(cmp(key, 'eq', value)) }), key).toEqual([f(key)]);
      const isIn: ExprNode = {
        op: 'in',
        left: { field: f(key) },
        right: [{ value: value as string }],
      };
      expect(suggest({ filter: filter(and(isIn, cmp('boolean', 'eq', true))) }), key).toEqual([
        f(key),
      ]);
    }
    // The literal on the left.
    const left: ExprNode = { op: 'eq', left: { value: 'x' }, right: { field: f('text') } };
    expect(suggest({ filter: filter(left) })).toEqual([f('text')]);
  });

  it('a number, date or date-time field of a range part, once for several parts', () => {
    for (const op of ['lt', 'lte', 'gt', 'gte']) {
      expect(suggest({ filter: filter(cmp('number', op, 3)) }), op).toEqual([f('number')]);
      expect(suggest({ filter: filter(cmp('date', op, '2026-01-05')) }), op).toEqual([f('date')]);
      expect(
        suggest({ filter: filter(cmp('date_time', op, '2026-01-05T10:00:00.000Z')) }),
        op,
      ).toEqual([f('date_time')]);
    }
    const closed = and(cmp('number', 'gte', 3), cmp('number', 'lt', 9));
    expect(suggest({ filter: filter(closed) })).toEqual([f('number')]);
    const flipped: ExprNode = { op: 'lt', left: { value: 3 }, right: { field: f('number') } };
    expect(suggest({ filter: filter(flipped) })).toEqual([f('number')]);
  });

  it('a first sort key of a walk type', () => {
    for (const key of ['number', 'date', 'date_time']) {
      expect(suggest({ sort: [{ field: f(key), dir: 'desc' }] }), key).toEqual([f(key)]);
    }
  });

  it('every field once, in filter order, then the first sort key', () => {
    const got = suggest({
      filter: filter(
        and(
          cmp('date', 'gte', '2026-01-05'),
          cmp('choice', 'eq', 'todo'),
          cmp('date', 'lt', '2026-03-05'),
          cmp('text', 'eq', 'alpha'),
          cmp('choice', 'ne', 'done'),
        ),
      ),
      sort: [
        { field: f('number'), dir: 'asc' },
        { field: f('date_time'), dir: 'asc' },
      ],
    });
    expect(got).toEqual([f('date'), f('choice'), f('text'), f('number')]);
    expect(
      suggest({
        filter: filter(cmp('number', 'eq', 4)),
        sort: [{ field: f('number'), dir: 'asc' }],
      }),
    ).toEqual([f('number')]);
  });

  it('flagged and ready fields as well, and with RECORD_INDEX=off', () => {
    const flagged: SchemaView = {
      types: sampleSchema().types.map((t) => ({
        ...t,
        fields: t.fields.map((field) => ({ ...field, indexed: true })),
      })),
    };
    const parts = { filter: filter(cmp('email', 'eq', 'a@example.test')) };
    expect(suggest(parts, flagged)).toEqual([f('email')]);
    vi.stubEnv('RECORD_INDEX', 'off');
    expect(suggest(parts)).toEqual([f('email')]);
  });
});

describe('suggestIndex names none', () => {
  it('for a filter on long text', () => {
    expect(suggest({ filter: filter(cmp('long_text', 'contains', 'word')) })).toEqual([]);
    expect(suggest({ filter: filter(cmp('long_text', 'startsWith', 'word')) })).toEqual([]);
    // Even as an `eq` the type check would refuse: long text is no index type.
    expect(suggest({ filter: filter(cmp('long_text', 'eq', 'word')) })).toEqual([]);
  });

  it('for a sort by updatedAt or another system field, or by a field that does not walk', () => {
    for (const field of ['updatedAt', 'createdAt', 'version', 'id']) {
      expect(suggest({ sort: [{ field, dir: 'asc' }] }), field).toEqual([]);
    }
    for (const key of ['text', 'email', 'choice', 'money', 'boolean']) {
      expect(suggest({ sort: [{ field: f(key), dir: 'asc' }] }), key).toEqual([]);
    }
    // Only the first sort key can walk.
    expect(
      suggest({
        sort: [
          { field: 'updatedAt', dir: 'desc' },
          { field: f('number'), dir: 'asc' },
        ],
      }),
    ).toEqual([]);
  });

  it('for a system field in the filter', () => {
    const at: ExprNode = {
      op: 'gte',
      left: { field: 'updatedAt' },
      right: { value: '2026-01-05T10:00:00.000Z' },
    };
    const owner: ExprNode = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
    expect(suggest({ filter: filter(and(at, owner)) })).toEqual([]);
  });

  it('for a field not in the view, or a type not in it', () => {
    const hidden = f('number');
    const seen: SchemaView = {
      types: plain.types.map((t) =>
        t.id === type.id ? { ...t, fields: t.fields.filter((x) => x.id !== hidden) } : t,
      ),
    };
    const parts = {
      filter: filter(cmp('number', 'eq', 4)),
      sort: [{ field: hidden, dir: 'asc' as const }],
    };
    expect(suggestIndex(seen, query(parts))).toEqual([]);
    expect(suggest({ ...parts, typeId: '0190a5e0-0000-7000-8000-0000000fffff' })).toEqual([]);
    // A field of another type is not a field of this one.
    const foreign = other.fields.find((x) => x.key === 'number')?.id as string;
    expect(suggest({ sort: [{ field: foreign, dir: 'asc' }] })).toEqual([]);
  });

  it('for parts the index cannot serve', () => {
    const none: ExprNode[] = [
      cmp('number', 'ne', 4),
      cmp('text', 'contains', 'al'),
      cmp('text', 'startsWith', 'al'),
      cmp('boolean', 'eq', true),
      cmp('money', 'gt', { amount: 100, currency: 'EUR' }),
      { op: 'hasAny', left: { field: f('multi_choice') }, right: [{ value: 'red' }] },
      { op: 'empty', arg: { field: f('number') } },
      { op: 'not', arg: cmp('choice', 'eq', 'todo') },
      { op: 'or', args: [cmp('choice', 'eq', 'todo'), cmp('number', 'gt', 3)] },
      and({ op: 'or', args: [cmp('text', 'eq', 'a'), cmp('text', 'eq', 'b')] }),
      { op: 'eq', left: { field: f('number') }, right: { field: f('number') } },
      { op: 'gt', left: { field: f('date') }, right: { var: 'today' } },
      { op: 'eq', left: { field: f('user') }, right: { var: 'user.id' } },
      cmp('number', 'gt', null),
      cmp('text', 'lt', 'b'),
    ];
    for (const root of none) {
      expect(suggest({ filter: filter(root) }), JSON.stringify(root)).toEqual([]);
    }
  });

  it('for a walk from a cursor with an empty sort value', () => {
    expect(suggest({ sort: [{ field: f('number'), dir: 'asc' }], cursorEmpty: true })).toEqual([]);
  });
});
