// The condition editor's conversion for the field type `legalEntity` (step T14FS01): the plain-id path
// of `user`. A rule keeps the lower-case UUID of a company, a value that is no UUID is no rule yet,
// and an expression on such a field shows as a rule again.
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { exprToQuery, queryToExpr, type RuleField } from '../../src';
import { literalOf, operatorsOf } from '../../src/forms/expr-rules.ts';

const ENTITY_FIELD = '0190a2c4-0000-7000-8000-000000000032';
const ENTITY = '0190f400-0000-7000-8000-0000000000bb';
const fields: RuleField[] = [{ id: ENTITY_FIELD, type: 'legalEntity' }];

describe('legalEntity in the condition editor', () => {
  it('offers eq, ne and empty, like user', () => {
    expect(operatorsOf('legalEntity')).toEqual(operatorsOf('user'));
  });

  it('reads a lower-case UUID and nothing else', () => {
    const field = fields[0] as RuleField;
    expect(literalOf(field, ` ${ENTITY.toUpperCase()} `)).toBe(ENTITY);
    expect(literalOf(field, 'company 7')).toBeUndefined();
  });

  it('turns a rule into an expression and back', () => {
    const expr: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: ENTITY_FIELD }, right: { value: ENTITY } },
    };
    expect(
      queryToExpr(
        { combinator: 'and', rules: [{ field: ENTITY_FIELD, operator: 'eq', value: ENTITY }] },
        fields,
      ),
    ).toEqual(expr);
    const back = exprToQuery(expr, fields);
    expect(back?.rules).toEqual([
      expect.objectContaining({ field: ENTITY_FIELD, operator: 'eq', value: ENTITY }),
    ]);
  });
});
