// Frozen contract test: docs/contracts/records.md §2 (R7, R43). The fourteen field types: the
// table of §2.1, the stored form of a value (§2.2) and the values of a create or update (§2.3).
import { describe, expect, it } from 'vitest';
import type { FieldDef, FieldTypeKey, RecordTypeDef } from '../../src/contract.ts';
import { FIELD_TYPES, normalizeValue, validateValues } from '../../src/model/index.ts';

const TEXT = 'eq ne in contains startsWith';
const ORDER = 'eq ne lt lte gt gte';
// type: column kind, class, operators, then s(ortable) g(roupable) p(eriods) t(otalable)
const TYPES: Record<FieldTypeKey, string[]> = {
  text: ['text', 'text', TEXT, 'sg'],
  longText: ['text', 'text', 'contains startsWith', ''],
  number: ['numeric', 'number', `${ORDER} in`, 'sgt'],
  money: ['money', 'money', ORDER, 'st'],
  date: ['date', 'date', `${ORDER} in`, 'sgp'],
  dateTime: ['timestamptz', 'dateTime', `${ORDER} in`, 'sp'],
  boolean: ['boolean', 'boolean', 'eq ne', 'sg'],
  choice: ['text', 'choice', 'eq ne in', 'sg'],
  multiChoice: ['jsonb', 'multiChoice', 'hasAny hasAll', ''],
  reference: ['uuid', 'id', 'eq ne in', 'g'],
  user: ['uuid', 'id', 'eq ne in', 'g'],
  email: ['text', 'text', TEXT, 'sg'],
  phone: ['text', 'text', TEXT, 'sg'],
  url: ['text', 'text', TEXT, 'sg'],
  multiReference: ['jsonb', 'multiChoice', 'hasAny hasAll', ''],
  attachment: ['jsonb', 'multiChoice', 'hasAny hasAll', ''],
  orgUnit: ['uuid', 'id', 'eq ne in', 'g'],
  legalEntity: ['uuid', 'id', 'eq ne in', 'g'],
};

const ID = '018f3c00-0000-7000-8000-00000000000a';
const OPTIONS = [{ id: 'todo' }, { id: 'doing' }, { id: 'done' }];
const field = (type: FieldTypeKey, more: Partial<FieldDef> = {}): FieldDef => ({
  id: ID,
  key: 'sample',
  type,
  ...(type === 'choice' || type === 'multiChoice' ? { options: OPTIONS } : {}),
  ...more,
});
const bad = (code: string) => ({ ok: false, code });
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const long = (n: number) => 'x'.repeat(n);
// type, input, the stored value (null: no value) or the refusal
const VALUES: [FieldTypeKey, unknown, unknown][] = [
  ['text', '  Acme GmbH ', 'Acme GmbH'],
  ['text', '   ', null],
  ['text', null, null],
  ['text', 5, bad('invalid_type')],
  ['text', 'two\nlines', bad('invalid_format')],
  ['text', long(500), long(500)],
  ['text', long(501), bad('too_long')],
  ['longText', ' two\nlines ', ' two\nlines '],
  ['longText', ' \n ', null],
  ['longText', long(20001), bad('too_long')],
  ['number', 42.5, 42.5],
  ['number', -0, 0],
  ['number', '5', bad('invalid_type')],
  ['number', '', bad('invalid_type')],
  ['number', Number.NaN, bad('invalid_type')],
  ['number', 2 ** 53, bad('out_of_range')],
  ['money', eur(1050), eur(1050)],
  ['money', { ...eur(-1), note: 'x' }, eur(-1)],
  ['money', eur(10.5), bad('invalid_format')],
  ['money', { amount: 1050, currency: 'eur' }, bad('invalid_format')],
  ['money', { amount: '1050', currency: 'EUR' }, bad('invalid_type')],
  ['money', 1050, bad('invalid_type')],
  ['date', '2026-03-15', '2026-03-15'],
  ['date', '', null],
  ['date', '2026-02-30', bad('invalid_format')],
  ['date', '15.03.2026', bad('invalid_format')],
  ['date', '2026-03-15T00:00:00.000Z', bad('invalid_format')],
  ['dateTime', '2026-03-15T10:30:00.000Z', '2026-03-15T10:30:00.000Z'],
  ['dateTime', '2026-03-15T12:30:00+02:00', '2026-03-15T10:30:00.000Z'],
  ['dateTime', '2026-03-15T10:30Z', '2026-03-15T10:30:00.000Z'],
  ['dateTime', '2026-03-15T10:30:00', bad('invalid_format')],
  ['dateTime', '2026-02-30T10:30:00Z', bad('invalid_format')],
  ['boolean', true, true],
  ['boolean', false, false],
  ['boolean', 'true', bad('invalid_type')],
  ['choice', 'doing', 'doing'],
  ['choice', 'later', bad('unknown_option')],
  ['multiChoice', ['done', 'todo', 'done'], ['todo', 'done']],
  ['multiChoice', [], null],
  ['multiChoice', ['todo', 'later'], bad('unknown_option')],
  ['multiChoice', ['todo', 1], bad('invalid_type')],
  ['multiChoice', 'todo', bad('invalid_type')],
  ['reference', ID.toUpperCase(), ID],
  ['reference', 'not-a-uuid', bad('invalid_format')],
  ['user', ID, ID],
  ['user', `${ID}0`, bad('invalid_format')],
  ['email', ' Info@Acme.Example ', 'info@acme.example'],
  ['email', 'info at acme', bad('invalid_format')],
  ['email', 'info@acme', bad('invalid_format')],
  ['email', `${long(250)}@a.io`, bad('too_long')],
  ['phone', '+49 (30) 123-456', '+4930123456'],
  ['phone', '030 123.456', '030123456'],
  ['phone', '12', bad('invalid_format')],
  ['url', ' https://acme.example/about?x=1 ', 'https://acme.example/about?x=1'],
  ['url', 'acme.example', bad('invalid_format')],
  ['url', 'javascript:alert(1)', bad('invalid_format')],
  ['url', `https://acme.example/${long(2000)}`, bad('too_long')],
];

describe('field types', () => {
  it('are the fourteen of the table, with these kinds, operators and uses (§2.1, R7)', () => {
    expect(Object.keys(FIELD_TYPES)).toEqual(Object.keys(TYPES));
    for (const [key, row] of Object.entries(TYPES)) {
      const t = FIELD_TYPES[key as FieldTypeKey];
      const flags = [t.sortable && 's', t.groupable && 'g', t.periods && 'p', t.totalable && 't'];
      expect([t.kind, t.class, t.ops.join(' '), flags.filter(Boolean).join('')], key).toEqual(row);
    }
  });

  it.each(VALUES)('%s: %j gives %j (§2.2, R43)', (type, input, expected) => {
    const refusal = expected !== null && typeof expected === 'object' && 'ok' in expected;
    const want = refusal ? expected : { ok: true, value: expected };
    expect(normalizeValue(field(type), input)).toEqual(want);
  });
});

describe('validateValues (§2.3)', () => {
  const [N, A, X] = ['11', '12', '13'].map((n) => ID.slice(0, -2) + n) as [string, string, string];
  const name: FieldDef = { id: N, key: 'name', type: 'text', required: true };
  const amount: FieldDef = { id: A, key: 'amount', type: 'number' };
  const type: RecordTypeDef = { id: ID, key: 'deal', storage: 'json', fields: [name, amount] };
  const [C, U] = ['create', 'update'] as const;
  // what the case shows, mode, input, values, issues as [path, code]
  const CASES: [string, 'create' | 'update', object, object, string[][]][] = [
    [
      'values are normalized, null is dropped',
      C,
      { [N]: ' Acme ', [A]: null },
      { [N]: 'Acme' },
      [],
    ],
    ['create needs every required field', C, { [A]: 5 }, { [A]: 5 }, [[N, 'required']]],
    ['a required field cannot be empty', C, { [N]: '  ' }, {}, [[N, 'required']]],
    ['an unknown field id', C, { [N]: 'Acme', [X]: 1 }, { [N]: 'Acme' }, [[X, 'unknown_field']]],
    ['a short key is no field id (R35)', U, { name: 'Acme' }, {}, [['name', 'unknown_field']]],
    ['a refused value is reported under its field', U, { [A]: '5' }, {}, [[A, 'invalid_type']]],
    ['update takes a patch: absent fields stay', U, { [A]: 7 }, { [A]: 7 }, []],
    ['update keeps null, which clears the field', U, { [A]: null }, { [A]: null }, []],
    ['update cannot clear a required field', U, { [N]: '' }, {}, [[N, 'required']]],
  ];
  it.each(CASES)('%s', (_name, mode, input, values, issues) => {
    const got = validateValues(type, input as Record<string, unknown>, mode);
    expect(got.values).toEqual(values);
    expect(got.issues.map((i) => [i.path, i.code]).sort()).toEqual(issues);
  });
});
