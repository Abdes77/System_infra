// The condition editor's conversion for the field type `orgUnit` (step T12CS03): the plain-id path
// of `user`. A rule keeps the lower-case UUID of a unit, a value that is no UUID is no rule yet,
// and an expression on such a field shows as a rule again.
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { exprToQuery, queryToExpr, type RuleField } from '../../src';
import { literalOf, operatorsOf } from '../../src/forms/expr-rules.ts';

const UNIT_FIELD = '0190a2c4-0000-7000-8000-000000000031';
const UNIT = '0190f400-0000-7000-8000-0000000000aa';
const fields: RuleField[] = [{ id: UNIT_FIELD, type: 'orgUnit' }];

describe('orgUnit in the condition editor', () => {
  it('offers eq, ne and empty, like user', () => {
    expect(operatorsOf('orgUnit')).toEqual(operatorsOf('user'));
  });

  it('reads a lower-case UUID and nothing else', () => {
    const field = fields[0] as RuleField;
    expect(literalOf(field, ` ${UNIT.toUpperCase()} `)).toBe(UNIT);
    expect(literalOf(field, 'unit 7')).toBeUndefined();
  });

  it('turns a rule into an expression and back', () => {
    const expr: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: UNIT_FIELD }, right: { value: UNIT } },
    };
    expect(
      queryToExpr(
        { combinator: 'and', rules: [{ field: UNIT_FIELD, operator: 'eq', value: UNIT }] },
        fields,
      ),
    ).toEqual(expr);
    const back = exprToQuery(expr, fields);
    expect(back?.rules).toEqual([
      expect.objectContaining({ field: UNIT_FIELD, operator: 'eq', value: UNIT }),
    ]);
  });
});
