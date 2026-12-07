// The user's filter: rules of the filter editor become expressions the record store accepts.
import { parseExpr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import {
  type FilterField,
  filterToExpr,
  literalOf,
  operatorsOf,
} from '../../src/blocks/list/filter.ts';

const F = (id: string, type: FilterField['type'], options?: string[]): FilterField => ({
  id,
  type,
  ...(options ? { options } : {}),
});
const fields = [
  F('t', 'text'),
  F('n', 'number'),
  F('m', 'money'),
  F('d', 'date'),
  F('dt', 'dateTime'),
  F('b', 'boolean'),
  F('c', 'choice', ['open', 'closed']),
  F('mc', 'multiChoice', ['red', 'blue']),
  F('r', 'reference'),
  F('e', 'email'),
];

describe('filter editor operators', () => {
  it('offers the operators of the field type, without in, plus empty and not empty', () => {
    expect(operatorsOf('text')).toEqual([
      'eq',
      'ne',
      'contains',
      'startsWith',
      'empty',
      'notEmpty',
    ]);
    expect(operatorsOf('number')).toEqual([
      'eq',
      'ne',
      'lt',
      'lte',
      'gt',
      'gte',
      'empty',
      'notEmpty',
    ]);
    expect(operatorsOf('multiChoice')).toEqual(['hasAny', 'hasAll', 'empty', 'notEmpty']);
    expect(operatorsOf('longText')).toEqual(['contains', 'startsWith', 'empty', 'notEmpty']);
  });
});

describe('filter values', () => {
  it('turns typed text into the stored form of the field type', () => {
    const f = (id: string) => fields.find((x) => x.id === id) as FilterField;
    expect(literalOf(f('t'), '  Item 2 ')).toBe('Item 2');
    expect(literalOf(f('t'), '   ')).toBeUndefined();
    expect(literalOf(f('n'), '25')).toBe(25);
    expect(literalOf(f('n'), '2x')).toBeUndefined();
    expect(literalOf(f('n'), '')).toBeUndefined();
    expect(literalOf(f('m'), '12.34 eur')).toEqual({ amount: 1234, currency: 'EUR' });
    expect(literalOf(f('m'), '5')).toEqual({ amount: 500, currency: 'USD' });
    expect(literalOf(f('m'), '1.234 EUR')).toBeUndefined();
    expect(literalOf(f('d'), '2030-01-05')).toBe('2030-01-05');
    expect(literalOf(f('d'), '2030-13-05')).toBeUndefined();
    expect(literalOf(f('dt'), '2030-01-05T10:00:00Z')).toBe('2030-01-05T10:00:00.000Z');
    expect(literalOf(f('b'), false)).toBe(false);
    expect(literalOf(f('b'), 'true')).toBe(true);
    expect(literalOf(f('c'), 'open')).toBe('open');
    expect(literalOf(f('c'), 'other')).toBeUndefined();
    expect(literalOf(f('r'), '0190A2C4-0000-7000-8000-000000000001')).toBe(
      '0190a2c4-0000-7000-8000-000000000001',
    );
    expect(literalOf(f('r'), 'nope')).toBeUndefined();
    expect(literalOf(f('e'), 'A@B.TEST')).toBe('a@b.test');
  });
});

describe('filterToExpr', () => {
  it('is undefined while no rule is complete', () => {
    expect(filterToExpr({ combinator: 'and', rules: [] }, fields)).toBeUndefined();
    expect(
      filterToExpr(
        { combinator: 'and', rules: [{ field: 'n', operator: 'gt', value: '' }] },
        fields,
      ),
    ).toBeUndefined();
  });

  it('makes one comparison of a single rule', () => {
    expect(
      filterToExpr(
        { combinator: 'and', rules: [{ field: 'n', operator: 'gt', value: '25' }] },
        fields,
      ),
    ).toEqual({ v: 1, root: { op: 'gt', left: { field: 'n' }, right: { value: 25 } } });
  });

  it('keeps groups, combinators, not, empty and lists, and leaves out what is incomplete', () => {
    const expr = filterToExpr(
      {
        combinator: 'or',
        rules: [
          { field: 't', operator: 'contains', value: 'item' },
          { field: 'x', operator: 'eq', value: 'unknown field' },
          { field: 'n', operator: 'contains', value: '2' },
          {
            combinator: 'and',
            not: true,
            rules: [
              { field: 'c', operator: 'eq', value: 'open' },
              { field: 'mc', operator: 'hasAny', value: ['blue', 'green'] },
              { field: 'd', operator: 'empty' },
              { field: 'b', operator: 'notEmpty' },
            ],
          },
        ],
      },
      fields,
    );
    expect(expr).toEqual({
      v: 1,
      root: {
        op: 'or',
        args: [
          { op: 'contains', left: { field: 't' }, right: { value: 'item' } },
          {
            op: 'not',
            arg: {
              op: 'and',
              args: [
                { op: 'eq', left: { field: 'c' }, right: { value: 'open' } },
                { op: 'hasAny', left: { field: 'mc' }, right: [{ value: 'blue' }] },
                { op: 'empty', arg: { field: 'd' } },
                { op: 'not', arg: { op: 'empty', arg: { field: 'b' } } },
              ],
            },
          },
        ],
      },
    });
    expect(parseExpr(expr)).toEqual(expr);
  });
});
