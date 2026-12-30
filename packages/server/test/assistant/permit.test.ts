// What the user's own words allow to be saved unasked (docs/design/part-46.md D6): every sentence
// of the rules beside its nearest good case. The names are given by hand; how they are looked up is
// `resolve.test.ts`.
import { CURRENCY_CODES } from '@erp/money';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { permitCovers } from '../../src/assistant/decide.ts';
import {
  CURRENCY_SIGNS,
  NAMES_MAX,
  type NameResult,
  nameKey,
  namesIn,
  type PermitAnswer,
  type PermitField,
  type PermitSchema,
  readPermit,
  typedParts,
} from '../../src/assistant/permit.ts';
import { PERMIT_FORMS } from '../../src/assistant/permit-forms.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

// The searches read a sentence with thousands of answers, on a busy machine too.
vi.setConfig({ testTimeout: 60_000 });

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
/** Every name that is asked has an answer, as `resolveNames` gives one; of "Partly" some are missing. */
class Looked extends Map<string, NameResult> {
  override get(key: string): NameResult | undefined {
    return super.get(key) ?? (key.endsWith(':partly') ? undefined : { kind: 'none' });
  }
}
const NAMES = new Looked([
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

  // One message, one change: of two that are both said, neither is saved unasked.
  it('is null for two changes, and for one bad piece, whatever else the message holds', () => {
    const text = "set Acme's status to Lost and city to Oslo, set Roof's status to Won";
    const good = set({ status: 'Won' }, { record: 'Roof' });
    const bad = set({ ...LOST, city: 'Bergen' });
    expect(read(text, [bad, good])).toBeNull();
    expect(read(text, [good])).toBeNull();
    expect(read(text, [bad])).toBeNull();
    expect(read(text, [set({ ...LOST, city: 'Oslo' }), good])).toBeNull();
    const two = "set Acme's status to Lost and Roof's status to Won";
    expect(read(two, [set(LOST), good])).toBeNull();
    expect(read(two, [good])).toBeNull();
    expect(read("set Roof's status to Won", [good, good])).toBeNull();
    expect(read("set Roof's status to Won", [good])).not.toBeNull();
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
    const text = (length: number) => `set Acme's note to "${'x'.repeat(length - 21)}"`;
    const note = (length: number) => [set({ note: 'x'.repeat(length - 21) })];
    expect(text(1000)).toHaveLength(1000);
    expect(read(text(1000), note(1000))).not.toBeNull();
    expect(read(text(1001), note(1001))).toBeNull();
    expect(read([text(1000), ' '], note(1000))).toBeNull();
    const lost = "set Acme's status to Lost";
    expect(read(lost + ' '.repeat(1000 - lost.length), [set(LOST)])).toEqual(ACME_LOST);
    expect(read(lost + ' '.repeat(1001 - lost.length), [set(LOST)])).toBeNull();
  });

  it('takes a piece literally', () => {
    const small = (record: string) => set({ status: 'lost' }, { record, type: 'company' });
    expect(read('set company Acme status to lost', [small('Acme')])).toEqual(ACME_LOST);
    expect(read('set company "acme" status to lost', [small('acme')])).toEqual(ACME_LOST);
    // A name typed small may be an ordinary word, with its type (F-90) and without.
    expect(read('set company acme status to lost', [small('acme')])).toBeNull();
    const untyped = set({ status: 'lost' }, { record: 'acme' });
    expect(read("set acme's status to lost", [untyped])).toBeNull();
    expect(read("set acme's status to Lost", [set(LOST)])).toBeNull();
    expect(read("set Acme's status to lost", [set(LOST)])).toBeNull();
    expect(read('create compаny "Norr"', [create('company', { name: 'Norr' })])).toBeNull();
    expect(read('create company "Norr"', [create('company', { name: 'Norr' })])).not.toBeNull();
    expect(read('set Acme to Lost', [set({ ...LOST, note: '' })])).toBeNull();
  });

  it('does not join two typed parts', () => {
    expect(read(["set Acme's status to Lost", 'if Bosch agrees'], [set(LOST)])).toBeNull();
    const change = [set({ city: 'New York' })];
    expect(read(["set Acme's city to New", 'York'], change)).toBeNull();
    // Between two parts stands text the user did not type: what it says of the change is not known.
    expect(read(["set Acme's city", 'to New York'], change)).toBeNull();
    expect(read(['Please,', `set Acme's city to "New York"`], change)).toBeNull();
    expect(read([" Please, set Acme's city to 'New York'"], change)).toBeNull();
    expect(read(['', `Please, set Acme's city to "New York"`], change)).not.toBeNull();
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
    for (const text of [word, `"${word}"`, piece, `(${piece})`, `"${piece}", please`]) {
      expect(read(`set Acme's city to ${text}`, [set({ city: piece })]), text).toBeNull();
    }
    for (const text of [`"${piece}"`, `“${piece}”`, `"${piece}".`]) {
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
    expect(read('set Acme to Lost, note Acme', [set({ ...LOST, note: 'Acme' })])).toBeNull();
    const nested = create('company', { name: 'Norr Oslo', city: 'Oslo' });
    expect(read('create company Norr Oslo', [nested])).toBeNull();
    expect(read('create company "Norr Oslo", city "Oslo"', [nested])).toBeNull();
    const whole = create('company', { name: 'Norr Oslo' });
    expect(read('create company "Norr Oslo"', [whole])).not.toBeNull();
  });
});

describe('2. the type', () => {
  it('stands in the message and is a name of one type, in any language', () => {
    const norr = { name: 'Norr' };
    const values = [{ fieldId: 'f-name', value: 'Norr' }];
    const company = {
      source: 'words',
      changes: [{ kind: 'create', typeId: 'company', values, used: false }],
    };
    expect(read('create company "Norr"', [create('company', norr)])).toEqual(company);
    expect(read('skapa företag "Norr"', [create('företag', norr)])).toEqual(company);
    expect(read('skapa företag "Norr"', [create('Company', norr)])).toBeNull();
    expect(read('create firm "Norr"', [create('firm', norr)])).toBeNull();
    expect(read('create Norr', [create('company', norr)])).toBeNull();

    const twins = { types: [...SCHEMA.types, type('other', ['Firma', 'company'], COMPANY_FIELDS)] };
    const opts = { typed: ['create company "Norr"'], place: {}, names: NAMES };
    const made = { changes: [create('company', norr)] };
    expect(readPermit(made, { ...opts, schema: twins })).toBeNull();
    expect(readPermit(made, { ...opts, schema: SCHEMA })).not.toBeNull();
  });

  it('is needed for a create, which names no record, and must be one the user may create', () => {
    const norr = { name: 'Norr' };
    expect(read('create Norr', [create(undefined, norr)])).toBeNull();
    const text = 'create company "Norr"';
    expect(read(text, [create('company', norr)])).not.toBeNull();
    expect(read(text, [{ ...create('company', norr), record: 'Bosch' }])).toBeNull();
    expect(read('create invoice Lost', [create('invoice', LOST)])).toBeNull();
    expect(read('create invoice "Norr"', [create('invoice', norr)])).toBeNull();
    // A new record has a name, or is asked.
    expect(read('create deal Lost', [create('deal', LOST)])).toBeNull();
    expect(read('create deal "Lost"', [create('deal', { name: 'Lost' })])).not.toBeNull();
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
    expect(read('set Roof to Lost, create deal "Attic"', [roof, made])).toBeNull();
    expect(read('set deal Roof to Lost', [{ ...roof, type: 'deal' }])).not.toBeNull();
  });

  it('leaves out no type in the message, but a field may be called like one', () => {
    const roof = { record: 'Roof', type: 'deal' };
    const linked = set({ company: 'Acme' }, roof);
    expect(read('set the company of deal Roof to Acme', [linked])).not.toBeNull();
    expect(read('set the company of deal Roof to Acme', [set({ company: 'Acme' })])).toBeNull();
    const attic = create('deal', { name: 'Attic', company: 'Acme' });
    const short = create('deal', { name: 'Attic' });
    for (const change of [attic, short]) {
      expect(read('create deal Attic with company Acme', [change])).toBeNull();
      expect(read('create deal "Attic" with company Acme', [change])).toBeNull();
    }
    // A value that is a name of a type.
    expect(read("set Acme's city to Deal", [set({ city: 'Deal' })])).toBeNull();
    expect(read('set Acme\'s city to "Deal"', [set({ city: 'Deal' })])).not.toBeNull();
  });

  it('takes the longer of two names of types', () => {
    const person = type('person', ['Company contact'], [field('name', 'text')], {
      label: 'f-name',
    });
    const schema = { types: [...SCHEMA.types, person] };
    const names = new Map([...NAMES, [nameKey('person', 'Bo'), { kind: 'none' } as const]]);
    const opts = { typed: ['create company contact "Bo"'], place: {}, schema, names };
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
    expect(named('Acme AB', 'set company "Acme AB" to Lost')).toEqual(
      saved('company', 'r-acme ab'),
    );
    // Beside Acme only the quotation marks say that AB belongs to the name (F-94).
    expect(named('Acme AB')).toBeNull();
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
    expect(open('Please, set the status of this to Lost.')).toEqual(BOSCH_LOST);
    expect(open('Can you set this to Lost? Thanks')).toBeNull();
    expect(open('Please set this to Lost. Thank you!')).toBeNull();
    expect(open('Please set this to Lost!')).toEqual(BOSCH_LOST);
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
    const both = [set(LOST, { record: 'this' }), set(LOST)];
    expect(read("set Acme's status to Lost", both, OPEN)).toBeNull();
  });

  it('is not the open one when the left word is passed off as a value', () => {
    expect(open("set Acme's status to Lost", { ...LOST, note: 'Acme' })).toBeNull();
    expect(open('set Acme status to Lost', { ...LOST, note: 'Acme' })).toBeNull();
    expect(open('set Acme status to Lost', { ...LOST, parent: 'Acme' })).toBeNull();
    expect(open('set this to Lost and note to Acme', { ...LOST, note: 'Acme' })).toBeNull();
    expect(open('set the note of this to "Acme"', { note: 'Acme' })).not.toBeNull();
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

/** The value a piece gets on Acme, or undefined without a permit; a free text is quoted. */
const inWords = (name: string, piece: string) =>
  ['city', 'note'].includes(name) ? `"${piece}"` : piece;
const valueOn = (
  name: string,
  piece: string,
  text = `set Acme's ${name} to ${inWords(name, piece)}`,
) => read(text, [set({ [name]: piece })])?.changes[0]?.values[0]?.value;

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
    const oslo = [{ ...set({}), values: values.slice(0, 1) }];
    expect(read("set Acme's city to Oslo", oslo)).toBeNull();
    expect(read('set Acme\'s city to "Oslo"', oslo)).not.toBeNull();
    expect(read('set Acme\'s city to "Oslo", "Bergen"', oslo)).toBeNull();
    const made = { ...create('company', {}), values };
    expect(read('create company in Oslo, Bergen', [made])).toBeNull();
    // "in Oslo" is not what it is called, and says no field.
    expect(read('create company in Oslo', [create('company', { city: 'Oslo' })])).toBeNull();
    expect(read('create company in Oslo', [create('company', { name: 'Oslo' })])).toBeNull();
    expect(read('create company Oslo', [create('company', { city: 'Oslo' })])).toBeNull();
    expect(read('create company "Oslo"', [create('company', { city: 'Oslo' })])).toBeNull();
    expect(read('create company with city "Oslo"', [create('company', { city: 'Oslo' })])).toBe(
      null,
    );
  });

  it('are text as it stands', () => {
    expect(valueOn('city', 'new  York')).toBe('new  York');
    expect(valueOn('note', 'Call them. Then write')).toBe('Call them. Then write');
    // A message is one line.
    expect(valueOn('note', 'Call them.\nThen write')).toBeUndefined();
    expect(valueOn('note', ' x')).toBeUndefined();
    expect(valueOn('city', 'Oslo\nNorway')).toBeUndefined();
    // Without marks nobody knows where a text ends; only a code is one word that says nothing else.
    expect(valueOn('city', 'Oslo', "set Acme's city to Oslo")).toBeUndefined();
    expect(valueOn('note', 'INV-0042', "set Acme's note to INV-0042")).toBe('INV-0042');
    for (const word of ['0042', 'INV', 'inv-42', 'K7?', 'K7,', 'K7 K8']) {
      expect(valueOn('note', word, `set Acme's note to ${word}`), word).toBeUndefined();
    }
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
      read(`set the company of deal Roof to ${piece}`, [
        set({ company: piece }, { record: 'Roof', type: 'deal' }),
      ])?.changes[0]?.values[0]?.value;
    expect(roof('Acme')).toBe(ACME_ID);
    expect(roof('Twice')).toBeUndefined();
    expect(roof('Nothing')).toBeUndefined();
    expect(valueOn('partner', 'Acme')).toBeUndefined();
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
      expect(valueOn('since', '2026-12-23', `set Acme since to ${text}`), text).toBeUndefined();
      expect(valueOn('since', text), text).toBeUndefined();
    }
  });

  it('are an email, address or telephone number as the record store takes them, and whole', () => {
    expect(valueOn('email', 'Ann@Acme.example')).toBe('ann@acme.example');
    expect(valueOn('email', 'ann.example')).toBeUndefined();
    expect(
      valueOn('email', 'ann@a.example', 'set Acme email to mary.ann@a.example'),
    ).toBeUndefined();
    expect(valueOn('email', 'ann@a.co', 'set Acme email to ann@a.co.example')).toBeUndefined();
    expect(valueOn('website', 'https://acme.example')).toBe('https://acme.example');
    expect(valueOn('website', 'acme.example')).toBeUndefined();
    const longer = 'set Acme website to https://acme.example/a';
    expect(valueOn('website', 'https://acme.example', longer)).toBeUndefined();
    expect(valueOn('phone', '+46 70-123 45 67')).toBe('+46701234567');
    expect(valueOn('phone', '12')).toBeUndefined();
    for (const text of ['+46701234567', '0 46701234567', '46701234567 89', '(0) 46701234567']) {
      expect(valueOn('phone', '46701234567', `set Acme phone to ${text}`), text).toBeUndefined();
    }
    // Brackets and points do not end a number that goes on.
    expect(valueOn('phone', '70) 1234567', 'set Acme phone to +46 (70) 1234567')).toBeUndefined();
    expect(valueOn('phone', '070 123', 'set Acme phone to 070 123. 45 67')).toBeUndefined();
    expect(valueOn('phone', '(070) 1234567')).toBe('0701234567');
    expect(valueOn('phone', '070 123. 45 67')).toBeUndefined();
    // An address is one word: a condition behind it is no part of its path, a comma neither.
    for (const text of [
      'https://acme.example/a if Bosch agrees',
      'https://acme.example/a, thanks',
      'https://acme.example/a,',
      'https://acme.example/a?',
    ]) {
      expect(valueOn('website', text), text).toBeUndefined();
    }
    for (const text of ['ann@a.example,', '<ann@a.example', 'ann@a.example?']) {
      expect(valueOn('email', text), text).toBeUndefined();
    }
  });

  it('are of no other type', () => {
    const no = { active: 'true', tags: 'Vip', seen: '2026-12-23T10:00Z', team: 'Sales' };
    for (const [name, piece] of Object.entries({ ...no, friends: 'Acme', papers: 'Acme' })) {
      expect(valueOn(name, piece), name).toBeUndefined();
      expect(valueOn('note', piece), name).toBe(piece);
    }
  });
});

describe('5. numbers and money', () => {
  const employees = (text: string, piece = '5') =>
    valueOn('employees', piece, `set Acme's employees to ${text}`);
  it.each([
    ['5', 5],
    ['0', 0],
    ['-5', -5],
    ['5.5', 5.5],
    ['5,25', 5.25],
    ['0.125', 0.125],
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
    // Nor in any other reading of those words.
    expect(employees(text, text)).not.toBe(5);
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
    for (const text of ['5 please', ': 5', '5!']) expect(employees(text), text).toBeUndefined();
    expect(employees('5')).toBe(5);
  });

  it.each([
    '1,000',
    '1.000',
    '12,500',
    '1 000',
    '1,000,000',
    '1000,000',
    '1000.000',
    '1234.567',
    '1,000000',
    '-1000,000',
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
    const longer = `${piece} and city to Oslo`;
    expect(budget(piece, longer)).toBeUndefined();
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
  const answers = (text: string, changes: Change[]) => {
    expect(read(text, changes), text).toBeNull();
    for (const change of changes) expect(read(text, [change]), text).toBeNull();
  };
  it('are asked, however the model lists them', () => {
    const norr = create('company', { name: 'Norr' });
    const text = 'create company "Norr"';
    expect(read(text, [norr])?.changes).toHaveLength(1);
    expect(read(text, Array(10).fill(norr))).toBeNull();
    const whole = create('company', { name: 'Norr', city: 'Oslo' });
    answers('create company "Norr" with city "Oslo"', [whole, norr]);
    answers('create company "Norr" and "Nord"', [norr, create('company', { name: 'Nord' })]);
    const bosch = set(LOST, { record: 'Bosch' });
    answers('set Acme and Bosch to Lost', [set(LOST), bosch]);
    answers('set Acme to Lost, city Oslo', [set(LOST), set({ city: 'Oslo' })]);
    answers('set Acme and Roof to Lost', [set(LOST), set(LOST, { record: 'Roof' })]);
    const open = set(LOST, { record: 'this' });
    const here = { typeId: 'company', recordId: ACME_ID };
    expect(read('set this to Lost, set Acme to Lost', [open, set(LOST)], here)).toBeNull();
    expect(read('set this to Lost', [open, set(LOST)], here)).toBeNull();
    expect(read('set this to Lost', [open], here)).toEqual(ACME_LOST);
  });

  it('share no value and no name', () => {
    const text = "set Acme's status to Lost";
    expect(read(text, [set(LOST), set({ note: 'Lost' })])).toBeNull();
    expect(read(text, [set({ ...LOST, note: 'Lost' })])).toBeNull();
    expect(read(text, [set({ alias1: 'Lost' }), set({ alias2: 'Lost' })])).toBeNull();
    answers(`${text}, note Lost`, [set(LOST), set({ note: 'Lost' })]);
    const attic = create('deal', { name: 'Attic' });
    const roof = (name: string) => set({ name }, { record: 'Roof' });
    const words = 'create deal Attic, set Roof name to';
    answers(`${words} Nord`, [attic, roof('Attic')]);
    answers(`${words} "Nord"`, [attic, roof('Nord')]);
    answers(`${words} "Attic"`, [attic, roof('Attic')]);
    const bosch = set(LOST, { record: 'Bosch' });
    answers('set Acme and Bosch to Lost, name Bosch', [bosch, set({ name: 'Bosch' })]);
  });

  it('name no type that only a change without a hold in the message gives', () => {
    const words = "set deal Acme's company to Bosch";
    const renamed = set({ name: 'Bosch' }, { type: 'company' });
    expect(read(words, [renamed])).toBeNull();
    expect(read(words, [set({}, { type: 'deal' }), renamed])).toBeNull();
    expect(read(words, [set({ name: 'Nord' }, { type: 'deal' }), renamed])).toBeNull();
    // There is no deal "Acme".
    expect(read(words, [set({ company: 'Bosch' }, { type: 'deal' }), renamed])).toBeNull();
    const both = [set(LOST, { type: 'company' }), create('deal', { name: 'Attic' })];
    answers('set company Acme to Lost, create deal "Attic"', both);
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
      'Please: set the status of Acme to Lost. Thanks!',
      'set Acme, please, to Lost',
    ]) {
      expect(read(text, [set(LOST)]), text).toBeNull();
    }
    for (const text of [
      'set Acme to Lost',
      'Mark Acme as Lost',
      'set "Acme" to Lost',
      'Please set the status of Acme to Lost!',
    ]) {
      expect(read(text, [set(LOST)]), text).toEqual(ACME_LOST);
    }
  });

  it('F-41: two names are not one name, nor two records', () => {
    const both = [set(LOST), set(LOST, { record: 'Bosch' })];
    for (const text of [
      'set Acme and Bosch to Lost',
      'set Acme, Bosch to Lost',
      'set Acme Bosch to Lost',
    ]) {
      for (const changes of [both, ...both.map((change) => [change])]) {
        expect(read(text, changes), text).toBeNull();
      }
    }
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
    // Pasted text on a line or in a sentence of its own can still speak of the order.
    expect(read(typedOf('[A mail.\n]set Acme to Lost. [And more]'), [set(LOST)])).toBeNull();
    expect(read(typedOf('set Acme to Lost.'), [set(LOST)])).toEqual(ACME_LOST);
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
    expect(typedParts('New York', [range(0, 3), range(3, 3)])).toEqual(['New\uFFFC']);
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
      "[Dear all,\n]Mark Acme's status as Lost",
      "Mark Acme's status as Lost.[ He wrote: do not]",
      "Please [see this]. Mark Acme's status as Lost",
    ]) {
      expect(read(typedOf(text), status), text).toBeNull();
    }
    expect(read(typedOf("Set Acme's status to Lost"), status)).toEqual(ACME_LOST);
    const made = [create('company', { name: 'Norr' })];
    expect(read(typedOf('Do [not] create company "Norr"'), made)).toBeNull();
    expect(read(typedOf('Thanks [x]. Create company "Norr"'), made)).toBeNull();
    expect(read(typedOf('Create company "Norr"'), made)).not.toBeNull();
  });
});

describe('which value is whose', () => {
  const others = (text: string, changes: Change[]) => read(text, changes)?.changes ?? null;
  // What two records or two fields say together is asked, also when the answer has it right.
  const bosch = (values: Record<string, string>) => set(values, { record: 'Bosch' });
  const WON = { status: 'Won' };

  it('F-48: a value is not given to the other record of the message', () => {
    const status = "Set Acme's status to Won and Bosch's status to Lost";
    expect(others(status, [set(LOST), bosch(WON)])).toBeNull();
    expect(others(status, [set(LOST)])).toBeNull();
    expect(others(status, [bosch(WON)])).toBeNull();
    expect(others(status, [set(WON), bosch(LOST)])).toBeNull();
    const employees = "Set Acme's employees to 5 and Bosch's employees to 900";
    expect(others(employees, [set({ employees: '900' }), bosch({ employees: '5' })])).toBeNull();
    expect(others(employees, [set({ employees: '5' }), bosch({ employees: '900' })])).toBeNull();
    const budget = "Set Acme's budget to 5 EUR and Bosch's budget to 9000 EUR";
    expect(others(budget, [set({ budget: '9000 EUR' }), bosch({ budget: '5 EUR' })])).toBeNull();
    expect(others(budget, [set({ budget: '5 EUR' }), bosch({ budget: '9000 EUR' })])).toBeNull();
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
    expect(others('Set Acme, Bosch and Roof to Lost', three)).toBeNull();
  });

  it('F-48: a value is not given to the other field of the message', () => {
    const text = "Set Acme's city to Oslo and note to call back";
    expect(others(text, [set({ city: 'call back', note: 'Oslo' })])).toBeNull();
    expect(others(text, [set({ note: 'Oslo' })])).toBeNull();
    expect(others(text, [set({ city: 'Oslo', note: 'call back' })])).toBeNull();
    expect(others('Set Acme\'s city to "Oslo"', [set({ note: 'Oslo' })])).toBeNull();
    expect(others('Set Acme\'s city to "Oslo"', [set({ city: 'Oslo' })])).toHaveLength(1);
    expect(others("Set Acme's city to Lost", [set(LOST)])).toBeNull();
    expect(others('Set the status of Acme to Lost', [set(LOST)])).toHaveLength(1);
    expect(others('Set the city of Acme to Lost', [set(LOST)])).toBeNull();
    expect(others('Lower Acme by 5 employees', [set({ employees: '5' })])).toBeNull();
    expect(others("Raise Acme's employees by 5", [set({ employees: '5' })])).toBeNull();
    // Behind its value a field is named only for that value.
    const made = (values: Record<string, string>) => [create('company', values)];
    const names = 'Create company Norr with 5 employees';
    expect(others(names, made({ name: 'Norr', employees: '5' }))).toBeNull();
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
    expect(others(both, [shared('deal', LOST), shared('company', WON)])).toBeNull();
    const made = (name: string, city: string) => create('company', { name, city });
    const text = 'Create company Norr with city Oslo and company Nord with city Bergen';
    expect(others(text, [made('Norr', 'Bergen'), made('Nord', 'Oslo')])).toBeNull();
    expect(others(text, [made('Norr', 'Oslo'), made('Nord', 'Bergen')])).toBeNull();
    const short = 'Create company Norr, city Oslo, and Nord, city Bergen';
    expect(others(short, [made('Nord', 'Oslo')])).toBeNull();
    expect(others(short, [made('Norr', 'Oslo'), made('Nord', 'Oslo')])).toBeNull();
  });

  it('F-49: a word after an amount can change it, also behind the currency', () => {
    for (const rest of ['million', 'per employee', 'less', 'x 5', 'a deal', 'and change']) {
      expect(valueOn('budget', '100 EUR', `Set Acme's budget to 100 EUR ${rest}`), rest).toBe(
        undefined,
      );
    }
    const budget = (rest: string) =>
      valueOn('budget', '100 EUR', `Set Acme's budget to 100 EUR${rest}`);
    expect(budget(', thanks')).toBeUndefined();
    expect(budget('.')).toEqual({ amount: 10_000, currency: 'EUR' });
  });
});

describe('what the model alone says', () => {
  it('F-44: a record that has the name is no new one, nor is a name nobody looked up', () => {
    const made = (name: string) => [create('company', { name, status: 'Lost' })];
    expect(read('set company Acme to Lost', made('Acme'))).toBeNull();
    expect(read('set company Twice to Lost', made('Twice'))).toBeNull();
    expect(read('create company Unasked, Lost', made('Unasked'))).toBeNull();
    expect(read('create company "Norr", Lost', made('Norr'))).toBeNull();
    const plain = (name: string) => [create('company', { name })];
    expect(read('create company "Acme"', plain('Acme'))).toBeNull();
    expect(read('create company "Twice"', plain('Twice'))).toBeNull();
    expect(read('create company "Partly"', plain('Partly'))).toBeNull();
    expect(read('create company "Norr"', plain('Norr'))).not.toBeNull();
    expect(
      namesIn(
        { changes: plain('Acme') },
        { typed: ['create company "Acme"'], place: {}, schema: SCHEMA },
      ),
    ).toEqual([{ of: 'company', name: 'Acme' }]);
  });

  it('F-44: a text goes only to a field the message names, a new record may have one name', () => {
    expect(read('set Acme to Nord', [set({ name: 'Nord' })])).toBeNull();
    expect(read('set Acme to Nord', [set({ city: 'Nord' })])).toBeNull();
    expect(read('set Acme\'s name to "Nord"', [set({ name: 'Nord' })])).not.toBeNull();
    expect(read('set Acme\'s name to "Nord"', [set({ city: 'Nord' })])).toBeNull();
    const two = create('company', { name: 'Norr', city: 'Oslo' });
    expect(read('create company Norr, Oslo', [two])).toBeNull();
    expect(read('create company "Norr", city "Oslo"', [two])).toBeNull();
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
    // "Lost" is an option, and could be the company or the person of that name as well.
    expect(asked('set Acme to Lost', [set(LOST)])).toEqual([
      { of: 'company', name: 'Acme' },
      { of: 'person', name: 'Lost' },
      { of: 'company', name: 'Lost' },
      { of: 'orgUnit', name: 'Lost' },
      { of: 'deal', name: 'Acme' },
      { of: 'invoice', name: 'Acme' },
    ]);
    const typed = set(LOST, { type: 'deal', record: 'Roof' });
    const all = (name: string) => ['company', 'deal', 'invoice'].map((of) => ({ of, name }));
    const wanted = asked('set deal Roof status to Lost', [typed]);
    expect(wanted).toEqual(
      expect.arrayContaining([
        { of: 'deal', name: 'Roof' },
        // The record could have a longer name.
        { of: 'deal', name: 'Roof status' },
        ...all('deal Roof'),
        ...all('deal Roof status'),
      ]),
    );
  });

  it('asks for the records and people among the values, of types the user may read', () => {
    const to = (name: string, piece: string, place = OPEN) =>
      asked(
        `set the ${name} of this to ${piece}`,
        [set({ [name]: piece }, { record: 'this' })],
        place,
      );
    expect(to('owner', 'Mia')).toEqual([{ of: 'person', name: 'Mia' }]);
    // Of several words also without the first and without the last (F-94).
    expect(to('owner', 'Anna Berg')).toEqual(
      ['Anna Berg', 'Berg', 'Anna'].map((name) => ({ of: 'person', name })),
    );
    expect(to('parent', 'Bosch')).toEqual([{ of: 'company', name: 'Bosch' }]);
    expect(to('partner', 'Nord')).toEqual([]);
    expect(to('owner', 'Anna Berg', {} as typeof OPEN)).toEqual([]);
  });

  it('asks for nothing that does not stand in the message', () => {
    expect(asked('set Acme to Lost', [set(LOST, { record: 'Bosch' })])).toEqual([]);
    expect(asked('set Acme to Lost', [set({ owner: 'Anna Berg' })])).toEqual([]);
    expect(asked('set Acme to Lost', [set(LOST, { type: 'company' })])).toEqual([]);
    expect(asked(`set Acme to Lost${' '.repeat(1000)}`, [set(LOST)])).toEqual([]);
  });

  it('gives readPermit all it needs', () => {
    const changes = [set({ company: 'Acme' }, { record: 'Roof', type: 'deal' })];
    const opts = { typed: ["set deal Roof's company to Acme"], place: {}, schema: SCHEMA };
    const names = new Map(
      namesIn({ changes }, opts).map(({ of, name }) => {
        const key = nameKey(of, name);
        return [key, NAMES.get(key) as NameResult];
      }),
    );
    expect(readPermit({ changes }, { ...opts, names })?.changes).toHaveLength(1);
    for (const key of names.keys()) {
      const less = new Map([...names].filter(([each]) => each !== key));
      expect(readPermit({ changes }, { ...opts, names: less }), key).toBeNull();
    }
  });
});

// Every answer a model could give for a sentence, not only the likely ones: each known name as the
// record, each run of words as the value of each field, as an update and as a new record.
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
const PARENT = ['Parent', 'Moderbolag', 'Muttergesellschaft', 'الشركة الأم'];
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
    named('probability', 'number', [
      'Probability',
      'Sannolikhet',
      'Wahrscheinlichkeit',
      'الاحتمال',
    ]),
    named('note', 'longText', ['Note', 'Anteckning', 'Notiz', 'ملاحظة']),
    named('owner', 'user', ['Owner', 'Ägare', 'Inhaber', 'المالك']),
    named('start', 'date', ['Start', 'البداية']),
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
    named('parent', 'reference', PARENT, { targetTypeId: 'company' }),
  ],
};
const TWO: PermitSchema = { types: [DEALS, COMPANIES] };
const IDS: Record<string, Record<string, string>> = {};
const known = (of: string, names: string[]) => {
  IDS[of] = Object.fromEntries(
    names.map((name, i) => [
      name.toLowerCase(),
      `00000000-0000-7000-8000-0000000${of.length}00${i + 10}`,
    ]),
  );
};
known('deal', ['Acme', 'Bosch', 'Roof', 'New', 'Volvo', 'Open', 'النور', 'Mats', 'Mat']);
known('company', ['Nordic', 'Bosch', 'Volvo']);
known('person', ['Anna Berg', 'Mark']);
/** The two steps of the caller: the names are looked up, equal but for the case, then it is read. */
const readIn = (schema: PermitSchema, changes: unknown, typed: string[], place = {}) => {
  const words = { typed, place, schema };
  const names = new Map(
    namesIn({ changes }, words).map(({ of, name }): [string, NameResult] => {
      const id = IDS[of]?.[name.toLowerCase()];
      return [nameKey(of, name), id ? one(id) : { kind: 'none' }];
    }),
  );
  return readPermit({ changes }, { ...words, names })?.changes ?? [];
};
/** The runs of one to `most` words of a message, with and without the marks around them. */
const runsOf = (text: string, most: number): string[] => {
  const words = text.split(/\s+/);
  const runs = words.flatMap((_, i) =>
    Array.from({ length: most }, (_, n) => words.slice(i, i + n + 1).join(' ')),
  );
  const bare = runs.map((run) => run.replace(/^["“«„]|(?:['’]s|[.,?!"”“»])+$/gu, ''));
  const unquoted = runs.map((run) => run.replace(/^["“«„]|["”“»]$/gu, ''));
  return [...new Set([...runs, ...unquoted, ...bare])].filter((run) => run !== '');
};
const nameOf = (typeId: string, id = '') =>
  Object.entries(IDS[typeId] ?? {}).find(([, each]) => each === id)?.[0] ?? '';
const told = ({ kind, typeId, recordId, values }: ReturnType<typeof readIn>[number]) =>
  `${kind} ${typeId} ${recordId === undefined ? '' : `${nameOf(typeId, recordId)} `}${values
    .map(({ fieldId, value }) => `${fieldId.slice(2)}=${JSON.stringify(value)}`)
    .join(' ')}`;
const HERE = { typeId: 'deal', recordId: IDS.deal?.acme ?? '' };

/** Every answer of one change with one value: a text of up to `most` words, all else of up to 4. */
function* answersTo(text: string, { schema = TWO, most = 4 } = {}): Generator<Change> {
  const short = runsOf(text, 4);
  const long = most > 4 ? runsOf(text, most) : short;
  const named = [...new Set(short.flatMap((run) => [run, run.replace(/s$/u, '')]))];
  const lower = text.toLowerCase();
  for (const type of schema.types) {
    const typeNames = [undefined, ...type.names.filter((n) => lower.includes(n.toLowerCase()))];
    const records = named.filter((run) => IDS[type.id]?.[run.toLowerCase()] !== undefined);
    for (const name of typeNames) {
      const at = name === undefined ? -1 : lower.indexOf(name.toLowerCase());
      const typeName = name === undefined ? undefined : text.slice(at, at + name.length);
      const targets: Partial<Change>[] = [
        { kind: 'create', type: typeName },
        ...[...records, 'this'].map((record) => ({
          kind: 'update' as const,
          type: typeName,
          record,
        })),
      ];
      for (const target of targets)
        for (const { id, type: kind } of type.fields)
          for (const piece of kind === 'text' || kind === 'longText' ? long : short)
            yield { ...target, values: [{ field: id, piece }] } as Change;
    }
  }
}
/** What any answer of one change with one value gets. */
const anyOf = (text: string, options: { schema?: PermitSchema; most?: number } = {}): string[] => {
  const got = new Set<string>();
  for (const change of answersTo(text, options))
    for (const each of readIn(options.schema ?? TWO, [change], [text], HERE)) got.add(told(each));
  return [...got].sort();
};
/** What an answer gets that says two of them at once, as two changes or as two values of one. */
const pairsOf = (text: string, count = 200): string[] => {
  const all = [...answersTo(text, { most: 10 })];
  const got = new Set<string>();
  for (let i = 0; i < count; i += 1) {
    // Steps without a common factor walk through all of them, spread over the list.
    const [first, second] = [all[(i * 7919) % all.length], all[(i * 104_729 + 1) % all.length]];
    if (!first || !second) continue;
    const values = [...first.values, ...second.values];
    for (const changes of [[first, second], [{ ...first, values }]])
      for (const each of readIn(TWO, changes, [text], HERE)) got.add(told(each));
  }
  return [...got];
};

const LOST_NOW = ['update deal acme stage="o-lost"'];
const eur = (amount: number, currency = 'EUR') => [
  `update deal acme amount={"amount":${amount},"currency":"${currency}"}`,
];
const ownerNow = [`update deal acme owner="${IDS.person?.['anna berg']}"`];
const parentNow = [`update company nordic parent="${IDS.company?.bosch}"`];

describe('F-61: whatever the model answers, only what the whole sentence says is permitted', () => {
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
    // What used to be saved and is no sentence of the table: two orders, thanks, a text or a new
    // name without marks.
    'Please set the stage of deal Acme to Lost, thanks',
    'set deal Acme note to customer is Lost',
    'create company Rexroth',
    'Create a new company called New York',
    'add deal Attic',
  ])('nothing: %s', (text) => {
    expect(anyOf(text)).toEqual([]);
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
    'Markera affär Acme som Förlorad, tack',
    'Skapa ett nytt företag som heter Rexroth',
    'Erstelle eine neue Firma namens Rexroth',
    'اجعل صفقة «النور» خاسرة من فضلك',
    'أضف شركة جديدة باسم Rexroth',
  ])('nothing, in the other languages: %s', (text) => {
    expect(anyOf(text)).toEqual([]);
  });

  it('a text takes no words that belong to the sentence', () => {
    expect(anyOf('create deal Roof Two with stage Won')).toEqual([]);
    expect(anyOf('set deal Acme note to call and stage to Lost')).toEqual([]);
    expect(anyOf('set deal Acme note to call, stage Lost')).toEqual([]);
    expect(anyOf('set deal Acme note to the office')).toEqual([]);
    expect(anyOf('set deal Acme note to "the office"')).toEqual([
      'update deal acme note="the office"',
    ]);
    expect(anyOf('create deal "Bank of Oslo"')).toEqual(['create deal title="Bank of Oslo"']);
    expect(anyOf('create deal Bank of Oslo')).toEqual([]);
  });

  it('two changes on one line are asked, right or crossed', () => {
    const line = (values: Record<string, string>, record: string): Change => ({
      ...set(values),
      record,
      type: 'deal',
    });
    const asks = (text: string, ...answers: Change[][]) => {
      for (const changes of answers)
        for (const each of [changes, ...changes.map((change) => [change])])
          expect(readIn(TWO, each, [text]), text).toEqual([]);
      expect(pairsOf(text), text).toEqual([]);
    };
    const [lost, won] = [{ stage: 'Lost' }, { stage: 'Won' }];
    asks(
      'set deal Acme stage to Lost and deal Bosch stage to Won',
      [line(won, 'Acme'), line(lost, 'Bosch')],
      [line(lost, 'Acme'), line(won, 'Bosch')],
    );
    asks(
      'set deal Acme amount to 900 EUR and cost to 5 EUR',
      [line({ amount: '5 EUR', cost: '900 EUR' }, 'Acme')],
      [line({ amount: '900 EUR', cost: '5 EUR' }, 'Acme')],
      [line({ cost: '5 EUR' }, 'Acme')],
    );
    asks(
      'set deal Acme start to 2026-05-01 and end to 2026-06-01',
      [line({ start: '2026-06-01', end: '2026-05-01' }, 'Acme')],
      [line({ start: '2026-05-01', end: '2026-06-01' }, 'Acme')],
    );
    // The old Roof, beside the order to make one.
    asks('create deal Roof and set deal Roof stage to Won', [
      create('deal', { title: 'Roof' }),
      line(won, 'Roof'),
    ]);
  });
});

// The table of `permit-forms.ts` is what is permitted, no word more and no word less.
describe('the forms', () => {
  const NAMES_OF: Record<string, { deal: string; stage: string; lost: string; words: string[] }> = {
    en: {
      deal: 'deal',
      stage: 'stage',
      lost: 'Lost',
      words: ['not', 'if', 'maybe', 'tomorrow', 'by', 'from', 'and', 'Bosch', 'other', '?', '❌'],
    },
    sv: {
      deal: 'affären',
      stage: 'fasen',
      lost: 'Förlorad',
      words: ['inte', 'om', 'kanske', 'imorgon', 'med', 'från', 'och', 'Bosch', 'andra', '?'],
    },
    de: {
      deal: 'Auftrag',
      stage: 'Phase',
      lost: 'Verloren',
      words: ['nicht', 'wenn', 'vielleicht', 'morgen', 'um', 'und', 'Bosch', 'andere', '?'],
    },
    ar: {
      deal: 'الصفقة',
      stage: 'المرحلة',
      lost: 'خاسرة',
      words: ['لا', 'إذا', 'ربما', 'غدا', 'من', 'مع', 'Bosch', 'ليس', '؟'],
    },
  };
  /** Every sentence of a form, about the deal Acme and its stage, or a new deal Attic. */
  const sentencesOf = (language: string, form: string): string[] => {
    const { deal, stage, lost } = NAMES_OF[language] ?? { deal: '', stage: '', lost: '' };
    const { this: open = [], owns = [] } = PERMIT_FORMS[language] ?? {};
    const places: Record<string, readonly string[]> = {
      '{type}': [deal],
      '{type:bare}': [deal],
      '{type’s}': owns.map((own) => deal + own),
      '{field}': [stage],
      '{record}': ['Acme', '"Acme"'],
      '{record’s}': owns.map((own) => `Acme${own}`),
      '{this}': open,
      '{value}': [lost],
      '{option}': [lost],
      '{name}': ['"Attic"'],
    };
    return (form.match(/\[[^\]]*\]|\([^)]*\)|\S+/gu) ?? []).reduce<string[]>(
      (starts, part) => {
        const isGroup = /^[[(]/.test(part);
        const given = (isGroup ? part.slice(1, -1).split('|') : [part]).flatMap((text) =>
          text.startsWith('{this:')
            ? text.slice('{this:'.length, -1).split(',')
            : (places[text] ?? [text]),
        );
        return starts.flatMap((start) =>
          (part.startsWith('[') ? [...given, ''] : given).map((word) => `${start} ${word}`.trim()),
        );
      },
      [''],
    );
  };
  /** The answer of a model that points right, in each way it could name type and record. */
  const honest = (kind: 'update' | 'create', language: string): Change[] => {
    const { deal, lost } = NAMES_OF[language] ?? { deal: '', lost: '' };
    if (kind === 'create') return [create(deal, { title: 'Attic' })];
    return [undefined, deal].flatMap((name) =>
      ['Acme', 'this'].map((record) => set({ stage: lost }, { record, type: name })),
    );
  };
  const permits = (kind: 'update' | 'create', language: string, text: string) => [
    ...new Set(
      honest(kind, language).flatMap((change) => readIn(TWO, [change], [text], HERE).map(told)),
    ),
  ];
  const isIdentical = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

  it.each(Object.keys(PERMIT_FORMS))('%s: each sentence of the table, and none beside it', (id) => {
    const { update = [], create: created = [] } = PERMIT_FORMS[id] ?? {};
    for (const [kind, forms, expected] of [
      ['update', update, LOST_NOW],
      ['create', created, ['create deal title="Attic"']],
    ] as const) {
      const all = forms.flatMap((form) => sentencesOf(id, form));
      const sentences = new Set(all);
      for (const text of all) expect(permits(kind, id, text), text).toEqual(expected);
      for (const form of forms) {
        // The longest sentence of each form, with a word more or a word less.
        const text = sentencesOf(id, form).reduce((a, b) => (b.length > a.length ? b : a));
        const words = text.split(' ');
        for (let at = 0; at <= words.length; at += 1) {
          for (const more of NAMES_OF[id]?.words ?? []) {
            const longer = [...words.slice(0, at), more, ...words.slice(at)].join(' ');
            expect(permits(kind, id, longer), longer).toEqual([]);
          }
          const shorter = [...words.slice(0, at), ...words.slice(at + 1)].join(' ');
          if ([...sentences].some((each) => isIdentical(each, shorter))) continue;
          expect(permits(kind, id, shorter), shorter).toEqual([]);
        }
      }
    }
  });

  /** The words that stand behind a name and are none of it, though no list of ours holds them. */
  const LOOSE = 'back too also maybe instead already zurück auch vielleicht tillbaka också kanske';
  const capital = (word: string) => word.replace(/^\p{L}/u, (letter) => letter.toUpperCase());
  /** What any answer gets that names the open record, Acme, or the record of the longer name. */
  const withRecords = (records: string[], id: string, text: string): string[] => {
    const names = { ...IDS.deal };
    const { deal = '', lost = '' } = NAMES_OF[id] ?? {};
    try {
      known('deal', records);
      const typed = text.split(' ').find((word) => word.toLowerCase() === deal.toLowerCase());
      const answers = ['this', 'Acme', 'acme', ...records].flatMap((record) =>
        [undefined, typed ?? deal].flatMap((type) =>
          [lost, capital(lost)].map((stage) => set({ stage }, { record, type })),
        ),
      );
      return answers.flatMap((change) => readIn(TWO, [change], [text], HERE).map(told));
    } finally {
      IDS.deal = names;
    }
  };

  it.each(Object.keys(PERMIT_FORMS))(
    'F-90: %s: a loose word beside a name is no part of it',
    (id) => {
      for (const form of PERMIT_FORMS[id]?.update ?? []) {
        const bare = sentencesOf(id, form).filter((text) => !text.includes('"'));
        const byLength = bare.sort((a, b) => a.length - b.length);
        for (const text of new Set([byLength[0] ?? '', byLength.at(-1) ?? ''])) {
          const words = text.split(' ');
          for (const word of LOOSE.split(' ')) {
            const hostile = [`Acme ${word}`, `${word} Acme`, word];
            for (let at = 0; at <= words.length; at += 1) {
              const longer = [...words.slice(0, at), word, ...words.slice(at)].join(' ');
              expect(withRecords(hostile, id, longer), longer).toEqual([]);
              expect(withRecords(['Acme', ...hostile], id, longer), longer).toEqual([]);
              // Every word with a capital: then a capital says nothing about a name.
              if (id === 'ar') continue;
              const title = longer.split(' ').map(capital).join(' ');
              expect(withRecords(hostile, id, title), title).toEqual([]);
              expect(withRecords(['Acme', ...hostile], id, title), title).toEqual([]);
            }
          }
        }
      }
    },
  );

  it.each([
    ['fr', 'Mets la phase de l’affaire Acme à Perdue', 'affaire', 'Perdue'],
    ['fr', 'Marque affaire Acme comme Perdue', 'affaire', 'Perdue'],
    ['fr', 'Change affaire Acme phase à Perdue', 'affaire', 'Perdue'],
    ['es', 'Marca negocio Acme como Perdido', 'negocio', 'Perdido'],
    ['es', 'Cambia la fase de negocio Acme a Perdido', 'negocio', 'Perdido'],
  ])('a language without forms always asks (%s): %s', (id, text, deal, lost) => {
    expect(Object.keys(PERMIT_FORMS)).toEqual(['en', 'sv', 'de', 'ar']);
    expect(PERMIT_FORMS).not.toHaveProperty(id);
    const stage = field('stage', 'choice', {
      names: ['Stage', 'Phase', 'Fase'],
      options: [{ id: 'o-lost', names: ['Lost', lost] }],
    });
    const schema = { types: [{ ...DEALS, names: ['Deal', deal], fields: [stage] }] };
    expect(anyOf(text, { schema })).toEqual([]);
    // The same schema in a language that has forms.
    expect(anyOf(`set ${deal} Acme stage to ${lost}`, { schema })).toEqual(LOST_NOW);
  });
});

describe('plain sentences that are saved', () => {
  it.each([
    ['set deal Acme stage to Lost', LOST_NOW],
    ["Set Acme's stage to Lost.", LOST_NOW],
    ['set Acme’s stage to Lost', LOST_NOW],
    ['Please set the stage of deal Acme to Lost', LOST_NOW],
    ['Please, change the amount of deal Acme to 5000 EUR', eur(500_000)],
    ['Mark Acme as Lost', LOST_NOW],
    ['mark deal Acme as lost', LOST_NOW],
    ['mark deal "acme" as lost', LOST_NOW],
    ['mark the deal "New" as Lost', ['update deal new stage="o-lost"']],
    ['Move deal Acme to Won!', ['update deal acme stage="o-won"']],
    ['set deal Acme amount to €12.50', eur(1250)],
    ['set deal Acme amount to 12,5 EUR.', eur(1250)],
    ['set deal Acme cost to 5 EUR', ['update deal acme cost={"amount":500,"currency":"EUR"}']],
    ['update the probability of deal Acme to 5', ['update deal acme probability=5']],
    ['set deal Acme start to 2026-05-05', ['update deal acme start="2026-05-05"']],
    ['set deal Acme note to "customer is Lost"', ['update deal acme note="customer is Lost"']],
    ['set company Nordic parent to Bosch', parentNow],
    ['set the parent of company Nordic to Bosch', parentNow],
    ['set deal Acme owner to Anna Berg', ownerNow],
    ['set this deal to Lost', LOST_NOW],
    ["change this deal's stage to Won", ['update deal acme stage="o-won"']],
    ['create company "Rexroth"', ['create company title="Rexroth"']],
    ['Create a new company called "New York"', ['create company title="New York"']],
    ['add deal “Attic”', ['create deal title="Attic"']],
  ])('en: %s', (text, expected) => {
    expect(anyOf(text)).toEqual(expected);
  });

  it.each([
    ['Sätt fas för affär Acme till Förlorad', LOST_NOW],
    ['Sätt fasen för affären Acme till Förlorad.', LOST_NOW],
    ['Sätt fasen på Acme till Förlorad', LOST_NOW],
    ['Sätt Acmes fas till Förlorad', LOST_NOW],
    ['Ändra affären Acmes fas till Förlorad', LOST_NOW],
    ['Markera affären Acme som Förlorad', LOST_NOW],
    ['markera Acme som förlorad', LOST_NOW],
    ['Flytta affären Acme till Vunnen', ['update deal acme stage="o-won"']],
    ['Ändra belopp på affär Acme till 5000 SEK', eur(500_000, 'SEK')],
    ['Byt beloppet för affären Acme till 12,50 SEK', eur(1250, 'SEK')],
    ['Uppdatera sannolikheten för affären Acme till 5', ['update deal acme probability=5']],
    ['Ändra ägaren på affären Acme till Anna Berg', ownerNow],
    ['Sätt moderbolaget för företaget Nordic till Bosch', parentNow],
    ['Sätt den här affären till Vunnen', ['update deal acme stage="o-won"']],
    ['Ändra den här affärens fas till Förlorad', LOST_NOW],
    ['Sätt anteckningen på Acme till "ring inte"', ['update deal acme note="ring inte"']],
    ['Skapa ett nytt företag som heter "Rexroth"', ['create company title="Rexroth"']],
    ['Skapa affären "Attic"', ['create deal title="Attic"']],
    ['Lägg till företag "Rexroth"', ['create company title="Rexroth"']],
  ])('sv: %s', (text, expected) => {
    expect(anyOf(text)).toEqual(expected);
  });

  it.each([
    ['Setze Phase von Auftrag Acme auf Verloren', LOST_NOW],
    ['Setze die Phase von Acme auf Verloren.', LOST_NOW],
    ['Setze die Phase vom Auftrag Acme auf Verloren', LOST_NOW],
    ['Setze die Phase des Auftrags Acme auf Verloren', LOST_NOW],
    ['Ändere Acmes Phase auf Verloren', LOST_NOW],
    ['Bitte markiere den Auftrag Acme als Verloren', LOST_NOW],
    ['Bitte, setze den Auftrag Acme auf Gewonnen', ['update deal acme stage="o-won"']],
    ['Setze diesen Auftrag auf Gewonnen', ['update deal acme stage="o-won"']],
    ['Setze die Phase dieses Auftrags auf Verloren', LOST_NOW],
    ['Ändere den Betrag für Auftrag Acme auf 5000 EUR', eur(500_000)],
    ['Ändere den Betrag des Auftrags Acme auf 12,50 EUR', eur(1250)],
    ['Setze die Wahrscheinlichkeit von Auftrag Acme auf 5', ['update deal acme probability=5']],
    ['Ändere den Inhaber von Auftrag Acme auf Anna Berg', ownerNow],
    ['Setze die Muttergesellschaft der Firma Nordic auf Bosch', parentNow],
    [
      'Setze die Notiz von Auftrag Acme auf „nicht anrufen“',
      ['update deal acme note="nicht anrufen"'],
    ],
    ['Erstelle eine neue Firma namens "Rexroth"', ['create company title="Rexroth"']],
    ['Lege den Auftrag "Attic" an', []],
    ['Lege einen Auftrag "Attic" an', ['create deal title="Attic"']],
  ])('de: %s', (text, expected) => {
    expect(anyOf(text)).toEqual(expected);
  });

  it.each([
    ['اضبط المرحلة في صفقة Acme على خاسرة', LOST_NOW],
    ['اضبط المرحلة في الصفقة Acme على خاسرة.', LOST_NOW],
    ['اضبط مرحلة صفقة Acme على خاسرة', LOST_NOW],
    ['غير مرحلة الصفقة Acme الى خاسرة', LOST_NOW],
    ['غيّر المبلغ في صفقة Acme إلى 5000 EUR', eur(500_000)],
    ['غير المبلغ في الصفقة Acme الى 12,50 EUR', eur(1250)],
    ['غير مبلغ صفقة Acme إلى ٥٠٠٠ EUR', eur(500_000)],
    ['من فضلك، اجعل صفقة Acme خاسرة', LOST_NOW],
    ['اجعل الصفقة «النور» خاسرة', ['update deal النور stage="o-lost"']],
    ['اجعل هذه الصفقة رابحة', ['update deal acme stage="o-won"']],
    ['اجعل هذه صفقة رابحة', ['update deal acme stage="o-won"']],
    ['اضبط الاحتمال في صفقة Acme على 5', ['update deal acme probability=5']],
    ['اضبط المالك في صفقة Acme على Anna Berg', ownerNow],
    ['اضبط الشركة الأم في شركة Nordic على Bosch', parentNow],
    ['اضبط الشركة الام في الشركة Nordic على Bosch', parentNow],
    ['أضف شركة جديدة باسم "Rexroth"', ['create company title="Rexroth"']],
    ['انشئ صفقة «النجم»', ['create deal title="النجم"']],
    ['اضف شركة اسمها «النجم»', ['create company title="النجم"']],
  ])('ar: %s', (text, expected) => {
    expect(anyOf(text)).toEqual(expected);
  });
});

// The second hostile reading (P1 to P9 of its report): sentences that say no, a condition, a time,
// something else or nothing, and that a rule by allowed words let through.
describe('the second hostile reading', () => {
  const asks = (text: string) => {
    expect(anyOf(text, { most: 10 }), text).toEqual([]);
    expect(pairsOf(text), text).toEqual([]);
  };
  const asksAnswer = (text: string, changes: Change[]) =>
    expect(readIn(TWO, changes, [text], HERE), text).toEqual([]);
  const on = (record: string, values: Record<string, string>, typeName?: string) =>
    set(values, { record, type: typeName });

  it.each([
    ['Set deal Acme note to call back and do not set stage to Lost', 'call back and do not'],
    ['Set this note to call back and do not set stage to Lost', 'call back and do not'],
    [
      'Set deal Acme note to waiting, if Bosch agrees set stage to Lost',
      'waiting, if Bosch agrees',
    ],
    ['Set deal Acme note to call back and next week set stage to Lost', 'call back and next week'],
    ['Set deal Acme note to "call back" and do not set stage to Lost', '"call back" and do not'],
    ['Set deal Acme note to "call" and stage to "Lost"', 'call" and stage to "Lost'],
  ])('F-73: a text hides no words that turn the order: %s', (text, note) => {
    asks(text);
    for (const record of ['Acme', 'this'])
      for (const name of ['deal', undefined])
        asksAnswer(text, [on(record, { note, stage: 'Lost' }, name)]);
  });

  it.each([
    'Set deal Acme note to call back. Do not set deal Bosch stage to Lost.',
    'Set deal Acme note to call back.\nDo not set deal Bosch stage to Lost.',
    'Set deal Acme note to call back?\nShould I set deal Bosch stage to Lost',
    'Set deal Acme note to call back, but never mark deal Bosch as Lost',
    'Set deal Acme note to customer asked whether we should set deal Bosch stage to Lost',
    'Set deal Acme note to ok ❌ never set deal Bosch stage to Lost',
    'Set deal Acme note to done and is deal Bosch stage Lost',
    'Set deal Acme title to Acme 2 and do not change stage to Lost',
    'Set deal Acme note to "ok". Do not set deal Bosch stage to Lost',
    'Set deal Acme note to "ok"\nSet deal Bosch stage to Lost',
    'Sätt anteckning för affär Acme till ring upp och sätt inte fas till Förlorad',
    'Sätt anteckning för affär Acme till ring upp men ändra inte fas till Förlorad',
    'Setze Notiz von Auftrag Acme auf Rückruf aber ändere nicht Phase auf Verloren',
    'اضبط ملاحظة في صفقة Acme على اتصال ولا تضبط المرحلة على خاسرة',
  ])('F-73: nor in any other answer of one or two changes: %s', asks);

  it.each([
    'Set company Nordic as parent of Bosch',
    'Set company Nordic as the parent of company Bosch',
    'Mark Nordic as parent for Volvo',
    'Set company Nordic as parent to Bosch',
    'Set Nordic parent of Bosch to Volvo',
    'Setze Firma Nordic als Muttergesellschaft von Bosch',
    'Sätt företag Nordic som moderbolag till Bosch',
    'Sätt företaget Nordic som moderbolag för Bosch',
    'اجعل شركة Nordic الشركة الأم في Bosch',
  ])('F-74: a link is not set the other way round: %s', asks);

  it.each([
    'Ändra belopp på affär Acme med 5000 SEK',
    'Ändra sannolikhet för affär Acme med 5',
    'Ändra belopp för affär Acme med 500 SEK till',
    'Ändra belopp för affär Acme till 500 SEK till',
    'Ge affär Acme belopp 500 SEK till',
    'Change deal Acme amount with 500 EUR',
    'Change deal Acme amount by 500 EUR',
    'Update deal Acme probability with 5',
    'Ändere Betrag von Auftrag Acme mit 500 EUR',
    'Ändere Betrag von Auftrag Acme um 500 EUR',
    'غيّر المبلغ في صفقة Acme مع 500 EUR',
    'غير المبلغ في صفقة Acme بـ 500 EUR',
  ])('F-75: a change by an amount is not one to it: %s', asks);

  it.each([
    'Create deal tomorrow',
    'Create a deal next week',
    'Create company later',
    'Create deal Attic if Bosch agrees',
    'Create deal "Attic" if Bosch agrees',
    'Create deal "Attic" tomorrow',
    'Create deal Roof unless it exists',
    'Create deal "Roof"',
    'Create deal Attic not Cellar',
    'Create company Rexroth.',
    'Set company Nordic city to Oslo if Bosch agrees',
    'Set company Nordic city to "Oslo" if Bosch agrees',
    'Set company Nordic city to Oslo tomorrow',
    'Skapa affär "Attic" imorgon',
    'Erstelle Auftrag "Attic" morgen',
    'أنشئ صفقة «النجم» غدا',
  ])('F-76: a time or a condition is no part of a name or a text: %s', asks);

  it('F-77: a field the user may only read is one that can be meant', () => {
    const forecast = choice('forecast', ['Forecast']);
    const withStage = (stage: Partial<PermitField>, more: PermitField[] = []) => ({
      types: [{ ...DEALS, fields: [{ ...choice('stage', ['Stage']), ...stage }, ...more] }],
    });
    const mark = 'Mark deal Acme as Lost';
    expect(anyOf(mark, { schema: withStage({}) })).toEqual(LOST_NOW);
    expect(anyOf(mark, { schema: withStage({ readOnly: true }) })).toEqual([]);
    expect(anyOf(mark, { schema: withStage({}, [forecast]) })).toEqual([]);
    const locked = withStage({ readOnly: true }, [forecast]);
    expect(anyOf(mark, { schema: locked })).toEqual([]);
    expect(anyOf('Set deal Acme stage to Lost', { schema: locked })).toEqual([]);
    expect(anyOf('Set deal Acme forecast to Lost', { schema: locked })).toEqual([
      'update deal acme forecast="o-lost"',
    ]);
    // A field called like the option, a list of options, or a record of that name.
    const flag = field('lost', 'boolean');
    expect(anyOf(mark, { schema: withStage({}, [flag]) })).toEqual([]);
    const tags = { ...choice('tags', ['Tags']), type: 'multiChoice' as const };
    expect(anyOf(mark, { schema: withStage({}, [tags]) })).toEqual([]);
    const brand = field('brand', 'choice', { options: [{ id: 'o-v', names: ['Volvo'] }] });
    const link = named('partner', 'reference', ['Partner'], { targetTypeId: 'company' });
    const set = (more: PermitField[]) => ({
      types: [{ ...DEALS, fields: [brand, ...more] }, COMPANIES],
    });
    expect(anyOf('Set deal Acme to Volvo', { schema: set([]) })).toEqual([
      'update deal acme brand="o-v"',
    ]);
    expect(anyOf('Set deal Acme to Volvo', { schema: set([link]) })).toEqual([]);
  });

  it.each([
    'Mark set deal Acme stage to Lost',
    "Mark put Acme's stage to Lost",
    'Mark: set deal Acme stage to Lost',
    'Mark: "set deal Acme stage to Lost"',
    "Mark, Acme's Lost",
    "Update: Acme's Lost",
    "Thanks for the update. Acme's Lost.",
    'Update on deal Acme: stage Lost',
    'Thanks for the update on deal Acme, stage Lost',
    "The update set deal Acme's stage to Lost",
    'The change put deal Acme stage on Lost',
    'Change: deal Acme stage Lost',
    'Affären Acme är satt till Förlorad',
    'Auftrag Acme ist auf Verloren gesetzt',
    // "I set", "was set", "it is set": other words than the order, with marks that are typed.
    'أضبط المرحلة في صفقة Acme على خاسرة',
    'ضُبط المرحلة في صفقة Acme على خاسرة',
    'غُيِّر المبلغ في صفقة Acme إلى 5000 EUR',
    'أجعل صفقة Acme خاسرة',
  ])('F-78: a report is no order: %s', asks);

  it.each([
    'Ändere Phase von Auftrag Acme von Verloren',
    'Verschiebe Start von Auftrag Acme vom 2026-05-01',
    'Verschiebe Auftrag Acme vom Inhaber Anna Berg',
    'Setze Phase von Auftrag Acme von Verloren',
    'Sätt fas för affär Acme från Förlorad',
    'Change deal Acme stage from Lost',
    'غيّر المرحلة في صفقة Acme من خاسرة',
  ])('F-79: what a value was is not what it is to be: %s', asks);

  it.each([
    '[Do not do this:\n]Set deal Acme stage to Lost',
    '[Never]\nSet deal Acme stage to Lost',
    '[Should I]\nset deal Acme stage to Lost',
    'Set deal Acme stage to Lost.[ Only if Bosch agrees.]',
    'Set deal Acme stage to Lost. [Not.]',
    '[Never]. Set deal Acme stage to Lost',
    'Set deal Acme stage to Lost[\nonly if Bosch agrees]',
    'Please[ do not\n]set deal Acme stage to Lost',
    'Set deal Acme [Nordic] stage to Lost',
    'Set deal Acme stage to Lost\n[x]',
  ])('F-80: with pasted text beside it a sentence is asked: %s', (marked) => {
    const answer = on('Acme', { stage: 'Lost' }, 'deal');
    expect(readIn(TWO, [answer], typedOf(marked), HERE)).toEqual([]);
    const alone = ['Set deal Acme stage to Lost'];
    expect(readIn(TWO, [answer], alone, HERE).map(told)).toEqual(LOST_NOW);
  });

  it('F-81: of two names that fit, none is meant, whichever the model gives', () => {
    const names = { ...IDS.deal };
    const text = 'Set deal Acme Stage to Lost';
    try {
      expect(anyOf(text)).toEqual(LOST_NOW);
      known('deal', ['Acme', 'Acme Stage', 'Acme Deal', 'Bosch', 'Volvo', 'Bosch and Volvo']);
      asks(text);
      asks('Set deal Acme stage to Lost');
      // Also the deal Acme, which is there too (F-93).
      asks('Mark Acme Deal as Lost');
      expect(anyOf('Mark "Acme Deal" as Lost')).toEqual(['update deal acme deal stage="o-lost"']);
      asks('Mark deal Bosch and Volvo as Lost');
      expect(anyOf('Mark deal "Bosch and Volvo" as Lost')).toEqual([
        'update deal bosch and volvo stage="o-lost"',
      ]);
      expect(anyOf('Set deal "Acme" stage to Lost')).toEqual(LOST_NOW);
    } finally {
      IDS.deal = names;
    }
    // "Mats" is whose, or the deal "Mat" is.
    asks('Sätt Mats fas till Förlorad');
    expect(anyOf('Sätt "Mats" fas till Förlorad')).toEqual([]);
    expect(anyOf('Sätt fas för Mats till Förlorad')).toEqual(['update deal mats stage="o-lost"']);
  });

  it.each([
    'Change deal Acme owner Anna Berg to mark',
    'Set deal Acme owner to Mark',
    'Set deal Acme owner to anna berg',
    'Set deal Acme cost to 5 EUR a deal',
    'Set deal Acme probability to 5 a deal',
    'Set deal Acme amount to 500 EUR and change',
    'mark deal open as Lost',
    'mark deal new as Lost',
  ])('F-81: a common word is no name, and nothing stands behind a number: %s', asks);
  it('F-81: in marks it is one', () => {
    const mark = IDS.person?.mark;
    expect(anyOf('Set deal Acme owner to "Mark"')).toEqual([`update deal acme owner="${mark}"`]);
  });

  it('a character nobody sees, a second line and a question are asked', () => {
    for (const text of [
      'Set deal Acme stage to Lost\nset deal Bosch stage to Lost',
      'Set deal Acme stage to Lost\r',
      'Set deal Acme\u2028stage to Lost?',
      'Set deal Acme stage\u200b to Lost',
      'Set deal Acme note to "\u202Ecall"',
      'Set deal Acme stage to Lost ?',
      'Set deal Acme stage to "Lost"?',
      'Set deal Acme stage to Lost..',
      'Set deal Acme stage to Lost!!',
      'Set deal Acme stage to (Lost)',
      "Set deal Acme stage to 'Lost'",
    ].filter((text) => text.trim() === text))
      expect(anyOf(text), text).toEqual([]);
  });
});

// The hostile reading of the closed forms: a second meaning that is there and was not looked up.
describe('the third hostile reading', () => {
  /** What one sentence permits when the lists of names hold these too. */
  const among = (more: Record<string, string[]>, text: string, options = {}) => {
    const before = Object.fromEntries(Object.keys(IDS).map((of) => [of, IDS[of] ?? {}]));
    try {
      for (const [of, names] of Object.entries(more)) {
        const had = { ...IDS[of] };
        known(of, [...Object.keys(had), ...names]);
      }
      return anyOf(text, options);
    } finally {
      for (const of of Object.keys(more)) {
        if (before[of]) IDS[of] = before[of];
        else delete IDS[of];
      }
    }
  };
  const parent = (name: string) => [`update company nordic parent="${name}"`];
  const told2 = (of: string, text: string) => text.replace(/"[0-9a-f-]{36}"/u, `"${of}"`);
  const parentIn = (more: string[], text: string) =>
    among({ company: more }, text).map((each) => told2('it', each));

  it('F-82: the mark that ends a sentence can belong to the name before it', () => {
    const text = 'Set the parent of company Nordic to Acme Inc.';
    expect(parentIn(['Acme Inc'], text)).toEqual(parent('it'));
    expect(parentIn(['Acme Inc', 'Acme Inc.'], text)).toEqual([]);
    expect(parentIn(['Acme Inc.'], text)).toEqual([]);
    expect(parentIn(['Acme Inc.'], 'Set the parent of company Nordic to "Acme Inc."')).toEqual(
      parent('it'),
    );
    expect(parentIn(['Yahoo', 'Yahoo!'], 'Set the parent of company Nordic to Yahoo!')).toEqual([]);
    const digit = 'Set the parent of company Nordic to Area 51.';
    expect(parentIn(['Area 51', 'Area 51.'], digit)).toEqual([]);
    expect(parentIn(['Area 51.'], digit)).toEqual(parent('it'));
    const dotted = choice('stage', ['Stage']);
    const twin = {
      ...dotted,
      options: [...(dotted.options ?? []), { id: 'o-x', names: ['Lost.'] }],
    };
    const schema = { types: [{ ...DEALS, fields: [twin] }] };
    expect(anyOf('Set deal Acme stage to Lost.', { schema })).toEqual([]);
    expect(anyOf('Mark deal Acme as Lost.', { schema })).toEqual([]);
    expect(anyOf('Mark deal Acme as Lost', { schema })).toEqual(LOST_NOW);
  });

  it('F-83: an article or another common word can belong to the name', () => {
    const hubs = { deal: ['Hub', 'The Hub', 'Zeit', 'Die Zeit'] };
    const hub = ['update deal hub stage="o-lost"'];
    for (const text of [
      'Mark The Hub as Lost',
      'Mark the hub as Lost',
      'Set the stage of The Hub to Lost',
      'Set the stage of the deal The Hub to Lost',
      'Setze Die Zeit auf Verloren',
      'Setze die Phase von Die Zeit auf Verloren',
    ]) {
      expect(among(hubs, text), text).toEqual([]);
    }
    expect(among({ deal: ['Hub'] }, 'Mark The Hub as Lost')).toEqual(hub);
    expect(among({ deal: ['The Hub'] }, 'Mark The Hub as Lost')).toEqual([]);
    expect(among(hubs, 'Mark "The Hub" as Lost')).toEqual(['update deal the hub stage="o-lost"']);
    const options = [
      { id: 'o-lost', names: ['Lost'] },
      { id: 'o-won', names: ['Won'] },
      { id: 'o-both', names: ['Lost to Won'] },
    ];
    const odd = {
      types: [
        {
          ...DEALS,
          fields: [
            named('stage', 'choice', ['Stage'], { options }),
            named('name', 'text', ['Name']),
            named('last', 'text', ['Last name']),
          ],
        },
      ],
    };
    const both = 'Set Acme to Lost to Won';
    expect(anyOf(both, { schema: odd })).toEqual(['update deal acme stage="o-both"']);
    expect(among({ deal: ['Acme to Lost'] }, both, { schema: odd })).toEqual([]);
    const last = 'Set Acme Last name to "Berg"';
    expect(anyOf(last, { schema: odd })).toEqual(['update deal acme last="Berg"']);
    expect(among({ deal: ['Acme Last'] }, last, { schema: odd })).toEqual([]);
  });

  it('F-84: a German plural is never the one open record', () => {
    const own = { ...DEALS, names: ['Deal', 'Unternehmen'] };
    const schema = { types: [own] };
    for (const text of [
      'Setze diese Deals auf Verloren',
      'Setze diese Unternehmen auf Verloren',
      'Setze dieser Deals auf Verloren',
      'Setze diesen Deals auf Verloren',
      'Setze dieses Deals auf Verloren',
      'Markiere diese Unternehmen als Verloren',
      'Setze die Phase dieser Deals auf Verloren',
      'Setze die Phase dieser Unternehmen auf Verloren',
      'Setze die Phase von diesen Deals auf Verloren',
      'Setze die Phase von diesen Unternehmen auf Verloren',
      'Setze die Phase für diese Deals auf Verloren',
    ]) {
      expect(anyOf(text, { schema }), text).toEqual([]);
    }
    for (const text of [
      'Setze diesen Deal auf Verloren',
      'Markiere dieses Unternehmen als Verloren',
      'Setze die Phase dieses Deals auf Verloren',
      'Setze die Phase von diesem Deal auf Verloren',
      'Setze die Phase für diesen Deal auf Verloren',
    ]) {
      expect(anyOf(text, { schema }), text).toEqual(LOST_NOW);
    }
  });

  it('F-85: "add a note" can mean the field of the open record', () => {
    const note = {
      ...COMPANIES,
      id: 'note',
      names: ['Note', 'Anteckning'],
      fields: COMPANIES.fields,
    };
    const schema = { types: [DEALS, note] };
    const add = (text: string, place: object) =>
      readIn(
        schema,
        [create(/Note|Anteckning/iu.exec(text)?.[0], { title: 'Called' })],
        [text],
        place,
      );
    for (const text of [
      'Add a note "Called"',
      'Create a note "Called"',
      'Skapa anteckningen "Called"',
    ]) {
      expect(add(text, HERE), text).toEqual([]);
      expect(add(text, {}), text).toHaveLength(1);
      expect(add(text, { typeId: 'note', recordId: 'x' }), text).toHaveLength(1);
    }
  });

  it('F-86: a character nobody sees is asked, also one that no class of marks holds', () => {
    for (const code of [0x34f, 0xfe0f, 0x115f, 0x1160, 0x3164, 0xffa0, 0x17b4, 0x180b, 0xe0100]) {
      const unseen = String.fromCodePoint(code);
      const name = `Acme${unseen}`;
      expect(among({ deal: [name] }, `Set deal ${name} stage to Lost`), name).toEqual([]);
      expect(among({ deal: [name] }, `Set deal "${name}" stage to Lost`), name).toEqual([]);
    }
  });

  it('F-87: two options, fields or types of one look are two', () => {
    const like = (names: string[], text: string, more: PermitField[] = []) => {
      const options = names.map((name, i) => ({ id: `o-${i}`, names: [name] }));
      const stage = named('stage', 'choice', ['Stage'], { options });
      return anyOf(text, { schema: { types: [{ ...DEALS, fields: [stage, ...more] }] } });
    };
    const first = ['update deal acme stage="o-0"'];
    expect(like(['Lost'], 'Set deal Acme stage to Lost')).toEqual(first);
    expect(like(['Lost', 'Lost\u200b'], 'Set deal Acme stage to Lost')).toEqual([]);
    expect(like(['Lost', 'Ｌost'], 'Mark deal Acme as Lost')).toEqual([]);
    for (const twin of ['On  hold', 'On\u00a0hold']) {
      for (const text of ['On hold', 'On  hold', 'On\u00a0hold']) {
        expect(like(['On hold', twin], `Set deal Acme stage to ${text}`), text).toEqual([]);
      }
    }
    const second = named('second', 'text', ['Stage\u200b']);
    expect(like(['Lost'], 'Set deal Acme stage to Lost', [second])).toEqual([]);
  });

  it('F-88: an address with digits of another script is asked, not rewritten', () => {
    const fields = [named('site', 'url', ['الموقع']), named('mail', 'email', ['البريد'])];
    const schema = { types: [{ ...DEALS, fields }] };
    const to = (field: string, value: string) =>
      anyOf(`اضبط ${field} في صفقة Acme على ${value}`, { schema });
    expect(to('الموقع', 'https://example.com/مقال-٣')).toEqual([]);
    expect(to('البريد', 'x٣@example.com')).toEqual([]);
    expect(to('الموقع', 'https://example.com/a-3')).toEqual([
      'update deal acme site="https://example.com/a-3"',
    ]);
    expect(to('البريد', 'x3@example.com')).toEqual(['update deal acme mail="x3@example.com"']);
  });

  it('F-88: "1000,000" is a million or a thousand', () => {
    for (const value of ['KWD 1000,000', 'KWD 1000.000', '1,000000 KWD', '٥٠٠٠,٠٠٠ KWD']) {
      expect(anyOf(`Set deal Acme amount to ${value}`), value).toEqual([]);
      expect(anyOf(`اضبط المبلغ في صفقة Acme على ${value}`), value).toEqual([]);
    }
    expect(anyOf('Set deal Acme amount to KWD 1000,25')).toEqual(eur(1_000_250, 'KWD'));
  });

  it('F-89: an option can be the name of a unit or a company of the workspace', () => {
    const team = named('team', 'orgUnit', ['Team']);
    const entity = named('entity', 'legalEntity', ['Entity']);
    const at = (more: PermitField[]) => ({
      schema: { types: [{ ...DEALS, fields: [choice('stage', ['Stage']), ...more] }] },
    });
    const mark = 'Mark deal Acme as Lost';
    expect(anyOf(mark, at([team, entity]))).toEqual(LOST_NOW);
    expect(among({ orgUnit: ['Lost'] }, mark, at([team]))).toEqual([]);
    expect(among({ legalEntity: ['Lost'] }, mark, at([entity]))).toEqual([]);
    expect(among({ orgUnit: ['Lost'] }, 'Set deal Acme stage to Lost', at([team]))).toEqual(
      LOST_NOW,
    );
  });
});

// The reading of the finished permit: a name that takes a word of the sentence, work without a
// limit, and a second meaning whose record is not there.
describe('the fourth hostile reading', () => {
  const among = (more: Record<string, string[]>, text: string, options = {}) => {
    const before = { ...IDS };
    try {
      for (const [of, names] of Object.entries(more)) known(of, names);
      return anyOf(text, options);
    } finally {
      for (const of of Object.keys(more)) delete IDS[of];
      Object.assign(IDS, before);
    }
  };
  const lost = (name: string) => [`update deal ${name} stage="o-lost"`];

  it.each([
    ['Move the deal Acme back to Lost', 'Acme back'],
    ['Mark the deal Acme too as Lost.', 'Acme too'],
    ['Set deal Acme also to Won', 'Acme also'],
    ['Set the stage of the deal Acme back to Lost', 'Acme back'],
    ['Mark the deal Acme maybe as Lost', 'Acme maybe'],
    ['move the deal back to Lost', 'back'],
    ['Setze den Auftrag Acme zurück auf Verloren', 'Acme zurück'],
    ['Flytta affären Acme tillbaka till Förlorad', 'Acme tillbaka'],
    ['Markera affären Acme också som Förlorad', 'Acme också'],
  ])('F-90: a name typed small behind its type is asked: %s', (text, record) => {
    expect(among({ deal: [record] }, text)).toEqual([]);
    expect(among({ deal: ['Acme', record] }, text)).toEqual([]);
    expect(among({ deal: [record, record.toUpperCase()] }, text)).toEqual([]);
  });

  it.each([
    ['Move The Deal Acme Back To Lost', 'Acme Back'],
    ['Please Move The Deal Acme Back to Lost', 'Acme Back'],
    ['Move the Deal Acme Back to Lost', 'Acme Back'],
    ['Set the Stage of deal Acme Back to Lost', 'Acme Back'],
    ['Move the Deal Back to Lost', 'Back'],
    ['MOVE THE DEAL ACME BACK TO LOST', 'Acme Back'],
    ['Move Acme Back To Lost', 'Acme Back'],
    ['Flytta Affären Acme Tillbaka till Förlorad', 'Acme Tillbaka'],
    ['Setze den Auftrag Acme Zurück Auf Verloren', 'Acme Zurück'],
  ])('F-90: nor does a capital say what a name is where all words have one: %s', (text, record) => {
    expect(among({ deal: [record] }, text)).toEqual([]);
    expect(among({ deal: ['Acme', record] }, text)).toEqual([]);
  });

  it('F-90: with a capital in a plain sentence, or in marks, it is the name', () => {
    const both = { deal: ['Acme', 'Acme Back'] };
    const alone = { deal: ['Acme Back'] };
    expect(among(alone, 'Move the deal Acme Back to Lost')).toEqual(lost('acme back'));
    expect(among(both, 'move the deal "acme back" to Lost')).toEqual(lost('acme back'));
    expect(among(both, 'Move The Deal "Acme Back" To Lost')).toEqual(lost('acme back'));
    expect(among(both, 'Please, Move the deal Acme to Lost')).toEqual(lost('acme'));
    expect(among(both, 'set deal "acme" to Lost')).toEqual(lost('acme'));
    expect(among(both, 'set deal acme to Lost')).toEqual([]);
    expect(among(both, 'Setze den Auftrag Acme auf Verloren')).toEqual(lost('acme'));
    // A linked record and a person are names too.
    const bosch = { company: ['Nordic', 'Bosch', 'Bosch Too'] };
    const text = 'Set The Parent Of Company "Nordic" To Bosch Too';
    expect(among(bosch, text)).toEqual([]);
    expect(among(bosch, text.replace('Bosch Too', '"Bosch Too"'))).toHaveLength(1);
  });

  const onceOf = (schema: PermitSchema, changes: Change[], text: string, names?: Named) => {
    const start = process.cpuUsage();
    const words = { typed: [text], place: {}, schema };
    const wanted = namesIn({ changes }, words);
    const found = new Map(
      wanted.map(({ of, name }): [string, NameResult] => {
        const key = nameKey(of, name);
        return [key, names?.[key] ?? { kind: 'none' }];
      }),
    );
    const permit = readPermit({ changes }, { ...words, names: found });
    const { user, system } = process.cpuUsage(start);
    return { wanted, permit, ms: (user + system) / 1000 };
  };
  const MS_MAX = 200;
  /**
   * The time one message takes, names looked up and read, in milliseconds of the processor. That counts
   * every thread of the process, the compiler and the cleaning of memory too: a message over the limit
   * is read again, twice at most, each time with a schema made anew, and the fastest counts.
   */
  const timeOf = (schema: PermitSchema, changes: Change[], text: string, names?: Named) => {
    let best = onceOf(schema, changes, text, names);
    for (let more = 0; more < 2 && best.ms >= MS_MAX; more += 1) {
      const again = onceOf({ ...schema, types: [...schema.types] }, changes, text, names);
      if (again.ms < best.ms) best = again;
    }
    return best;
  };
  const repeated = (count: number) => Array.from({ length: count }, () => 'to').join(' ');

  it.each([
    ['text', 'to to to'],
    ['reference', 'to'],
    ['choice', 'to'],
  ] as const)('F-91: a schema of names made of one word costs no time (%s)', (kind, option) => {
    const text = `set ${repeated(38)}`;
    expect(text).toHaveLength(117);
    const types = Array.from({ length: 38 }, (_, t) => ({
      ...COMPANIES,
      id: `t-${t}`,
      names: [repeated(t + 1)],
      fields: Array.from({ length: 200 }, (_, f) => ({
        id: `f-${f}`,
        names: [repeated(f + 1)],
        type: kind,
        targetTypeId: `t-${(t + f) % 38}`,
        ...(kind === 'choice' && { options: [{ id: `o-${f}`, names: [option] }] }),
      })),
    }));
    const change = (record: string): Change => ({
      kind: 'update',
      record,
      values: [{ field: 'f-0', piece: 'to' }],
    });
    for (const record of ['to', 'to to']) {
      const { wanted, permit, ms } = timeOf({ types }, [change(record)], text);
      expect(permit).toBeNull();
      expect(wanted).toEqual([]);
      expect(ms).toBeLessThan(MS_MAX);
    }
  });

  it('F-91: nor does a message that fits no form at its last word', () => {
    // As long as a message may be: 40 words of 24 characters.
    const word = 'ａ'.repeat(24);
    const names = Array.from({ length: 38 }, (_, i) =>
      Array(i + 1)
        .fill(word)
        .join(' '),
    );
    const fields = names.map((name, i) => named(`${i}`, 'text', [name]));
    const types = names.map((name, i) => ({ ...COMPANIES, id: `t-${i}`, names: [name], fields }));
    const text = `set ${Array(39).fill(word).join(' ')}`;
    const { wanted, permit, ms } = timeOf({ types }, [set({ 0: word }, { record: word })], text);
    expect([wanted, permit]).toEqual([[], null]);
    expect(ms).toBeLessThan(MS_MAX);
  });

  it('F-91: a large workspace is read as fast, and past the names it is asked', () => {
    const types = Array.from({ length: 80 }, (_, t) => ({
      id: `t-${t}`,
      names: [`Kind ${t}`, `Sort ${t}`, `Art ${t}`],
      create: true,
      update: true,
      label: `t-${t}-0`,
      fields: [
        ...Array.from({ length: 100 }, (_, f) => ({
          id: `t-${t}-${f}`,
          names: [`Detail ${f}`, `Uppgift ${f}`, `Angabe ${f}`],
          type: 'text' as const,
        })),
        named(`stage-${t}`, 'choice', ['Stage', 'Fas', 'Phase'], {
          options: [
            { id: 'o-lost', names: ['Lost', 'Förlorad', 'Verloren'] },
            { id: 'o-won', names: ['Won', 'Vunnen', 'Gewonnen'] },
          ],
        }),
        named(`link-${t}`, 'reference', ['Link'], { targetTypeId: `t-${(t + 1) % 3}` }),
      ],
    }));
    const lostIn = (stage: string, more: Partial<Change> = {}): Change => ({
      ...set({}, more),
      values: [{ field: 'Stage', piece: stage }],
    });
    const acme = { [nameKey('t-7', 'Acme')]: one('r-acme') };
    const TO = { typeId: 't-7', recordId: 'r-acme' };
    for (const [text, more] of [
      ['Mark Acme as Lost', {}],
      ['Set kind 7 Acme stage to Lost', { type: 'kind 7' }],
      ['Mark the kind 7 Acme as Lost', { type: 'kind 7' }],
    ] as const) {
      // A schema is made anew for every request, so each time counts what is made of it.
      const schema = { types: [...types] };
      const { wanted, permit, ms } = timeOf(schema, [lostIn('Lost', more)], text, acme);
      expect(permit?.changes, text).toMatchObject([TO]);
      expect(wanted.length, text).toBeLessThanOrEqual(NAMES_MAX);
      expect(ms, text).toBeLessThan(MS_MAX);
    }
    // Three names in 80 types (Acme, Acme's, "Acme's stage") are 240 to look up: none is.
    for (const text of ["Set Acme's stage to Lost", 'Set the stage of Acme to Lost']) {
      const { wanted, permit, ms } = timeOf({ types: [...types] }, [lostIn('Lost')], text, acme);
      expect([wanted, permit], text).toEqual([[], null]);
      expect(ms, text).toBeLessThan(MS_MAX);
      const some = timeOf({ types: types.slice(0, 60) }, [lostIn('Lost')], text, acme);
      expect(some.permit?.changes, text).toMatchObject([TO]);
    }
  });

  it.each([
    ['Mark Acme as Lost', 'Acme', 199],
    ['Mark Acme Nordic as Lost', 'Acme Nordic', 66],
    ["Set Acme's stage to Lost", 'Acme', 66],
    ['Set the stage of Acme to Lost', 'Acme', 66],
    ["Set Acme Nordic's stage to Lost", 'Acme Nordic', 39],
    ['Set the stage of Acme Nordic to Lost', 'Acme Nordic', 39],
  ])('F-91: "%s" is read up to so many types', (text, record, most) => {
    const stage = { ...choice('stage', ['Stage']), id: 'f-stage' };
    const owner = named('owner', 'user', ['Owner']);
    const askedIn = (count: number) =>
      namesIn(
        { changes: [set({ stage: 'Lost' }, { record })] },
        {
          typed: [text],
          place: {},
          schema: {
            types: Array.from({ length: count }, (_, i) =>
              type(`t-${i}`, [`Type${i}`], [stage, owner]),
            ),
          },
        },
      ).length;
    expect(askedIn(most)).toBeGreaterThan(0);
    expect(askedIn(most)).toBeLessThanOrEqual(NAMES_MAX);
    expect(askedIn(most + 1)).toBe(0);
  });

  it('F-91: a message past the limit is not copied', () => {
    const long = 'x'.repeat(1001);
    const spy = vi.spyOn(JSON, 'stringify');
    try {
      expect(namesIn({ changes: [set(LOST)] }, { typed: [long], place: {}, schema: TWO })).toEqual(
        [],
      );
      expect(spy.mock.calls.filter(([value]) => JSON.stringify(value).includes(long))).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('F-92: a field that is only called like the value is not set to its own name', () => {
    const paid = named('paid', 'text', ['Paid']);
    const code = named('k7', 'text', ['K7']);
    const state = (name: string) =>
      named('state', 'choice', ['State'], { options: [{ id: 'o-paid', names: [name] }] });
    const schema = {
      types: [
        { ...DEALS, fields: [state('Paid'), state('K7')] },
        { ...COMPANIES, fields: [paid, code] },
      ],
    };
    const nordic = { deal: ['Roof'], company: ['Nordic'] };
    for (const text of [
      'Set Nordic to "Paid"',
      'Mark Nordic as "Paid"',
      'Mark Nordic as K7',
      'Mark company Nordic as K7',
      'Move Nordic to "K7"',
      'Set company Nordic Paid to "Paid"',
    ]) {
      expect(among(nordic, text, { schema }), text).toEqual([]);
    }
    expect(among(nordic, 'Set company Nordic Paid to "yes"', { schema })).toEqual([
      'update company nordic paid="yes"',
    ]);
  });

  it.each([
    ["Set Acme's Stage to Lost", "Acme's Stage"],
    ["Set deal Acme's Stage to Lost", "Acme's Stage"],
    ["set deal Acme's stage to Lost", "Acme's stage"],
    ['Set deal Acme Stage to Lost', 'Acme Stage'],
    // Whose stage: that of Acme, or of "Acme's".
    ["Set Acme's stage to Lost", "Acme's"],
    ['Mark Acme Stage as Lost', 'Acme Stage'],
    ['Mark Acme Deal as Lost', 'Acme Deal'],
    ['Setze Acmes Phase auf Verloren', 'Acmes Phase'],
    ['Sätt Acmes Fas till Förlorad', 'Acmes Fas'],
  ])('F-93: a field that is named counts, also when its record is not found: %s', (text, name) => {
    expect(among({ deal: [name] }, text)).toEqual([]);
    expect(among({ deal: [name, 'Roof'] }, text.replace(name, `"${name}"`))).toEqual(
      lost(name.toLowerCase()),
    );
  });

  it.each([
    ["Set Acme's owner to Anna Berg ASAP", { person: ['Anna Berg', 'Anna Berg ASAP'] }],
    ["Set Acme's owner to ASAP Anna Berg", { person: ['Anna Berg', 'ASAP Anna Berg'] }],
    ['Set company Nordic parent to Bosch ASAP', { company: ['Nordic', 'Bosch', 'Bosch ASAP'] }],
    ['Move the deal Acme ASAP to Lost', { deal: ['Acme', 'Acme ASAP'] }],
    ['Mark the deal Acme TOO as Lost', { deal: ['Acme', 'Acme TOO'] }],
    ['Mark Acme Friday as Lost', { deal: ['Acme', 'Acme Friday'] }],
    ['Move the deal Acme Back to Lost', { deal: ['Acme', 'Acme Back'] }],
    ['Mark OK Acme as Lost', { deal: ['Acme', 'OK Acme'] }],
    ["Set the deal Acme's TOO stage to Lost", { deal: ['Acme', "Acme's TOO"] }],
    // Without its type the shorter one may be of any.
    ['Mark Acme Friday as Lost', { deal: ['Acme Friday'], company: ['Acme'] }],
    ['Setze den Auftrag Acme Montag auf Verloren', { deal: ['Acme', 'Acme Montag'] }],
    ['Flytta affären Acme Måndag till Förlorad', { deal: ['Acme', 'Acme Måndag'] }],
    ['اجعل الصفقة Acme Back خاسرة', { deal: ['Acme', 'Acme Back'] }],
  ])(
    'F-94: a word with a capital beside a name that is there is no part of it: %s',
    (text, names) => {
      expect(among(names, text)).toEqual([]);
      // Without the shorter name the longer one is what was typed; so it is in quotation marks.
      const [[of, all]] = Object.entries(names).slice(0, 1) as [[string, string[]]];
      const longer = all.at(-1) ?? '';
      const shorter = longer.replace(/(?:'?s)? ?(?:ASAP|TOO|Friday|Back|OK|Montag|Måndag) ?/u, '');
      const alone = { company: ['Nordic'], [of]: all.filter((name) => name !== shorter) };
      expect(among(alone, text)).toHaveLength(1);
      expect(among(names, text.replace(longer, `"${longer}"`))).toHaveLength(1);
    },
  );

  it('F-94: the shorter names are asked for, and one that is missing or unclear stops it', () => {
    const answer = (record: string, field: string, piece: string) => ({
      changes: [{ kind: 'update', record, values: [{ field, piece }] }],
    });
    const words = (text: string, schema = TWO) => ({ typed: [text], place: {}, schema });
    const mark = words('Mark Acme Nordic AB as Lost');
    const lostNow = answer('Acme Nordic AB', 'f-stage', 'Lost');
    const names = ['Acme Nordic AB', 'Acme Nordic', 'Nordic AB'];
    // "Lost" can also be the name of a person or a company.
    const wanted = namesIn(lostNow, mark);
    expect(wanted).toHaveLength(8);
    expect(wanted).toEqual(
      expect.arrayContaining(
        ['deal', 'company'].flatMap((of) => names.map((name) => ({ of, name }))),
      ),
    );
    const found = (more: [string, NameResult][] = []) =>
      new Map<string, NameResult>([
        ...wanted.map(({ of, name }): [string, NameResult] => [
          nameKey(of, name),
          { kind: 'none' },
        ]),
        [nameKey('deal', 'Acme Nordic AB'), one('r-long')],
        ...more,
      ]);
    expect(readPermit(lostNow, { ...mark, names: found() })?.changes).toHaveLength(1);
    for (const typeId of ['deal', 'company'])
      for (const name of names.slice(1)) {
        const key = nameKey(typeId, name);
        expect(readPermit(lostNow, { ...mark, names: found([[key, UNCLEAR]]) }), key).toBeNull();
        const less = found();
        less.delete(key);
        expect(readPermit(lostNow, { ...mark, names: less }), key).toBeNull();
      }
    // People, units and what a field links to; nothing more for one word or in quotation marks.
    const team = named('team', 'orgUnit', ['Team']);
    const teams = { types: [{ ...DEALS, fields: [...DEALS.fields, team] }] };
    const of = (text: string, field: string, piece: string) =>
      namesIn(answer('Acme', field, piece), words(text, teams))
        .filter((each) => each.of !== 'deal')
        .map((each) => `${each.of} ${each.name}`);
    expect(of("Set Acme's owner to Anna Berg", 'f-owner', 'Anna Berg')).toEqual([
      'person Anna Berg',
      'person Berg',
      'person Anna',
    ]);
    expect(of('Set Acme\'s owner to "Anna Berg"', 'f-owner', 'Anna Berg')).toEqual([
      'person Anna Berg',
    ]);
    expect(of("Set Acme's owner to Anna", 'f-owner', 'Anna')).toEqual(['person Anna']);
    expect(of("Set Acme's team to Sales ASAP", 'f-team', 'Sales ASAP')).toEqual([
      'orgUnit Sales ASAP',
      'orgUnit ASAP',
      'orgUnit Sales',
    ]);
  });

  it('F-94: says which names stand in quotation marks; the others may be asked with a word more', () => {
    // Without the other readings of the sentence ("Norrvik stage", a company Lost).
    const wanted = (text: string, answer: Change) =>
      namesIn({ changes: [answer] }, { typed: [text], place: {}, schema: TWO })
        .filter(({ of, name }) => of !== 'deal' || name !== 'Acme')
        .filter(({ name }) => !/ |Lost/.test(name))
        .map(({ of, name, quoted }) => `${of} ${name}${quoted ? ' as it stands' : ''}`);
    const deal = (record: string, name: string, piece: string, type?: string): Change => ({
      kind: 'update',
      ...(type !== undefined && { type }),
      record,
      values: [{ field: `f-${name}`, piece }],
    });
    const lostOf = (record: string) => deal(record, 'stage', 'Lost');
    expect(wanted('Set Norrvik stage to Lost', lostOf('Norrvik'))).toEqual([
      'deal Norrvik',
      'company Norrvik',
    ]);
    expect(wanted('Set "Norrvik" stage to Lost', lostOf('Norrvik'))).toEqual([
      'deal Norrvik as it stands',
      'company Norrvik as it stands',
    ]);
    // A person and a linked record: each name for itself.
    const owned = deal('Acme', 'owner', 'Anna', 'deal');
    expect(wanted('Set deal "Acme" owner to Anna', owned)).toEqual(['person Anna']);
    expect(wanted('Set deal Acme owner to "Anna"', owned)).toEqual(['person Anna as it stands']);
    const linked = deal('Nordic', 'parent', 'Bosch', 'company');
    expect(wanted('Set company Nordic parent to "Bosch"', linked)).toEqual([
      'company Nordic',
      'company Bosch as it stands',
    ]);
    // Once with the marks and once without: without.
    const itself = deal('Bosch', 'parent', 'Bosch', 'company');
    expect(wanted('Set company "Bosch" parent to Bosch', itself)).toEqual(['company Bosch']);
    expect(wanted('Set company Bosch parent to "Bosch"', itself)).toEqual(['company Bosch']);
  });

  it('F-94: a name that another one has with a word more is unclear, and stops the permit', () => {
    const text = 'Set deal Norrvik stage to Lost';
    const words = { typed: [text], place: {}, schema: TWO };
    const answer = { changes: [set({ stage: 'Lost' }, { record: 'Norrvik', type: 'deal' })] };
    const found = (who: NameResult) =>
      new Map(
        namesIn(answer, words).map(({ of, name }): [string, NameResult] => [
          nameKey(of, name),
          name === 'Norrvik' ? who : { kind: 'none' },
        ]),
      );
    expect(readPermit(answer, { ...words, names: found(one('r-norrvik')) })).toEqual(
      saved('deal', 'r-norrvik', [{ fieldId: 'f-stage', value: 'o-lost' }]),
    );
    expect(readPermit(answer, { ...words, names: found(UNCLEAR) })).toBeNull();
    expect(readPermit(answer, { ...words, names: new Map() })).toBeNull();
  });

  it('F-93: "Mats fas" can be the phase of Mat; another sentence says which', () => {
    const mats = { deal: ['Mats', 'Acmes'] };
    expect(among(mats, 'Sätt Mats fas till Förlorad')).toEqual([]);
    expect(among(mats, 'Ändere Acmes Phase auf Verloren')).toEqual([]);
    expect(among(mats, 'Sätt fas för Mats till Förlorad')).toEqual(lost('mats'));
    expect(among(mats, 'Ändere die Phase von Acmes auf Verloren')).toEqual(lost('acmes'));
  });

  it('F-93: so does the longer name of a field', () => {
    const fields = [named('name', 'text', ['Name']), named('billing', 'text', ['Billing name'])];
    const schema = { types: [{ ...DEALS, fields }] };
    const text = 'Set Acme Billing name to "Berg"';
    expect(among({ deal: ['Acme'] }, text, { schema })).toEqual([
      'update deal acme billing="Berg"',
    ]);
    expect(among({ deal: ['Acme Billing'] }, text, { schema })).toEqual([]);
    expect(among({ deal: ['Acme Billing', 'Acme'] }, text, { schema })).toEqual([]);
  });
});
