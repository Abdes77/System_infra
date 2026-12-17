// TS9MS02: `defHash` (design part 32, 2.7; spec Q32.13). The SHA-256 of the canonical JSON of the
// definition against the current schema: 64 lower-case hex characters, stable; it changes with a
// field's type, a field leaving the type, the type's storage or table, the grain, the date field,
// the dimensions and the measured fields; not with choice options, labels, `required`, `indexed`
// or any other member.
import { createHash } from 'node:crypto';
import { canonicalJson } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import type { FieldDef, FieldTypeKey, RecordTypeDef } from '../../src/contract.ts';
import { defHash, type RollupDefinition } from '../../src/rollup/index.ts';
import { sha256Hex } from '../../src/rollup/sha256.ts';
import { sampleSchema } from '../../src/testing.ts';

const [JSON_TYPE, TABLE_TYPE] = sampleSchema().types as [RecordTypeDef, RecordTypeDef];
const id = (type: RecordTypeDef, key: string): string => {
  const f = type.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key}`);
  return f.id;
};
const defOf = (type: RecordTypeDef): RollupDefinition => ({
  typeId: type.id,
  dateField: id(type, 'date'),
  grain: 'day',
  dims: [id(type, 'choice'), id(type, 'text'), 'ownerId'],
  measures: [id(type, 'number'), id(type, 'money')],
});
const DEF = defOf(JSON_TYPE);
const HASH = defHash(DEF, JSON_TYPE);

/** The type with one field changed (or removed with `null`). */
function withField(
  type: RecordTypeDef,
  key: string,
  change: ((f: FieldDef) => FieldDef) | null,
): RecordTypeDef {
  const fields = type.fields.flatMap((f) =>
    f.key !== key ? [f] : change === null ? [] : [change(f)],
  );
  return { ...type, fields };
}
const retype = (type: RecordTypeDef, key: string, to: FieldTypeKey) =>
  withField(type, key, (f) => ({ ...f, type: to }));

describe('defHash', () => {
  it('is 64 lower-case hex characters and stable', () => {
    expect(HASH).toMatch(/^[0-9a-f]{64}$/);
    expect(defHash(DEF, JSON_TYPE)).toBe(HASH);
    expect(defHash(defOf(sampleSchema().types[0] as RecordTypeDef), JSON_TYPE)).toBe(HASH);
  });

  it('is the SHA-256 of the canonical JSON of design 2.7', () => {
    const text = canonicalJson({
      typeId: JSON_TYPE.id,
      storage: 'json',
      table: null,
      grain: 'day',
      dateField: [id(JSON_TYPE, 'date'), 'date'],
      dims: [
        [id(JSON_TYPE, 'choice'), 'choice'],
        [id(JSON_TYPE, 'text'), 'text'],
        ['ownerId', 'user'],
      ],
      measures: [
        [id(JSON_TYPE, 'number'), 'number'],
        [id(JSON_TYPE, 'money'), 'money'],
      ],
    });
    expect(HASH).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
    const table = defOf(TABLE_TYPE);
    const tableText = canonicalJson({
      typeId: TABLE_TYPE.id,
      storage: 'table',
      table: 'rt_sample',
      grain: 'none',
      dateField: null,
      dims: [['0190a5e0-0000-7000-8000-00000000ffff', null]],
      measures: [],
    });
    expect(
      defHash(
        {
          ...table,
          grain: 'none',
          dateField: null,
          dims: ['0190a5e0-0000-7000-8000-00000000ffff'],
          measures: [],
        },
        TABLE_TYPE,
      ),
    ).toBe(createHash('sha256').update(tableText, 'utf8').digest('hex'));
  });

  it('does not depend on the key order of the definition', () => {
    const { measures, dims, grain, dateField, typeId } = DEF;
    expect(defHash({ measures, dims, grain, dateField, typeId }, JSON_TYPE)).toBe(HASH);
  });

  const changes: [string, RollupDefinition, RecordTypeDef][] = [
    ['a dimension changes its type', DEF, retype(JSON_TYPE, 'text', 'email')],
    ['a measured field changes its type', DEF, retype(JSON_TYPE, 'number', 'money')],
    ['the date field changes its type', DEF, retype(JSON_TYPE, 'date', 'dateTime')],
    ['a dimension leaves the type', DEF, withField(JSON_TYPE, 'choice', null)],
    ['a measured field leaves the type', DEF, withField(JSON_TYPE, 'money', null)],
    ['the date field leaves the type', DEF, withField(JSON_TYPE, 'date', null)],
    [
      'the storage changes (to its own table)',
      DEF,
      { ...JSON_TYPE, storage: 'table', table: 'rt_x' },
    ],
    ['the table changes', defOf(TABLE_TYPE), { ...TABLE_TYPE, table: 'rt_other' }],
    ['the grain changes', { ...DEF, grain: 'hour' }, JSON_TYPE],
    ['the date field changes', { ...DEF, dateField: id(JSON_TYPE, 'date_time') }, JSON_TYPE],
    ['the date field goes', { ...DEF, dateField: null, grain: 'none' }, JSON_TYPE],
    ['a dimension is added', { ...DEF, dims: [...DEF.dims, id(JSON_TYPE, 'user')] }, JSON_TYPE],
    ['a dimension is removed', { ...DEF, dims: DEF.dims.slice(1) }, JSON_TYPE],
    ['the dimensions change order', { ...DEF, dims: [...DEF.dims].reverse() }, JSON_TYPE],
    ['a measured field is added', { ...DEF, measures: [...DEF.measures, 'version'] }, JSON_TYPE],
    ['a measured field is removed', { ...DEF, measures: DEF.measures.slice(1) }, JSON_TYPE],
    ['the type id changes', { ...DEF, typeId: TABLE_TYPE.id }, JSON_TYPE],
  ];
  for (const [name, def, type] of changes) {
    it(`changes when ${name}`, () => {
      const base = name === 'the table changes' ? defHash(def, TABLE_TYPE) : HASH;
      expect(defHash(def, type)).not.toBe(base);
    });
  }

  it('the table of a table type counts; a json type has none', () => {
    expect(defHash(DEF, { ...JSON_TYPE, table: 'rt_ignored' })).toBe(HASH);
  });

  const same: [string, RecordTypeDef][] = [
    [
      'choice options change',
      withField(JSON_TYPE, 'choice', (f) => ({ ...f, options: [{ id: 'new' }, { id: 'todo' }] })),
    ],
    ['a field becomes required', withField(JSON_TYPE, 'text', (f) => ({ ...f, required: true }))],
    ['a field becomes indexed', withField(JSON_TYPE, 'number', (f) => ({ ...f, indexed: true }))],
    ['a field gets unique', withField(JSON_TYPE, 'text', (f) => ({ ...f, unique: true }))],
    ['the label field changes', { ...JSON_TYPE, labelFieldId: id(JSON_TYPE, 'email') }],
    ['the type key changes', { ...JSON_TYPE, key: 'renamed' }],
    ['a field outside the definition changes its type', retype(JSON_TYPE, 'phone', 'text')],
    ['a field outside the definition leaves', withField(JSON_TYPE, 'url', null)],
    ['the fields change order', { ...JSON_TYPE, fields: [...JSON_TYPE.fields].reverse() }],
    [
      'a field is added',
      {
        ...JSON_TYPE,
        fields: [
          ...JSON_TYPE.fields,
          { id: '0190a5e0-0000-7000-8000-0000000001ff', key: 'extra', type: 'text' },
        ],
      },
    ],
  ];
  for (const [name, type] of same) {
    it(`does not change when ${name}`, () => {
      expect(defHash(DEF, type)).toBe(HASH);
    });
  }

  it('does not change when the column of a field of a table type changes', () => {
    const def = defOf(TABLE_TYPE);
    const before = defHash(def, TABLE_TYPE);
    const moved = withField(TABLE_TYPE, 'text', (f) => ({ ...f, column: 'c_text2' }));
    expect(defHash(def, moved)).toBe(before);
  });
});

describe('sha256Hex (the copied noble-hashes SHA-256)', () => {
  it('gives the published test vectors (FIPS 180-4 examples)', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('equals node:crypto on every padding edge and on multi-byte text', () => {
    const texts: string[] = [];
    for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 70_000]) {
      texts.push('x'.repeat(n));
    }
    texts.push('é€😀 ', '日本語'.repeat(40), canonicalJson({ a: [1, 'b', null], z: { y: true } }));
    for (const text of texts) {
      expect(sha256Hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
    }
  });
});
