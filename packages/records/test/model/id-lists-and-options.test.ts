// The field types `multiReference` and `attachment` (records.md §2.1, §2.2) and the schema rules of
// the field options `unique`, `onDelete`, `autoNumber` (§3.2), design part 03, 4.1.
import { describe, expect, it } from 'vitest';
import type { FieldDef, FieldTypeKey, SchemaView } from '../../src/contract.ts';
import {
  FIELD_TYPES,
  normalizeValue,
  schemaIssues,
  validateValues,
} from '../../src/model/index.ts';
import { sampleSchema } from '../../src/testing.ts';

const FIELD_ID = '0190a5e0-0000-7000-8000-00000000f001';
const A = '0190a5e0-0000-7000-8000-00000000000a';
const B = '0190a5e0-0000-7000-8000-00000000000b';
const C = '0190a5e0-0000-7000-8000-00000000000c';
const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const field = (type: FieldTypeKey): FieldDef => ({ id: FIELD_ID, key: 'f', type });
const bad = (code: string) => ({ ok: false, code });
const good = (value: unknown) => ({ ok: true, value });

describe('FIELD_TYPES of the two new types (§2.1)', () => {
  it.each(['multiReference', 'attachment'] as const)(
    '%s is a jsonb list of class multiChoice',
    (t) => {
      expect(FIELD_TYPES[t]).toEqual({
        kind: 'jsonb',
        class: 'multiChoice',
        ops: ['hasAny', 'hasAll'],
        sortable: false,
        groupable: false,
        periods: false,
        totalable: false,
      });
    },
  );
});

describe.each([
  ['multiReference', 100],
  ['attachment', 20],
] as const)('normalizeValue of %s (§2.2)', (type, max) => {
  const norm = (input: unknown) => normalizeValue(field(type), input);

  it('takes an array of UUIDs in the given order', () => {
    expect(norm([B, A])).toEqual(good([B, A]));
  });
  it('stores the ids lower-case and trimmed', () => {
    expect(norm([` ${A.toUpperCase()} `, B])).toEqual(good([A, B]));
  });
  it('keeps each id once, at its first place', () => {
    expect(norm([B, A, B, A.toUpperCase(), C])).toEqual(good([B, A, C]));
  });
  it('gives null for an empty array, null and undefined', () => {
    expect(norm([])).toEqual(good(null));
    expect(norm(null)).toEqual(good(null));
    expect(norm(undefined)).toEqual(good(null));
  });
  it('refuses what is no array of strings as invalid_type', () => {
    expect(norm(A)).toEqual(bad('invalid_type'));
    expect(norm({ 0: A })).toEqual(bad('invalid_type'));
    expect(norm([A, 1])).toEqual(bad('invalid_type'));
    expect(norm([A, null])).toEqual(bad('invalid_type'));
    expect(norm(true)).toEqual(bad('invalid_type'));
  });
  it('refuses an entry that is no UUID as invalid_format', () => {
    expect(norm([A, 'not-an-id'])).toEqual(bad('invalid_format'));
    expect(norm([''])).toEqual(bad('invalid_format'));
    expect(norm([`${A}0`])).toEqual(bad('invalid_format'));
  });
  it(`takes ${max} entries and refuses ${max + 1} as too_long`, () => {
    const ids = Array.from({ length: max + 1 }, (_, i) => uuid(i + 1));
    expect(norm(ids.slice(0, max))).toEqual(good(ids.slice(0, max)));
    expect(norm(ids)).toEqual(bad('too_long'));
  });
  it('counts the entries after removing duplicates', () => {
    const ids = Array.from({ length: max }, (_, i) => uuid(i + 1));
    expect(norm([...ids, ids[0]])).toEqual(good(ids));
  });
  it('validateValues: an empty list on a required field is required', () => {
    const t = {
      id: uuid(0x900),
      key: 't',
      storage: 'json' as const,
      fields: [{ ...field(type), required: true }],
    };
    expect(validateValues(t, { [FIELD_ID]: [] }, 'create').issues).toEqual([
      { path: FIELD_ID, code: 'required' },
    ]);
    expect(validateValues(t, { [FIELD_ID]: [A] }, 'create')).toEqual({
      values: { [FIELD_ID]: [A] },
      issues: [],
    });
  });
});

describe('sampleSchema (§7.1)', () => {
  it('keeps its fourteen fields per type, none of the new types', () => {
    for (const t of sampleSchema().types) {
      expect(t.fields).toHaveLength(14);
      expect(t.fields.map((f) => f.type)).not.toContain('multiReference');
      expect(t.fields.map((f) => f.type)).not.toContain('attachment');
      for (const f of t.fields) {
        expect(f).not.toHaveProperty('unique');
        expect(f).not.toHaveProperty('onDelete');
        expect(f).not.toHaveProperty('autoNumber');
      }
    }
  });
});

// ---------- schema rules (§3.2) ----------

const TYPE = uuid(0x100);
const OTHER = uuid(0x200);
const schemaWith = (f: Omit<FieldDef, 'id' | 'key'>): SchemaView => ({
  types: [
    { id: TYPE, key: 'deal', storage: 'json', fields: [{ id: FIELD_ID, key: 'f', ...f }] },
    { id: OTHER, key: 'contact', storage: 'json', fields: [] },
  ],
});
const codesOf = (f: Omit<FieldDef, 'id' | 'key'>) =>
  schemaIssues(schemaWith(f)).map((i) => [i.path, i.code]);
const AT = `types.${TYPE}.fields.${FIELD_ID}`;

describe('schemaIssues: invalid_target of a multiReference', () => {
  it('needs a target type of the schema', () => {
    expect(codesOf({ type: 'multiReference', targetTypeId: OTHER })).toEqual([]);
    expect(codesOf({ type: 'multiReference', targetTypeId: TYPE })).toEqual([]);
    expect(codesOf({ type: 'multiReference' })).toEqual([[AT, 'invalid_target']]);
    expect(codesOf({ type: 'multiReference', targetTypeId: uuid(0x999) })).toEqual([
      [AT, 'invalid_target'],
    ]);
  });
  it('still lets a reference go without a target, and refuses a target on an attachment', () => {
    expect(codesOf({ type: 'reference' })).toEqual([]);
    expect(codesOf({ type: 'attachment', targetTypeId: OTHER })).toEqual([[AT, 'invalid_target']]);
    expect(codesOf({ type: 'attachment' })).toEqual([]);
  });
});

describe('schemaIssues: invalid_setting', () => {
  const UNIQUE_OK: FieldTypeKey[] = [
    'text',
    'number',
    'date',
    'email',
    'phone',
    'url',
    'reference',
  ];
  const target = (type: FieldTypeKey) =>
    type === 'reference' || type === 'multiReference' ? { targetTypeId: OTHER } : {};
  const options = (type: FieldTypeKey) =>
    type === 'choice' || type === 'multiChoice' ? { options: [{ id: 'a' }] } : {};
  const ALL = Object.keys(FIELD_TYPES) as FieldTypeKey[];

  it.each(ALL)('unique on %s', (type) => {
    const got = codesOf({ type, unique: true, ...target(type), ...options(type) });
    expect(got).toEqual(UNIQUE_OK.includes(type) ? [] : [[AT, 'invalid_setting']]);
  });

  it.each(ALL)('onDelete on %s', (type) => {
    for (const onDelete of ['clear', 'block', 'cascade'] as const) {
      const got = codesOf({ type, onDelete, ...target(type), ...options(type) });
      const ok = type === 'reference' || type === 'multiReference';
      expect(got).toEqual(ok ? [] : [[AT, 'invalid_setting']]);
    }
  });

  it.each(ALL)('autoNumber on %s', (type) => {
    const got = codesOf({ type, autoNumber: { digits: 5 }, ...target(type), ...options(type) });
    expect(got).toEqual(type === 'text' ? [] : [[AT, 'invalid_setting']]);
  });

  it('unique together with autoNumber', () => {
    expect(codesOf({ type: 'text', unique: true, autoNumber: {} })).toEqual([
      [AT, 'invalid_setting'],
    ]);
    expect(codesOf({ type: 'text', unique: false, autoNumber: {} })).toEqual([]);
  });

  it('the prefix of autoNumber: at most 20 characters of [A-Za-z0-9 _./-]', () => {
    expect(codesOf({ type: 'text', autoNumber: { prefix: 'Inv 2030/_.-' } })).toEqual([]);
    expect(codesOf({ type: 'text', autoNumber: { prefix: '' } })).toEqual([]);
    expect(codesOf({ type: 'text', autoNumber: { prefix: 'x'.repeat(20) } })).toEqual([]);
    for (const prefix of ['x'.repeat(21), 'Nr#', 'Ä-', 'a\nb', 'a:b']) {
      expect(codesOf({ type: 'text', autoNumber: { prefix } })).toEqual([[AT, 'invalid_setting']]);
    }
  });

  it('the digits of autoNumber: an integer from 1 to 12', () => {
    for (const digits of [1, 6, 12]) {
      expect(codesOf({ type: 'text', autoNumber: { digits } })).toEqual([]);
    }
    for (const digits of [0, 13, -1, 2.5, Number.NaN]) {
      expect(codesOf({ type: 'text', autoNumber: { digits } })).toEqual([[AT, 'invalid_setting']]);
    }
  });

  it('reports one issue for a field with several faults', () => {
    expect(codesOf({ type: 'longText', unique: true, onDelete: 'block', autoNumber: {} })).toEqual([
      [AT, 'invalid_setting'],
    ]);
  });

  it('the sample schema has no issue', () => {
    expect(schemaIssues(sampleSchema())).toEqual([]);
  });
});
