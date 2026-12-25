// The worst files a customer or an attacker could send, held against the whole package. A pattern
// or a loop that grows faster than its text shows itself by the time limit of the test runner: no
// test here looks at a clock. What the other files of this folder ask already is not asked again.
import { afterAll, describe, expect, it } from 'vitest';
import { isDateFormat } from '../src/date-format.ts';
import {
  applyPlan,
  assertTable,
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  loadOrder,
  matchHeaders,
  normalizeHeader,
  type PlanField,
  type PlanObject,
  planIssues,
  planSchema,
  proposePlan,
  rankTypes,
  type SourceTable,
  signatureHash,
  type TargetField,
  type TargetType,
  type Transform,
  tableSignature,
} from '../src/index.ts';
import { canonicalMonths, readDecimal, splitMark } from '../src/shapes.ts';
import { registerMoneyAndDateTests } from './edge-run.ts';
import { TARGETS } from './fixtures/targets.ts';

const dictionary = loadDictionary(['en', 'sv']);
const HINTS = { defaultCountry: 'SE', defaultCurrency: 'SEK', zone: 'Europe/Stockholm' };

type Cells = (string | null)[];

function table(name: string, columns: [header: string, cells: Cells][]): SourceTable {
  const length = Math.max(0, ...columns.map(([, cells]) => cells.length));
  return {
    name,
    columns: columns.map(([header]) => header),
    rows: Array.from({ length }, (_, r) => columns.map(([, cells]) => cells[r] ?? null)),
  };
}
const times = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));

function field(
  key: string,
  type: TargetField['type'],
  extra: Partial<TargetField> = {},
): TargetField {
  return { key, labels: [], type, required: false, writable: true, indexed: false, ...extra };
}
const target = (key: string, fields: TargetField[]): TargetType => ({ key, labels: [], fields });

function propose(
  tables: SourceTable[],
  targets: TargetType[],
  extra: Pick<Parameters<typeof proposePlan>[0], 'hints' | 'types'> = { hints: HINTS },
) {
  return proposePlan({
    tables: tables.map((one) => ({ table: one, profiles: detectColumns(one) })),
    targets,
    dictionary,
    ...extra,
  });
}

/** An object that reads column `a` with one transform, or with several. */
function reading(...transforms: Transform[]): PlanObject {
  return {
    source: 't',
    target: { typeKey: 'thing' },
    match: { by: 'link' },
    fields: transforms.map(
      (transform, f): PlanField => ({
        to: { fieldKey: `f${f}` },
        from: { column: 'a' },
        transform,
        onError: 'skip_value',
      }),
    ),
  };
}

const PROTOTYPE = () =>
  Reflect.ownKeys(Object.prototype).map((key) => [
    key,
    Object.getOwnPropertyDescriptor(Object.prototype, key),
  ]);
const prototypeBefore = PROTOTYPE();
afterAll(() => {
  expect(PROTOTYPE()).toEqual(prototypeBefore);
});

registerMoneyAndDateTests('object');

// ---- 1: every pattern against a cell of 100,000 characters

const LONG = 100_000;
const filled = (unit: string) => unit.repeat(Math.ceil(LONG / unit.length)).slice(0, LONG);
/** Each is what some pattern of `src` reads over and over, with an end that nearly fits. */
const HOSTILE: Record<string, string> = {
  digits: `${filled('1')}x`,
  'spaces between two signs': `1${filled(' ')}1`,
  dots: `1${filled('.')}`,
  'at signs': filled('a@'),
  'an address without an end': `a@${filled('b.')}`,
  'groups of three': `1${filled(' 000')}x`,
  'groups with dots': `1${filled('.000')},`,
  brackets: filled('('),
  'brackets that close': `(${filled('1')})`,
  'a code of a currency': `CUP-${filled('1')}x`,
  'months with dots': filled('jan. '),
  'a time without an end': `2024-01-01T${filled('10:')}`,
  'a host without an end': `${filled('a.')}com-`,
  'a scheme without an end': `${filled('a')}:1`,
  'telephone signs': `+${filled('4 (0)-')}x`,
  'quotes of a pattern': `yyyy-MM-dd'${filled("''")}`,
  marks: filled('e\u0301'),
  'signs that are 18 letters': filled('\ufdfa'),
  'halves of pairs': filled('\ud800'),
  particles: filled('von '),
};
const EVERY_KIND: Transform[] = [
  { kind: 'text', maxLength: 5 },
  { kind: 'name_part', part: 'first' },
  { kind: 'name_part', part: 'last' },
  { kind: 'email' },
  { kind: 'url' },
  { kind: 'phone', defaultCountry: 'SE' },
  { kind: 'number', decimal: ',', thousands: ' ' },
  { kind: 'money', decimal: '.', thousands: ',', currency: { fixed: 'SEK' } },
  { kind: 'date', format: "d MMM yyyy 'kl'" },
  { kind: 'dateTime', format: "yyyy-MM-dd'T'HH:mm:ss", zone: 'Europe/Stockholm' },
  { kind: 'boolean', trueValues: ['ja'], falseValues: ['nej'] },
  { kind: 'choice', map: { A: { optionId: 'a' } }, other: 'new' },
  { kind: 'multiChoice', separator: ' ', map: { A: { optionId: 'a' } }, other: 'new' },
  { kind: 'multiChoice', separator: 'a', map: { A: { optionId: 'a' } }, other: 'error' },
  { kind: 'user', by: 'email' },
  { kind: 'reference', object: 't', by: 'sourceId' },
];

describe('1: patterns and long cells', () => {
  for (const [title, cell] of Object.entries(HOSTILE)) {
    it(`edge: a cell of ${title} is read in the time its length needs`, () => {
      const source = table('t', [['a', times(50, (r) => `${cell}${r % 7}`)]]);
      const [profile] = detectColumns(source);
      expect(profile?.kind).toBe('longText');
      expect(profile?.examples.every((text) => text.length <= 80)).toBe(true);
      const { issues } = applyPlan(reading(...EVERY_KIND), ['a'], [cell]);
      expect(issues.every(({ value = '' }) => value.length <= 80)).toBe(true);
    });
  }

  it('edge: the readers that no length check stands before are linear too', () => {
    for (const text of Object.values(HOSTILE)) {
      expect(typeof normalizeHeader(text)).toBe('string');
      expect(typeof canonicalMonths(text)).toBe('string');
      expect(readDecimal(text, { decimal: '.', thousands: ' ' })).toBeNull();
      expect(splitMark(text)).toEqual({ amount: text, mark: null });
      expect(isDateFormat(text)).toBe(false);
    }
  });
});

// ---- 2: size

const WORDS = (
  'alpha bravo carbon delta ember falcon garden harbor island jungle kettle lantern meadow ' +
  'needle orchard pepper quartz ribbon saddle timber'
).split(' ');
/** A name of four words, another one for each number under 160,000. */
const nameOf = (n: number) =>
  [1, 20, 400, 8000].map((by) => WORDS[Math.floor(n / by) % 20]).join(' ');
const FIELD_TYPES = ['text', 'email', 'phone', 'number', 'money', 'date', 'choice', 'url'] as const;
/** 50 types of 200 fields with 5 labels each. */
const MANY_TARGETS: TargetType[] = times(50, (t) =>
  target(
    `type${t}`,
    times(200, (f) =>
      field(`field_${t}_${f}`, FIELD_TYPES[f % FIELD_TYPES.length] as TargetField['type'], {
        labels: times(5, (l) => nameOf(t * 1000 + f * 5 + l)),
      }),
    ),
  ),
);

/** Asks everything about a table that the target of its type could be asked. */
function askEverything(source: SourceTable): { profiles: ColumnProfile[] } {
  const profiles = detectColumns(source);
  expect(profiles).toHaveLength(source.columns.length);
  const [first] = MANY_TARGETS as [TargetType];
  expect(matchHeaders(profiles, first, dictionary)).toHaveLength(source.columns.length);
  expect(rankTypes(profiles, MANY_TARGETS, dictionary)).toHaveLength(50);
  return { profiles };
}

describe('2: size', () => {
  it('edge: 500 columns against 50 types of 200 fields with 5 labels', () => {
    const headers = times(500, (c) => `${nameOf(c * 37)}${c % 2 === 0 ? '' : 'x'}`);
    const source: SourceTable = {
      name: 't',
      columns: headers,
      rows: times(100, (r) => headers.map((_, c) => `some words ${r} ${c}`)),
    };
    const { profiles } = askEverything(source);
    const { plan, open } = proposePlan({
      tables: [{ table: source, profiles }],
      targets: MANY_TARGETS,
      dictionary,
      types: { t: 'type0' },
      hints: { allowNewFields: true },
    });
    expect(planSchema.safeParse(plan).success).toBe(true);
    expect(plan.objects[0]?.fields).toHaveLength(200);
    expect(open).toHaveLength(300);
  });

  it('edge: 500 headers of 100,000 characters are held against all of them', () => {
    const headers = times(500, (c) => `${filled('some words ')}${c}`);
    const source: SourceTable = { name: 't', columns: headers, rows: [headers.map(() => 'a b')] };
    askEverything(source);
    expect(propose([source], MANY_TARGETS).open).toEqual([{ kind: 'type_unknown', table: 't' }]);
  });

  const signs = (count: number) => times(count, (c) => `${filled('\ufdfa')}${c}`);

  it('edge: 500 headers of 100,000 signs, 18 letters each, fit in memory', () => {
    const headers = signs(500);
    askEverything({ name: 't', columns: headers, rows: [headers.map(() => 'a b')] });
  });

  it('edge: 20 of them make a plan that keeps its limits', () => {
    const headers = signs(20).map((name) => name.slice(-10_000));
    const source: SourceTable = { name: 't', columns: headers, rows: [headers.map(() => 'a b')] };
    const { plan, open } = propose([source], [target('thing', [])], {
      types: { t: 'thing' },
      hints: { allowNewFields: true },
    });
    expect(planSchema.safeParse(plan).success).toBe(true);
    // 17 names of 30,000 bytes fit in 524,288, 18 do not.
    expect(plan.objects[0]?.fields).toHaveLength(17);
    expect(open).toHaveLength(3);
  });

  it('edge: 20 of them as they are, over 100,000 signs each, are no names and make no field', () => {
    const headers = signs(20);
    const source: SourceTable = { name: 't', columns: headers, rows: [headers.map(() => 'a b')] };
    const { plan, open } = propose([source], [target('thing', [])], {
      types: { t: 'thing' },
      hints: { allowNewFields: true },
    });
    expect(planSchema.safeParse(plan).success).toBe(true);
    expect(plan.objects[0]?.fields).toEqual([]);
    expect(open).toEqual(
      headers.map((column) => ({ kind: 'column_unmatched', table: 't', column })),
    );
    expect(open).toHaveLength(20);
  });

  it('edge: the fingerprint of 500 of them is a text', () => {
    expect(tableSignature({ columns: signs(500) }).length).toBeLessThan(LONG);
  });

  it('edge: the fingerprint of long names is the same for the same names only', () => {
    const headers = signs(3);
    const signature = tableSignature({ columns: headers });
    expect(tableSignature({ columns: headers.toReversed() })).toBe(signature);
    expect(tableSignature({ columns: headers.with(2, `${filled('\ufdfa')}x`) })).not.toBe(
      signature,
    );
    expect(signatureHash(signature)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('edge: a header of 10,000 characters is still found by its key, a longer one is a text', () => {
    const key = 'k'.repeat(10_000);
    const found = (header: string) => {
      const profiles = detectColumns(table('t', [[header, ['a b']]]));
      return matchHeaders(profiles, target('thing', [field(key, 'text')]), dictionary)[0]?.reason;
    };
    expect(found(` ${key} `)).toBe('key');
    expect(found(`${key}-`)).toBe('none');
  });

  it('edge: 100 tables share the work of reading the names of the types', () => {
    const tables = times(100, (t) =>
      table(
        `t${t}`,
        times(5, (c) => [`${nameOf(t * 5 + c)}x`, ['a b']] as [string, Cells]),
      ),
    );
    expect(propose(tables, MANY_TARGETS).open).toHaveLength(100);
  });

  it('edge: 5,000 options with one label mean none of them', () => {
    const options = times(5000, (o) => ({ id: `o${o}`, labels: ['Same'] }));
    const source = table('t', [['Grade', times(10, (r) => (r % 2 === 0 ? 'Same' : 'same!'))]]);
    const { plan } = propose([source], [target('thing', [field('grade', 'choice', { options })])]);
    expect(plan.objects[0]?.fields[0]?.transform).toEqual({
      kind: 'choice',
      map: { Same: { newOption: 'Same' }, 'same!': { newOption: 'same!' } },
      other: 'new',
    });
  });

  it('edge: a plan at every limit at once passes, is checked and is ordered', () => {
    const cycle = (o: number): Transform => ({
      kind: 'reference',
      object: `s${(o + 1) % 50}`,
      by: 'sourceId',
    });
    const map = Object.fromEntries(times(2000, (i) => [`value ${i}`, { optionId: `o${i}` }]));
    const plan: IntakePlan = {
      version: 1,
      objects: times(50, (o) => ({
        source: `s${o}`,
        target: { typeKey: 'thing' },
        match: { by: 'link' as const },
        fields: times(
          o === 0 ? 200 : 20,
          (f): PlanField => ({
            to: { fieldKey: `f${f}` },
            from: { columns: times(o === 0 ? 1 : 20, (c) => `c${c}`), join: ' ' },
            transform: o === 0 && f === 0 ? { kind: 'choice', map, other: 'new' } : cycle(o),
            onError: 'skip_value',
          }),
        ),
      })),
    };
    expect(planSchema.safeParse(plan).success).toBe(true);
    const targets = [
      target(
        'thing',
        times(200, (f) => field(`f${f}`, 'reference', { referenceTo: 'thing' })),
      ),
    ];
    const tables = times(50, (o) => ({ name: `s${o}`, columns: times(500, (c) => `c${c}`) }));
    const codes = planIssues(plan, { tables, targets }).map(({ code }) => code);
    expect(codes.filter((code) => code === 'reference_cycle')).toHaveLength(50);
    expect(loadOrder(plan)).toEqual({ levels: [times(50, (o) => `s${o}`)], later: [] });
  });
});

// ---- 3: names every object has

const NAMES = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'];

describe('3: names of the prototype', () => {
  it.each(NAMES)('edge: "%s" is a name like any other, from the table to the row', (name) => {
    const source = table(name, [
      [name, times(10, (r) => (r % 2 === 0 ? name : 'Other'))],
      ['Id', times(10, (r) => `A-${r}`)],
    ]);
    assertTable(source);
    const options = [{ id: 'other', labels: ['Other'] }];
    const thing = target(name, [
      field(name, 'choice', { concepts: [name], labels: [name], options }),
    ]);
    const own = JSON.parse(`{${JSON.stringify(name)}:[${JSON.stringify(name)}]}`);
    const profiles = detectColumns(source);
    expect(matchHeaders(profiles, thing, own)[0]).toMatchObject({ fieldKey: name, reason: 'key' });
    expect(rankTypes(profiles, [thing], own)).toEqual([{ typeKey: name, score: 0.5 }]);
    const types = JSON.parse(`{${JSON.stringify(name)}:${JSON.stringify(name)}}`);
    const { plan } = propose([source], [thing], { types });
    expect(planSchema.parse(plan)).toEqual(plan);
    expect(
      planIssues(plan, { tables: [source], targets: [thing] }).map(({ code }) => code),
    ).toEqual([]);
    expect(loadOrder(plan)).toEqual({ levels: [[name]], later: [] });
    const [object] = plan.objects as [PlanObject];
    const { values, issues } = applyPlan(object, source.columns, source.rows[0] ?? []);
    expect(Object.entries(values)).toEqual([[name, { option: { newOption: name } }]]);
    expect(issues).toEqual([]);
  });
});

// ---- 4: names that collide and odd tables

describe('4: names that collide, odd tables', () => {
  const thing = (label: string) => target('thing', [field('zz', 'text', { labels: [label] })]);
  const reasonOf = (header: string, label: string) =>
    matchHeaders(detectColumns(table('t', [[header, ['a b']]])), thing(label), dictionary)[0]
      ?.reason;

  it.each([
    ['Kontaktnummer', 'Kontraktsnummer'],
    ['Kontaktnummer', 'Kontraktnummer'],
    ['Contactnumber', 'Contractnumber'],
    ['Contractnumber', 'Contactnumber'],
    ['Employernumber', 'Employeenumber'],
  ])('edge: %s, two known words in one, is no misspelling of %s', (header, label) => {
    expect(reasonOf(header, label)).toBe('none');
  });

  it.each([
    ['Kontraktsnummer', 'Kontaktnummer'],
    ['Kontrakt', 'Kontakt'],
    ['Inbetalningsdatum', 'Utbetalningsdatum'],
    ['Utbetalningsdatum', 'Inbetalningsdatum'],
    ['Payer reference', 'Payee reference'],
    ['Consignee name', 'Consignor name'],
    ['Minimumquantity', 'Maximumquantity'],
  ])('edge: %s is another word than %s and no misspelling of it', (header, label) => {
    expect(reasonOf(header, label)).toBe('none');
  });

  it('edge: a misspelling inside two words in one is still found', () => {
    expect(reasonOf('Kontraktsnumer', 'Kontraktsnummer')).toBe('similar');
    expect(reasonOf('Telefonnumer', 'Telefonnummer')).toBe('similar');
    expect(reasonOf('Leverandatum', 'Leveransdatum')).toBe('similar');
  });

  it('edge: headers with one form share no field: C and C#', () => {
    const source = table('t', [
      ['C', ['a b']],
      ['C#', ['c d']],
    ]);
    const matches = matchHeaders(detectColumns(source), thing('C'), dictionary);
    expect(matches.map(({ fieldKey }) => fieldKey)).toEqual([null, null]);
  });

  it('edge: headers that are only signs match nothing, not even themselves', () => {
    for (const sign of ['\u2605', '\u2606', '#', '---', '\u0301', '\u200b']) {
      expect(reasonOf(sign, sign)).toBe('none');
    }
  });

  it('edge: digits are equal by what they are, not by their value', () => {
    expect(reasonOf('Rad \uff11', 'Rad 1')).toBe('label'); // full width
    expect(reasonOf('Rad \u0661', 'Rad 1')).toBe('none'); // Arabic
    expect(reasonOf('\u0130d', 'id')).toBe('label');
    expect(reasonOf('Ma\u00df', 'Mass')).toBe('none');
  });

  it('edge: options that are only signs are told apart by the exact text', () => {
    const options = [{ id: 'full', labels: ['\u2605'] }];
    const source = table('t', [['Grade', times(10, (r) => (r % 2 ? '\u2605' : '\u2606'))]]);
    const { plan } = propose([source], [target('thing', [field('grade', 'choice', { options })])]);
    expect(plan.objects[0]?.fields[0]?.transform).toMatchObject({
      map: { '\u2605': { optionId: 'full' }, '\u2606': { newOption: '\u2606' } },
    });
  });

  it('edge: two tables of one name give one object and one question', () => {
    const one = table('t', [['zz', ['a b']]]);
    const { plan, open } = propose([one, structuredClone(one)], [thing('Z')]);
    expect(plan.objects).toHaveLength(1);
    expect(open).toEqual([{ kind: 'type_unknown', table: 't' }]);
  });

  it('edge: rows that are short, long, missing or hold no text are read as far as they go', () => {
    const rows = [['a@x.test'], [], ['b@x.test', 'c', 'd'], undefined, null, [5, 'x'], [{}]];
    const source = { name: 't', columns: ['Email', 'zz'], rows } as unknown as SourceTable;
    expect(detectColumns(source).map((profile) => profile.filled)).toEqual([2, 2]);
    const person = target('thing', [
      field('email', 'choice'),
      field('zz', 'phone'),
      field('kind', 'text'),
    ]);
    expect(() => propose([source], [person])).not.toThrow();
    expect(() => propose([source], [person], {})).not.toThrow();
  });

  it('edge: a sample that is no whole number above 0 is the usual one', () => {
    const source = table('t', [['a', times(1200, (r) => (r === 1 ? 'word' : `${r}`))]]);
    const usual = detectColumns(source);
    for (const sampleRows of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(detectColumns(source, { sampleRows })).toEqual(usual);
    }
  });
});

// ---- 7: plans that contradict themselves

describe('7: plans the schema takes and the workspace does not', () => {
  it('edge: a ring of 50 objects with a table hanging on it still loads every source once', () => {
    const ring: IntakePlan = {
      version: 1,
      objects: times(50, (o) => ({
        ...reading({ kind: 'reference', object: `s${o === 0 ? 48 : o - 1}`, by: 'sourceId' }),
        source: `s${o}`,
      })),
    };
    const plan = planSchema.parse(ring);
    const { levels } = loadOrder(plan);
    expect(levels.flat().sort()).toEqual(times(50, (o) => `s${o}`).sort());
    const issues = planIssues(plan, { tables: [], targets: [] });
    expect(issues.filter(({ code }) => code === 'reference_cycle')).toHaveLength(49);
    for (const object of plan.objects) {
      expect(applyPlan(object, ['a'], ['7']).values).toMatchObject({ f0: { reference: {} } });
    }
  });
});

// ---- 8: nothing given is changed, nothing given is given away

/** Freezes a value and all it holds, so that a change of it throws. */
function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const part of Object.values(value)) freeze(part);
  }
  return value;
}
/** Spoils a value and all it holds, as a caller may do with what it was given. */
function spoil(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  for (const [key, part] of Object.entries(value)) {
    spoil(part);
    (value as Record<string, unknown>)[key] = 'spoilt';
  }
  if (Array.isArray(value)) value.push('spoilt');
}

describe('8: inputs and answers', () => {
  const source = (): SourceTable =>
    table('t', [
      ['Grade', times(10, (r) => ['Won!', 'Lost', 'Won?'][r % 3] as string)],
      ['Tags', times(10, (r) => ['a; b', 'a', 'b'][r % 3] as string)],
      ['Due', times(10, (r) => `0${1 + (r % 9)}/02/2024`)],
      ['Paid', times(10, (r) => (r % 2 ? 'ja' : 'nej'))],
      ['Price', times(10, (r) => `${r} 000,50 kr`)],
      ['Shoe size', times(10, (r) => `${r}`)],
      ['Parent', times(10, () => 'A-1')],
      ['Id', times(10, (r) => `A-${r}`)],
    ]);
  const targets = (): TargetType[] => [
    target('thing', [
      field('grade', 'choice', {
        options: [
          { id: 'won', labels: ['Won'] },
          { id: 'lost', labels: ['Lost'] },
        ],
      }),
      field('tags', 'multiChoice', { options: [{ id: 'a', labels: ['A'] }] }),
      field('due', 'date'),
      field('paid', 'boolean'),
      field('price', 'money'),
      field('parent', 'reference', { referenceTo: 'thing' }),
    ]),
  ];
  const given = () => ({ tables: [source()], targets: targets() });

  it('edge: no function changes what it is given', () => {
    const { tables, targets: types } = freeze(given());
    const [one] = tables as [SourceTable];
    const [type] = types as [TargetType];
    const profiles = freeze(detectColumns(one));
    assertTable(one);
    matchHeaders(profiles, type, dictionary);
    rankTypes(profiles, types, dictionary);
    tableSignature(one);
    const hints = freeze({ ...HINTS, allowNewFields: true });
    const input = freeze({ tables: [{ table: one, profiles }], targets: types, hints, dictionary });
    const { plan } = freeze(proposePlan(input));
    expect(plan.objects[0]?.fields.length).toBeGreaterThan(5);
    expect(planSchema.parse(plan)).toEqual(plan);
    expect(planIssues(plan, { tables, targets: types }).filter((i) => i.level === 'error')).toEqual(
      [],
    );
    loadOrder(plan);
    for (const row of one.rows) applyPlan(plan.objects[0] as PlanObject, one.columns, row, hints);
  });

  it('edge: whatever a caller does to an answer, the next one is the same', () => {
    const { tables, targets: types } = given();
    const [one] = tables as [SourceTable];
    const [type] = types as [TargetType];
    const profiles = detectColumns(one);
    const input = { tables: [{ table: one, profiles }], targets: types, hints: HINTS, dictionary };
    const { plan } = proposePlan(input);
    const row = one.rows[0] ?? [];
    const asks: (() => unknown)[] = [
      () => detectColumns(one),
      () => matchHeaders(profiles, type, dictionary),
      () => rankTypes(profiles, types, dictionary),
      () => proposePlan(input),
      () => planSchema.parse(plan),
      () => planIssues(plan, { tables, targets: types }),
      () => loadOrder(plan),
      () => applyPlan(plan.objects[0] as PlanObject, one.columns, row),
    ];
    for (const ask of asks) {
      const answer = ask();
      const before = structuredClone(answer);
      spoil(answer);
      expect(answer).not.toEqual(before);
      expect(ask()).toEqual(before);
    }
  });

  it('edge: two spellings of one option are two entries, not one shared by both', () => {
    const { plan } = propose([source()], targets());
    const transform = plan.objects[0]?.fields[0]?.transform;
    const map = transform?.kind === 'choice' ? transform.map : {};
    expect(map['Won!']).toEqual({ optionId: 'won' });
    expect(map['Won?']).toEqual({ optionId: 'won' });
    expect(map['Won!']).not.toBe(map['Won?']);
  });

  it('edge: a changed copy of a plan is read anew, whatever was prepared for the first', () => {
    const map = { Won: { optionId: 'won' } };
    const first = reading(
      { kind: 'choice', map, other: 'error' },
      { kind: 'date', format: 'dd/MM/yyyy' },
      { kind: 'boolean', trueValues: ['01/02/2024'], falseValues: [] },
    );
    expect(applyPlan(first, ['a'], ['01/02/2024']).values).toEqual({ f1: '2024-02-01', f2: true });
    const second = structuredClone(first);
    const [choice, date, yes] = second.fields.map(({ transform }) => transform);
    if (choice?.kind === 'choice') choice.map['1.2.2024'] = { optionId: 'day' };
    if (date?.kind === 'date') date.format = 'MM/dd/yyyy';
    if (yes?.kind === 'boolean') yes.trueValues = [];
    expect(applyPlan(second, ['a'], ['01/02/2024']).values).toEqual({ f1: '2024-01-02' });
    expect(applyPlan(second, ['a'], ['1 2 2024']).values).toEqual({
      f0: { option: { optionId: 'day' } },
    });
  });
});

// ---- 9: privacy

describe('9: what may not be repeated', () => {
  const SECRET = 'Anna Hemlig 19121212';

  it('edge: a refused table is described without its cells', () => {
    const broken: [string, unknown[]][] = [
      ['one cell too many', [SECRET, SECRET]],
      ['a cell that is no text', [{ [SECRET]: SECRET }]],
    ];
    for (const [title, row] of broken) {
      const source = { name: 't', columns: ['a'], rows: [[SECRET], row] } as SourceTable;
      let message = '';
      try {
        assertTable(source);
      } catch (error) {
        message = String(error);
      }
      expect({ title, message }).toEqual({ title, message: expect.stringMatching(/row 1/) });
      expect(message).not.toContain(SECRET);
    }
  });

  it('edge: the issue of a row holds the cell in `value` and nowhere else', () => {
    const { issues } = applyPlan(
      reading(...EVERY_KIND.slice(3).filter(({ kind }) => kind !== 'multiChoice')),
      ['a'],
      [SECRET],
    );
    expect(issues.length).toBeGreaterThan(5);
    for (const { value, ...rest } of issues) {
      expect(value).toBe(SECRET);
      expect(JSON.stringify(rest)).not.toContain(SECRET);
    }
  });

  it('edge: an issue of a plan names an option by its number, not by the cell', () => {
    const map = {
      ok: { optionId: 'a' },
      [SECRET]: { optionId: 'gone' },
      [`${SECRET}!`]: { newOption: 'x'.repeat(201) },
    };
    const plan: IntakePlan = {
      version: 1,
      objects: [reading({ kind: 'choice', map, other: 'new' })],
    };
    const options = [{ id: 'a', labels: [] }];
    const issues = planIssues(plan, {
      tables: [table('t', [['a', []]])],
      targets: [target('thing', [field('f0', 'choice', { options })])],
    });
    expect(issues.map(({ path }) => path)).toEqual([
      'objects.0.fields.0.transform.map.1.optionId',
      'objects.0.fields.0.transform.map.2.newOption',
    ]);
  });

  it('edge: what the proposal leaves open names tables and columns, never a cell', () => {
    const source = table('t', [
      ['Email', [SECRET, 'a']],
      ['Phone', [SECRET, 'b']],
      ['zz', [SECRET, 'c']],
    ]);
    const { open } = propose([source], TARGETS, { types: { t: 'sale' } });
    expect(open).toHaveLength(3);
    expect(JSON.stringify(open)).not.toContain(SECRET);
  });
});

// ---- 10: wrong without a word

describe('10: what is a question, not a guess', () => {
  const unmatched = (column: string) => ({ kind: 'column_unmatched', table: 't', column });
  const typesOf = ({ plan }: ReturnType<typeof propose>) => plan.objects.map((one) => one.target);

  it('edge: an address, number or link under a header nobody knows is no field of the firm', () => {
    const firm: [string, Cells][] = [
      ['Organisation', ['Ek AB', 'Lund AB', 'Berg AB']],
      ['Organisationsnummer', ['556000-0001', '556000-0002', '556000-0003']],
      ['Ort', ['Lund', 'Malmö', 'Ystad']],
    ];
    const cells: Record<string, Cells> = {
      'Revisorns mejl': times(3, (r) => `a${r}@byra${r}.test`),
      'Kontaktens mejl': times(3, (r) => `k${r}@firma${r}.test`),
      Direktnummer: times(3, (r) => `+46 70 174 06 0${r}`),
      'Hyresv\u00e4rd telefon': times(3, (r) => `+46 8 465 004 0${r}`),
      'Contract PDF': times(3, (r) => `https://files.test/${r}.pdf`),
    };
    for (const [header, column] of Object.entries(cells)) {
      const { plan, open } = propose([table('t', [...firm, [header, column]])], TARGETS, {
        hints: HINTS,
        types: { t: 'organisation' },
      });
      expect(plan.objects[0]?.fields).toHaveLength(3);
      expect(open).toEqual([unmatched(header)]);
    }
  });

  it('edge: the wording of one label does not decide between two types with the same fields', () => {
    const type = (key: string, label: string) =>
      target(key, [
        field('firm', 'text', { labels: [label], concepts: ['organisation.name'] }),
        field('email', 'email', { labels: ['Email'] }),
      ]);
    const source = table('t', [
      ['Company', ['Ek AB', 'Lund AB']],
      ['Email', ['a@x.test', 'b@x.test']],
    ]);
    const one = type('one', 'Company');
    const two = type('two', 'Business name');
    expect(rankTypes(detectColumns(source), [one, two], dictionary)).toEqual([
      { typeKey: 'one', score: 1 },
      { typeKey: 'two', score: 0.95 },
    ]);
    expect(typesOf(propose([source], [one, two]))).toEqual([]);
    expect(typesOf(propose([source], [two, one]))).toEqual([]);
    expect(typesOf(propose([source], [one]))).toEqual([{ typeKey: 'one' }]);
    // A field that the other type lacks still settles it.
    const other = target('two', two.fields.slice(0, 1));
    expect(typesOf(propose([source], [one, other]))).toEqual([{ typeKey: 'one' }]);
  });

  it('edge: options that differ by a sign are not one, in the proposal and in the row', () => {
    const options = ['C', 'A', '10', '5', 'Won'].map((label) => ({ id: label, labels: [label] }));
    const cells = ['C#', 'C++', 'A+', 'A-', '>10', '-5', 'Won!'];
    const source = table('t', [['Grade', times(35, (r) => cells[r % 7] as string)]]);
    const { plan } = propose([source], [target('thing', [field('grade', 'choice', { options })])]);
    const [object] = plan.objects as [PlanObject];
    const answers = cells.map((cell) => applyPlan(object, ['Grade'], [cell]).values.grade);
    expect(answers).toEqual([
      ...cells.slice(0, -1).map((newOption) => ({ option: { newOption } })),
      { option: { optionId: 'Won' } },
    ]);
  });

  /** 3,000 whole numbers, and some cells in rows the sample of 1,000 passes over. */
  const numbers = (later: Record<number, string>, mark = '') =>
    table('t', [['Gizmo', times(3000, (r) => `${later[r] ?? 100 + (r % 50)}${mark}`)]]);
  const signsOf = (source: SourceTable, type: 'number' | 'money') =>
    propose([source], [target('thing', [field('gizmo', type)])]);

  it('edge: a dot outside the sample that may be a decimal sign or a group is a question', () => {
    for (const [type, mark] of [
      ['number', ''],
      ['money', ' kr'],
    ] as const) {
      const source = numbers({ 8: '1.234' }, mark);
      expect(detectColumns(source)[0]?.format?.decimal).toBe('.');
      const { plan, open } = signsOf(source, type);
      expect(plan.objects[0]?.fields).toEqual([]);
      expect(open).toEqual([unmatched('Gizmo')]);
    }
    expect(signsOf(numbers({ 8: '1.234', 11: '1.234,50' }), 'number').open).toHaveLength(1);
  });

  it('edge: a dot outside the sample that other cells prove a decimal sign is one', () => {
    const proofs: Record<number, string>[] = [
      { 8: '12.50' },
      { 8: '1.234', 11: '12.50' },
      { 8: '1,234' },
    ];
    for (const later of proofs) {
      const { plan, open } = signsOf(numbers(later), 'number');
      expect(plan.objects[0]?.fields[0]?.transform).toEqual({ kind: 'number', decimal: '.' });
      expect(open).toEqual([]);
    }
  });

  it('edge: a birthday with a year of two digits is a question, another date is not', () => {
    const days = times(3, (r) => `${15 + r}/06/31`);
    const asked = (header: string, extra: Partial<TargetField>) =>
      propose([table('t', [[header, days]])], [target('thing', [field('zz', 'date', extra)])], {
        types: { t: 'thing' },
        hints: { ...HINTS, allowNewFields: true },
      }).open;
    expect(asked('Birthday', { concepts: ['person.birthday'] })).toEqual([unmatched('Birthday')]);
    expect(asked('Zz', { concepts: ['person.birthday'] })).toEqual([unmatched('Zz')]);
    expect(asked('Birthday', {})).toEqual([unmatched('Birthday')]); // no new field either
    expect(asked('Zz', {})).toEqual([]);
    expect(asked('Due date', {})).toEqual([]);
  });
});

// ---- 11: tables that are none of the types

const day = (r: number) => `2024-03-${10 + r}`;
const of =
  (...texts: string[]) =>
  (r: number) =>
    texts[r % texts.length] as string;
/** Headers, each with its cell in row `r`; every table has ten rows. */
const FOREIGN: Record<string, Record<string, (r: number) => string>> = {
  'invoices, English': {
    'Invoice number': (r) => `INV-10${r}`,
    Customer: of('Acme Ltd', 'Birch Inc', 'Cedar plc'),
    Date: day,
    'Due date': (r) => `2024-04-${10 + r}`,
    Amount: (r) => `${100 + r * 7}.50`,
    Status: of('Paid', 'Unpaid'),
  },
  'invoices with VAT, English': {
    Name: of('Acme Ltd', 'Birch Inc'),
    'Invoice no': (r) => `7${r}`,
    Date: day,
    Net: (r) => `${100 + r * 7}.50`,
    VAT: (r) => `${20 + r}.10`,
    Total: (r) => `${120 + r * 9}.60`,
    Currency: of('GBP'),
    Status: of('Paid', 'Overdue'),
  },
  'invoices, Swedish': {
    Fakturanummer: (r) => `20${r}`,
    Kund: of('Bj\u00f6rk AB', 'Ek AB'),
    Fakturadatum: day,
    F\u00f6rfallodatum: (r) => `2024-04-${10 + r}`,
    Belopp: (r) => `${100 + r * 7},50`,
    Moms: (r) => `${20 + r},10`,
    Status: of('Betald', 'Obetald'),
  },
  'invoices by OCR number, Swedish': {
    Kundnamn: of('Bj\u00f6rk AB', 'Ek AB'),
    Datum: day,
    OCR: (r) => `55000${r}`,
    Summa: (r) => `${100 + r * 7},50 kr`,
    Betald: of('Ja', 'Nej'),
  },
  'invoice lines, English': {
    Invoice: (r) => `INV-${r >> 1}`,
    Item: of('Bolt', 'Nut', 'Washer'),
    Quantity: (r) => `${r + 1}`,
    'Unit price': (r) => `${r}.25`,
    Discount: (r) => `${r % 3}`,
    Amount: (r) => `${r * 3}.75`,
  },
  'invoice lines with names, English': {
    'Line no': (r) => `${r + 1}`,
    Name: of('Bolt M8', 'Nut M8'),
    SKU: (r) => `B-${r}`,
    Qty: (r) => `${r + 3}`,
    Price: (r) => `${r}.25`,
    Amount: (r) => `${r * 3}.75`,
  },
  'invoice lines, Swedish': {
    Fakturanr: (r) => `20${r >> 1}`,
    Artikel: of('Bult', 'Mutter'),
    Antal: (r) => `${r + 1}`,
    '\u00c0-pris': (r) => `${r},25`,
    Rabatt: (r) => `${r % 3}`,
    Belopp: (r) => `${r * 3},75`,
  },
  'invoice lines with units, Swedish': {
    Radnr: (r) => `${r + 1}`,
    Ben\u00e4mning: of('Bult M8', 'Mutter'),
    Antal: (r) => `${r + 3}`,
    Enhet: of('st', 'kg'),
    Pris: (r) => `${r},25`,
    Summa: (r) => `${r * 3},75`,
  },
  'a stock list, English': {
    SKU: (r) => `B-${r}`,
    Name: (r) => `Bolt M${r}`,
    Category: of('Bolts', 'Nuts'),
    'In stock': (r) => `${r * 4}`,
    Location: (r) => `A${r}`,
    Price: (r) => `${r}.25`,
  },
  'a stock list with status, English': {
    Name: (r) => `Bolt M${r}`,
    Quantity: (r) => `${r * 4}`,
    Status: of('Active', 'Discontinued'),
    Supplier: of('Acme Ltd', 'Birch Inc'),
    Date: day,
  },
  'a stock list, Swedish': {
    Artikelnummer: (r) => `B-${r}`,
    Ben\u00e4mning: (r) => `Bult M${r}`,
    Lagersaldo: (r) => `${r * 4}`,
    Lagerplats: (r) => `A${r}`,
    Ink\u00f6pspris: (r) => `${r},25`,
    Leverant\u00f6r: of('Bj\u00f6rk AB', 'Ek AB'),
  },
  'a stock list with status, Swedish': {
    Namn: (r) => `Bult M${r}`,
    Antal: (r) => `${r * 4}`,
    Status: of('Aktiv', 'Utg\u00e5ngen'),
    Datum: day,
  },
  'a time sheet, English': {
    Date: day,
    Employee: of('Anna Berg', 'Bo Ek'),
    Project: of('Roof', 'Wall'),
    Hours: (r) => `${r}.5`,
    Description: (r) => `work ${r}`,
    Billable: of('Yes', 'No'),
  },
  'a time sheet with customers, English': {
    Name: of('Anna Berg', 'Bo Ek'),
    Customer: of('Acme Ltd', 'Birch Inc'),
    Date: day,
    Start: (r) => `0${r}:00`,
    End: (r) => `1${r}:00`,
    Status: of('Approved', 'Draft'),
    Amount: (r) => `${r * 30}.00`,
  },
  'a time sheet, Swedish': {
    Datum: day,
    Anst\u00e4lld: of('Anna Berg', 'Bo Ek'),
    Projekt: of('Tak', 'V\u00e4gg'),
    Timmar: (r) => `${r},5`,
    Kommentar: (r) => `arbete ${r}`,
  },
  'a time sheet with customers, Swedish': {
    Namn: of('Anna Berg', 'Bo Ek'),
    Kund: of('Bj\u00f6rk AB', 'Ek AB'),
    Datum: day,
    Tid: (r) => `${r},5`,
    Status: of('Godk\u00e4nd', 'Utkast'),
    Anteckning: (r) => `arbete ${r}`,
  },
};

describe('11: foreign tables', () => {
  for (const [title, columns] of Object.entries(FOREIGN)) {
    it(`edge: foreign table, ${title}, has no type`, () => {
      const cells = Object.entries(columns).map(([header, cell]): [string, Cells] => [
        header,
        times(10, cell),
      ]);
      const { plan, open } = propose([table('t', cells)], TARGETS);
      expect(plan.objects).toEqual([]);
      expect(open).toEqual([{ kind: 'type_unknown', table: 't' }]);
    });
  }
});

// ---- 12: types given by the caller

describe('12: given types', () => {
  const source = table('t', [['Shoe size', ['37', '38']]]);

  it('edge: a type no column fits is an object without fields, all columns open', () => {
    const { plan, open } = propose([source], TARGETS, { hints: HINTS, types: { t: 'person' } });
    expect(plan.objects).toEqual([
      { source: 't', target: { typeKey: 'person' }, match: { by: 'link' }, fields: [] },
    ]);
    expect(open).toEqual([{ kind: 'column_unmatched', table: 't', column: 'Shoe size' }]);
  });

  it('edge: one type for every table gives each its object and one plan without an error', () => {
    const tables = times(12, (t) =>
      table(`t${t}`, [
        ['Email', times(3, (r) => `a${r}@t${t}.test`)],
        ['Shoe size', ['37', '38']],
      ]),
    );
    const types = Object.fromEntries(tables.map(({ name }) => [name, 'person']));
    const { plan, open } = propose(tables, TARGETS, {
      hints: { ...HINTS, allowNewFields: true },
      types,
    });
    expect(plan.objects.map(({ source: name }) => name)).toEqual(tables.map(({ name }) => name));
    expect(open).toEqual([]);
    expect(planSchema.parse(plan)).toEqual(plan);
    const errors = planIssues(plan, { tables, targets: TARGETS }).filter(
      ({ level }) => level === 'error',
    );
    expect(errors).toEqual([]);
  });

  it('edge: types that are null are no types, and names of the prototype are none either', () => {
    const types = null as unknown as Record<string, string>;
    expect(propose([source], TARGETS, { types }).open).toEqual([
      { kind: 'type_unknown', table: 't' },
    ]);
    for (const value of NAMES) {
      expect(propose([source], TARGETS, { types: { t: value } }).open).toEqual([
        { kind: 'type_unknown', table: 't', given: value },
      ]);
    }
  });
});
