// TS10BS03: which fields of a type get which column (docs/design/part-33.md 2.4, 2.5).
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordTypeDef,
} from '../../src/contract.ts';
import { columnsOf } from '../../src/move/columns.ts';

const field = (type: FieldTypeKey, more: Partial<FieldDef> = {}): FieldDef => ({
  id: newId(),
  key: type.toLowerCase(),
  type,
  ...more,
});
const typeOf = (fields: FieldDef[]): RecordTypeDef => ({
  id: newId(),
  key: 'moved_sample',
  storage: 'json',
  fields,
});

describe('columnsOf', () => {
  it('every field type gets the kind of its values', () => {
    // [type, kind, index on the whole value, index when flagged]
    const expected: [FieldTypeKey, string, boolean, boolean][] = [
      ['text', 'text', true, true],
      ['longText', 'text', false, false],
      ['number', 'numeric', false, true],
      ['money', 'money', false, true],
      ['date', 'date', false, true],
      ['dateTime', 'timestamptz', false, true],
      ['boolean', 'boolean', false, false],
      ['choice', 'text', true, true],
      ['multiChoice', 'jsonb', false, false],
      ['reference', 'uuid', false, true],
      ['user', 'uuid', false, true],
      ['email', 'text', true, true],
      ['phone', 'text', true, true],
      ['url', 'text', true, true],
      ['multiReference', 'jsonb', false, false],
      ['attachment', 'jsonb', false, false],
      ['orgUnit', 'uuid', false, true],
      ['legalEntity', 'uuid', false, true],
    ];
    expect(expected.map(([type]) => type).sort()).toEqual(Object.keys(FIELD_TYPES).sort());
    const fields = expected.map(([type]) => field(type, { indexed: true }));
    expect(columnsOf(typeOf(fields))).toEqual(
      expected.map(([, kind, text, indexed], i) => ({
        fieldId: fields[i]?.id,
        kind,
        text,
        indexed,
      })),
    );
    expect(columnsOf(typeOf([field('number')]))[0]?.indexed).toBe(false);
  });

  it('every flagged text gets both indexes, a long text none', () => {
    const computed = { computed: { formula: '"a"', stored: true } };
    const texts = (['text', 'email', 'phone', 'url', 'choice'] as const).flatMap((type) => [
      field(type, { indexed: true }),
      field(type, { indexed: true, ...computed }),
    ]);
    const long = [
      field('longText', { indexed: true }),
      field('longText', { indexed: true, ...computed }),
    ];
    expect(columnsOf(typeOf([...texts, ...long]))).toEqual([
      ...texts.map((f) => ({ fieldId: f.id, kind: 'text', text: true, indexed: true })),
      ...long.map((f) => ({ fieldId: f.id, kind: 'text', text: false, indexed: false })),
    ]);
  });

  it('the 401st field stays in extra', () => {
    const unstored = field('number', { computed: { formula: '1' } });
    const fields = Array.from({ length: 401 }, () => field('number'));
    const columns = columnsOf(typeOf([unstored, ...fields]));
    expect(columns).toHaveLength(400);
    expect(columns.map((c) => c.fieldId)).toEqual(fields.slice(0, 400).map((f) => f.id));
  });

  it('a computed value that is not stored gets no column', () => {
    const unstored = field('number', { computed: { formula: '1' } });
    const off = field('text', { computed: { formula: '"a"', stored: false } });
    const stored = field('number', { computed: { formula: '1', stored: true } });
    expect(columnsOf(typeOf([unstored, off, stored]))).toEqual([
      { fieldId: stored.id, kind: 'numeric', text: false, indexed: false },
    ]);
  });
});
