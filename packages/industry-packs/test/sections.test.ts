import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  checkedBy,
  classRef,
  defineSection,
  fieldRef,
  type IndustryPack,
  identifierRef,
  outsideLink,
  type PackRefs,
  PURPOSES,
  SECTION_KEYS,
  SECTIONS,
  type Section,
  startingAmount,
  startingPercent,
} from '../src/index.ts';
import { PACK_LIMITS } from '../src/lists.ts';
import { joinPath, memberPath } from '../src/path.ts';
import { looksLikeAddress, readsAsAddress } from '../src/sections/address.ts';
import { sectionTable } from '../src/sections/index.ts';
import { sectionIssues } from '../src/sections/issues.ts';
import { samplePack, schemaRules } from '../src/testing.ts';
import { CAPITAL_RULES, capital } from '../src/words/capital.ts';
import { wordFormFault } from '../src/words/define.ts';

const EMPTY: PackRefs = { classes: [], fields: [], identifiers: [], languages: [] };

function refsOf(pack: IndustryPack): PackRefs {
  return {
    classes: pack.unit?.classes.map((c) => c.key) ?? [],
    fields: pack.fields.map(({ key, on, type }) => ({ key, on, type })),
    identifiers: pack.unit?.identifiers.map((i) => i.key) ?? [],
    languages: Object.keys(pack.name),
  };
}
const SAMPLE = refsOf(samplePack());

/** A section of the test with this schema; its neutral value is none. */
const demo = (schema: (refs: PackRefs) => z.ZodType): Section =>
  defineSection<unknown>('demo', 'work', (refs) => z.optional(schema(refs)), undefined);
const issuesOf = (schema: z.ZodType, value: unknown, refs = SAMPLE) =>
  sectionIssues(
    demo(() => schema),
    value,
    refs,
  );
const rulesOf = (schema: z.ZodType) =>
  schemaRules(
    demo(() => schema),
    SAMPLE,
  );

const everyFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(everyFrozen));

const suppliers = SECTIONS.suppliers as Section;
const LINK = { name: { en: 'Guide', sv: 'Guide' }, url: 'https://example.com/{maker}' };

describe('the sections there are', () => {
  for (const [key, section] of Object.entries(SECTIONS)) {
    it(`section: ${key} has a neutral value that is good and frozen to the bottom`, () => {
      expect(section.key).toBe(key);
      expect(sectionIssues(section, section.neutral, EMPTY)).toEqual([]);
      expect(sectionIssues(section, section.neutral, SAMPLE)).toEqual([]);
      expect(everyFrozen(section)).toBe(true);
    });

    it(`section: ${key} has a schema that keeps the rules`, () => {
      expect(schemaRules(section, EMPTY)).toEqual([]);
      expect(schemaRules(section, SAMPLE)).toEqual([]);
    });

    it(`section: ${key} has a schema a form can be drawn from`, () => {
      expect(z.toJSONSchema(section.schema(SAMPLE))).toHaveProperty('$schema');
    });

    it(`frozen neutral: ${key} takes no new member`, () => {
      expect(() => Object.assign(section.neutral as object, { register: ['x'] })).toThrow(
        TypeError,
      );
    });
  }

  it('section: the table has the keys and refuses one twice', () => {
    expect(SECTION_KEYS).toContain('suppliers');
    expect(SECTION_KEYS).toEqual(Object.keys(SECTIONS));
    expect(() => sectionTable([suppliers, suppliers])).toThrow(TypeError);
  });

  it('section: suppliers takes a list of keys for each purpose, and none at all', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `supplier_${i}`);
    for (const value of [{}, { register: [] }, { lender: ten, cover: ['a'] }]) {
      expect(sectionIssues(suppliers, value, EMPTY)).toEqual([]);
    }
    const all = Object.fromEntries(PURPOSES.map((purpose) => [purpose, ['some_supplier']]));
    expect(sectionIssues(suppliers, all, EMPTY)).toEqual([]);
  });

  it('section: suppliers refuses a purpose nobody defined', () => {
    for (const key of ['amount', 'constructor', 'toString']) {
      expect(sectionIssues(suppliers, { [key]: ['a'] }, EMPTY)).toEqual([
        { path: key, code: 'unknown_member' },
      ]);
    }
  });

  it('section: suppliers refuses a key without its form and a value that is no list', () => {
    expect(
      sectionIssues(
        suppliers,
        { register: ['Ab', 'a-b', '', 5, 'a'.repeat(41)], data: 'a' },
        EMPTY,
      ),
    ).toEqual([
      ...[0, 1, 2, 3, 4].map((i) => ({ path: `register[${i}]`, code: 'format' })),
      { path: 'data', code: 'format' },
    ]);
    for (const value of [null, [], 'register', 5]) {
      expect(sectionIssues(suppliers, value, EMPTY)).toEqual([{ path: '', code: 'format' }]);
    }
  });
});

describe('defineSection', () => {
  const text = () => z.string();

  it('section: a key without its form is refused', () => {
    for (const key of ['', 'A', '1a', 'a-b', '_a', 'a'.repeat(31), '__proto__', 'a\n']) {
      expect(() => defineSection(key, 'work', text, ''), key).toThrow(TypeError);
    }
    expect(defineSection('a'.repeat(30), 'work', text, '').key).toHaveLength(30);
  });

  it('section: the key market and a module nobody defined are refused', () => {
    expect(() => defineSection('market', 'work', text, '')).toThrow(TypeError);
    for (const module of ['', 'crm', 'constructor', 'Work']) {
      expect(() => defineSection('demo', module, text, ''), module).toThrow(TypeError);
    }
  });

  it('section: a neutral value its own schema refuses is refused', () => {
    expect(() => defineSection<unknown>('demo', 'work', text, 5)).toThrow(TypeError);
    expect(() => defineSection('demo', 'work', (refs) => classRef(refs), 'sam_lift')).toThrow(
      TypeError,
    );
    expect(() => defineSection('demo', 'work', text, 'example.com')).toThrow(TypeError);
  });

  it('frozen neutral: a nested value of a section cannot be changed', () => {
    const lists = () => z.strictObject({ inner: z.strictObject({ list: z.array(z.string()) }) });
    const section = defineSection('demo', 'work', lists, { inner: { list: ['a'] } });
    expect(everyFrozen(section.neutral)).toBe(true);
    expect(() => section.neutral.inner.list.push('b')).toThrow(TypeError);
    expect(() => {
      section.neutral.inner.list = [];
    }).toThrow(TypeError);
  });

  it('frozen neutral: the object given in stays apart and can be changed', () => {
    const given = { list: ['a'] };
    const section = defineSection(
      'demo',
      'work',
      () => z.strictObject({ list: z.array(z.string()) }),
      given,
    );
    given.list.push('b');
    expect(Object.isFrozen(given) || Object.isFrozen(given.list)).toBe(false);
    expect(section.neutral).toEqual({ list: ['a'] });
  });
});

describe('sectionIssues', () => {
  const keys = (refs: PackRefs) =>
    z.strictObject({
      class: classRef(refs),
      any: classRef(refs, { any: true }),
      field: fieldRef(refs),
      place: fieldRef(refs, 'work_order'),
      identifier: identifierRef(refs),
    });

  it('section: what the pack defines and the neutral fields of a unit can be named', () => {
    const value = {
      class: 'sam_lift',
      any: '*',
      field: 'sam_place',
      place: 'sam_place',
      identifier: 'sam_frame',
    };
    expect(sectionIssues(demo(keys), value, SAMPLE)).toEqual([]);
    expect(sectionIssues(demo(keys), { ...value, field: 'model_year' }, SAMPLE)).toEqual([]);
  });

  it('section: a class, a field and an identifier nobody defined are not_defined', () => {
    const value = {
      class: '*',
      any: 'constructor',
      field: 'toString',
      place: 'maker',
      identifier: '__proto__',
    };
    expect(sectionIssues(demo(keys), value, SAMPLE)).toEqual(
      Object.keys(value).map((path) => ({ path, code: 'not_defined' })),
    );
    expect(sectionIssues(demo(keys), { ...value, any: '*' }, EMPTY)).toHaveLength(4);
  });

  it('section: a record key that classRef refuses is not_defined at that key', () => {
    const byClass = demo((refs) => z.record(classRef(refs), z.boolean()));
    expect(sectionIssues(byClass, { sam_lift: true, sam_x: true, 'a b': true }, SAMPLE)).toEqual([
      { path: 'sam_x', code: 'not_defined' },
      { path: '["a b"]', code: 'not_defined' },
    ]);
  });

  it('section: an absent member is missing_member, whatever its schema', () => {
    const schema = z.strictObject({
      how: z.enum(['same', 'within']),
      kind: z.literal('a'),
      either: z.union([z.literal('a'), z.strictObject({ b: z.string() })]),
      class: classRef(SAMPLE),
      list: z.array(z.string()),
      note: z.string().optional(),
    });
    expect(issuesOf(schema, {})).toEqual(
      ['how', 'kind', 'either', 'class', 'list'].map((path) => ({ path, code: 'missing_member' })),
    );
    expect(issuesOf(schema.shape.how, 'x')).toEqual([{ path: '', code: 'format' }]);
  });

  it('section: of a union the branch with the fewest issues speaks', () => {
    const schema = z.strictObject({
      a: z.union([
        z.strictObject({ x: z.string(), y: z.string(), z: z.string() }),
        z.strictObject({ x: z.string(), w: z.boolean() }),
      ]),
    });
    expect(issuesOf(schema, { a: { x: 'x', w: 5 } })).toEqual([{ path: 'a.w', code: 'format' }]);
    const kinds = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('a') })]);
    expect(issuesOf(kinds, { kind: 'b' })).toEqual([{ path: 'kind', code: 'format' }]);
    expect(issuesOf(kinds, {})).toEqual([{ path: 'kind', code: 'missing_member' }]);
  });

  it('section: a value nested without an end gives an answer and never throws', () => {
    interface Tree {
      inner?: Tree | undefined;
    }
    const tree: z.ZodType<Tree> = z.lazy(() => z.strictObject({ inner: tree.optional() }));
    let value: Tree = {};
    for (let i = 0; i < 50_000; i++) value = { inner: value };
    const codes = issuesOf(tree, value).map((issue) => issue.code);
    expect(codes).toContain('not_plain_data');
  });

  const texts = z.strictObject({
    note: z.string().optional(),
    notes: z.record(z.string(), z.string()).optional(),
    link: outsideLink().optional(),
    links: z.array(z.union([z.boolean(), outsideLink()])).optional(),
    flag: z.boolean().optional(),
  });

  it('section: an address in a text or in a key of a record is address_not_allowed', () => {
    expect(
      issuesOf(texts, { note: 'See example.com', notes: { 'www.x.se': 'a', b: 'x@y.z' } }),
    ).toEqual([
      { path: 'note', code: 'address_not_allowed' },
      { path: 'notes["www.x.se"]', code: 'address_not_allowed' },
      { path: 'notes.b', code: 'address_not_allowed' },
    ]);
  });

  it('section: the url of a link is free, its name and the texts beside it are not', () => {
    expect(issuesOf(texts, { link: LINK, links: [LINK, true, LINK] })).toEqual([]);
    const name = { en: 'example.com', sv: 'Guide' };
    expect(issuesOf(texts, { link: { ...LINK, name }, links: [LINK], note: LINK.url })).toEqual([
      { path: 'note', code: 'address_not_allowed' },
      { path: 'link.name.en', code: 'address_not_allowed' },
    ]);
    // The form of a link alone does not free an address: the schema has to ask for one.
    const loose = z.strictObject({ name: z.record(z.string(), z.string()), url: z.string() });
    expect(issuesOf(loose, LINK)).toEqual([{ path: 'url', code: 'address_not_allowed' }]);
  });

  it('section: a refused link frees its good address only where the schema asks for a link', () => {
    const name = { en: 'Guide' };
    const value = { link: { ...LINK, name }, flag: 'yes', notes: { ...LINK, name: 'Guide' } };
    expect(issuesOf(texts, value)).toEqual([
      { path: 'link.name.sv', code: 'missing_language' },
      { path: 'flag', code: 'format' },
      { path: 'notes.url', code: 'address_not_allowed' },
    ]);
    expect(issuesOf(texts, { links: [{ ...LINK, name }] })).toEqual([
      { path: 'links[0].name.sv', code: 'missing_language' },
    ]);
  });

  it('section: an address in a value that also breaks its form is told beside it', () => {
    expect(issuesOf(texts, { flag: 'yes', note: 'example.com', links: [LINK] })).toEqual([
      { path: 'flag', code: 'format' },
      { path: 'note', code: 'address_not_allowed' },
    ]);
    expect(issuesOf(texts, { 'example.com': 1, extra: { deep: ['//x'] } })).toEqual([
      { path: '["example.com"]', code: 'unknown_member' },
      { path: 'extra', code: 'unknown_member' },
      { path: '["example.com"]', code: 'address_not_allowed' },
      { path: 'extra.deep[0]', code: 'address_not_allowed' },
    ]);
  });
});

describe('paths', () => {
  const members: [string, string | number, string][] = [
    ['', 'name', 'name'],
    ['name', 'sv', 'name.sv'],
    ['fields', 2, 'fields[2]'],
    ['', 0, '[0]'],
    ['name', 'sv-FI', 'name["sv-FI"]'],
    ['', 'a b', '["a b"]'],
    ['a', '', 'a[""]'],
    ['a', '2', 'a["2"]'],
    ['a', '__proto__', 'a.__proto__'],
    ['a', 'x"y\n', 'a["x\\"y\\n"]'],
    ['a', 'x'.repeat(64), `a.${'x'.repeat(64)}`],
    ['a', 'x'.repeat(65), `a["${'x'.repeat(65)}"]`],
  ];
  for (const [path, member, whole] of members) {
    it(`path: ${JSON.stringify(member).slice(0, 80)} in '${path}'`, () =>
      expect(memberPath(path, member)).toBe(whole));
  }
  const joined: [string, string, string][] = [
    ['a', 'b', 'a.b'],
    ['sections.demo', '[1].currency', 'sections.demo[1].currency'],
    ['', 'name.sv', 'name.sv'],
    ['name.sv', '', 'name.sv'],
    ['', '', ''],
  ];
  for (const [path, inner, whole] of joined) {
    it(`path: '${inner}' joined to '${path}'`, () => expect(joinPath(path, inner)).toBe(whole));
  }
});

describe('the codes of our own schemas', () => {
  const [sek, eur] = [
    { amount: 1, currency: 'SEK' },
    { amount: 2, currency: 'EUR' },
  ];
  const many = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      amount: 1,
      currency: `AA${String.fromCharCode(65 + i)}`,
    }));
  const cases: [string, z.ZodType, unknown, string, string][] = [
    ['a currency twice', startingAmount(), [sek, sek, eur], '[1].currency', 'duplicate'],
    ['no amounts', startingAmount(), [], '', 'format'],
    ['21 amounts', startingAmount(), many(21), '', 'format'],
    ['no currency', startingAmount(), [{ amount: 1 }], '[0].currency', 'missing_member'],
    ['an amount as a text', startingAmount(), [{ ...sek, amount: '1' }], '[0].amount', 'format'],
    ['a percentage as a number', startingPercent(), 5, '', 'format'],
    ['a percentage of 120', startingPercent(), '120', '', 'format'],
    [
      'a name without Swedish',
      outsideLink(),
      { ...LINK, name: { en: 'Guide' } },
      'name.sv',
      'missing_language',
    ],
    [
      'a name without English',
      outsideLink(),
      { ...LINK, name: { sv: 'Guide' } },
      'name.en',
      'missing_language',
    ],
    ['an empty name', outsideLink(), { ...LINK, name: { en: '', sv: 'G' } }, 'name.en', 'format'],
    [
      'a name of 101 characters',
      outsideLink(),
      { ...LINK, name: { en: 'G', sv: 'x'.repeat(101) } },
      'name.sv',
      'format',
    ],
    [
      'a key that is no language',
      outsideLink(),
      { ...LINK, name: { ...LINK.name, X: 'G' } },
      'name.X',
      'format',
    ],
    ['no name', outsideLink(), { url: LINK.url }, 'name', 'missing_member'],
    ['a url that is no text', outsideLink(), { ...LINK, url: 5 }, 'url', 'format'],
    ['no url', outsideLink(), { name: LINK.name }, 'url', 'missing_member'],
    [
      'a url with another scheme',
      outsideLink(),
      { ...LINK, url: 'http://example.com' },
      'url',
      'address_not_allowed',
    ],
    [
      'a url that is no address',
      outsideLink(),
      { ...LINK, url: 'x' },
      'url',
      'address_not_allowed',
    ],
    ['a member too many', outsideLink(), { ...LINK, note: 'x' }, 'note', 'unknown_member'],
  ];
  for (const [title, schema, value, path, code] of cases) {
    it(`own code: ${title}`, () => {
      expect(issuesOf(schema, value)).toEqual([{ path, code }]);
    });
  }

  it('own code: a supplier twice in one purpose, and in two purposes', () => {
    expect(
      sectionIssues(suppliers, { register: ['a', 'a', 'b', 'a'], data: ['a'] }, EMPTY),
    ).toEqual([
      { path: 'register[1]', code: 'duplicate' },
      { path: 'register[3]', code: 'duplicate' },
    ]);
  });

  it('own code: eleven suppliers for one purpose', () => {
    const eleven = Array.from({ length: 11 }, (_, i) => `s${i}`);
    expect(sectionIssues(suppliers, { register: eleven }, EMPTY)).toEqual([
      { path: 'register', code: 'format' },
    ]);
  });

  it('own code: both languages are told, and a fault of a name beside them', () => {
    expect(issuesOf(outsideLink(), { ...LINK, name: { de: 5 } })).toEqual([
      { path: 'name.de', code: 'format' },
      { path: 'name.en', code: 'missing_language' },
      { path: 'name.sv', code: 'missing_language' },
    ]);
  });
});

describe('checkedBy', () => {
  type Check = Parameters<typeof checkedBy>[1];
  const part = (check: Check) => z.strictObject({ part: checkedBy('someForm', check) });
  const said = (check: unknown, value: unknown = { part: 1 }) =>
    issuesOf(part(check as Check), value);

  it('checked by: a check that finds nothing accepts the part', () => {
    expect(said(() => [])).toEqual([]);
  });

  it('checked by: its issues stand at their place, a foreign code as detail', () => {
    const found = [
      { path: 'blocks[0].kind', code: 'no_such_kind' },
      { path: '[1]', code: 'duplicate' },
      { path: '', code: 'constructor' },
    ];
    expect(said(() => found)).toEqual([
      { path: 'part.blocks[0].kind', code: 'format', detail: 'no_such_kind' },
      { path: 'part[1]', code: 'duplicate' },
      { path: 'part', code: 'format', detail: 'constructor' },
    ]);
  });

  it('checked by: two foreign codes at one place are both told, the same one twice is told once', () => {
    const found = ['too_long', 'no_such_kind', 'too_long'].map((code) => ({ path: 'kind', code }));
    expect(said(() => found)).toEqual([
      { path: 'part.kind', code: 'format', detail: 'too_long' },
      { path: 'part.kind', code: 'format', detail: 'no_such_kind' },
    ]);
  });

  it('checked by: a check that throws or answers no list of issues gives format', () => {
    const bad = [
      () => {
        throw new Error('broken');
      },
      () => undefined,
      () => 'fine',
      () => [null],
      () => [{ path: 'a' }],
      () => [{ path: 1, code: 'format' }],
    ];
    for (const check of bad) expect(said(check)).toEqual([{ path: 'part', code: 'format' }]);
  });

  it('checked by: an address the check lets through is still told, a good link too', () => {
    expect(said(() => [], { part: { text: 'example.com', link: LINK } })).toEqual([
      { path: 'part.text', code: 'address_not_allowed' },
      { path: 'part.link.url', code: 'address_not_allowed' },
    ]);
  });

  it('checked by: no answer of a check makes a refused value good', () => {
    const url = 'https://evil.com/';
    const check = () => [{ path: '', code: 'good_link_address' }];
    expect(issuesOf(checkedBy('someForm', check), { url })).toEqual([
      { path: '', code: 'format', detail: 'good_link_address' },
      { path: 'url', code: 'address_not_allowed' },
    ]);
    // A schema that refuses and says nothing at all.
    const silent = z.string().check((ctx) => {
      ctx.issues.push({ code: 'invalid_key', origin: 'record', issues: [], input: '' });
    });
    expect(issuesOf(silent, 'x')).toEqual([{ path: '', code: 'format' }]);
  });

  it('checked by: a kind of post is written with its plain key, the file puts the pack before it', () => {
    // As `post_kinds` is meant: `pack.<pack>.<key>` itself would read as an address.
    const asked: string[] = [];
    const checkKind = (value: unknown) => {
      asked.push((value as { key: string }).key);
      return [];
    };
    const kinds = defineSection<unknown>(
      'post_kinds',
      'listings',
      () =>
        z.array(
          checkedBy('postKind', (value) =>
            checkKind({
              ...(value as object),
              key: `pack.sample.${(value as { key: string }).key}`,
            }),
          ),
        ),
      [],
    );
    expect(sectionIssues(kinds, [{ key: 'arrival' }], SAMPLE)).toEqual([]);
    expect(asked).toEqual(['pack.sample.arrival']);
    expect(sectionIssues(kinds, [{ key: 'pack.sample.arrival' }], SAMPLE)).toEqual([
      { path: '[0].key', code: 'address_not_allowed' },
    ]);
  });

  it('checked by: an absent part is missing_member and the check is not asked', () => {
    let asked = 0;
    const check = () => {
      asked++;
      return [];
    };
    expect(said(check, {})).toEqual([{ path: 'part', code: 'missing_member' }]);
    expect(asked).toBe(0);
  });

  it('checked by: the rules accept it and a form can be drawn', () => {
    const schema = part(() => []);
    expect(rulesOf(schema)).toEqual([]);
    expect(z.toJSONSchema(schema)).toMatchObject({ properties: { part: { title: 'someForm' } } });
  });
});

describe('schemaRules', () => {
  it('rules: the helpers and the keys of the pack are accepted under any name', () => {
    const schema = z.strictObject({
      yearly_rate: startingPercent().optional(),
      fees: z.array(z.strictObject({ name: z.string(), amount: startingAmount() })),
      cost_field: fieldRef(SAMPLE, 'unit'),
      price_class: classRef(SAMPLE, { any: true }),
      amount_identifier: identifierRef(SAMPLE),
      price_link: outsideLink(),
      rate_kind: z.enum(['fixed', 'moving']),
      has_fee: z.boolean(),
      months: z.number().int(),
      feedback: z.string(),
      separate: z.string().nullable().default(null).readonly(),
    });
    expect(rulesOf(schema)).toEqual([]);
    expect(z.toJSONSchema(schema)).toHaveProperty('properties.fees');
  });

  it('rules: a number and a text with the name of money are named', () => {
    const n = z.number();
    const t = z.string();
    const schema = z.strictObject({
      rate: n,
      unitPrice: n,
      day_amounts: n,
      FEE: t,
      holdingCosts: t,
      percent: n,
      interestText: t,
      VATRate: n,
    });
    expect(rulesOf(schema)).toEqual([
      'rate: a number with the name rate',
      'unitPrice: a number with the name unitPrice',
      'day_amounts: a number with the name day_amounts',
      'FEE: a text with the name FEE',
      'holdingCosts: a text with the name holdingCosts',
      'percent: a number with the name percent',
      'interestText: a text with the name interestText',
      'VATRate: a number with the name VATRate',
    ]);
  });

  it('rules: the name reaches through lists, records, unions and wrappers', () => {
    const n = z.number();
    const schema = z.strictObject({
      fees: z.array(n),
      prices: z.record(classRef(SAMPLE), n.optional()),
      rates: z.tuple([z.boolean(), n], n),
      cost: z.union([z.boolean(), n.nullable()]),
      amount: z.lazy(() => n.default(1)),
      percent: n.pipe(z.int()),
      by_kind: z.partialRecord(z.enum(['price', 'colour']), n),
      interest: z.literal([5, 'a']),
    });
    expect(
      rulesOf(schema)
        .map((line) => line.split(':')[0])
        .sort(),
    ).toEqual(
      [
        'fees[]',
        'prices{}',
        'rates[1]',
        'rates[]',
        'cost',
        'amount',
        'percent',
        'by_kind.price',
        'interest',
      ].sort(),
    );
  });

  it('rules: for a number every name on the way counts, for a text the nearest', () => {
    const n = z.number();
    const schema = z.strictObject({
      fees: z.strictObject({ setup: n, monthly: n, setupFinanced: z.boolean(), name: z.string() }),
      price: z.strictObject({ value: n, currency: z.string() }),
      plan: z.strictObject({ months: n }),
    });
    expect(rulesOf(schema)).toEqual([
      'fees.setup: a number with the name fees',
      'fees.monthly: a number with the name fees',
      'price.value: a number with the name price',
    ]);
  });

  it('rules: a tax rate as a number or a text is named', () => {
    const schema = z.strictObject({
      vat: z.number(),
      tax: z.strictObject({ standard: z.number() }),
      salesTax: z.string(),
      reduced: z.strictObject({ vat: z.literal('12') }),
    });
    expect(rulesOf(schema)).toEqual([
      'vat: a number with the name vat',
      'salesTax: a text with the name salesTax',
      'tax.standard: a number with the name tax',
      'reduced.vat: a number with the name vat',
    ]);
  });

  it('rules: a number written as a text into an enum or a literal is a figure', () => {
    const schema = z.strictObject({
      rate: z.enum(['0.25', '5.95']),
      price: z.literal('125 000'),
      fee: z.literal('5,95 %'),
      cost: z.literal('1e3'),
      amount: z.enum(['none', '2 for 1']),
      size: z.enum(['1', '2']),
    });
    expect(rulesOf(schema)).toEqual([
      'rate: a number with the name rate',
      'price: a number with the name price',
      'fee: a number with the name fee',
      'cost: a number with the name cost',
    ]);
  });

  it('rules: a number under a key nobody defined is named once, a text is not', () => {
    const n = z.number();
    const anyClass = classRef(SAMPLE, { any: true });
    const schema = z.strictObject({
      table: z.record(z.string(), n),
      deep: z.record(z.string(), z.array(z.strictObject({ a: n, b: n.optional() }))),
      texts: z.record(z.string(), z.string()),
      helped: z.record(z.string(), startingAmount()),
      byClass: z.record(anyClass, n),
      byKind: z.partialRecord(z.enum(['a', 'b']), n),
      either: z.record(z.union([z.literal('all'), classRef(SAMPLE)]), n),
    });
    expect(rulesOf(schema)).toEqual([
      'table{}: a number under a free key',
      'deep{}: a number under a free key',
    ]);
  });

  it('rules: a default of a helper and one its own schema refuses are named', () => {
    const schema = z.strictObject({
      a: startingPercent().default('999'),
      b: outsideLink().optional().default(LINK),
      c: z.strictObject({ share: startingPercent() }).default({ share: '999' }),
      d: z.array(outsideLink()).default([]),
      e: z.boolean().default(true),
    });
    expect(rulesOf(schema)).toEqual([
      'a: a default its own schema refuses',
      'c: a default its own schema refuses',
      'a: a default its helper never checks',
      'b: a default its helper never checks',
    ]);
  });

  it('rules: a schema that comes back below a name of money is looked at again', () => {
    interface Tree {
      size: number;
      inner?: Tree | undefined;
      fee?: { inner: Tree } | undefined;
    }
    const tree: z.ZodType<Tree> = z.lazy(() =>
      z.strictObject({
        size: z.number(),
        inner: tree.optional(),
        fee: z.strictObject({ inner: tree }).optional(),
      }),
    );
    expect(rulesOf(z.strictObject({ inner: tree }))).toContain(
      'inner.fee.inner.size: a number with the name fee',
    );
  });

  it('rules: the key of the section is the name of a value without a member', () => {
    const section = defineSection('day_rates', 'work', () => z.array(z.number()), []);
    expect(schemaRules(section, SAMPLE)).toEqual(['[]: a number with the name day_rates']);
  });

  it('rules: an object that is not strict is named, at any depth', () => {
    const schema = z.object({
      a: z.array(z.looseObject({})),
      b: z.strictObject({ c: z.object({}).catchall(z.string()) }),
    });
    expect(rulesOf(schema)).toEqual([
      '(section): the object is not strict',
      'a[]: the object is not strict',
      'b.c: the object is not strict',
    ]);
  });

  it('rules: any, unknown and a kind nobody listed are named', () => {
    const schema = z.strictObject({
      a: z.any(),
      b: z.record(z.string(), z.unknown()),
      c: z.date(),
      d: z.custom(() => true),
      e: z.string().transform((text) => text),
      f: z.intersection(z.string(), z.string()),
      g: z.string().catch('x'),
    });
    expect(rulesOf(schema)).toEqual([
      'a: the kind any is not allowed',
      'c: the kind date is not allowed',
      'd: the kind custom is not allowed',
      'f: the kind intersection is not allowed',
      'g: the kind catch is not allowed',
      'b{}: the kind unknown is not allowed',
      'e: the kind transform is not allowed',
    ]);
  });

  it('rules: a starting value with the name of a tax is named, below such a name too', () => {
    const schema = z.strictObject({
      vat: startingPercent(),
      salesTax: startingAmount(),
      taxes: z.strictObject({ standard: startingPercent() }),
      private: startingPercent(),
    });
    expect(rulesOf(schema)).toEqual(
      ['vat', 'salesTax', 'taxes.standard'].map(
        (path) => `${path}: a tax rate is never a starting value`,
      ),
    );
  });

  it('rules: a schema changed after its helper is no helper any more', () => {
    const changed = (schema: z.ZodType) => schema.refine(() => true);
    const schema = z.strictObject({
      yearly_rate: changed(startingPercent()),
      fee: changed(startingAmount()),
      part: changed(checkedBy('someForm', () => [])),
      price_class: changed(classRef(SAMPLE)),
    });
    expect(rulesOf(schema)).toEqual([
      'yearly_rate: a text with the name yearly_rate',
      'part: the kind unknown is not allowed',
      'price_class: a text with the name price_class',
      'fee[].amount: a number with the name amount',
    ]);
  });

  it('rules: a schema that holds itself is walked once', () => {
    interface Tree {
      price: number;
      inner?: Tree | undefined;
    }
    const tree: z.ZodType<Tree> = z.lazy(() =>
      z.strictObject({ price: z.number(), inner: tree.optional() }),
    );
    expect(rulesOf(tree)).toContain('price: a number with the name price');
    expect(rulesOf(tree).length).toBeLessThan(4);
  });

  it('rules: a schema that makes a new one at every level comes to an end', () => {
    const next = (): z.ZodType => z.lazy(() => z.strictObject({ a: next() }));
    expect(rulesOf(next())).toEqual(['(section): the schema has no end']);
  });
});

describe('sections of later parts, as they are designed', () => {
  const STORED: PackRefs = {
    ...SAMPLE,
    fields: [...SAMPLE.fields, { key: 'sam_height', on: 'storage_piece', type: 'number' }],
  };
  const three = (refs: PackRefs) =>
    z.tuple([fieldRef(refs, 'unit'), fieldRef(refs, 'unit'), fieldRef(refs, 'unit')]);
  const profile = defineSection(
    'buying',
    'buying',
    (refs) => z.strictObject({ profile: z.record(classRef(refs, { any: true }), three(refs)) }),
    { profile: { '*': ['maker', 'model', 'variant'] } },
  );
  const figures = defineSection(
    'figures',
    'figures',
    (refs) => z.strictObject({ stockGroupField: fieldRef(refs, 'unit') }),
    { stockGroupField: 'class' },
  );
  const fit = (refs: PackRefs) =>
    z.strictObject({
      unitField: fieldRef(refs, 'unit'),
      pieceField: fieldRef(refs, 'storage_piece'),
      how: z.enum(['same', 'at_most', 'at_least', 'within']),
      by: z.number().optional(),
    });
  const storage = defineSection(
    'storage',
    'storage',
    (refs) =>
      z.strictObject({
        fits: z.record(classRef(refs, { any: true }), z.array(fit(refs))).optional(),
      }),
    {},
  );

  for (const section of [profile, figures, storage] as Section[]) {
    it(`later parts: ${section.key} keeps the rules, and its neutral value is good`, () => {
      for (const refs of [EMPTY, SAMPLE, STORED]) {
        expect(schemaRules(section, refs)).toEqual([]);
        expect(sectionIssues(section, section.neutral, refs)).toEqual([]);
        expect(z.toJSONSchema(section.schema(refs))).toHaveProperty('properties');
      }
    });
  }

  it('later parts: buying.profile names classes and three fields of a unit', () => {
    const value = { profile: { sam_lift: ['maker', 'sam_supply', 'model_year'] } };
    expect(sectionIssues(profile, value, SAMPLE)).toEqual([]);
    expect(sectionIssues(profile, value, EMPTY)).toEqual([
      { path: 'profile.sam_lift', code: 'not_defined' },
    ]);
    for (const key of ['cost_total', 'holder_person', 'sam_place']) {
      const wrong = { profile: { '*': ['maker', key, 'model'] } };
      expect(sectionIssues(profile, wrong, SAMPLE), key).toEqual([
        { path: 'profile["*"][1]', code: 'not_defined' },
      ]);
    }
  });

  it('later parts: figures.stockGroupField names one field of a unit', () => {
    expect(sectionIssues(figures, { stockGroupField: 'sam_supply' }, SAMPLE)).toEqual([]);
    for (const key of ['cost_total', 'holder_person']) {
      for (const refs of [EMPTY, SAMPLE]) {
        expect(sectionIssues(figures, { stockGroupField: key }, refs), key).toEqual([
          { path: 'stockGroupField', code: 'not_defined' },
        ]);
      }
    }
  });

  it('later parts: storage.fits compares a field of a unit with one of a piece', () => {
    const one = { unitField: 'sam_power', pieceField: 'sam_height', how: 'at_most', by: 2 };
    const fits = { sam_lift: [one], '*': [{ ...one, how: 'same' }] };
    expect(sectionIssues(storage, { fits }, STORED)).toEqual([]);
    expect(sectionIssues(storage, { fits: { '*': [one] } }, SAMPLE)).toEqual([
      { path: 'fits["*"][0].pieceField', code: 'not_defined' },
    ]);
    for (const key of ['cost_total', 'holder_person']) {
      const wrong = { ...one, unitField: key, pieceField: key, how: 'about' };
      expect(sectionIssues(storage, { fits: { '*': [wrong] } }, STORED), key).toEqual([
        { path: 'fits["*"][0].unitField', code: 'not_defined' },
        { path: 'fits["*"][0].pieceField', code: 'not_defined' },
        { path: 'fits["*"][0].how', code: 'format' },
      ]);
    }
  });
});

describe('the shortcuts of the check', () => {
  const PIECES = [
    '.',
    ':',
    '/',
    '\\',
    '@',
    'localhost',
    'LocalHost',
    'www',
    ' ',
    '\t',
    '\n',
    '\r',
    '\v',
    '\f',
    '\0',
    '\x7f',
    '\u0085',
    '\u3002',
    '\uff0e',
    '\u00ad',
    '\u212a',
    'a',
    'b',
    'se',
    'x',
    'K',
    '1',
    '255',
    '-',
    '_',
    '(',
    ')',
    '[',
    ']',
    '{',
    '}',
    '<',
    '>',
    '"',
    "'",
    '`',
    '=',
    ',',
    ';',
    '|',
    '*',
    '“',
    'tel',
    'data',
    'javascript',
  ];

  it('shortcut: looksLikeAddress answers as readsAsAddress for random texts of signs that matter', async () => {
    const text = fc
      .array(fc.constantFrom(...PIECES), { maxLength: 12 })
      .map((pieces) => pieces.join(''));
    await fc.assert(
      fc.property(text, (value) => {
        expect(looksLikeAddress(value)).toBe(readsAsAddress(value));
      }),
      { numRuns: 3000 },
    );
  });

  it('shortcut: each of the 128 ASCII signs, alone and between letters', () => {
    for (let code = 0; code < 128; code += 1) {
      const sign = String.fromCharCode(code);
      for (const text of [sign, `ab${sign}se`, `localhos${sign}`, `www${sign}ab`]) {
        expect(looksLikeAddress(text), JSON.stringify(text)).toBe(readsAsAddress(text));
      }
    }
  });

  it('shortcut: the length of a form of 36 to 42 characters whose capital is longer', () => {
    const limit = PACK_LIMITS.wordForm;
    const said = new Set<string>();
    for (const first of ['\u00df', '\ufb03', '\u0390', 'ij', '\u0133', 'a']) {
      for (let length = 36; length <= 42; length += 1) {
        const form = first + 'a'.repeat(length - [...first].length);
        const long =
          length > limit ||
          CAPITAL_RULES.some((language) => [...capital(form, language)].length > limit);
        expect(wordFormFault(form), `${first} ${length}`).toBe(long ? 'long' : null);
        said.add(`${first} ${length} ${long}`);
      }
    }
    // The capital alone makes these too long.
    expect(said).toContain('\u00df 40 true');
    expect(said).toContain('\ufb03 39 true');
    expect(said).toContain('\u0390 39 true');
    expect(said).toContain('\u00df 39 false');
  });
});
