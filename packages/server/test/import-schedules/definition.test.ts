// The judge of a scheduled import and its mapping (T09FS07a, docs/design/part-09.md 2.43, 4.6):
// `definitionIssues`, `importColumns`, `cellText`, and the limits of `importDefinitionSchema`. Pure:
// no database; the policies are built from roles as a request's are.
import { type ImportDefinition, importDefinitionSchema } from '@erp/api-contract';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import { FIELD_TYPES, type FieldDef, type FieldTypeKey, type RecordTypeDef } from '@erp/records';
import { effectivePolicy, normalizeValue, type SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import type { ConnectionRow } from '../../src/connectors/index.ts';
import {
  type DefinitionAccess,
  definitionIssues,
  type ImportSchedule,
} from '../../src/import-schedules/definition.ts';
import { cellText, importCells, importColumns } from '../../src/import-schedules/map.ts';
import { readHeader, readRow } from '../../src/procedures/csv-import.ts';

const id = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
const THING = id(1);
const OTHER = id(2);
const CONNECTION = id(3);
const UNKNOWN = id(999);
const F = {
  code: id(10),
  name: id(11),
  price: id(12),
  note: id(13),
  file: id(14),
  size: id(15),
  serial: id(16),
  secret: id(17),
  locked: id(18),
  key: id(19),
  priceCurrency: id(20),
  tags: id(21),
  twin: id(22),
  secretSize: id(23),
  company: id(24),
};
const OTHERS_FIELD = id(40);

const field = (fieldId: string, key: string, type: FieldTypeKey, more = {}): FieldDef => ({
  id: fieldId,
  key,
  type,
  ...more,
});
const thing: RecordTypeDef = {
  id: THING,
  key: 'x_thing',
  storage: 'json',
  fields: [
    field(F.code, 'x_code', 'text', { indexed: true }),
    field(F.name, 'x_name', 'text'),
    field(F.price, 'x_price', 'money', { indexed: true }),
    field(F.note, 'x_note', 'longText'),
    field(F.file, 'x_file', 'attachment'),
    field(F.size, 'x_size', 'number', { computed: { formula: 'LEN(x_code)' } }),
    field(F.serial, 'x_serial', 'text', { autoNumber: { prefix: 'S-' }, indexed: true }),
    field(F.secret, 'x_secret', 'text', { indexed: true }),
    field(F.locked, 'x_locked', 'text', { indexed: true }),
    field(F.key, 'id', 'text'),
    // The import knows a column by its name, and this one is also the currency of `x_fee`.
    field(F.priceCurrency, 'x_fee_currency', 'text'),
    field(F.twin, 'x_fee', 'money'),
    field(F.tags, 'x_tags', 'multiChoice', { options: [{ id: 'a' }, { id: 'b' }] }),
    field(F.secretSize, 'x_secret_size', 'number', { computed: { formula: 'LEN(x_secret)' } }),
    field(F.company, 'x_company', 'legalEntity', { indexed: true }),
  ],
};
const other: RecordTypeDef = {
  id: OTHER,
  key: 'x_other',
  storage: 'json',
  fields: [field(OTHERS_FIELD, 'x_text', 'text', { indexed: true })],
};
const schema: SchemaView = { types: [thing, other] };

const yes = { allow: true };
const write = { read: yes, create: yes, update: yes };
/** The rights of a person with one role of these rules. */
function person(
  rules: Record<string, unknown> = { [THING]: write, [OTHER]: write },
  features: string[] = ['records.csv', 'connectors.http'],
): DefinitionAccess {
  const role = { id: id(90), grants: {}, rules } as unknown as RoleDef;
  const policy = effectivePolicy(buildAccessPolicy([role], { id: id(91) }), schema);
  return { schema, policy, features };
}

const connection = (over: Partial<ConnectionRow> = {}): ConnectionRow => ({
  tenantId: id(80),
  id: CONNECTION,
  key: 'outside',
  name: 'Outside',
  connector: 'http',
  host: 'api.example.com',
  settings: { baseUrl: 'https://api.example.com', auth: 'none' },
  secretBox: null,
  secretNames: [],
  status: 'active',
  version: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  createdBy: null,
  updatedBy: null,
  lastTestAt: null,
  lastTestOk: null,
  lastTestCode: null,
  ...over,
});

const DAILY: ImportSchedule = { every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Stockholm' };
type Given = ImportDefinition & { schedule?: ImportSchedule };
const definition = (over: Partial<Given> = {}): Given => ({
  connectionId: CONNECTION,
  operation: 'request',
  input: { method: 'GET', path: '/items' },
  rows: { format: 'json', pointer: '/items' },
  mapping: [{ from: '/code', fieldId: F.code }],
  typeId: THING,
  ...over,
});
const map = (fieldId: string, from = '/a', part?: 'currency') => ({
  from,
  fieldId,
  ...(part ? { part } : {}),
});

describe('definitionIssues', () => {
  it('F7a-01 a full definition has no issue, for JSON and CSV, with money and a match field', () => {
    const json = definition({
      mapping: [
        map(F.code, '/code'),
        map(F.price, '/price/cents'),
        map(F.price, '/price/currency', 'currency'),
        // The whole row is a value too.
        map(F.note, ''),
        map(F.tags, '/a~1b/~0c'),
      ],
      matchFieldId: F.code,
      schedule: DAILY,
    });
    const csv = definition({
      input: { method: 'POST', body: { all: true } },
      rows: { format: 'csv' },
      mapping: [map(F.code, 'Code'), map(F.price, 'no/pointer'), map(F.price, '~', 'currency')],
      matchFieldId: F.code,
    });
    for (const d of [json, csv, definition()]) {
      expect(importDefinitionSchema.safeParse({ ...d, schedule: undefined }).success).toBe(false);
      const { schedule: _, ...bare } = d;
      expect(importDefinitionSchema.parse(bare)).toEqual(bare);
      expect(definitionIssues(person(), connection(), d)).toEqual([]);
    }
    // Who may create and not read may import, but not match: every row would create again.
    const blind = person({ [THING]: { create: yes } });
    expect(definitionIssues(blind, connection(), definition())).toEqual([]);
  });

  const readonly = { ...write, fields: { [F.locked]: 'readonly', [F.secret]: 'hidden' } };
  const cases: [
    label: string,
    issues: [path: string, code: string][],
    d: Partial<Given>,
    access?: DefinitionAccess,
    c?: ConnectionRow | null,
  ][] = [
    [
      'no records.csv',
      [['feature', 'feature_off']],
      {},
      person(undefined, ['connectors.http', 'imports.scheduled']),
    ],
    ['no connection', [['connectionId', 'unknown_connection']], {}, person(), null],
    [
      'a row of another connection',
      [['connectionId', 'unknown_connection']],
      {},
      person(),
      connection({ id: UNKNOWN }),
    ],
    [
      'a disabled connection',
      [['connectionId', 'connection_disabled']],
      {},
      person(),
      connection({ status: 'disabled' }),
    ],
    [
      "the connector's key off",
      [['connectionId', 'connector_off']],
      {},
      person(undefined, ['records.csv']),
    ],
    [
      'a connector that is gone',
      [['connectionId', 'connector_off']],
      {},
      person(),
      connection({ connector: 'gone' }),
    ],
    ['an unknown operation', [['operation', 'operation_not_allowed']], { operation: 'other' }],
    [
      'an operation that writes',
      [['operation', 'operation_not_allowed']],
      { input: { method: 'DELETE' } },
    ],
    [
      'an operation without rows',
      [['operation', 'operation_not_allowed']],
      { operation: 'message' },
      person(undefined, ['records.csv', 'connectors.slack']),
      connection({ connector: 'slack' }),
    ],
    [
      'no pointer to the rows',
      [['rows', 'pointer_invalid']],
      { rows: { format: 'json', pointer: 'items' } },
    ],
    [
      'no pointers in the mapping',
      [
        ['mapping.0.from', 'pointer_invalid'],
        ['mapping.2.from', 'pointer_invalid'],
      ],
      { mapping: [map(F.code, 'code'), map(F.name, '/ok'), map(F.note, '/~2')] },
    ],
    [
      'no name of a CSV column',
      [
        ['mapping.0.from', 'pointer_invalid'],
        ['mapping.1.from', 'pointer_invalid'],
        ['mapping.2.from', 'pointer_invalid'],
      ],
      {
        rows: { format: 'csv' },
        // The header's names are read without the space around them, so the last is never found.
        mapping: [map(F.code, ''), map(F.name, ' '), map(F.note, 'Note '), map(F.tags, 'My tags')],
      },
    ],
    ['an unknown type', [['typeId', 'unknown_type']], { typeId: UNKNOWN }],
    [
      'a type without the right to create',
      [['typeId', 'forbidden']],
      {},
      person({ [THING]: { read: yes, update: yes } }),
    ],
    [
      'each refusal of a field',
      [
        ['mapping.0.fieldId', 'unknown_field'],
        ['mapping.1.fieldId', 'unknown_field'],
        ['mapping.2.fieldId', 'unknown_field'],
        ['mapping.3.fieldId', 'field_readonly'],
        ['mapping.4.fieldId', 'field_computed'],
        ['mapping.5.fieldId', 'field_computed'],
        ['mapping.6.fieldId', 'field_unsupported'],
        ['mapping.8.fieldId', 'duplicate_field'],
        ['mapping.9.part', 'part_mismatch'],
        ['mapping.12.fieldId', 'duplicate_field'],
      ],
      {
        mapping: [
          map(UNKNOWN),
          map(OTHERS_FIELD),
          map(F.secret),
          map(F.locked),
          map(F.size),
          map(F.serial),
          map(F.file),
          map(F.code),
          map(F.code, '/b'),
          map(F.name, '/c', 'currency'),
          map(F.price),
          map(F.price, '/d', 'currency'),
          map(F.price, '/e', 'currency'),
        ],
      },
      person({ [THING]: readonly }),
    ],
    [
      'a field the import would not find by its name',
      [
        ['mapping.0.fieldId', 'field_unsupported'],
        ['mapping.1.fieldId', 'field_unsupported'],
      ],
      { mapping: [map(F.key), map(F.priceCurrency), map(F.twin), map(F.twin, '/c', 'currency')] },
    ],
    ['a match field not mapped', [['matchFieldId', 'match_unusable']], { matchFieldId: F.name }],
    [
      'a match field that is not indexed',
      [['matchFieldId', 'match_not_indexed']],
      { mapping: [map(F.name)], matchFieldId: F.name },
    ],
    [
      'a match field that is money',
      [['matchFieldId', 'match_unusable']],
      { mapping: [map(F.price)], matchFieldId: F.price },
    ],
    [
      'a company as the match field, which may be mapped',
      [['matchFieldId', 'match_unusable']],
      { mapping: [map(F.company)], matchFieldId: F.company },
    ],
    [
      'a match field that is read-only',
      [
        ['mapping.0.fieldId', 'field_readonly'],
        ['matchFieldId', 'match_unusable'],
      ],
      { mapping: [map(F.locked)], matchFieldId: F.locked },
      person({ [THING]: readonly }),
    ],
    [
      'a match field of a type the person cannot read',
      [['matchFieldId', 'match_unusable']],
      { matchFieldId: F.code },
      person({ [THING]: { create: yes } }),
    ],
    ...(
      [
        ['a weekly one without a day', { ...DAILY, every: 'week' }],
        ['a minute that is none', { ...DAILY, minute: 60 }],
        ['no such time zone', { ...DAILY, timeZone: 'Europe/Nowhere' }],
        ['another kind', { ...DAILY, kind: 'button' }],
      ] as [string, ImportSchedule][]
    ).map(([label, schedule]): [string, [string, string][], Partial<Given>] => [
      `a schedule: ${label}`,
      [['schedule', 'invalid_schedule']],
      { schedule },
    ]),
    [
      'all of it at once, in the order of the judge',
      [
        ['feature', 'feature_off'],
        ['connectionId', 'unknown_connection'],
        ['rows', 'pointer_invalid'],
        ['mapping.0.from', 'pointer_invalid'],
        ['typeId', 'forbidden'],
        ['mapping.0.fieldId', 'unknown_field'],
        ['matchFieldId', 'match_unusable'],
        ['schedule', 'invalid_schedule'],
      ],
      {
        rows: { format: 'json', pointer: 'x' },
        mapping: [map(UNKNOWN, 'x')],
        matchFieldId: UNKNOWN,
        schedule: { ...DAILY, minute: -1 },
      },
      person({ [THING]: { read: yes } }, []),
      null,
    ],
  ];
  it.each(cases)('F7a-02 %s', (_label, issues, d, access = person(), c = connection()) => {
    expect(definitionIssues(access, c, definition(d))).toEqual(
      issues.map(([path, code]) => ({ path, code })),
    );
  });

  it('F7a-03 hidden and unknown answer the same: fields, types and match fields', () => {
    const access = person({
      [THING]: { ...write, fields: { [F.secret]: 'hidden' } },
      // A role that names the type and gives no right on it.
      [OTHER]: { read: { allow: false } },
    });
    const judge = (d: Partial<Given>) => definitionIssues(access, connection(), definition(d));
    // The hidden field, a computed one that reads it, a field of another type, no field. Mapped
    // twice, too, and with a part it does not have.
    const fields = [F.secret, F.secretSize, OTHERS_FIELD, UNKNOWN];
    for (const shape of [
      (f: string) => ({ mapping: [map(f)] }),
      (f: string) => ({ mapping: [map(f), map(f, '/b')] }),
      (f: string) => ({ mapping: [map(f, '/a', 'currency')] }),
      (f: string) => ({ mapping: [map(f)], matchFieldId: f }),
      (f: string) => ({ matchFieldId: f }),
    ]) {
      const [first, ...rest] = fields.map((f) => judge(shape(f)));
      expect(first?.length).toBeGreaterThan(0);
      for (const answer of rest) expect(answer).toEqual(first);
    }
    // Control: with the right to see it, the hidden field is an ordinary one.
    expect(
      definitionIssues(
        person(),
        connection(),
        definition({ mapping: [map(F.secret)], matchFieldId: F.secret }),
      ),
    ).toEqual([]);

    // Nothing of the mapping, the match field or the right to create is judged on a type unknown to
    // the person, so a field id of it is not told from any other.
    const wanted = [{ path: 'typeId', code: 'unknown_type' }];
    for (const typeId of [OTHER, UNKNOWN]) {
      for (const f of [OTHERS_FIELD, UNKNOWN]) {
        const d = { typeId, mapping: [map(f), map(f)], matchFieldId: f };
        expect(judge(d)).toEqual(wanted);
        expect(
          definitionIssues(person({ [THING]: write }), connection(), definition(d)),
          'a type no role names',
        ).toEqual(wanted);
      }
    }
  });
});

describe('the mapping', () => {
  it('F7a-04 importColumns gives the header and the raw columns in the order of the mapping', () => {
    const mapping = [
      map(F.price, '/c', 'currency'),
      map(F.code, '/code'),
      map(F.price, '/p'),
      map(F.tags, ''),
    ];
    const { header, columns, fields } = importColumns(thing, mapping);
    expect(header).toEqual(['x_price_currency', 'x_code', 'x_price', 'x_tags']);
    expect(columns).toEqual([
      { key: 'x_price_currency', type: 'raw', from: '/c' },
      { key: 'x_code', type: 'raw', from: '/code' },
      { key: 'x_price', type: 'raw', from: '/p' },
      { key: 'x_tags', type: 'raw', from: '' },
    ]);
    // The import reads back exactly what was mapped.
    const access = person();
    const read = readHeader(thing, access.policy.types[THING], header);
    expect(read.errors).toEqual([]);
    const [cells = []] = importCells([['SEK', 'c-1', 1050, ['a', 'b']]], fields);
    expect(readRow(read.columns, cells, new Map())).toEqual({
      id: undefined,
      errors: [],
      values: {
        [F.price]: { amount: 1050, currency: 'SEK' },
        [F.code]: 'c-1',
        [F.tags]: ['a', 'b'],
      },
    });
    expect(() => importColumns(thing, [map(UNKNOWN)])).toThrow('not judged');
    expect(() => importColumns(thing, [map(F.code, '', 'currency')])).toThrow('not judged');
  });

  const U = id(70);
  const V = id(71);
  /** By type: the outside value, its cell, the stored value (absent: as the cell). */
  const byType: Record<FieldTypeKey, [value: unknown, cell: string, stored?: unknown][]> = {
    text: [
      ['a b', 'a b'],
      [7, '7'],
      [false, 'false'],
      [['x', 1], '["x",1]'],
    ],
    longText: [['a\nb', 'a\nb']],
    number: [
      [12.5, '12.5', 12.5],
      ['-3', '-3', -3],
      [0, '0', 0],
      [1e-7, '1e-7', 1e-7],
    ],
    money: [[1050, '1050', null]],
    date: [
      ['2026-02-03', '2026-02-03'],
      ['2026-02-03T23:59:00Z', '2026-02-03'],
      ['2026-02-03T00:30:00.123+14:00', '2026-02-03'],
      [' 2026-02-03 10:00:00 ', '2026-02-03'],
      ['2026-02-03T10:00', '2026-02-03'],
    ],
    dateTime: [['2026-02-03T10:00:00Z', '2026-02-03T10:00:00Z', '2026-02-03T10:00:00.000Z']],
    boolean: [
      [true, 'true', true],
      ['FALSE', 'FALSE', false],
    ],
    choice: [['a', 'a']],
    multiChoice: [
      [['b', 'a'], 'b|a', ['a', 'b']],
      ['a', 'a', ['a']],
      [[null, 'a'], 'a', ['a']],
      [[], '', null],
    ],
    reference: [[U, U]],
    user: [[U, U]],
    email: [['a@example.com', 'a@example.com']],
    phone: [
      ['+46 8 123', '+46 8 123', '+468123'],
      [468123, '468123'],
    ],
    url: [['https://example.com/a', 'https://example.com/a']],
    multiReference: [[[U, V], `${U};${V}`, [U, V]]],
    attachment: [[U, U, null]],
    orgUnit: [[U, U]],
    // A code is looked up by `resolveEntities`, after this step (test/csv/legal-entity.test.ts).
    legalEntity: [[U, U]],
  };
  it.each(Object.keys(FIELD_TYPES) as FieldTypeKey[])(
    'F7a-04 a cell of the type %s, and the value the import makes of it',
    (type) => {
      const f = field(id(60), 'x_f', type, { options: [{ id: 'a' }, { id: 'b' }] });
      expect(cellText(null, f)).toBe('');
      expect(cellText(undefined, f)).toBe('');
      for (const [value, cell, stored = cell] of byType[type]) {
        expect(cellText(value as never, f)).toBe(cell);
        if (stored === null) continue;
        const columns = [{ header: 'x_f', field: f, part: 'value' as const }];
        const row = readRow(columns, [cell], new Map());
        expect(row.errors).toEqual([]);
        expect(normalizeValue(f, row.values[f.id])).toEqual({ ok: true, value: stored });
      }
    },
  );

  it('F7a-04 what fits no field is told by the import: an object, a list, an entry with the separator', () => {
    const of = (type: FieldTypeKey) =>
      field(id(60), 'x_f', type, { options: [{ id: 'a' }, { id: 'b' }] });
    const refusedAs = (type: FieldTypeKey, value: unknown, cell: string) => {
      const f = of(type);
      expect(cellText(value as never, f)).toBe(cell);
      const { errors, values } = readRow(
        [{ header: 'x_f', field: f, part: 'value' }],
        [cell],
        new Map(),
      );
      expect(errors.length > 0 || !normalizeValue(f, values[f.id]).ok, `${type} ${cell}`).toBe(
        true,
      );
    };
    refusedAs('number', { a: 1 }, '{"a":1}');
    refusedAs('date', { a: 1 }, '{"a":1}');
    refusedAs('date', ['2026-02-03'], '["2026-02-03"]');
    refusedAs('date', '2026-02-03 or so', '2026-02-03 or so');
    refusedAs('date', '2026-02-30T10:00:00Z', '2026-02-30');
    refusedAs('choice', ['a'], '["a"]');
    refusedAs('multiChoice', { a: 1 }, '{"a":1}');
    refusedAs('multiChoice', ['a', { b: 1 }], '["a",{"b":1}]');
    // One value `a|b` is not the two options `a` and `b`.
    refusedAs('multiChoice', ['a|b'], '["a|b"]');
    refusedAs('multiReference', [`${U};${V}`], `["${U};${V}"]`);
  });

  it('F7a-04 a NUL character and half of a surrogate pair are taken out, the rest of the row stays', () => {
    const text = field(id(60), 'x_f', 'text');
    const many = field(id(61), 'x_m', 'multiChoice', { options: [{ id: 'a' }, { id: 'b' }] });
    const day = field(id(62), 'x_d', 'date');
    expect(cellText('ab\u0000c\u0000', text)).toBe('abc');
    expect(cellText('\u0000', text)).toBe('');
    expect(cellText('a\ud800b\udc00', text)).toBe('ab');
    expect(cellText('a \u{1f600} b', text), 'a whole pair stays').toBe('a \u{1f600} b');
    expect(cellText(['a\u0000', 'b\ud800'], many)).toBe('a|b');
    expect(cellText('2026-02-03\u0000T10:00:00Z', day)).toBe('2026-02-03');
    // JSON text holds them as escapes, which are ordinary characters.
    expect(cellText({ a: '\u0000' }, text)).toBe('{"a":"\\u0000"}');
    expect(cellText(['\u0000', '\ud800'], text)).toBe('["\\u0000","\\ud800"]');
    expect(importCells([['a\u0000', null, 'ok']], [text, text, text])).toEqual([['a', '', 'ok']]);
  });
});

describe('the limits of the definition', () => {
  const accepts = (over: Record<string, unknown>) =>
    importDefinitionSchema.safeParse({ ...definition(), ...over }).success;

  it('F7a-01 only lower-case ids, 1 to 100 entries, and no member it does not know', () => {
    const entries = (n: number) => Array.from({ length: n }, () => map(F.code));
    expect(accepts({ mapping: entries(100) })).toBe(true);
    for (const bad of [
      { connectionId: CONNECTION.toUpperCase() },
      { typeId: 'x' },
      { matchFieldId: F.code.toUpperCase() },
      { mapping: [map(F.code.toUpperCase())] },
      { mapping: [] },
      { mapping: entries(101) },
      { mapping: [{ ...map(F.code), part: 'value' }] },
      { mapping: [{ ...map(F.code), more: 1 }] },
      { mapping: [map(F.code, `/${'a'.repeat(200)}`)] },
      { mapping: [map(F.code, '/\u0000')] },
      { rows: { format: 'json' } },
      { rows: { format: 'csv', pointer: '' } },
      { rows: { format: 'json', pointer: '/\ud800' } },
      { operation: '' },
      { ownerUserId: UNKNOWN },
    ]) {
      expect(accepts(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('F7a-01 an input of the size the table takes, as the table counts it', () => {
    // `{"a": "…"}` in the column: 9 characters around the text.
    expect(accepts({ input: { a: 'x'.repeat(16_384 - 9) } })).toBe(true);
    expect(accepts({ input: { a: 'x'.repeat(16_384 - 8) } })).toBe(false);
    let deep: unknown = {};
    for (let i = 0; i < 100_000; i += 1) deep = [deep];
    for (const input of [null, [], 'x', { a: 'b\u0000' }, { 'a\ud800': 1 }, { deep }]) {
      expect(accepts({ input }), String(input)).toBe(false);
    }
    // The RPC protocol can send values that are no JSON; stored, they would be other or longer ones.
    for (const a of [new Date(0), new URL(`https://a.example/${'x'.repeat(20_000)}`), new Map()]) {
      expect(accepts({ input: { a } }), a.constructor.name).toBe(false);
      expect(accepts({ input: a }), a.constructor.name).toBe(false);
    }
  });
});
