// `filterIssue` (T21BS02, docs/design/part-21.md 2.7): a working set's filter is accepted only
// when `records.list` would accept it on the type for a reader from whom some fields are hidden.
// It answers null for a valid filter and the reason of `parseExpr` or of the check otherwise; a
// field of another type or a hidden field is `unknown_field`, as `records.list` answers it.
import { describe, expect, it } from 'vitest';
import type { ExprNode, RecordTypeDef } from '../../src/contract.ts';
import { filterIssue } from '../../src/index.ts';
import { sampleSchema } from '../../src/testing.ts';

const [JSON_TYPE, TABLE_TYPE] = sampleSchema().types as [RecordTypeDef, RecordTypeDef];
const fieldOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const doc = (root: ExprNode) => ({ v: 1, root });
const NONE: ReadonlySet<string> = new Set();

/** A chain of `not` nodes `depth` deep around one comparison. */
function deep(depth: number, leaf: ExprNode): ExprNode {
  let node = leaf;
  for (let i = 0; i < depth; i++) node = { op: 'not', arg: node };
  return node;
}

describe('filterIssue', () => {
  for (const type of [JSON_TYPE, TABLE_TYPE]) {
    describe(`a ${type.storage} type`, () => {
      const text = fieldOf(type, 'text');
      const number = fieldOf(type, 'number');
      const boolean = fieldOf(type, 'boolean');

      it('accepts a filter on a custom field', () => {
        const filter = doc({ op: 'eq', left: { field: text }, right: { value: 'a' } });
        expect(filterIssue(type, filter, NONE)).toBeNull();
      });

      it('accepts "records the user owns": ownerId equal to user.id', () => {
        const mine = doc({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
        expect(filterIssue(type, mine, NONE)).toBeNull();
        // Hidden custom fields do not touch a system field.
        expect(filterIssue(type, mine, new Set([text, number]))).toBeNull();
      });

      it('accepts a filter on a visible field while another field is hidden', () => {
        const filter = doc({ op: 'gt', left: { field: number }, right: { value: 3 } });
        expect(filterIssue(type, filter, new Set([text]))).toBeNull();
      });

      it('refuses what is no expression document: invalid_shape', () => {
        expect(filterIssue(type, 'everything', NONE)).toBe('invalid_shape');
        expect(filterIssue(type, [], NONE)).toBe('invalid_shape');
        expect(filterIssue(type, {}, NONE)).toBe('invalid_shape');
        expect(filterIssue(type, { v: 1, root: { op: 'eq' } }, NONE)).toBe('invalid_shape');
        expect(
          filterIssue(type, { v: 1, root: { op: 'eq', left: { field: text } }, x: 1 }, NONE),
        ).toBe('invalid_shape');
      });

      it('refuses a version it does not know: unsupported_version', () => {
        const filter = { v: 2, root: { op: 'eq', left: { field: text }, right: { value: 'a' } } };
        expect(filterIssue(type, filter, NONE)).toBe('unsupported_version');
      });

      it('refuses a document that is too deep: too_complex', () => {
        const leaf: ExprNode = { op: 'eq', left: { field: text }, right: { value: 'a' } };
        expect(filterIssue(type, doc(deep(20, leaf)), NONE)).toBe('too_complex');
      });

      it('refuses a field the type does not have: unknown_field', () => {
        const filter = doc({
          op: 'eq',
          left: { field: '0190a5e0-0000-7000-8000-00000000ffff' },
          right: { value: 'a' },
        });
        expect(filterIssue(type, filter, NONE)).toBe('unknown_field');
      });

      it('refuses a field of another type: unknown_field', () => {
        const other = type === JSON_TYPE ? TABLE_TYPE : JSON_TYPE;
        const filter = doc({
          op: 'eq',
          left: { field: fieldOf(other, 'text') },
          right: { value: 'a' },
        });
        expect(filterIssue(type, filter, NONE)).toBe('unknown_field');
      });

      it('refuses a hidden field exactly like a field the type does not have: unknown_field', () => {
        const filter = doc({ op: 'eq', left: { field: text }, right: { value: 'a' } });
        expect(filterIssue(type, filter, new Set([text]))).toBe('unknown_field');
        // Inside an `and`, beside a visible field, still refused.
        const both = doc({
          op: 'and',
          args: [
            { op: 'gt', left: { field: number }, right: { value: 1 } },
            { op: 'eq', left: { field: text }, right: { value: 'a' } },
          ],
        });
        expect(filterIssue(type, both, new Set([text]))).toBe('unknown_field');
        // A hidden id that is not a field of the type changes nothing.
        expect(filterIssue(type, filter, new Set([`${fieldOf(JSON_TYPE, 'url')}x`]))).toBeNull();
      });

      it('refuses an operator the field type does not have: operator_not_allowed', () => {
        const filter = doc({ op: 'contains', left: { field: boolean }, right: { value: true } });
        expect(filterIssue(type, filter, NONE)).toBe('operator_not_allowed');
      });

      it('refuses a value of another type than the field: type_mismatch', () => {
        const filter = doc({ op: 'eq', left: { field: number }, right: { value: 'many' } });
        expect(filterIssue(type, filter, NONE)).toBe('type_mismatch');
      });
    });
  }
});
