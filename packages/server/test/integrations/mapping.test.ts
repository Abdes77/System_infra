// Field mappings (TINTS03): parsing, the issues of `mappingIssues` (a hidden source answered as an
// unknown one, prefixed targets checked against the parent object) and `applyMapping` for each
// transform. Pure: no database. The `splitName` case is kept from the owner's repository
// (customer-support, packages/integrations/src/units.test.ts), see THIRD_PARTY.md.
import type { RecordRow, RecordTypeDef } from '@erp/records';
import { describe, expect, it } from 'vitest';
import type { AdapterObject, IntegrationAdapter } from '../../src/integrations/adapter.ts';
import {
  applyMapping,
  MAX_FIELD_LENGTH,
  type MappingEntry,
  MappingError,
  mappingIssues,
  parseMapping,
  payloadHash,
  splitName,
} from '../../src/integrations/mapping.ts';
import { definitionHash } from '../../src/workflows/runs.ts';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const F = {
  name: id(1),
  email: id(2),
  phone: id(3),
  amount: id(4),
  due: id(5),
  seen: id(6),
  vip: id(7),
  size: id(8),
  note: id(9),
  secret: id(10),
  tags: id(11),
};
const TYPE_ID = id(100);
const type: RecordTypeDef = {
  id: TYPE_ID,
  key: 'lead',
  storage: 'json',
  fields: [
    { id: F.name, key: 'name', type: 'text' },
    { id: F.email, key: 'email', type: 'email' },
    { id: F.phone, key: 'phone', type: 'phone' },
    { id: F.amount, key: 'amount', type: 'money' },
    { id: F.due, key: 'due', type: 'date' },
    { id: F.seen, key: 'seen', type: 'dateTime' },
    { id: F.vip, key: 'vip', type: 'boolean' },
    { id: F.size, key: 'size', type: 'number' },
    { id: F.note, key: 'note', type: 'longText' },
    { id: F.secret, key: 'secret', type: 'text' },
    { id: F.tags, key: 'tags', type: 'multiChoice', options: [{ id: 'a' }, { id: 'b' }] },
  ],
};

const row = (values: RecordRow['values'], extra: Partial<RecordRow> = {}): RecordRow => ({
  id: id(200),
  typeId: TYPE_ID,
  ownerId: id(300),
  createdAt: '2026-01-02T03:04:05.000Z',
  createdBy: id(301),
  updatedAt: '2026-02-03T04:05:06.000Z',
  updatedBy: id(302),
  version: 3,
  values,
  ...extra,
});

const apply = (values: RecordRow['values'], mapping: MappingEntry[]) =>
  applyMapping(type, row(values), mapping).fields;

const CONTACT: AdapterObject = {
  key: 'contact',
  labelKey: 'connectors:test.contact',
  fields: [
    { key: 'email', labelKey: 'x', type: 'email', required: true },
    { key: 'firstname', labelKey: 'x', type: 'text' },
    { key: 'phone', labelKey: 'x', type: 'phone' },
  ],
  customTargets: '^custom_[a-z_]+$',
  match: 'email_or_phone',
  maxCalls: 3,
};
const DEAL: AdapterObject = {
  key: 'deal',
  labelKey: 'connectors:test.deal',
  fields: [
    { key: 'title', labelKey: 'x', type: 'text', required: true },
    { key: 'value', labelKey: 'x', type: 'number' },
  ],
  match: 'external_id',
  parent: { prefix: 'contact', object: 'contact' },
  maxCalls: 4,
};
const adapter: IntegrationAdapter = {
  key: 'test_vendor',
  connector: 'test_vendor',
  objects: [CONTACT, DEAL],
  push: async () => ({ externalId: 'x', created: true }),
};
const none = () => false;
const check = (object: string, mapping: MappingEntry[], hidden = none) =>
  mappingIssues({ type, adapter, object, mapping, hidden });

describe('parseMapping', () => {
  it('accepts a mapping and keeps every member', () => {
    const json = [
      { source: F.name, target: 'firstname', transform: 'first_name' },
      { source: F.phone, target: 'phone', transform: 'phone_e164', country: 'SE' },
      { source: 'createdAt', target: 'custom_a.b' },
    ];
    expect(parseMapping(json)).toEqual(json);
    expect(parseMapping([])).toEqual([]);
  });

  const codes = (json: unknown): { path: string; code: string }[] => {
    try {
      parseMapping(json);
    } catch (error) {
      expect(error).toBeInstanceOf(MappingError);
      return (error as MappingError).issues;
    }
    return [];
  };

  it('refuses more than 50 entries', () => {
    const many = Array.from({ length: 51 }, (_, i) => ({ source: F.name, target: `t${i}` }));
    expect(codes(many)).toHaveLength(1);
    expect(parseMapping(many.slice(0, 50))).toHaveLength(50);
  });

  it('refuses a target used twice, with its path', () => {
    expect(
      codes([
        { source: F.name, target: 'a' },
        { source: F.email, target: 'a' },
      ]),
    ).toEqual([{ path: '1.target', code: 'duplicate_target' }]);
  });

  it('refuses unknown members, a bad target, a bad transform and a country without phone_e164', () => {
    expect(codes([{ source: F.name, target: 'a', code: 'x' }])[0]?.code).toBe('unrecognized_keys');
    expect(codes([{ source: F.name, target: '1abc' }])[0]?.path).toBe('0.target');
    expect(codes([{ source: F.name, target: 'a'.repeat(101) }])).toHaveLength(1);
    expect(codes([{ source: F.name, target: 'a', transform: 'eval' }])[0]?.path).toBe(
      '0.transform',
    );
    expect(codes([{ source: F.name, target: 'a', country: 'SE' }])).toEqual([
      { path: '0.country', code: 'country_not_allowed' },
    ]);
    expect(
      codes([{ source: F.name, target: 'a', transform: 'phone_e164', country: 'se' }])[0]?.path,
    ).toBe('0.country');
    expect(
      codes([{ source: F.name, target: 'a', transform: 'phone_e164', country: 'ZZ' }]),
    ).toEqual([{ path: '0.country', code: 'unsupported_country' }]);
    expect(codes([{ source: '', target: 'a' }])[0]?.path).toBe('0.source');
    expect(codes('nope')).toHaveLength(1);
    expect(codes({ source: F.name })).toHaveLength(1);
  });
});

describe('mappingIssues', () => {
  const ok: MappingEntry[] = [
    { source: F.email, target: 'email', transform: 'email' },
    { source: F.name, target: 'firstname', transform: 'first_name' },
  ];

  it('has no issue for a good mapping, system names and custom targets included', () => {
    expect(check('contact', ok)).toEqual([]);
    expect(
      check('contact', [
        ...ok,
        { source: 'createdAt', target: 'custom_made', transform: 'dateTime' },
      ]),
    ).toEqual([]);
    expect(
      check('contact', [...ok, { source: 'version', target: 'custom_v', transform: 'number' }]),
    ).toEqual([]);
  });

  it('says unknown_field for a source that is no field or system name', () => {
    expect(check('contact', [...ok, { source: id(999), target: 'phone' }])).toEqual([
      { path: '2.source', code: 'unknown_field' },
    ]);
    expect(check('contact', [...ok, { source: 'deleted_at', target: 'phone' }])).toEqual([
      { path: '2.source', code: 'unknown_field' },
    ]);
  });

  it('answers a hidden source exactly like an unknown one', () => {
    const hiddenSecret = (typeId: string, fieldId: string) =>
      typeId === TYPE_ID && fieldId === F.secret;
    const hiddenIssues = check(
      'contact',
      [...ok, { source: F.secret, target: 'phone' }],
      hiddenSecret,
    );
    const unknownIssues = check(
      'contact',
      [...ok, { source: id(999), target: 'phone' }],
      hiddenSecret,
    );
    expect(hiddenIssues).toEqual(unknownIssues);
    expect(hiddenIssues).toEqual([{ path: '2.source', code: 'unknown_field' }]);
    // a hidden source with a transform that does not fit adds nothing that tells it apart
    expect(
      check(
        'contact',
        [...ok, { source: F.secret, target: 'phone', transform: 'money' }],
        hiddenSecret,
      ),
    ).toEqual(check('contact', [...ok, { source: id(999), target: 'phone', transform: 'money' }]));
    // a type the holder cannot read at all hides every field, system names too
    expect(check('contact', ok, () => true).map((i) => i.code)).toEqual([
      'unknown_field',
      'unknown_field',
    ]);
  });

  it('says unknown_target for a target that is neither a field nor a custom target', () => {
    expect(check('contact', [...ok, { source: F.phone, target: 'nope' }])).toEqual([
      { path: '2.target', code: 'unknown_target' },
    ]);
    expect(check('contact', [...ok, { source: F.phone, target: 'custom_UPPER' }])).toEqual([
      { path: '2.target', code: 'unknown_target' },
    ]);
  });

  it('says transform_mismatch for a transform that does not fit the source type', () => {
    expect(
      check('contact', [...ok, { source: F.name, target: 'phone', transform: 'money' }]),
    ).toEqual([{ path: '2.transform', code: 'transform_mismatch' }]);
    const issue = (source: string, transform: MappingEntry['transform']) =>
      check('contact', [...ok, { source, target: 'phone', transform }]).map((i) => i.code);
    expect(issue(F.amount, 'text')).toEqual(['transform_mismatch']);
    expect(issue(F.vip, 'email')).toEqual(['transform_mismatch']);
    expect(issue(F.size, 'phone_e164')).toEqual(['transform_mismatch']);
    expect(issue(F.name, 'date')).toEqual(['transform_mismatch']);
    expect(issue(F.tags, 'first_name')).toEqual(['transform_mismatch']);
    expect(issue(F.amount, 'money')).toEqual([]);
    expect(issue(F.seen, 'date')).toEqual([]);
    expect(issue(F.due, 'dateTime')).toEqual([]);
    expect(issue(F.note, 'last_name')).toEqual([]);
    expect(issue(F.phone, 'phone_e164')).toEqual([]);
  });

  it('says missing_required for a required field no entry maps', () => {
    expect(check('contact', [{ source: F.name, target: 'firstname' }])).toEqual([
      { path: 'required.email', code: 'missing_required' },
    ]);
  });

  it('checks a prefixed target against the parent object and its required fields', () => {
    const deal: MappingEntry[] = [
      { source: F.name, target: 'title' },
      { source: F.email, target: 'contact.email' },
      { source: F.name, target: 'contact.firstname' },
      { source: F.size, target: 'value' },
      { source: F.note, target: 'contact.custom_note' },
    ];
    expect(check('deal', deal)).toEqual([]);
    // the parent's required field and the object's own are both asked for
    expect(check('deal', [{ source: F.size, target: 'value' }]).map((i) => i.path)).toEqual([
      'required.title',
      'required.contact.email',
    ]);
    // `value` is the deal's field, not the contact's: `contact.value` is unknown
    expect(check('deal', [...deal, { source: F.size, target: 'contact.value' }])).toEqual([
      { path: '5.target', code: 'unknown_target' },
    ]);
    // an unprefixed contact field is not a field of the deal
    expect(check('deal', [...deal, { source: F.phone, target: 'phone' }])).toEqual([
      { path: '5.target', code: 'unknown_target' },
    ]);
    // an object without a parent does not read a prefix
    expect(check('contact', [...ok, { source: F.phone, target: 'contact.phone' }])).toEqual([
      { path: '2.target', code: 'unknown_target' },
    ]);
  });

  it('says unknown_object for an object the adapter does not have', () => {
    expect(check('nothing', ok)).toEqual([{ path: 'object', code: 'unknown_object' }]);
  });
});

describe('applyMapping', () => {
  const one = (value: RecordRow['values'][string], entry: Omit<MappingEntry, 'target'>) =>
    apply({ [F.name]: value }, [{ ...entry, target: 't' }]).t;

  it('sends text, numbers and booleans as they are', () => {
    expect(
      apply({ [F.name]: '  Mary  ', [F.size]: 0, [F.vip]: false }, [
        { source: F.name, target: 'a' },
        { source: F.size, target: 'b' },
        { source: F.vip, target: 'c' },
      ]),
    ).toEqual({ a: 'Mary', b: 0, c: false });
    expect(apply({ [F.tags]: ['a', 'b'] }, [{ source: F.tags, target: 'a' }])).toEqual({
      a: 'a, b',
    });
  });

  it('reads system values', () => {
    const r = applyMapping(type, row({}), [
      { source: 'id', target: 'a' },
      { source: 'version', target: 'b' },
      { source: 'createdAt', target: 'c', transform: 'date' },
      { source: 'updatedAt', target: 'd', transform: 'dateTime' },
      { source: 'ownerId', target: 'e' },
    ]);
    expect(r.fields).toEqual({
      a: id(200),
      b: 3,
      c: '2026-01-02',
      d: '2026-02-03T04:05:06.000Z',
      e: id(300),
    });
  });

  it('leaves out an empty value and a record without an owner', () => {
    const r = applyMapping(type, row({ [F.name]: '   ', [F.note]: '' }, { ownerId: null }), [
      { source: F.name, target: 'a' },
      { source: F.note, target: 'b' },
      { source: F.email, target: 'c' },
      { source: 'ownerId', target: 'd' },
      { source: F.size, target: 'e', transform: 'number' },
    ]);
    expect(r.fields).toEqual({});
    expect(r.skipped).toEqual([]);
  });

  it('never sends a hidden field: the store left it out, so the target is left out', () => {
    expect(
      apply({ [F.name]: 'Mary' }, [
        { source: F.secret, target: 'a' },
        { source: F.name, target: 'b' },
      ]),
    ).toEqual({
      b: 'Mary',
    });
  });

  it('lists the sources the type does not have as skipped and sends nothing for them', () => {
    const r = applyMapping(type, row({ [F.name]: 'x' }), [
      { source: id(999), target: 'a' },
      { source: 'constructor', target: 'b' },
      { source: '__proto__', target: 'c' },
      { source: F.name, target: 'd' },
    ]);
    expect(r).toEqual({ fields: { d: 'x' }, skipped: [id(999), 'constructor', '__proto__'] });
  });

  it('lets the first entry for a target win, also over an empty first value', () => {
    expect(
      apply({ [F.name]: 'first', [F.note]: 'second' }, [
        { source: F.name, target: 'a' },
        { source: F.note, target: 'a' },
      ]),
    ).toEqual({ a: 'first' });
    // an empty first value leaves the target open for the next entry
    expect(
      apply({ [F.note]: 'second' }, [
        { source: F.name, target: 'a' },
        { source: F.note, target: 'a' },
      ]),
    ).toEqual({ a: 'second' });
  });

  it('cuts text at 10,000 characters', () => {
    const long = 'x'.repeat(MAX_FIELD_LENGTH + 500);
    const out = apply({ [F.note]: long }, [{ source: F.note, target: 'a' }]);
    expect((out.a as string).length).toBe(MAX_FIELD_LENGTH);
    // a character of two UTF-16 units across the limit is left out whole, never cut in half
    const emoji = `${'x'.repeat(MAX_FIELD_LENGTH - 1)}\u{1F600}y`;
    const cut = apply({ [F.note]: emoji }, [{ source: F.note, target: 'a' }]).a as string;
    expect(cut).toBe('x'.repeat(MAX_FIELD_LENGTH - 1));
    const fits = `${'x'.repeat(MAX_FIELD_LENGTH - 2)}\u{1F600}y`;
    expect(apply({ [F.note]: fits }, [{ source: F.note, target: 'a' }]).a).toBe(
      `${'x'.repeat(MAX_FIELD_LENGTH - 2)}\u{1F600}`,
    );
  });

  it('sends a target named like an Object.prototype member as an own field', () => {
    const out = apply({ [F.name]: 'Mary', [F.note]: 'second' }, [
      { source: F.name, target: '__proto__' },
      { source: F.note, target: '__proto__' },
      { source: F.name, target: 'constructor' },
    ]);
    expect(Object.hasOwn(out, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toEqual(['__proto__', 'constructor']);
    expect(JSON.stringify(out)).toBe('{"__proto__":"Mary","constructor":"Mary"}');
  });

  it('phone_e164: with +, without + and a country, without both, invalid', () => {
    const phone = (value: string, country?: string) =>
      apply({ [F.phone]: value }, [
        {
          source: F.phone,
          target: 't',
          transform: 'phone_e164',
          ...(country === undefined ? {} : { country }),
        },
      ]).t;
    expect(phone('+1 512 555 0199')).toBe('+15125550199');
    expect(phone('+1 (512) 555-0199', 'SE')).toBe('+15125550199');
    expect(phone('0046 70 123 45 67')).toBe('+46701234567');
    expect(phone('070-123 45 67', 'SE')).toBe('+46701234567');
    expect(phone('(512) 555-0199', 'US')).toBe('+15125550199');
    expect(phone('070-123 45 67')).toBeUndefined();
    expect(phone('not a number', 'SE')).toBeUndefined();
    expect(phone('12', 'SE')).toBeUndefined();
    expect(phone('+12', 'SE')).toBeUndefined();
  });

  it('email: lower case, an invalid address left out', () => {
    const email = (value: string) => one(value, { source: F.name, transform: 'email' });
    expect(email('  Mary@Example.COM ')).toBe('mary@example.com');
    expect(email('not an address')).toBeUndefined();
  });

  it('money: major units for 0, 2 and 3 digit currencies', () => {
    const money = (amount: number, currency: string, transform?: 'money') =>
      apply({ [F.amount]: { amount, currency } }, [
        { source: F.amount, target: 't', ...(transform === undefined ? {} : { transform }) },
      ]).t;
    expect(money(1050, 'EUR', 'money')).toBe(10.5);
    expect(money(1, 'EUR', 'money')).toBe(0.01);
    expect(money(-1050, 'EUR', 'money')).toBe(-10.5);
    expect(money(1050, 'JPY', 'money')).toBe(1050);
    expect(money(12345, 'KWD', 'money')).toBe(12.345);
    expect(money(0, 'USD', 'money')).toBe(0);
    // money without a transform is never sent as an object
    expect(money(1050, 'EUR')).toBe(10.5);
    expect(money(Number.MAX_SAFE_INTEGER, 'EUR', 'money')).toBe(90071992547409.91);
  });

  it('money: a value that is not money is left out', () => {
    const entry: MappingEntry[] = [{ source: F.amount, target: 't', transform: 'money' }];
    expect(apply({ [F.amount]: 'ten' as never }, entry)).toEqual({});
    expect(apply({ [F.amount]: { amount: 1.5, currency: 'EUR' } }, entry)).toEqual({});
    expect(apply({ [F.amount]: { amount: 100, currency: 'euro' } }, entry)).toEqual({});
  });

  it('date and dateTime: UTC forms', () => {
    const at = (source: string, value: string, transform: 'date' | 'dateTime') =>
      apply({ [source]: value }, [{ source, target: 't', transform }]).t;
    expect(at(F.due, '2026-03-04', 'date')).toBe('2026-03-04');
    expect(at(F.due, '2026-03-04', 'dateTime')).toBe('2026-03-04T00:00:00.000Z');
    expect(at(F.seen, '2026-03-04T23:30:00.000Z', 'date')).toBe('2026-03-04');
    expect(at(F.seen, '2026-03-04T23:30:00.000Z', 'dateTime')).toBe('2026-03-04T23:30:00.000Z');
    expect(at(F.seen, '2026-03-04T23:30:00+02:00', 'dateTime')).toBe('2026-03-04T21:30:00.000Z');
    expect(at(F.seen, '2026-03-04T23:30:00-05:00', 'date')).toBe('2026-03-05');
    expect(at(F.seen, 'garbage', 'date')).toBeUndefined();
  });

  it('number and boolean from text', () => {
    const t = (value: string, transform: 'number' | 'boolean') =>
      one(value, { source: F.name, transform });
    expect(t('12.5', 'number')).toBe(12.5);
    expect(t('abc', 'number')).toBeUndefined();
    expect(t('Yes', 'boolean')).toBe(true);
    expect(t('n', 'boolean')).toBe(false);
    expect(t('maybe', 'boolean')).toBeUndefined();
  });

  it('first_name and last_name split the source', () => {
    const name = (value: string, transform: 'first_name' | 'last_name') =>
      one(value, { source: F.name, transform });
    expect(name('Mary Ann  Smith', 'first_name')).toBe('Mary Ann');
    expect(name('Mary Ann  Smith', 'last_name')).toBe('Smith');
    expect(name('Cher', 'first_name')).toBe('Cher');
    expect(name('Cher', 'last_name')).toBeUndefined();
  });

  it('text transform gives the source as text', () => {
    expect(apply({ [F.size]: 7 }, [{ source: F.size, target: 't', transform: 'text' }])).toEqual({
      t: '7',
    });
  });
});

describe('splitName', () => {
  it('splits at the last space; one word is a first name', () => {
    expect(splitName('Mary Ann  Smith')).toEqual({ firstName: 'Mary Ann', lastName: 'Smith' });
    expect(splitName('Cher')).toEqual({ firstName: 'Cher', lastName: null });
    expect(splitName(null)).toEqual({ firstName: null, lastName: null });
    expect(splitName('   ')).toEqual({ firstName: null, lastName: null });
  });
});

describe('payloadHash', () => {
  it('is definitionHash: 64 hex characters, the same for the same fields in any order', () => {
    const hash = payloadHash({ a: 1, b: 'x' });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(definitionHash({ a: 1, b: 'x' }));
    expect(payloadHash({ b: 'x', a: 1 })).toBe(hash);
    expect(payloadHash({ a: 2, b: 'x' })).not.toBe(hash);
  });
});
