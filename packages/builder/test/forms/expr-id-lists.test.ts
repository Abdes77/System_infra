// The condition editor's conversion for the two id-list field types: a `multiReference` or
// `attachment` field has no options, so `hasAny`/`hasAll` keep the lower-case UUIDs of the value
// (no duplicates, at most 200) and an existing expression on such a field shows as rules again.
// `multiChoice` still keeps only its option ids.
import { type Expr, evaluate } from '@erp/records/expr';
import type { RecordTypeDef } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { exprToQuery, queryToExpr, type RuleField } from '../../src';

const RELATED = '0190a2c4-0000-7000-8000-000000000021';
const FILES = '0190a2c4-0000-7000-8000-000000000022';
const TAGS = '0190a2c4-0000-7000-8000-000000000023';
const fields: RuleField[] = [
  { id: RELATED, type: 'multiReference' },
  { id: FILES, type: 'attachment' },
  { id: TAGS, type: 'multiChoice', options: ['red', 'blue'] },
];
const uuid = (n: number) => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
const A = uuid(1);
const B = uuid(2);

const listExpr = (field: string, op: 'hasAny' | 'hasAll', ids: string[]): Expr => ({
  v: 1,
  root: { op, left: { field }, right: ids.map((value) => ({ value })) },
});
const group = (field: string, operator: string, value: unknown) => ({
  combinator: 'and',
  rules: [{ field, operator, value }],
});
const recordType: RecordTypeDef = {
  id: '0190a2c4-0000-7000-8000-000000000020',
  key: 'x_item',
  storage: 'json',
  fields: [
    { id: RELATED, key: 'x_related', type: 'multiReference', targetTypeId: uuid(98) },
    { id: FILES, key: 'x_files', type: 'attachment' },
    { id: TAGS, key: 'x_tags', type: 'multiChoice', options: [] },
  ],
};
/** The expression on a record holding only `A` in both id-list fields (checks it too). */
const onRecordWithA = (expr: Expr) =>
  evaluate(
    expr,
    { type: recordType, row: { values: { [RELATED]: [A], [FILES]: [A] } } },
    { user: { id: uuid(99) }, now: '2030-01-01T00:00:00.000Z' },
  );

describe('hasAny and hasAll on an id-list field', () => {
  for (const [name, field] of [
    ['multiReference', RELATED],
    ['attachment', FILES],
  ] as const) {
    for (const op of ['hasAny', 'hasAll'] as const) {
      it(`${op} on a ${name} field converts both ways and is a valid expression`, () => {
        const expr = listExpr(field, op, [A, B]);
        const rules = exprToQuery(expr, fields);
        expect(rules).toEqual(group(field, op, `${A},${B}`));
        expect(queryToExpr(rules as never, fields)).toEqual(expr);
        // A valid expression the store runs: the record holds A only.
        expect(onRecordWithA(expr)).toBe(op === 'hasAny');
      });
    }

    it(`keeps the lower-case UUIDs of what is typed on a ${name} field, once each`, () => {
      const typed = ` ${A.toUpperCase()} , not-an-id,${B},${A},, 123 `;
      expect(queryToExpr(group(field, 'hasAny', typed), fields)).toEqual(
        listExpr(field, 'hasAny', [A, B]),
      );
      expect(queryToExpr(group(field, 'hasAll', [B, A.toUpperCase()]), fields)).toEqual(
        listExpr(field, 'hasAll', [B, A]),
      );
      // Nothing usable: the rule is incomplete and left out.
      expect(queryToExpr(group(field, 'hasAny', 'red, blue'), fields)).toBeUndefined();
    });

    it(`keeps at most 200 ids on a ${name} field`, () => {
      const many = Array.from({ length: 250 }, (_, i) => uuid(i + 1));
      const expr = queryToExpr(group(field, 'hasAny', many.join(',')), fields);
      const right = (expr?.root as { right?: { value: string }[] } | undefined)?.right ?? [];
      expect(right).toHaveLength(200);
      expect(right.map((r) => r.value)).toEqual(many.slice(0, 200));
    });

    it(`an expression with an upper-case id on a ${name} field stays JSON`, () => {
      // The rules would rewrite the id in lower case: not a faithful view.
      expect(exprToQuery(listExpr(field, 'hasAny', [A.toUpperCase()]), fields)).toBeNull();
    });
  }
});

describe('hasAny and hasAll on a multiChoice field', () => {
  it('still keep only the option ids', () => {
    expect(queryToExpr(group(TAGS, 'hasAny', `red,${A},blue,red,green`), fields)).toEqual(
      listExpr(TAGS, 'hasAny', ['red', 'blue']),
    );
    expect(queryToExpr(group(TAGS, 'hasAll', A), fields)).toBeUndefined();
    const expr = listExpr(TAGS, 'hasAll', ['blue']);
    expect(queryToExpr(exprToQuery(expr, fields) as never, fields)).toEqual(expr);
  });
});
