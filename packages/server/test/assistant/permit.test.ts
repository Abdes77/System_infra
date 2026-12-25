// What the user's own words allow to be saved unasked (docs/design/part-46.md D6): every sentence
// of the rules beside its nearest good case. The names are given by hand; how they are looked up is
// `resolve.test.ts`.
import { CURRENCY_CODES } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { permitCovers } from '../../src/assistant/decide.ts';
import {
  CURRENCY_SIGNS,
  type NameResult,
  nameKey,
  namesIn,
  type PermitAnswer,
  type PermitField,
  type PermitSchema,
  readPermit,
  typedParts,
} from '../../src/assistant/permit.ts';
import { assistantText, WORD_LANGUAGES } from '../../src/assistant/text.ts';

type Change = PermitAnswer['changes'][number];
type Named = Record<string, NameResult>;

const field = (id: string, type: PermitField['type'], more: Partial<PermitField> = {}) => ({
  id: `f-${id}`,
  names: [id[0]?.toUpperCase() + id.slice(1)],
  type,
  ...more,
});
const STATUS = field('status', 'choice', {
  names: ['Status', 'Läge'],
  options: [
    { id: 'o-lost', names: ['Lost', 'Förlorad'] },
    { id: 'o-won', names: ['Won', 'Vunnen'] },
    { id: 'o-hold1', names: ['On hold'] },
    { id: 'o-hold2', names: ['Paused', 'On hold'] },
    { id: 'o-same', names: ['Open', 'Open'] },
  ],
});
const COMPANY_FIELDS = [
  field('name', 'text'),
  STATUS,
  field('city', 'text'),
  field('note', 'longText'),
  field('employees', 'number'),
  field('budget', 'money'),
  field('since', 'date'),
  field('email', 'email'),
  field('website', 'url'),
  field('phone', 'phone'),
  field('owner', 'user'),
  field('parent', 'reference', { targetTypeId: 'company' }),
  field('partner', 'reference', { targetTypeId: 'secret' }),
  field('active', 'boolean'),
  field('tags', 'multiChoice', { options: [{ id: 't', names: ['Vip'] }] }),
  field('seen', 'dateTime'),
  field('team', 'orgUnit'),
  field('friends', 'multiReference', { targetTypeId: 'company' }),
  field('papers', 'attachment'),
  { id: 'f-alias1', names: ['Alias'], type: 'text' as const },
  { id: 'f-alias2', names: ['Alias'], type: 'text' as const },
];
const type = (id: string, names: string[], fields: PermitField[], rights = {}) => ({
  id,
  names,
  create: true,
  update: true,
  fields,
  ...rights,
});
const SCHEMA: PermitSchema = {
  types: [
    type('company', ['Company', 'Företag'], COMPANY_FIELDS, { label: 'f-name' }),
    type(
      'deal',
      ['Deal', 'Affär'],
      [field('name', 'text'), STATUS, field('company', 'reference', { targetTypeId: 'company' })],
      { label: 'f-name' },
    ),
    // May be read, not created or updated.
    type('invoice', ['Invoice', 'Faktura'], [STATUS], { create: false, update: false }),
  ],
};
/** The answer for every readable type; the types not named here have no such record. */
const called = (name: string, found: Named): [string, NameResult][] =>
  SCHEMA.types.map((t) => [nameKey(t.id, name), found[t.id] ?? { kind: 'none' }]);
const one = (id: string): NameResult => ({ kind: 'one', id });
const UNCLEAR: NameResult = { kind: 'unclear' };
const COMPANY_NAMES = ['Bosch', 'Acme AB', "O'Brien", 'Status', 'Please', 'C'];
const NEW_NAMES = ['Norr', 'Norr Oslo', 'Oslo', 'Bergen', 'Attic', 'Nord', 'Bo', 'Acme Nordic'];
const NAMES = new Map<string, NameResult>([
  ...NEW_NAMES.flatMap((name) => called(name, {})),
  ...called('Acme', { company: one('r-acme') }),
  ...COMPANY_NAMES.flatMap((name) => called(name, { company: one(`r-${name.toLowerCase()}`) })),
  ...called('Roof', { deal: one('r-roof') }),
  ...called('Bill 7', { invoice: one('r-bill') }),
  ...called('Shared', { company: one('r-s1'), deal: one('r-s2') }),
  ...called('Both', { company: one('r-b1'), invoice: one('r-b2') }),
  ...called('Twice', { company: UNCLEAR }),
  ...called('Doubt', { company: one('r-doubt'), invoice: UNCLEAR }),
  [nameKey('company', 'Partly'), one('r-partly')],
  [nameKey('person', 'Anna Berg'), one('u-anna')],
  [nameKey('person', 'Kim'), UNCLEAR],
  [nameKey('person', 'Nobody'), { kind: 'none' }],
]);
// Ids of records and people are UUIDs in the values.
const ACME_ID = '00000000-0000-7000-8000-00000000000a';
const ANNA_ID = '00000000-0000-7000-8000-00000000000b';
NAMES.set(nameKey('company', 'Acme'), one(ACME_ID));
NAMES.set(nameKey('person', 'Anna Berg'), one(ANNA_ID));

const OPEN = { typeId: 'company', recordId: 'r-bosch' };
const read = (typed: string | string[], changes: Change[], place = {}) =>
  readPermit({ changes }, { typed: [typed].flat(), place, schema: SCHEMA, names: NAMES });
const set = (values: Record<string, string>, more: Partial<Change> = {}): Change => ({
  kind: 'update',
  record: 'Acme',
  ...more,
  values: Object.entries(values).map(([name, piece]) => ({ field: `f-${name}`, piece })),
});
const LOST = { status: 'Lost' };
const TO_LOST = [{ fieldId: 'f-status', value: 'o-lost' }];
const saved = (typeId: string, recordId: string, values: unknown = TO_LOST) => ({
  source: 'words',
  changes: [{ kind: 'update', typeId, recordId, values, used: false }],
});
const ACME_LOST = saved('company', ACME_ID);
const create = (typeName: string | undefined, values: Record<string, string>): Change => ({
  ...set(values),
  kind: 'create',
  record: undefined,
  type: typeName,
});

describe('a permit', () => {
  it('holds the change the words name, and an answer of another form holds none', () => {
    expect(read("set Acme's status to Lost", [set(LOST)])).toEqual(ACME_LOST);
    const opts = { typed: ['Acme Lost'], place: {}, schema: SCHEMA, names: NAMES };
    for (const answer of [null, 'yes', {}, { changes: [{ kind: 'remove', values: [] }] }]) {
      expect(readPermit(answer, opts)).toBeNull();
      expect(namesIn(answer, opts)).toEqual([]);
    }
    const many = Array.from({ length: 11 }, () => set(LOST));
    expect(readPermit({ changes: many }, opts)).toBeNull();
  });

  // The words of a dropped change are left over, and nobody knows what they say.
  it('is null for one bad piece, whatever else the message holds', () => {
    const text = "set Acme's status to Lost and city to Oslo, set Roof's status to Won";
    const good = set({ status: 'Won' }, { record: 'Roof' });
    const bad = set({ ...LOST, city: 'Bergen' });
    expect(read(text, [bad, good])).toBeNull();
    expect(read(text, [good])).toBeNull();
    expect(read(text, [bad])).toBeNull();
    expect(read(text, [set({ ...LOST, city: 'Oslo' }), good])?.changes).toHaveLength(2);
  });

  it('covers exactly the save it names', () => {
    const permit = read("set Acme's status to Lost", [set(LOST)]);
    const change = { kind: 'update' as const, typeId: 'company', recordId: ACME_ID };
    expect(permitCovers(permit, { ...change, values: TO_LOST })).toBe(0);
    expect(permitCovers(permit, { ...change, recordId: 'r-bosch', values: TO_LOST })).toBeNull();
  });

  it('is null without a change left, and holds no change without a value', () => {
    expect(read('set Acme', [set({})])).toBeNull();
    expect(read('set Acme', [])).toBeNull();
  });
});

describe('1. the pieces stand in the message', () => {
  it('needs a typed part', () => {
    expect(read([], [set(LOST)])).toBeNull();
    expect(read(['', '  '], [set(LOST)])).toBeNull();
    expect(read(['', "set Acme's status to Lost"], [set(LOST)])).toEqual(ACME_LOST);
  });

  it('reads 1,000 characters in all and not 1,001', () => {
    const text = "set Acme's status to Lost";
    const rest = 1000 - text.length;
    expect(read([text, ','.repeat(rest)], [set(LOST)])).toEqual(ACME_LOST);
    expect(read([text, ','.repeat(rest + 1)], [set(LOST)])).toBeNull();
    expect(read(text + ' '.repeat(rest + 1), [set(LOST)])).toBeNull();
  });

  it('takes a piece literally', () => {
    expect(
      read("set acme's status to lost", [set({ status: 'lost' }, { record: 'acme' })]),
    ).toEqual(ACME_LOST);
    expect(read("set acme's status to Lost", [set(LOST)])).toBeNull();
    expect(read("set Acme's status to lost", [set(LOST)])).toBeNull();
    expect(read('create compаny Norr', [create('company', { name: 'Norr' })])).toBeNull();
    expect(read('create company Norr', [create('company', { name: 'Norr' })])).not.toBeNull();
    expect(read('set Acme to Lost', [set({ ...LOST, note: '' })])).toBeNull();
  });

  it('does not join two typed parts', () => {
    const change = [set({ city: 'New York' })];
    expect(read(["set Acme's city to New", 'York'], change)).toBeNull();
    // Between two parts stands text the user did not type: what it says of the change is not known.
    expect(read(["set Acme's city", 'to New York'], change)).toBeNull();
    expect(read(['Please,', "set Acme's city to New York"], change)).not.toBeNull();
    expect(read(["set Acme's city to New ", ' York'], change)).toBeNull();
  });

  it.each([
    ['Bosch', 'Bo'],
    ['Bo-Anders', 'Bo'],
    ['Turbo', 'bo'],
    ['Bo\u0308', 'Bo'],
    ['Bo\u200bsch', 'Bo'],
    ['Bo\ufeffsch', 'Bo'],
    ['x\u200bBo', 'Bo'],
    ['Bo_2', 'Bo'],
    ['C++', 'C'],
    ["O'Brien", 'Brien'],
    ['acme.example', 'acme'],
  ])('takes whole words: "%s" does not hold "%s"', (word, piece) => {
    expect(read(`set Acme's city to ${word}`, [set({ city: piece })])).toBeNull();
    for (const text of [`${piece}`, `"${piece}"`, `(${piece}).`, `${piece}, please`]) {
      expect(read(`set Acme's city to ${text}`, [set({ city: piece })]), text).not.toBeNull();
    }
  });

  it('takes a record name as whole words, with or without the s of possession', () => {
    const change = [set(LOST, { record: 'C' })];
    expect(read("set C's status to Lost", change)).toEqual(saved('company', 'r-c'));
    expect(read('set C’s status to Lost', change)).toEqual(saved('company', 'r-c'));
    expect(read('set status of C to Lost', change)).toEqual(saved('company', 'r-c'));
    expect(read('set C++ to Lost', change)).toBeNull();
    expect(read("set C'svensson to Lost", change)).toBeNull();
    expect(read("set Acme's city to Oslo's", [set({ city: 'Oslo' })])).toBeNull();
  });

  it('uses a word of the message for one piece of a change only', () => {
    expect(read('create company Norr', [create('company', { name: 'Norr', city: 'Norr' })])).toBe(
      null,
    );
    expect(read('set Acme to Lost', [set({ ...LOST, note: 'Acme' })])).toBeNull();
    expect(read('set Acme to Lost, note Acme', [set({ ...LOST, note: 'Acme' })])).not.toBeNull();
    const nested = create('company', { name: 'Norr Oslo', city: 'Oslo' });
    expect(read('create company Norr Oslo', [nested])).toBeNull();
    expect(read('create company Norr Oslo, city Oslo', [nested])).not.toBeNull();
  });
});

describe('2. the type', () => {
  it('stands in the message and is a name of one type, in any language', () => {
    const norr = { name: 'Norr' };
    const made = [{ fieldId: 'f-name', value: 'Norr' }];
    const company = {
      source: 'words',
      changes: [{ kind: 'create', typeId: 'company', values: made, used: false }],
    };
    expect(read('create company Norr', [create('company', norr)])).toEqual(company);
    expect(read('skapa företag Norr', [create('företag', norr)])).toEqual(company);
    expect(read('skapa företag Norr', [create('Company', norr)])).toBeNull();
    expect(read('create firm Norr', [create('firm', norr)])).toBeNull();
    expect(read('create Norr', [create('company', norr)])).toBeNull();

    const twins = { types: [...SCHEMA.types, type('other', ['Firma', 'company'], COMPANY_FIELDS)] };
    const opts = { typed: ['create company Norr'], place: {}, schema: twins, names: NAMES };
    expect(readPermit({ changes: [create('company', norr)] }, opts)).toBeNull();
  });

  it('is needed for a create, which names no record, and must be one the user may create', () => {
    const norr = { name: 'Norr' };
    expect(read('create Norr', [create(undefined, norr)])).toBeNull();
    const text = 'create company Norr';
    expect(read(text, [create('company', norr)])).not.toBeNull();
    expect(read(text, [{ ...create('company', norr), record: 'Bosch' }])).toBeNull();
    expect(read('create invoice Lost', [create('invoice', LOST)])).toBeNull();
    expect(read('create deal Lost', [create('deal', LOST)])).not.toBeNull();
  });

  it('may be left out for a record that is the only one of its name in all types', () => {
    const named = (record: string) => read(`set ${record} to Lost`, [set(LOST, { record })]);
    expect(named('Acme')).toEqual(ACME_LOST);
    expect(named('Roof')).toEqual(saved('deal', 'r-roof'));
    expect(named('Shared')).toBeNull();
    expect(named('Unknown')).toBeNull();
    // Unclear, or without an answer, in a type that would not even be the one.
    expect(named('Doubt')).toBeNull();
    expect(named('Partly')).toBeNull();
    // The second one is of a type the user may only read.
    expect(named('Both')).toBeNull();
    // With the type the words say which.
    const typed = [set(LOST, { record: 'Shared', type: 'deal' })];
    expect(read('set deal Shared to Lost', typed)).toEqual(saved('deal', 'r-s2'));
  });

  it('must be one the user may update', () => {
    expect(read('set Bill 7 to Lost', [set(LOST, { record: 'Bill 7' })])).toBeNull();
    const typed = set(LOST, { record: 'Bill 7', type: 'invoice' });
    expect(read('set invoice Bill 7 to Lost', [typed])).toBeNull();
    const place = { typeId: 'invoice', recordId: 'r-bill' };
    expect(read('set this to Lost', [set(LOST, { record: 'this' })], place)).toBeNull();
    expect(read('set this to Lost', [set(LOST, { record: 'this' })], OPEN)).not.toBeNull();
  });

  it('is not left out when the message names a type', () => {
    const typed = set(LOST, { type: 'company' });
    expect(read('set company Acme to Lost', [set(LOST)])).toBeNull();
    expect(read('sätt företag Acme to Lost', [set(LOST)])).toBeNull();
    expect(read('set COMPANY Acme to Lost', [set(LOST)])).toBeNull();
    expect(read('set com\u200bpany Acme to Lost', [set(LOST)])).toBeNull();
    expect(read('set company Acme to Lost', [typed])).toEqual(ACME_LOST);
  });

  it('is not another one than that of the record found', () => {
    expect(read('set deal Acme to Lost', [set(LOST)])).toBeNull();
    expect(read('set deal Acme to Lost', [set(LOST, { type: 'deal' })])).toBeNull();
    const made = create('deal', { name: 'Attic' });
    // The model gave the type "deal", for the other change.
    expect(read('set Acme to Lost, create deal Attic', [set(LOST), made])).toBeNull();
    const roof = set(LOST, { record: 'Roof' });
    expect(read('set Roof to Lost, create deal Attic', [roof, made])?.changes).toHaveLength(2);
  });

  it('leaves out no type in the message, but a field may be called like one', () => {
    const attic = create('deal', { name: 'Attic', company: 'Acme' });
    expect(read('create deal Attic with company Acme', [attic])).not.toBeNull();
    const short = create('deal', { name: 'Attic' });
    expect(read('create deal Attic with company Acme', [short])).toBeNull();
    // A value that is a name of a type.
    expect(read("set Acme's city to Deal", [set({ city: 'Deal' })])).toBeNull();
    expect(read("set Acme's city to Dealey", [set({ city: 'Dealey' })])).not.toBeNull();
  });

  it('takes the longer of two names of types', () => {
    const person = type('person', ['Company contact'], [field('name', 'text')], {
      label: 'f-name',
    });
    const schema = { types: [...SCHEMA.types, person] };
    const names = new Map([...NAMES, [nameKey('person', 'Bo'), { kind: 'none' } as const]]);
    const opts = { typed: ['create company contact Bo'], place: {}, schema, names };
    const from = (name: string) =>
      readPermit({ changes: [create(name, { name: 'Bo' })] }, opts)?.changes[0]?.typeId;
    expect(from('company contact')).toBe('person');
    expect(from('company')).toBeUndefined();
  });
});

describe('3. the record', () => {
  it('is exactly one with that name, case and outer spaces aside', () => {
    const named = (record: string, text = `set company ${record} to Lost`) =>
      read(text, [set(LOST, { record, type: 'company' })]);
    expect(named('Acme')).toEqual(ACME_LOST);
    expect(named('ACME')).toEqual(ACME_LOST);
    expect(named(' Acme ', 'set company Acme to Lost')).toEqual(ACME_LOST);
    expect(named('Acme AB')).toEqual(saved('company', 'r-acme ab'));
    expect(named('Acm')).toBeNull();
    expect(named('Twice')).toBeNull();
    expect(named('Nothing')).toBeNull();
    expect(
      read('set company to Lost', [{ ...set(LOST), record: undefined, type: 'company' }]),
    ).toBe(null);
  });

  it('is not a word that names a field, or a filler', () => {
    const named = (record: string, text: string) => read(text, [set(LOST, { record })]);
    expect(named('status', 'set status to Lost')).toBeNull();
    expect(named('please', 'please set to Lost')).toBeNull();
    expect(named('Bosch', 'set Bosch to Lost')).not.toBeNull();
  });

  const open = (text: string, values = LOST as Record<string, string>, more = {}, place = OPEN) =>
    read(text, [set(values, { record: 'this', ...more })], place);
  const BOSCH_LOST = saved('company', 'r-bosch');

  // Clause 5.7 of docs/contracts/permissions.md: the record too stands in the message. Bosch is
  // open, and "set status to Lost" may be an answer about Acme.
  it('F-42: is not the open one for "set status to Lost", which names no record', () => {
    expect(open('set status to Lost')).toBeNull();
    expect(open('Please, set the status to Lost.')).toBeNull();
    expect(open('Lost')).toBeNull();
    expect(open('Can you set status to Lost? Thanks')).toBeNull();
    expect(open('set the status of this to Lost')).toEqual(BOSCH_LOST);
    expect(open('Can you set this to Lost? Thanks')).toBeNull();
    expect(open('Please set this to Lost. Thank you!')).toEqual(BOSCH_LOST);
    expect(open('set this to Lost', LOST, {}, {} as typeof OPEN)).toBeNull();
    expect(open('set this to Lost', LOST, {}, { typeId: 'company' } as typeof OPEN)).toBeNull();
    expect(open('set this to Lost', LOST, {}, { ...OPEN, typeId: 'hidden' })).toBeNull();
  });

  it('F-42: is not the open one for a "this" beside the name of another record', () => {
    expect(open('set Acme to Lost because of this')).toBeNull();
    expect(open('Do this: set Acme to Lost')).toBeNull();
    expect(open('Acme to Lost, see this')).toBeNull();
    expect(open('set this to Lost, Anna said so')).toBeNull();
    // Nor does another change explain that name.
    const both = [set(LOST, { record: 'this' }), set(LOST)];
    expect(read('set Acme to Lost because of this', both, OPEN)).toBeNull();
    expect(open('Mark this as Lost')).toEqual(BOSCH_LOST);
  });

  it('is never the open one while a word is left over: Bosch is open, the words say Acme', () => {
    expect(open("set Acme's status to Lost")).toBeNull();
    expect(open('set Acme to Lost')).toBeNull();
    expect(open('do not set status to Lost')).toBeNull();
    expect(open('set status to Lost ✅')).toBeNull();
    expect(read("set Acme's status to Lost", [set(LOST)], OPEN)).toEqual(ACME_LOST);
    // The other change of the answer explains no word for this one.
    const both = [set(LOST, { record: 'this' }), set(LOST)];
    expect(read("set Acme's status to Lost", both, OPEN)).toEqual(ACME_LOST);
  });

  it('is not the open one when the left word is passed off as a value', () => {
    expect(open("set Acme's status to Lost", { ...LOST, note: 'Acme' })).toBeNull();
    expect(open('set Acme status to Lost', { ...LOST, note: 'Acme' })).toBeNull();
    expect(open('set Acme status to Lost', { ...LOST, parent: 'Acme' })).toBeNull();
    expect(open('set this to Lost and note to Acme', { ...LOST, note: 'Acme' })).not.toBeNull();
    expect(open('set note to Oslo', { note: 'note' })).toBeNull();
  });

  it('is not the open one when the left word is a name that is spelled like a filler', () => {
    expect(open('set status for Mark to Lost')).toBeNull();
    expect(open('set status for mark to Lost')).toBeNull();
    expect(open("set Can's status to Lost")).toBeNull();
    expect(open('set status for Can to Lost')).toBeNull();
    expect(open('set the status, Can to Lost')).toBeNull();
    expect(open("can's status to Lost")).toBeNull();
    expect(open("set this company's status, Can, to Lost", LOST, { type: 'company' })).toBeNull();
    expect(open('Update the status of this to Lost')).toEqual(BOSCH_LOST);
  });

  it('is the open one for a word for "this"', () => {
    expect(open('mark this as Lost')).toEqual(BOSCH_LOST);
    expect(open('mark THIS as Lost')).toEqual(BOSCH_LOST);
    expect(open('mark it as Lost')).toBeNull();
    expect(open('mark this as Lost because they went away')).toBeNull();
    expect(open('mark thistle as Lost')).toBeNull();
    // "this" of another word, or as the value itself.
    expect(open("this week set Acme's status to Lost")).toBeNull();
    expect(
      open("set Acme's status to Lost and note to this", { ...LOST, note: 'this' }),
    ).toBeNull();
  });

  it('is the open one only with its own type', () => {
    expect(open("set this company's status to Lost", LOST, { type: 'company' })).toEqual(
      BOSCH_LOST,
    );
    expect(open("set this company's status to Lost")).toBeNull();
    expect(open("set this deal's status to Lost", LOST, { type: 'deal' })).toBeNull();
  });
});

/** The value a piece gets on Acme, or undefined when the change is dropped. */
const valueOn = (name: string, piece: string, text = `set Acme's ${name} to ${piece}`) =>
  read(text, [set({ [name]: piece })])?.changes[0]?.values[0]?.value;

describe('4. the values', () => {
  it('go to a writable field, by its id or a name only it has', () => {
    const to = (name: string) =>
      read('set Acme to Lost', [{ ...set({}), values: [{ field: name, piece: 'Lost' }] }]);
    for (const name of ['f-status', 'Status', 'status', 'Läge'])
      expect(to(name)).toEqual(ACME_LOST);
    for (const name of ['f-amount', 'Amount', '', 'Alias']) expect(to(name), name).toBeNull();
    // Two fields are called "Alias": the words do not say which, whatever id the model gives.
    const alias = [{ ...set({}), values: [{ field: 'f-alias1', piece: 'Nord' }] }];
    expect(read("set Acme's alias to Nord", alias)).toBeNull();
  });

  it('go to a field once', () => {
    const values = [
      { field: 'f-city', piece: 'Oslo' },
      { field: 'City', piece: 'Bergen' },
    ];
    const text = "set Acme's city to Oslo, Bergen";
    expect(read(text, [{ ...set({}), values }])).toBeNull();
    // Oslo or Bergen: the message does not say which.
    expect(read(text, [{ ...set({}), values: values.slice(0, 1) }])).toBeNull();
    expect(
      read("set Acme's city to Oslo", [{ ...set({}), values: values.slice(0, 1) }]),
    ).not.toBeNull();
    const made = { ...create('company', {}), values };
    expect(read('create company in Oslo, Bergen', [made])).toBeNull();
    // "in Oslo" is not what it is called, and says no field.
    expect(read('create company in Oslo', [create('company', { city: 'Oslo' })])).toBeNull();
    expect(read('create company in Oslo', [create('company', { name: 'Oslo' })])).toBeNull();
    expect(read('create company Oslo', [create('company', { city: 'Oslo' })])).toBeNull();
    expect(read('create company with city Oslo', [create('company', { city: 'Oslo' })])).not.toBe(
      null,
    );
  });

  it('are text as it stands', () => {
    expect(valueOn('city', 'new  York')).toBe('new  York');
    expect(valueOn('note', 'Call them.\nThen write')).toBe('Call them.\nThen write');
    // One line holds no second one.
    expect(valueOn('city', 'Oslo\nNorway')).toBeUndefined();
  });

  it('are the label of exactly one option', () => {
    expect(valueOn('status', 'Lost')).toBe('o-lost');
    expect(valueOn('status', 'förlorad')).toBe('o-lost');
    expect(valueOn('status', 'Open')).toBe('o-same');
    expect(valueOn('status', 'Paused')).toBe('o-hold2');
    expect(valueOn('status', 'On hold')).toBeUndefined();
    expect(valueOn('status', 'Los')).toBeUndefined();
    expect(valueOn('status', 'o-lost')).toBeUndefined();
  });

  it('are a record or person whose name is one', () => {
    const roof = (piece: string) =>
      read(`create deal Attic with company ${piece}`, [
        create('deal', { name: 'Attic', company: piece }),
      ])?.changes[0]?.values[1]?.value;
    expect(roof('Acme')).toBe(ACME_ID);
    expect(roof('Twice')).toBeUndefined();
    expect(roof('Nothing')).toBeUndefined();
    expect(valueOn('partner', 'Acme', 'set Acme partner Acme')).toBeUndefined();
    expect(valueOn('owner', 'Anna Berg')).toBe(ANNA_ID);
    expect(valueOn('owner', 'Kim')).toBeUndefined();
    expect(valueOn('owner', 'Nobody')).toBeUndefined();
    expect(valueOn('owner', 'Anna')).toBeUndefined();
  });

  it('are a date only as YYYY-MM-DD', () => {
    expect(valueOn('since', '2026-12-23')).toBe('2026-12-23');
    for (const no of ['2026-02-30', '23/12/2026', '2026-12-3', 'tomorrow', '20261223']) {
      expect(valueOn('since', no), no).toBeUndefined();
    }
    for (const text of ['12026-12-23', '2026-12-234', '2026-12-23T10:00', '2026-12-23-01']) {
      expect(valueOn('since', '2026-12-23', `set Acme since ${text}`), text).toBeUndefined();
    }
  });

  it('are an email, address or telephone number as the record store takes them, and whole', () => {
    expect(valueOn('email', 'Ann@Acme.example')).toBe('ann@acme.example');
    expect(valueOn('email', 'ann.example')).toBeUndefined();
    expect(valueOn('email', 'ann@a.example', 'set Acme email mary.ann@a.example')).toBeUndefined();
    expect(valueOn('email', 'ann@a.co', 'set Acme email ann@a.co.example')).toBeUndefined();
    expect(valueOn('website', 'https://acme.example')).toBe('https://acme.example');
    expect(valueOn('website', 'acme.example')).toBeUndefined();
    const longer = 'set Acme website https://acme.example/a';
    expect(valueOn('website', 'https://acme.example', longer)).toBeUndefined();
    expect(valueOn('phone', '+46 70-123 45 67')).toBe('+46701234567');
    expect(valueOn('phone', '12')).toBeUndefined();
    for (const text of ['+46701234567', '0 46701234567', '46701234567 89', '(0) 46701234567']) {
      expect(valueOn('phone', '46701234567', `set Acme phone ${text}`), text).toBeUndefined();
    }
    // Brackets and points do not end a number that goes on.
    expect(valueOn('phone', '70) 1234567', 'set Acme phone +46 (70) 1234567')).toBeUndefined();
    expect(valueOn('phone', '070 123', 'set Acme phone 070 123. 45 67')).toBeUndefined();
    expect(valueOn('phone', '(070) 1234567', 'set Acme phone (070) 1234567.')).toBe('0701234567');
  });

  it('are of no other type', () => {
    const no = { active: 'true', tags: 'Vip', seen: '2026-12-23T10:00Z', team: 'Sales' };
    for (const [name, piece] of Object.entries({ ...no, friends: 'Acme', papers: 'Acme' })) {
      expect(valueOn(name, piece, `set Acme ${name} ${piece}`), name).toBeUndefined();
      expect(valueOn('note', piece, `set Acme note ${piece}`), name).toBe(piece);
    }
  });
});

describe('5. numbers and money', () => {
  const employees = (text: string, piece = '5') =>
    valueOn('employees', piece, `set Acme's employees to ${text}`);
  /** The value when the message goes on with another field, which the model gives too. */
  const withCity = (name: string, piece: string) =>
    read(`set Acme's ${name} to ${piece} and city to Oslo`, [set({ [name]: piece, city: 'Oslo' })])
      ?.changes[0]?.values[0]?.value;

  it.each([
    ['5', 5],
    ['0', 0],
    ['-5', -5],
    ['5.5', 5.5],
    ['5,25', 5.25],
    ['0.125', 0.125],
    ['1234.567', 1234.567],
    ['5000', 5000],
  ])('reads %s', (piece, value) => {
    expect(employees(piece, piece)).toBe(value);
  });

  it.each([
    '50',
    '-5',
    '5.5',
    '5,000',
    '5%',
    '5kg',
    '5 000',
    '12 5',
    '15',
    '+5',
    "5'000",
    '1.5',
    '5.',
  ])('does not find "5" in "%s"', (text) => {
    expect(employees(text)).toBeUndefined();
    expect(withCity('employees', '5')).toBe(5);
  });

  it.each([
    [
      'a sign, percent or currency across a space',
      ['- 5', '– 5', '5 %', '5 €', '$ 5', '5 SEK', 'EUR 5'],
    ],
    ['a minus in words', ['minus 5', 'Negative 5']],
    [
      'another group',
      ['5 - 6', '5 \u0660\u0660\u0660', '5\u00a0000', '5\u200b000', '5/6', '(5)', '#5'],
    ],
    ['a word that changes it', ['5 million', '5 kg', '5 (million)', '5 and a half']],
  ])('does not find "5" beside %s', (_, texts) => {
    for (const text of texts) expect(employees(text), text).toBeUndefined();
    for (const text of ['5', '5 please', ': 5']) {
      expect(employees(text), text).toBe(5);
    }
  });

  it.each([
    '1,000',
    '1.000',
    '12,500',
    '1 000',
    '1,000,000',
    '007',
    '٥',
    '５',
    '1e3',
    '0x1F',
    'five',
  ])('has no reading, or more than one, for %s', (piece) => {
    expect(employees(piece, piece)).toBeUndefined();
  });

  it('keeps no number that would be rounded', () => {
    expect(employees('123456789012345', '123456789012345')).toBe(123456789012345);
    expect(employees('9007199254740993', '9007199254740993')).toBeUndefined();
    expect(employees('0.1234567890123456', '0.1234567890123456')).toBeUndefined();
  });

  const budget = (piece: string, text = piece) =>
    valueOn('budget', piece, `set Acme's budget to ${text}`);

  it.each([
    ['5000 SEK', 500_000, 'SEK'],
    ['SEK 5000', 500_000, 'SEK'],
    ['5000SEK', 500_000, 'SEK'],
    ['€12.50', 1250, 'EUR'],
    ['12,5 €', 1250, 'EUR'],
    ['-3 EUR', -300, 'EUR'],
    ['500 JPY', 500, 'JPY'],
    ['1.25 KWD', 1250, 'KWD'],
  ])('reads %s', (piece, amount, currency) => {
    expect(budget(piece)).toEqual({ amount, currency });
    expect(withCity('budget', piece)).toEqual({ amount, currency });
  });

  it.each([
    ['without a currency', ['5000', '5.50']],
    ['with a sign or word of several', ['$5', '5 $', '£5', '¥5', '5000 kr', '5000 kronor']],
    ['with a currency nobody has', ['5 ABC', 'XXX 5', '5 sek']],
    ['with two', ['SEK 5 EUR', '€5 €']],
    ['with more decimals than it has', ['5.555 SEK', '5.5555 SEK', '500.5 JPY', '1.2345 KWD']],
    ['with two readings', ['1,000 SEK', '1.000 SEK', '€1.500', '1.500 KWD', '1 000 SEK']],
    ['too large', ['90071992547409930 SEK']],
  ])('drops an amount %s', (_, pieces) => {
    for (const piece of pieces) expect(budget(piece), piece).toBeUndefined();
  });

  it('drops an amount that touches more in the message', () => {
    for (const text of ['-€5', '€50', '€5.5', '€5 000', '10 €5', '€5 million', '€5 SEK', 'US€5']) {
      expect(budget('€5', text), text).toBeUndefined();
    }
    for (const text of [
      '15 SEK',
      '-5 SEK',
      '1 5 SEK',
      '1.5 SEK',
      '5 SEK 50',
      '5 SEK EUR',
      '5 SEKEL',
      'EUR 5 SEK',
    ]) {
      expect(budget('5 SEK', text), text).toBeUndefined();
    }
    expect(budget('5 SEK', '5 SEK.')).toEqual({ amount: 500, currency: 'SEK' });
  });

  it('knows only signs that stand for one currency', () => {
    const signs = new Map<string, string[]>();
    for (const code of CURRENCY_CODES) {
      const parts = new Intl.NumberFormat('en', {
        style: 'currency',
        currency: code,
        currencyDisplay: 'narrowSymbol',
      }).formatToParts(1);
      const sign = parts.find((p) => p.type === 'currency')?.value ?? '';
      signs.set(sign, [...(signs.get(sign) ?? []), code]);
    }
    for (const [sign, code] of Object.entries(CURRENCY_SIGNS)) {
      expect(signs.get(sign), sign).toEqual([code]);
      expect(budget(`${sign}5`), sign).toMatchObject({ currency: code });
    }
  });
});

describe('several changes', () => {
  it('make each record once, however often the model lists it', () => {
    const norr = create('company', { name: 'Norr' });
    const text = 'create company Norr';
    expect(read(text, [norr])?.changes).toHaveLength(1);
    expect(read(text, Array(10).fill(norr))).toBeNull();
    const whole = create('company', { name: 'Norr', city: 'Oslo' });
    expect(read('create company Norr with city Oslo', [whole])?.changes).toHaveLength(1);
    expect(read('create company Norr with city Oslo', [norr])).toBeNull();
    expect(read('create company Norr with city Oslo', [norr, whole])).toBeNull();
    const two = [norr, create('company', { name: 'Nord' })];
    expect(read('create company Norr and Nord', two)?.changes).toHaveLength(2);
  });

  it('may share a value between records, not a field of one record', () => {
    const text = 'set Acme and Bosch to Lost';
    const bosch = set(LOST, { record: 'Bosch' });
    expect(read(text, [set(LOST), bosch])?.changes).toHaveLength(2);
    const own = 'set Acme to Lost, city Oslo';
    expect(read(own, [set(LOST), set({ city: 'Oslo' })])?.changes).toHaveLength(2);
    expect(read(text, [set(LOST), set(LOST), bosch])).toBeNull();
    const open = set(LOST, { record: 'this' });
    const here = { typeId: 'company', recordId: ACME_ID };
    expect(read('set this to Lost, set Acme to Lost', [open, set(LOST)], here)).toBeNull();
  });
});

describe('the words of several changes together', () => {
  const text = "set Acme's status to Lost";
  it('give a value to one field of a record, also when the fields stand in two changes', () => {
    expect(read(text, [set(LOST), set({ note: 'Lost' })])).toBeNull();
    expect(read(text, [set({ alias1: 'Lost' }), set({ alias2: 'Lost' })])).toBeNull();
    expect(read(`${text}, note Lost`, [set(LOST), set({ note: 'Lost' })])?.changes).toHaveLength(2);
  });

  it('give no value to a new record and to one that is there', () => {
    const attic = create('deal', { name: 'Attic' });
    const roof = (name: string) => set({ name }, { record: 'Roof' });
    const words = 'create deal Attic, set Roof name to';
    expect(read(`${words} Nord`, [attic, roof('Attic')])).toBeNull();
    expect(read(`${words} Nord`, [attic, roof('Nord')])?.changes).toHaveLength(2);
    expect(read(`${words} Attic`, [attic, roof('Attic')])?.changes).toHaveLength(2);
  });

  it('are not the name of a record in one and a value in another', () => {
    const bosch = set(LOST, { record: 'Bosch' });
    const words = 'set Acme and Bosch to Lost';
    expect(read(words, [bosch, set({ name: 'Bosch' })])).toBeNull();
    expect(read(`${words}, name Bosch`, [bosch, set({ name: 'Bosch' })])?.changes).toHaveLength(2);
    // One value for records of two types.
    const roof = set(LOST, { record: 'Roof' });
    expect(read('set Acme and Roof to Lost', [set(LOST), roof])?.changes).toHaveLength(2);
  });

  it('name no type that only a change without a hold in the message gives', () => {
    const words = "set deal Acme's company to Bosch";
    const renamed = set({ name: 'Bosch' }, { type: 'company' });
    expect(read(words, [renamed])).toBeNull();
    expect(read(words, [set({}, { type: 'deal' }), renamed])).toBeNull();
    expect(read(words, [set({ name: 'Nord' }, { type: 'deal' }), renamed])).toBeNull();
    // There is no deal "Acme": the change is dropped, and its value is not free for another.
    expect(read(words, [set({ company: 'Bosch' }, { type: 'deal' }), renamed])).toBeNull();
    const both = [set(LOST, { type: 'company' }), create('deal', { name: 'Attic' })];
    expect(read('set company Acme to Lost, create deal Attic', both)?.changes).toHaveLength(2);
  });
});

// Found by the review of the whole track (TAS8S11r): what the pieces alone let through.
describe('a name is whole', () => {
  it('F-41: the record is not the beginning or the end of the longer name in the message', () => {
    for (const text of [
      "set Acme Nordic's status to Lost",
      'set Acme Nordic to Lost',
      'set Nordic Acme to Lost',
      "set Nordic's Acme to Lost",
      'set Acme & Partners to Lost',
      'set Acme and Partners to Lost',
      "set Acme's Bakery to Lost",
      'set Acme, Inc. to Lost',
      'set Acme 2 to Lost',
      'set Acme deals to Lost',
      'set Acme النور to Lost',
      'please close Acme as Lost',
      'Hello. Set the status of Acme to Lost. Then call Bo',
    ]) {
      expect(read(text, [set(LOST)]), text).toBeNull();
    }
    for (const text of [
      'set Acme to Lost',
      'Mark Acme as Lost',
      'set "Acme" to Lost',
      'Please: set the status of Acme to Lost. Thanks!',
      'set Acme, please, to Lost',
    ]) {
      expect(read(text, [set(LOST)]), text).toEqual(ACME_LOST);
    }
  });

  it('F-41: two names of two changes are not one name, unless nothing stands between them', () => {
    const both = [set(LOST), set(LOST, { record: 'Bosch' })];
    expect(read('set Acme and Bosch to Lost', both)?.changes).toHaveLength(2);
    expect(read('set Acme, Bosch to Lost', both)?.changes).toHaveLength(2);
    expect(read('set Acme Bosch to Lost', both)).toBeNull();
  });

  it('F-41: a linked record, a person and a text are not cut either', () => {
    const roof = { record: 'Roof', type: 'deal' };
    const linked = [set({ company: 'Acme' }, roof)];
    expect(read("set deal Roof's company to Acme Nordic", linked)).toBeNull();
    expect(read("set deal Roof's company to Acme", linked)).not.toBeNull();
    expect(valueOn('owner', 'Anna Berg', "set Acme's owner to Anna Berg Lind")).toBeUndefined();
    expect(valueOn('owner', 'Anna Berg', "set Acme's owner to Eva Anna Berg")).toBeUndefined();
    expect(valueOn('city', 'New', "set Acme's city to New York")).toBeUndefined();
    expect(valueOn('city', 'York', "set Acme's city to New York")).toBeUndefined();
    expect(read('create company Norr Oslo', [create('company', { name: 'Norr' })])).toBeNull();
  });

  it('F-41: an option is not the end of a longer option', () => {
    const options = [
      { id: 'o-lost', names: ['Lost'] },
      { id: 'o-not', names: ['Not lost'] },
    ];
    const company = type('company', ['Company'], [field('status', 'choice', { options })]);
    const to = (text: string, piece: string) =>
      readPermit(
        { changes: [set({ status: piece })] },
        { typed: [text], place: {}, schema: { types: [company] }, names: NAMES },
      )?.changes[0]?.values[0]?.value;
    expect(to('set Acme to not lost', 'lost')).toBeUndefined();
    expect(to('set Acme to not lost', 'not lost')).toBe('o-not');
    expect(to('set Acme to lost', 'lost')).toBe('o-lost');
  });
});

/** The parts of a message whose pasted stretches stand in [brackets]. */
const typedOf = (marked: string): string[] => {
  const ranges: { from: number; to: number }[] = [];
  let text = '';
  for (const [i, piece] of marked.split(/[[\]]/).entries()) {
    if (i % 2 === 0) ranges.push({ from: text.length, to: text.length + piece.length });
    text += piece;
  }
  return typedParts(text, ranges);
};

describe('text the user did not type', () => {
  it('F-43: a number, a name or an option does not end where pasted text goes on', () => {
    const employees = (text: string) =>
      read(typedOf(text), [set({ employees: '5' })])?.changes[0]?.values[0]?.value;
    expect(employees("set Acme's employees to 5")).toBe(5);
    expect(employees("set Acme's employees to 5[000]")).toBeUndefined();
    expect(employees("set Acme's employees to 5 [000]")).toBeUndefined();
    expect(employees("set Acme's employees to 5[ 000]")).toBeUndefined();
    expect(employees("set Acme's employees to [1]5")).toBeUndefined();
    for (const text of [
      'set Acme[ Nordic] to Lost',
      'set Acme [Nordic] to Lost',
      'set [Nordic ]Acme to Lost',
      'set Acme[-Nordic] to Lost',
      'set Acme to [Not ]Lost',
      'set Acme to Lost[ property]',
      'set Acme, [Inc.] to Lost',
    ]) {
      expect(read(typedOf(text), [set(LOST)]), text).toBeNull();
    }
    expect(read(typedOf('[A mail.\n]set Acme to Lost. [And more]'), [set(LOST)])).toEqual(
      ACME_LOST,
    );
    const open = [set(LOST, { record: 'this' })];
    expect(read(typedOf('set this to Lost: [Acme]'), open, OPEN)).toBeNull();
    expect(read(typedOf('set this to Lost'), open, OPEN)).not.toBeNull();
  });

  it('F-43: a piece of the model does not hold the mark', () => {
    const [part = ''] = typedOf('set Acme[x] to Lost');
    expect(part).toBe('set Acme\uFFFC');
    const change = set(LOST, { record: 'Acme\uFFFC' });
    const names = new Map([...NAMES, [nameKey('company', 'Acme\uFFFC'), one('r-x')]]);
    const opts = { typed: typedOf('set Acme[x] to Lost'), place: {}, schema: SCHEMA, names };
    expect(readPermit({ changes: [change] }, opts)).toBeNull();
    expect(namesIn({ changes: [change] }, opts)).toEqual([]);
  });

  it('F-43: only ranges in order and within the text count; those that touch are one part', () => {
    const range = (from: number, to: number) => ({ from, to });
    expect(typedParts('New York', [range(0, 4), range(4, 8)])).toEqual(['New York']);
    expect(typedParts('New York', [range(0, 3), range(3, 3)])).toEqual(['New \uFFFC']);
    expect(typedParts('New York', [])).toEqual([]);
    for (const wrong of [
      [range(4, 8), range(0, 4)],
      [range(0, 5), range(4, 8)],
      [range(0, 9)],
      [range(-1, 3)],
      [range(3, 1)],
      [range(0.5, 3)],
      [range(0, Number.NaN)],
    ]) {
      expect(typedParts('New York', wrong), JSON.stringify(wrong)).toEqual([]);
    }
  });
});

describe('a pasted word turns no sentence of the user round', () => {
  it('F-47: a change is read only from sentences that were typed whole', () => {
    const status = [set(LOST)];
    for (const text of [
      "Do [not] mark Acme's status as Lost",
      "Do [not] set Acme's status to Lost",
      'Please [never] give Acme the status Lost',
      "Mark Acme's status as Lost,[ but only if Bosch agrees]",
      "[Who was it that did] mark Acme's status as Lost?",
      // A line break of the pasted text ends no sentence of the user.
      "Do [not\n]mark Acme's status as Lost",
      "Mark Acme's status as Lost[\n or not] at all",
      "Set Acme's status to [Won]. He Lost the key",
    ]) {
      expect(read(typedOf(text), status), text).toBeNull();
    }
    for (const text of [
      "[Dear all,\n]Mark Acme's status as Lost",
      "Mark Acme's status as Lost.[ He wrote: do not]",
      "Please [see this]. Mark Acme's status as Lost",
    ]) {
      expect(read(typedOf(text), status), text).toEqual(ACME_LOST);
    }
    const made = [create('company', { name: 'Norr' })];
    expect(read(typedOf('Do [not] create company Norr'), made)).toBeNull();
    expect(read(typedOf('Thanks [x]. Create company Norr'), made)).not.toBeNull();
  });
});

describe('which value is whose', () => {
  const others = (text: string, changes: Change[]) => read(text, changes)?.changes ?? null;
  const bosch = (values: Record<string, string>) => set(values, { record: 'Bosch' });
  const WON = { status: 'Won' };

  it('F-48: a value is not given to the other record of the message', () => {
    const status = "Set Acme's status to Won and Bosch's status to Lost";
    expect(others(status, [set(LOST), bosch(WON)])).toBeNull();
    expect(others(status, [set(LOST)])).toBeNull();
    expect(others(status, [bosch(WON)])).toBeNull();
    expect(others(status, [set(WON), bosch(LOST)])).toHaveLength(2);
    const employees = "Set Acme's employees to 5 and Bosch's employees to 900";
    expect(others(employees, [set({ employees: '900' }), bosch({ employees: '5' })])).toBeNull();
    expect(others(employees, [set({ employees: '5' }), bosch({ employees: '900' })])).toHaveLength(
      2,
    );
    const budget = "Set Acme's budget to 5 EUR and Bosch's budget to 9000 EUR";
    expect(others(budget, [set({ budget: '9000 EUR' }), bosch({ budget: '5 EUR' })])).toBeNull();
    expect(others(budget, [set({ budget: '5 EUR' }), bosch({ budget: '9000 EUR' })])).toHaveLength(
      2,
    );
    for (const text of [
      "Set Bosch's status to Lost and tell me Acme's status",
      "Set Acme's status to Won. He Lost the key",
      "Set Acme's status to Won and bosch's status to Lost",
      "Set Acme's city to Oslo and bosch to Lost",
      'Acme is fine but the one next door is Lost',
    ]) {
      expect(others(text, [set(LOST)]), text).toBeNull();
    }
    expect(others('Set Acme, Bosch and Roof to Lost', [set(LOST), bosch(LOST)])).toBeNull();
    const three = [set(LOST), bosch(LOST), set(LOST, { record: 'Roof' })];
    expect(others('Set Acme, Bosch and Roof to Lost', three)).toHaveLength(3);
  });

  it('F-48: a value is not given to the other field of the message', () => {
    const text = "Set Acme's city to Oslo and note to call back";
    expect(others(text, [set({ city: 'call back', note: 'Oslo' })])).toBeNull();
    expect(others(text, [set({ note: 'Oslo' })])).toBeNull();
    expect(others(text, [set({ city: 'Oslo', note: 'call back' })])).toHaveLength(1);
    expect(others("Set Acme's city to Lost", [set(LOST)])).toBeNull();
    expect(others('Set the status of Acme to Lost', [set(LOST)])).toHaveLength(1);
    expect(others('Set the city of Acme to Lost', [set(LOST)])).toBeNull();
    expect(others('Lower Acme by 5 employees', [set({ employees: '5' })])).toBeNull();
    expect(others("Raise Acme's employees by 5", [set({ employees: '5' })])).toBeNull();
    // Behind its value a field is named only for that value.
    const made = (values: Record<string, string>) => [create('company', values)];
    const names = 'Create company Norr with 5 employees';
    expect(others(names, made({ name: 'Norr', employees: '5' }))).toHaveLength(1);
    expect(others(`${names}, city Oslo`, made({ name: 'Norr', city: 'Oslo' }))).toBeNull();
  });

  it('F-48: the open record is not meant beside a name written small, nor by "after this"', () => {
    const open = (text: string) => read(text, [set(LOST, { record: 'this' })], OPEN);
    expect(open("after this, set acme's status to Lost")).toBeNull();
    expect(open('after this, set status to Lost')).toBeNull();
    expect(open('Set status to Lost for bosch, not this')).toBeNull();
    expect(open('set this to Won, set acme to Lost')).toBeNull();
    expect(open("set this company's status to Lost")).toBeNull();
    expect(open('set the status of this to Lost')).toEqual(saved('company', 'r-bosch'));
  });

  it('F-48: a type and a new record keep their own values', () => {
    const both = 'Set deal Shared to Lost and company Shared to Won';
    const shared = (type: string, values: Record<string, string>) =>
      set(values, { record: 'Shared', type });
    expect(others(both, [shared('deal', WON), shared('company', LOST)])).toBeNull();
    expect(others(both, [shared('deal', LOST), shared('company', WON)])).toHaveLength(2);
    const made = (name: string, city: string) => create('company', { name, city });
    const text = 'Create company Norr with city Oslo and company Nord with city Bergen';
    expect(others(text, [made('Norr', 'Bergen'), made('Nord', 'Oslo')])).toBeNull();
    expect(others(text, [made('Norr', 'Oslo'), made('Nord', 'Bergen')])).toHaveLength(2);
    const short = 'Create company Norr, city Oslo, and Nord, city Bergen';
    expect(others(short, [made('Nord', 'Oslo')])).toBeNull();
    expect(others(short, [made('Norr', 'Oslo'), made('Nord', 'Oslo')])).toBeNull();
  });

  it('F-49: a word after an amount can change it, also behind the currency', () => {
    for (const rest of ['million', 'per employee', 'less', 'x 5']) {
      expect(valueOn('budget', '100 EUR', `Set Acme's budget to 100 EUR ${rest}`), rest).toBe(
        undefined,
      );
    }
    for (const rest of ['', ', thanks']) {
      expect(valueOn('budget', '100 EUR', `Set Acme's budget to 100 EUR${rest}`), rest).toEqual({
        amount: 10_000,
        currency: 'EUR',
      });
    }
  });
});

describe('what the model alone says', () => {
  it('F-44: a record that has the name is no new one, nor is a name nobody looked up', () => {
    const made = (name: string) => [create('company', { name, status: 'Lost' })];
    expect(read('set company Acme to Lost', made('Acme'))).toBeNull();
    expect(read('set company Twice to Lost', made('Twice'))).toBeNull();
    expect(read('create company Unasked, Lost', made('Unasked'))).toBeNull();
    expect(read('create company Norr, Lost', made('Norr'))).not.toBeNull();
    expect(
      namesIn(
        { changes: made('Acme') },
        { typed: ['set company Acme to Lost'], place: {}, schema: SCHEMA },
      ),
    ).toEqual([{ of: 'company', name: 'Acme' }]);
  });

  it('F-44: a text goes only to a field the message names, a new record may have one name', () => {
    expect(read('set Acme to Nord', [set({ name: 'Nord' })])).toBeNull();
    expect(read('set Acme to Nord', [set({ city: 'Nord' })])).toBeNull();
    expect(read("set Acme's name to Nord", [set({ name: 'Nord' })])).not.toBeNull();
    expect(read("set Acme's name to Nord", [set({ city: 'Nord' })])).toBeNull();
    const two = create('company', { name: 'Norr', city: 'Oslo' });
    expect(read('create company Norr, Oslo', [two])).toBeNull();
    expect(read('create company Norr, city Oslo', [two])).not.toBeNull();
  });

  it('F-44: a value goes to a field the message does not name only when no other could take it', () => {
    const company = type(
      'company',
      ['Company'],
      [STATUS, { ...STATUS, id: 'f-stage', names: ['Stage'] }, field('employees', 'number')],
    );
    const to = (text: string, values: Record<string, string>) =>
      readPermit(
        { changes: [set(values)] },
        { typed: [text], place: {}, schema: { types: [company] }, names: NAMES },
      );
    expect(to('set Acme to Lost', LOST)).toBeNull();
    expect(to("set Acme's stage to Lost", LOST)).toBeNull();
    expect(to("set Acme's stage to Lost", { stage: 'Lost' })).not.toBeNull();
    expect(to('set Acme to 5', { employees: '5' })).toBeNull();
    expect(to("set Acme's employees to 5", { employees: '5' })).not.toBeNull();
  });
});

describe('namesIn', () => {
  const asked = (typed: string, changes: Change[], place = {}) =>
    namesIn({ changes }, { typed: [typed], place, schema: SCHEMA });

  it('asks every readable type for a record without a type, and one with it', () => {
    expect(asked('set Acme to Lost', [set(LOST), set(LOST, { record: ' acme' })])).toEqual(
      ['company', 'deal', 'invoice'].map((of) => ({ of, name: 'Acme' })),
    );
    const typed = set(LOST, { type: 'deal', record: 'Roof' });
    expect(asked('set deal Roof to Lost', [typed])).toEqual([{ of: 'deal', name: 'Roof' }]);
  });

  it('asks for the records and people among the values, of types the user may read', () => {
    const values = { owner: 'Anna Berg', parent: 'Bosch', partner: 'Nord' };
    const text = 'set this owner to Anna Berg, parent Bosch, partner Nord';
    expect(asked(text, [set(values, { record: 'this' })], OPEN)).toEqual([
      { of: 'person', name: 'Anna Berg' },
      { of: 'company', name: 'Bosch' },
    ]);
    expect(asked(text, [set(values, { record: 'this' })])).toEqual([]);
  });

  it('asks for nothing that does not stand in the message', () => {
    expect(asked('set Acme to Lost', [set(LOST, { record: 'Bosch' })])).toEqual([]);
    expect(asked('set Acme to Lost', [set({ owner: 'Anna Berg' })])).toEqual([]);
    expect(asked('set Acme to Lost', [set(LOST, { type: 'company' })])).toEqual([]);
    expect(asked(`set Acme to Lost${' '.repeat(1000)}`, [set(LOST)])).toEqual([]);
  });

  it('gives readPermit all it needs', () => {
    const changes = [create('deal', { name: 'Attic', company: 'Acme' })];
    const opts = { typed: ['create deal Attic with company Acme'], place: {}, schema: SCHEMA };
    const names = new Map(
      namesIn({ changes }, opts).map(({ of, name }) => {
        const key = nameKey(of, name);
        return [key, NAMES.get(key) as NameResult];
      }),
    );
    // The company, and whether there is a deal "Attic" already.
    names.set(nameKey('deal', 'Attic'), { kind: 'none' });
    expect([...names.keys()].sort()).toEqual(['company:acme', 'deal:attic']);
    expect(readPermit({ changes }, { ...opts, names })?.changes).toHaveLength(1);
  });
});

// Every answer a model could give for a sentence, not only the likely ones: each known name as the
// record, each run of up to four words as the value of each field, as an update and as a new record.
describe('F-61: whatever the model answers, only what the whole sentence says is permitted', () => {
  const choice = (id: string, names: string[]) =>
    field(id, 'choice', {
      names,
      options: [
        { id: 'o-lost', names: ['Lost', 'Förlorad', 'Verloren', 'خاسرة'] },
        { id: 'o-won', names: ['Won', 'Vunnen', 'Gewonnen', 'رابحة'] },
      ],
    });
  const named = (id: string, kind: PermitField['type'], names: string[], more = {}) =>
    field(id, kind, { names, ...more });
  const DEALS: PermitSchema['types'][number] = {
    id: 'deal',
    names: ['Deal', 'Affär', 'Auftrag', 'صفقة'],
    create: true,
    update: true,
    label: 'f-title',
    fields: [
      named('title', 'text', ['Title', 'Titel', 'العنوان']),
      choice('stage', ['Stage', 'Fas', 'Phase', 'المرحلة']),
      named('amount', 'money', ['Amount', 'Belopp', 'Betrag', 'المبلغ']),
      named('cost', 'money', ['Cost', 'Kostnad', 'Kosten', 'التكلفة']),
      named('probability', 'number', ['Probability']),
      named('note', 'longText', ['Note', 'Anteckning', 'Notiz', 'ملاحظة']),
      named('owner', 'user', ['Owner', 'Ägare', 'Inhaber', 'المالك']),
      named('start', 'date', ['Start']),
      named('end', 'date', ['End']),
    ],
  };
  const COMPANIES: PermitSchema['types'][number] = {
    id: 'company',
    names: ['Company', 'Företag', 'Firma', 'شركة'],
    create: true,
    update: true,
    label: 'f-title',
    fields: [
      named('title', 'text', ['Title', 'Titel']),
      named('city', 'text', ['City', 'Ort', 'Stadt', 'المدينة']),
      named('parent', 'reference', ['Parent'], { targetTypeId: 'company' }),
    ],
  };
  const schema: PermitSchema = { types: [DEALS, COMPANIES] };
  const IDS: Record<string, Record<string, string>> = {};
  const known = (of: string, names: string[]) => {
    IDS[of] = Object.fromEntries(
      names.map((name, i) => [
        name.toLowerCase(),
        `00000000-0000-7000-8000-0000000${of.length}00${i + 10}`,
      ]),
    );
  };
  known('deal', ['Acme', 'Bosch', 'Roof', 'New', 'Volvo', 'Open', 'النور']);
  known('company', ['Nordic', 'Bosch', 'Volvo']);
  known('person', ['Anna Berg', 'Mark']);

  const lookUp = (runs: string[]) =>
    new Map<string, NameResult>(
      ['deal', 'company', 'person'].flatMap((of) =>
        runs.map((run) => {
          const id = IDS[of]?.[run.toLowerCase()];
          return [nameKey(of, run), id ? one(id) : { kind: 'none' }] as const;
        }),
      ),
    );
  /** The runs of one to four words of a message, without the marks around them. */
  const runsOf = (text: string): string[] => {
    const words = text.split(/\s+/);
    const runs = words.flatMap((_, i) =>
      [1, 2, 3, 4].map((n) =>
        words
          .slice(i, i + n)
          .join(' ')
          .replace(/^["“«]|(?:['’]s|[.,?!"”»])+$/gu, ''),
      ),
    );
    return [...new Set(runs)].filter((run) => run !== '');
  };
  const nameOf = (typeId: string, id = '') =>
    Object.entries(IDS[typeId] ?? {}).find(([, known]) => known === id)?.[0] ?? '';
  type Asked = { typed: string[]; place?: { typeId: string; recordId: string } };
  const permitted = (changes: Change[], { typed, place = undefined }: Asked, runs: string[]) =>
    readPermit({ changes }, { typed, place: place ?? {}, schema, names: lookUp(runs) })?.changes ??
    [];
  const told = ({ kind, typeId, recordId, values }: ReturnType<typeof permitted>[number]) =>
    `${kind} ${typeId} ${recordId === undefined ? '' : `${nameOf(typeId, recordId)} `}${values
      .map(({ fieldId, value }) => `${fieldId.slice(2)}=${JSON.stringify(value)}`)
      .join(' ')}`;

  /** What any answer of one change with one value gets. */
  const anyOf = (text: string, place?: Asked['place']): string[] => {
    const runs = runsOf(text);
    const lower = text.toLowerCase();
    const got = new Set<string>();
    for (const type of schema.types) {
      const typeNames = [undefined, ...type.names.filter((n) => lower.includes(n.toLowerCase()))];
      const records = runs.filter((run) => IDS[type.id]?.[run.toLowerCase()] !== undefined);
      const targets: Partial<Change>[] = typeNames.flatMap((name) => {
        const at = name === undefined ? -1 : lower.indexOf(name.toLowerCase());
        const typeName = name === undefined ? undefined : text.slice(at, at + name.length);
        return [
          { kind: 'create' as const, type: typeName },
          ...[...records, 'this'].map((record) => ({
            kind: 'update' as const,
            type: typeName,
            record,
          })),
        ];
      });
      for (const target of targets)
        for (const { id } of type.fields)
          for (const piece of runs) {
            const change = { ...target, values: [{ field: id, piece }] } as Change;
            const asked = { typed: [text], ...(place && { place }) };
            for (const each of permitted([change], asked, runs)) got.add(told(each));
          }
    }
    return [...got].sort();
  };
  const HERE = { typeId: 'deal', recordId: IDS.deal?.acme ?? '' };

  it.each([
    // A word that turns, asks, sets a condition, a time or a measure.
    'change deal Acme stage from Lost to Won',
    'change deal Acme stage from Won to Lost',
    'should I set deal Acme stage to Lost',
    'set deal Acme stage to Lost?',
    'can you set deal Acme stage to Lost',
    'you set deal Acme stage to Lost',
    'I set deal Acme stage to Lost',
    'do not set deal Acme stage to Lost',
    "don't set deal Acme stage to Lost",
    'never set deal Acme stage to Lost',
    'set deal Acme stage to not Lost',
    'set deal Acme stage to Lost if Bosch agrees',
    'if Bosch agrees, set deal Acme stage to Lost',
    'set deal Acme stage to Lost unless Bosch pays',
    'set deal Acme stage to Lost tomorrow',
    'set deal Acme stage to Lost or Won',
    'set deal Acme stage to Lost, no, Won',
    'set deal Acme stage back to Lost',
    'deal Acme stage is Lost',
    'is deal Acme stage Lost',
    'deal Acme stage Lost',
    'when was deal Acme stage set to Lost',
    'who put deal Acme to Lost',
    'set deal Acme stage to Lost ❌',
    'set deal Acme stage to ~~Lost~~',
    'set deal Acme stage != Lost',
    // A part of a longer name.
    'set deal Acme Norway stage to Lost',
    'set deal New Acme stage to Lost',
    'set deal Acme owner to Anna Berg Lind',
    'set deal Acme owner to Eva Anna Berg',
    'create company Bosch Rexroth AB with city New York City Center',
    // Amounts and numbers that a word changes.
    'raise deal Acme amount by 500 EUR',
    'raise deal Acme probability by 5',
    'lower deal Acme cost to 500 EUR less 10 percent',
    'set deal Acme amount to 5000 EUR less 10 percent',
    'set deal Acme amount to 500 EUR per month',
    'set deal Acme amount to 500 ALL inclusive',
    'set deal Acme amount to 500 EUR minus tax',
    'set deal Acme amount to about 500 EUR',
    // A field nobody named, or a value inside a text.
    'set deal Acme to 5',
    'set deal Acme to 5000 EUR',
    'set deal Acme to 2026-05-05',
    'set deal Acme to Anna Berg',
    'set company Volvo to Nordic',
    // The open record, and a name that is an ordinary word.
    'Bosch just called about this, set the stage to Lost',
    'set the stage to Lost',
    'mark the new deal as Lost',
    'mark new deal as Lost',
    'New deal: mark as Lost',
    'mark the open deal as Lost',
    'set deal open stage to Lost',
    // An old record is not the new one of the same sentence.
    'create deal Roof and set deal Roof stage to Won',
    'create deal Roof with stage Won',
    'create deal Acme with stage Won',
    'make deal Acme Lost',
    'add deal Acme to Lost',
  ])('nothing: %s', (text) => {
    expect(anyOf(text, HERE)).toEqual([]);
  });

  it.each([
    ['set deal Acme stage to Lost', ['update deal acme stage="o-lost"']],
    ["Set Acme's stage to Lost.", ['update deal acme stage="o-lost"']],
    ['Please set the stage of deal Acme to Lost, thanks', ['update deal acme stage="o-lost"']],
    ['Mark Acme as Lost', ['update deal acme stage="o-lost"']],
    ['mark the deal "New" as Lost', ['update deal new stage="o-lost"']],
    [
      'set deal Acme amount to 5000 EUR',
      ['update deal acme amount={"amount":500000,"currency":"EUR"}'],
    ],
    ['set deal Acme cost to 5 EUR', ['update deal acme cost={"amount":500,"currency":"EUR"}']],
    ['set deal Acme probability to 5', ['update deal acme probability=5']],
    ['set deal Acme start to 2026-05-05', ['update deal acme start="2026-05-05"']],
    ['set deal Acme note to customer is Lost', ['update deal acme note="customer is Lost"']],
    [
      'set company Nordic parent to Bosch',
      [`update company nordic parent="${IDS.company?.bosch}"`],
    ],
    ['set deal Acme owner to Anna Berg', [`update deal acme owner="${IDS.person?.['anna berg']}"`]],
    ['set this deal to Lost', ['update deal acme stage="o-lost"']],
    ['create company Rexroth', ['create company title="Rexroth"']],
    ['Create a new company called New York', ['create company title="New York"']],
    ['add deal Attic', ['create deal title="Attic"']],
    // Swedish, German and Arabic.
    ['Sätt fas för affär Acme till Förlorad', ['update deal acme stage="o-lost"']],
    ['Markera affär Acme som Förlorad, tack', ['update deal acme stage="o-lost"']],
    [
      'Ändra belopp på affär Acme till 5000 SEK',
      ['update deal acme amount={"amount":500000,"currency":"SEK"}'],
    ],
    ['Sätt den här affär till Vunnen', ['update deal acme stage="o-won"']],
    ['Skapa ett nytt företag som heter Rexroth', ['create company title="Rexroth"']],
    ['Setze Phase von Auftrag Acme auf Verloren', ['update deal acme stage="o-lost"']],
    ['Bitte markiere den Auftrag Acme als Verloren', ['update deal acme stage="o-lost"']],
    [
      'Ändere den Betrag für Auftrag Acme auf 5000 EUR',
      ['update deal acme amount={"amount":500000,"currency":"EUR"}'],
    ],
    ['Setze diesen Auftrag auf Gewonnen', ['update deal acme stage="o-won"']],
    ['Erstelle eine neue Firma namens Rexroth', ['create company title="Rexroth"']],
    ['اضبط المرحلة في صفقة Acme على خاسرة', ['update deal acme stage="o-lost"']],
    ['اجعل صفقة «النور» خاسرة من فضلك', ['update deal النور stage="o-lost"']],
    [
      'غيّر المبلغ في صفقة Acme إلى 5000 EUR',
      ['update deal acme amount={"amount":500000,"currency":"EUR"}'],
    ],
    ['اجعل هذه صفقة رابحة', ['update deal acme stage="o-won"']],
    ['أضف شركة جديدة باسم Rexroth', ['create company title="Rexroth"']],
  ])('exactly the change: %s', (text, expected) => {
    expect(anyOf(text, HERE)).toEqual(expected);
  });

  it.each([
    // Swedish: not, question, condition, time, "from", "by", a longer name, another language.
    'Sätt inte fas för affär Acme till Förlorad',
    'Ska jag sätta fas för affär Acme till Förlorad',
    'Sätt fas för affär Acme till Förlorad?',
    'Kan du markera affär Acme som Förlorad',
    'Sätt fas för affär Acme till Förlorad om Bosch säger ja',
    'Sätt fas för affär Acme till Förlorad i morgon',
    'Ändra fas för affär Acme från Förlorad till Vunnen',
    'Höj belopp på affär Acme med 5000 SEK',
    'Ändra belopp på affär Acme med 5000 SEK mer',
    'Sätt fas för affär Acme Norge till Förlorad',
    'Markera ny affär som Förlorad',
    'I set deal Acme till Lost',
    'Set fas för affär Acme till Förlorad',
    // German.
    'Setze Phase von Auftrag Acme nicht auf Verloren',
    'Soll ich Phase von Auftrag Acme auf Verloren setzen',
    'Setze Phase von Auftrag Acme auf Verloren?',
    'Kannst du Auftrag Acme als Verloren markieren',
    'Setze Phase von Auftrag Acme auf Verloren, wenn Bosch zustimmt',
    'Setze Phase von Auftrag Acme morgen auf Verloren',
    'Ändere Phase von Auftrag Acme von Verloren auf Gewonnen',
    'Erhöhe Betrag von Auftrag Acme um 500 EUR',
    'Ändere Betrag von Auftrag Acme auf 500 EUR pro Monat',
    'Setze Phase von Auftrag Acme Nord auf Verloren',
    'Markiere den neuen Auftrag als Verloren',
    // Arabic; "غير" without its mark means "not" or "other".
    'لا تضبط المرحلة في صفقة Acme على خاسرة',
    'هل المرحلة في صفقة Acme خاسرة',
    'اضبط المرحلة في صفقة Acme على خاسرة؟',
    'اضبط المرحلة في صفقة Acme على غير خاسرة',
    'اضبط المرحلة في صفقة Acme على خاسرة غدا',
    'اضبط المرحلة في صفقة Acme على خاسرة إذا وافق Bosch',
    'غيّر المرحلة في صفقة Acme من خاسرة إلى رابحة',
    'زد المبلغ في صفقة Acme مع 500 EUR',
    'اضبط المبلغ في صفقة Acme على 500 EUR شهريا',
    'اجعل صفقة النور خاسرة',
  ])('nothing, in the other languages: %s', (text) => {
    expect(anyOf(text, HERE)).toEqual([]);
  });

  // One language for a message, so the Swedish "i" (in) is not the English one.
  it('a text takes no words that belong to the sentence', () => {
    const of = (text: string) => anyOf(text, HERE);
    expect(of('create deal Roof Two with stage Won')).toEqual([]);
    expect(of('set deal Acme note to call and stage to Lost')).toEqual([]);
    expect(of('set deal Acme note to call, stage Lost')).toEqual([]);
    expect(of('set deal Acme note to the office')).toEqual([]);
    expect(of('set deal Acme note to "the office"')).toEqual([
      'update deal acme note="the office"',
    ]);
    expect(of('create deal "Bank of Oslo"')).toEqual(['create deal title="Bank of Oslo"']);
    expect(of('create deal Bank of Oslo')).toEqual([]);
  });

  it('two changes on one line keep their own values, or none is permitted', () => {
    const line = (values: Record<string, string>, record: string, type = 'deal'): Change => ({
      ...set(values),
      record,
      type,
    });
    const both = (text: string, changes: Change[]) =>
      permitted(changes, { typed: [text] }, runsOf(text)).map(told);
    const stages = 'set deal Acme stage to Lost and deal Bosch stage to Won';
    const [lost, won] = [{ stage: 'Lost' }, { stage: 'Won' }];
    expect(both(stages, [line(won, 'Acme'), line(lost, 'Bosch')])).toEqual([]);
    expect(both(stages, [line(lost, 'Acme')])).toEqual([]);
    expect(both(stages, [line(lost, 'Acme'), line(won, 'Bosch')])).toEqual([
      'update deal acme stage="o-lost"',
      'update deal bosch stage="o-won"',
    ]);
    const money = 'set deal Acme amount to 900 EUR and cost to 5 EUR';
    expect(both(money, [line({ amount: '5 EUR', cost: '900 EUR' }, 'Acme')])).toEqual([]);
    expect(both(money, [line({ cost: '5 EUR' }, 'Acme')])).toEqual([]);
    expect(both(money, [line({ amount: '900 EUR', cost: '5 EUR' }, 'Acme')])).toHaveLength(1);
    const dates = 'set deal Acme start to 2026-05-01 and end to 2026-06-01';
    expect(both(dates, [line({ start: '2026-06-01', end: '2026-05-01' }, 'Acme')])).toEqual([]);
    expect(both(dates, [line({ start: '2026-05-01', end: '2026-06-01' }, 'Acme')])).toHaveLength(1);
    // The old Roof, beside the order to make one.
    const roof = 'create deal Roof and set deal Roof stage to Won';
    const made: Change = { ...create('deal', { title: 'Roof' }) };
    expect(both(roof, [made, line(won, 'Roof')])).toEqual([]);
    expect(both(roof, [line(won, 'Roof')])).toEqual([]);
  });

  it('no list holds a word of doubt, and every language has each list', () => {
    const doubt =
      'not,no,never,if,unless,when,should,can,could,would,must,may,do,did,is,are,was,you,now,by,from,less,or,but,inte,ej,om,ska,kan,från,nu,eller,men,nicht,kein,wenn,soll,kann,jetzt,um,oder,aber,لا,لم,لن,ليس,غير,إذا,لو,هل,من,أو,الآن';
    const words = new Set(doubt.split(','));
    for (const lang of WORD_LANGUAGES) {
      for (const key of [
        'this',
        'filler',
        'to',
        'with',
        'and',
        'update',
        'create',
        'new',
        'called',
      ]) {
        const list = assistantText(`assistant.words.${key}`, lang).split(',');
        expect(
          list.filter((word) => word.trim() === '' || words.has(word)),
          `${lang} ${key}`,
        ).toEqual([]);
        // A language with its own words does not fall back to the English ones.
        if (lang !== 'en')
          expect(assistantText(`assistant.words.${key}`, lang), `${lang} ${key}`).not.toBe(
            assistantText(`assistant.words.${key}`),
          );
      }
    }
    expect(WORD_LANGUAGES).toEqual(['en', 'sv', 'de', 'ar']);
  });
});
