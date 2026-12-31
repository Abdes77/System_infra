// TWS11S04: the pages of a business joined into one proposal. The rules are numbered as the step
// brief numbers them.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type {
  Found,
  FoundAddress,
  FoundFields,
  FoundHours,
  PageFound,
  Sure,
} from '../../src/profile/found.ts';
import {
  givenByPages,
  type KnownProfile,
  type MergedProfile,
  mergeProfile,
  sameAnswer,
  saysAll,
  withoutPage,
} from '../../src/profile/merge.ts';

const SITE = 'https://bakery.example';
const DIRECTORY = 'https://directory.example.net';

type Entry<T> = T | [T, Sure];
type Spec = { [K in keyof FoundFields]?: Entry<NonNullable<FoundFields[K]>[number]['value']>[] };

/** A page whose finds are written short: a value, or a value with how sure the reader is. */
function page(url: string, spec: Spec, from: PageFound['from'] = 'website'): PageFound {
  const fields = Object.fromEntries(
    Object.entries(spec).map(([name, entries]) => [
      name,
      (entries as unknown[]).map((entry): Found<unknown> => {
        const [value, sure] = Array.isArray(entry) ? entry : [entry, 2];
        return { value, url, sure: sure as Sure };
      }),
    ]),
  );
  return { url, from, fields: fields as FoundFields };
}
const own = (path: string, spec: Spec) => page(`${SITE}${path}`, spec);
const open = (path: string, spec: Spec) => page(`${DIRECTORY}${path}`, spec, 'public');

const stored = (value: unknown, from: 'website' | 'public' | 'answer' | 'person') => ({
  value,
  from,
  url: null,
  at: '2026-01-01T00:00:00.000Z',
});

const address = (over: Partial<FoundAddress> = {}): FoundAddress => ({
  lines: ['Storgatan 1'],
  postalCode: '111 22',
  city: 'Stockholm',
  region: null,
  country: 'SE',
  ...over,
});
const week = (opens = '09:00'): FoundHours => {
  const day = () => [{ open: opens, close: '17:00' }];
  return {
    monday: day(),
    tuesday: day(),
    wednesday: day(),
    thursday: day(),
    friday: day(),
    saturday: [],
    sunday: [],
  };
};

/** What the profile holds after the proposal is written. */
function written(old: KnownProfile, result: MergedProfile): KnownProfile {
  const next: Record<string, unknown> = { ...old };
  for (const [name, field] of Object.entries(result.fields)) {
    next[name] = { ...field, at: '2026-02-01T00:00:00.000Z' };
  }
  return next as KnownProfile;
}

describe('rule 1: a person’s value stays', () => {
  const found = [own('/a', { phone: ['08-465 004 01'] }), own('/b', { phone: ['08-465 004 02'] })];
  it.each(['person', 'answer'] as const)('neither writes nor asks over %s', (from) => {
    const result = mergeProfile({ phone: stored('08-465 004 09', from) }, found);
    expect(result).toEqual({ fields: {}, questions: [] });
  });
  it('holds even when the stored value has another shape', () => {
    expect(mergeProfile({ phone: stored(null, 'person') }, found).fields).toEqual({});
  });
});

describe('rule 2: the own website is before public pages', () => {
  it('does not count public finds, however many and sure, not even as a question', () => {
    const result = mergeProfile({}, [
      own('/', { phone: [['08-465 004 01', 1]] }),
      open('/a', { phone: [['08-465 004 02', 3]] }),
      open('/b', { phone: [['08-465 004 02', 3]] }),
    ]);
    expect(result.fields.phone).toEqual({
      value: '08-465 004 01',
      from: 'website',
      url: `${SITE}/`,
    });
    expect(result.questions).toEqual([]);
  });
  it('takes public finds for a field the website does not give', () => {
    const result = mergeProfile({}, [
      own('/', { phone: ['08-465 004 01'] }),
      open('/a', { email: ['info@bakery.example'] }),
    ]);
    expect(result.fields.email?.from).toBe('public');
  });
  it('keeps a stored website value against public pages, and still asks when they differ', () => {
    const old = { phone: stored('08-465 004 09', 'website') };
    expect(mergeProfile(old, [open('/a', { phone: ['08-465 004 01'] })])).toEqual({
      fields: {},
      questions: [],
    });
    const two = mergeProfile(old, [
      open('/a', { phone: ['08-465 004 01'] }),
      open('/b', { phone: ['08-465 004 02'] }),
    ]);
    expect(two.fields).toEqual({});
    expect(two.questions).toHaveLength(1);
  });
  it('lets the website replace a public value', () => {
    const result = mergeProfile({ legalName: stored('Old AB', 'public') }, [
      own('/', { legalName: ['New AB'] }),
    ]);
    expect(result.fields.legalName?.value).toBe('New AB');
  });
});

describe('rule 3: unsure finds', () => {
  it('drops finds with 1 when a surer one exists, however many pages give them', () => {
    const result = mergeProfile({}, [
      own('/a', { registerNumber: [['556000-0001', 1]] }),
      own('/b', { registerNumber: [['556000-0001', 1]] }),
      own('/c', { registerNumber: [['556000-0002', 2]] }),
    ]);
    expect(result.fields.registerNumber?.value).toBe('556000-0002');
    expect(result.questions).toEqual([]);
  });
  it('counts them when there is nothing surer, and does not ask', () => {
    const result = mergeProfile({}, [
      own('/a', { vatNumber: [['SE556000000101', 1]] }),
      own('/b', { vatNumber: [['SE556000000201', 1]] }),
    ]);
    expect(result.fields.vatNumber?.value).toBe('SE556000000101');
    expect(result.questions).toEqual([]);
  });
  it('applies to lists', () => {
    const result = mergeProfile({}, [
      own('/a', {
        names: [
          ['Maybe', 1],
          ['Bakery', 3],
        ],
      }),
    ]);
    expect(result.fields.names?.value).toEqual(['Bakery']);
  });
});

describe('rule 4: the more frequent value wins', () => {
  it('counts pages, not finds', () => {
    const result = mergeProfile({}, [
      own('/a', { phone: ['08-465 004 01', '08 465 004 01', '08465 00401'] }),
      own('/b', { phone: ['08-465 004 02'] }),
      own('/c', { phone: ['08-465 004 02'] }),
    ]);
    expect(result.fields.phone?.value).toBe('08-465 004 02');
    expect(result.questions[0]?.values.map((v) => v.pages)).toEqual([2, 1]);
  });
  it('breaks a tie by sure, then the shorter address, then the text', () => {
    const phone = (a: PageFound, b: PageFound) => mergeProfile({}, [a, b]).fields.phone?.value;
    const one = (path: string, value: string, sure: Sure = 2) =>
      own(path, { phone: [[value, sure]] });
    expect(phone(one('/a', '1', 2), one('/long-path', '2', 3))).toBe('2');
    expect(phone(one('/long-path', '1'), one('/z', '2'))).toBe('2');
    expect(phone(one('/b', '1'), one('/a', '2'))).toBe('2');
  });
  it('gives the writing and the address of the surest find of the group', () => {
    const result = mergeProfile({}, [
      own('/a', { legalName: [['bakery ab', 2]] }),
      own('/about-us', { legalName: [['Bakery AB', 3]] }),
    ]);
    expect(result.fields.legalName).toEqual({
      value: 'Bakery AB',
      from: 'website',
      url: `${SITE}/about-us`,
    });
    expect(result.questions).toEqual([]);
  });
  it.each<[keyof FoundFields, string, string]>([
    ['legalName', 'Café Bakery, AB', 'cafe bakery ab'],
    ['registerNumber', '556000-0001', '5560000001'],
    ['vatNumber', 'SE 556000000101', 'se556000000101'],
    ['phone', '+46 8 465 004 01', '+46846500401'],
    ['email', 'Info@Bakery.example', 'info@bakery.example'],
  ])('holds two writings of a %s as equal', (field, a, b) => {
    const result = mergeProfile({}, [own('/a', { [field]: [a] }), own('/b', { [field]: [b] })]);
    expect(result.questions).toEqual([]);
    expect(result.fields[field]?.value).toBe(a);
  });
  it('compares hours by the seven days', () => {
    const same = mergeProfile({}, [
      own('/a', { hours: [week()] }),
      own('/b', { hours: [week()] }),
      own('/c', { hours: [week('10:00')] }),
    ]);
    expect(same.fields.hours?.value).toEqual(week());
    expect(same.questions[0]?.values.map((v) => v.pages)).toEqual([2, 1]);
  });
  it('gives the fuller address and counts the pages of the shorter ones for it', () => {
    const result = mergeProfile({}, [
      own('/a', { address: [[address({ postalCode: null, country: null }), 3]] }),
      own('/b', { address: [address({ city: null })] }),
      own('/full', { address: [address()] }),
      own('/x', { address: [address({ lines: ['Lillgatan 2'] })] }),
      own('/y', { address: [address({ lines: ['Lillgatan 2'] })] }),
    ]);
    expect(result.fields.address).toEqual({
      value: address(),
      from: 'website',
      url: `${SITE}/full`,
    });
    expect(result.questions[0]?.values.map((v) => v.pages)).toEqual([3, 2]);
  });
  it('compares the postal code without blanks and the street without punctuation', () => {
    const result = mergeProfile({}, [
      own('/a', { address: [address()] }),
      own('/b', { address: [address({ postalCode: '11122', lines: ['storgatan 1.'] })] }),
    ]);
    expect(result.questions).toEqual([]);
  });
  it('keeps two towns without postal code apart', () => {
    const result = mergeProfile({}, [
      own('/a', { address: [address({ postalCode: null })] }),
      own('/b', { address: [address({ postalCode: null, city: 'Uppsala' })] }),
    ]);
    expect(result.questions[0]?.values).toHaveLength(2);
  });
  it('counts a part that fits two addresses for neither', () => {
    const result = mergeProfile({}, [
      own('/a', { address: [address()] }),
      own('/b', { address: [address({ postalCode: '222 33', city: 'Uppsala' })] }),
      own('/c', { address: [address({ postalCode: null, city: null })] }),
    ]);
    expect(result.questions[0]?.values.map((v) => v.pages)).toEqual([1, 1]);
  });
});

describe('rule 5: questions', () => {
  it.each<[keyof FoundFields, unknown, unknown]>([
    ['legalName', 'One AB', 'Two AB'],
    ['registerNumber', '1', '2'],
    ['vatNumber', 'SE1', 'SE2'],
    ['address', address(), address({ lines: ['Lillgatan 2'] })],
    ['phone', '1', '2'],
    ['email', 'a@bakery.example', 'b@bakery.example'],
    ['hours', week(), week('10:00')],
  ])('asks when two pages differ on %s, and writes the winner', (field, a, b) => {
    const result = mergeProfile({}, [
      own('/a', { [field]: [a] }),
      own('/b', { [field]: [b] }),
    ] as PageFound[]);
    expect(result.questions).toEqual([
      {
        field,
        values: [
          { value: a, url: `${SITE}/a`, pages: 1 },
          { value: b, url: `${SITE}/b`, pages: 1 },
        ],
      },
    ]);
    expect(result.fields[field]?.value).toEqual(a);
  });
  it('asks with at most five values', () => {
    const pages = ['1', '2', '3', '4', '5', '6', '7'].map((n) => own(`/${n}`, { phone: [n] }));
    expect(mergeProfile({}, pages).questions[0]?.values).toHaveLength(5);
  });
  it('never asks about lists', () => {
    const result = mergeProfile({}, [
      own('/a', { names: ['One'], languages: ['sv'], colors: ['#000000'] }),
      own('/b', { names: ['Two'], languages: ['en'], colors: ['#ffffff'] }),
    ]);
    expect(result.questions).toEqual([]);
  });
});

describe('rule 6: lists', () => {
  it('orders by pages, then sure, then the place within a page', () => {
    const result = mergeProfile({}, [
      own('/a', {
        names: [
          ['Third', 2],
          ['Fourth', 2],
          ['Second', 3],
          ['First', 2],
        ],
      }),
      own('/b', { names: ['First'] }),
    ]);
    expect(result.fields.names?.value).toEqual(['First', 'Second', 'Third', 'Fourth']);
  });
  it.each<[keyof FoundFields, number, (n: number) => string]>([
    ['names', 5, (n) => `Name ${n}`],
    ['languages', 20, (n) => `x-${n}`],
    ['colors', 8, (n) => `#0000${String(n).padStart(2, '0')}`],
    ['social', 20, (n) => `https://social.example/${n}`],
  ])('cuts %s to %i', (field, limit, value) => {
    const pages = Array.from({ length: 30 }, (_, n) => own(`/${n}`, { [field]: [value(n)] }));
    expect(mergeProfile({}, pages).fields[field]?.value).toHaveLength(limit);
  });
});

describe('rule 7: nothing found, nothing said', () => {
  it('leaves a field without a find alone', () => {
    const old = { phone: stored('1', 'website') };
    expect(mergeProfile(old, [own('/a', {})])).toEqual({ fields: {}, questions: [] });
    expect(mergeProfile(old, [])).toEqual({ fields: {}, questions: [] });
  });
  it('leaves out an equal value of the same origin and keeps the question', () => {
    const result = mergeProfile(
      { phone: stored('08 465 004 01', 'website'), names: stored(['bakery'], 'website') },
      [
        own('/a', { phone: ['08-465 004 01'], names: ['Bakery'] }),
        own('/b', { phone: ['08-465 004 02'] }),
      ],
    );
    expect(result.fields).toEqual({});
    expect(result.questions).toHaveLength(1);
  });
  it('writes an equal value of another origin, and a fuller address', () => {
    const found = [own('/a', { phone: ['1'], address: [address()] })];
    const result = mergeProfile(
      {
        phone: stored('1', 'public'),
        address: stored(address({ city: null }), 'website'),
      },
      found,
    );
    expect(Object.keys(result.fields)).toEqual(['address', 'phone']);
  });
  it.each<[string, Partial<FoundAddress>]>([
    ['the city', { city: null }],
    ['the postal code', { postalCode: null }],
    ['all but the city', { lines: [], postalCode: null, country: null }],
  ])('does not replace a stored address by one that leaves out %s', (_, over) => {
    const old = { address: stored(address(), 'website') };
    const partial = own('/a', { address: [address(over)] });
    expect(mergeProfile(old, [partial])).toEqual({ fields: {}, questions: [] });
    // An address that differs in a part it does give is another one, and is written.
    const moved = own('/a', { address: [address({ ...over, lines: ['Lillgatan 2'] })] });
    expect(mergeProfile(old, [moved]).fields.address?.value.lines).toEqual(['Lillgatan 2']);
  });
  it('writes a list that lost, gained or moved an item', () => {
    const old = { names: stored(['One', 'Two'], 'website') };
    const names = (...found: string[]) =>
      mergeProfile(old, [own('/a', { names: found })]).fields.names?.value;
    expect(names('One', 'Two')).toBeUndefined();
    expect(names('One')).toEqual(['One']);
    expect(names('One', 'Two', 'Three')).toEqual(['One', 'Two', 'Three']);
    expect(names('Two', 'One')).toEqual(['Two', 'One']);
  });
});

describe('rule 8: inputs', () => {
  it('changes neither the profile nor the pages, and gives copies', () => {
    const old = { phone: stored('2', 'website') };
    const found = [own('/a', { phone: ['1'], address: [address()], hours: [week()] })];
    const before = structuredClone([old, found]);
    const result = mergeProfile(old, found);
    result.fields.address?.value.lines.push('x');
    result.fields.hours?.value.monday.pop();
    expect([old, found]).toEqual(before);
  });
  it('ignores unknown fields and inherited names', () => {
    const inherited = Object.create({ phone: stored('9', 'person') }) as KnownProfile;
    const extra = own('/a', { phone: ['1'] });
    const result = mergeProfile(inherited, [
      { ...extra, fields: { ...extra.fields, logoId: [{ value: 'x' }] } as FoundFields },
    ]);
    expect(Object.keys(result.fields)).toEqual(['phone']);
  });
  it.each<[keyof FoundFields, unknown]>([
    ['names', 5],
    ['legalName', ''],
    ['address', address({ lines: ['a', 'b', 'c', 'd'] })],
    ['address', { lines: [] }],
    ['address', address({ lines: [], postalCode: null, city: null, country: null })],
    ['hours', { monday: [] }],
    ['hours', { ...week(), monday: [{ open: '18:00', close: '09:00' }] }],
    ['hours', { ...week(), monday: Array(4).fill({ open: '01:00', close: '02:00' }) }],
    ['colors', 'red'],
    ['social', 'http://social.example/x'],
  ])('passes over a find of %s with another shape', (field, value) => {
    const broken = own('/a', { [field]: [value] } as Spec);
    expect(mergeProfile({}, [broken])).toEqual({ fields: {}, questions: [] });
  });
  it('reads five entries of a page, twenty of the three long lists', () => {
    const values = Array.from({ length: 25 }, (_, n) => `https://social.example/${n}`);
    const phones = ['', '', '', '', '', '1'];
    const result = mergeProfile({}, [own('/a', { social: values, phone: phones })]);
    expect(result.fields.social?.value).toEqual(values.slice(0, 20));
    expect(result.fields.phone).toBeUndefined();
  });
  it('reads 300 pages, the own website first', () => {
    const many = Array.from({ length: 300 }, (_, n) => open(`/${n}`, { phone: ['1'] }));
    const result = mergeProfile({}, [...many, own('/last', { phone: ['2'] })]);
    expect(result.fields.phone?.value).toBe('2');
  });
});

// Few values and addresses, so that the same ones meet often.
const pick = <T>(...values: T[]) => fc.constantFrom(...values);
const part = <T>(value: T) => pick<T | null>(value, null);
const anyAddress = fc.record({
  lines: pick<string[]>([], ['Storgatan 1'], ['Lillgatan 2']),
  postalCode: pick(null, '111 22', '11122', '222 33'),
  city: pick(null, 'Stockholm', 'Uppsala'),
  region: part('Uppland'),
  country: part('SE'),
});
const values: { [K in keyof FoundFields]-?: fc.Arbitrary<unknown> } = {
  names: pick('Bakery', 'bakery', 'Bread', ''),
  legalName: pick('Bakery AB', 'BAKERY AB', 'Bread AB'),
  registerNumber: pick('556000-0001', '5560000001', '2'),
  vatNumber: pick('SE1', 'se 1', 'SE2'),
  address: anyAddress,
  phone: pick('1', '1.', '2', '3'),
  email: pick('a@bakery.example', 'A@bakery.example', 'b@bakery.example'),
  hours: pick(week(), week('10:00')),
  languages: pick('sv', 'SV', 'en'),
  colors: pick('#000000', '#ffffff'),
  social: pick(
    'https://social.example/a',
    'https://social.example/a/',
    'https://www.facebook.com/Bakery',
    'https://facebook.com/bakery',
  ),
};
const url = pick(`${SITE}/`, `${SITE}/a`, `${SITE}/b`, `${SITE}/about`, `${DIRECTORY}/x`);
const anyPage: fc.Arbitrary<PageFound> = fc
  .record({
    url,
    from: pick<PageFound['from']>('website', 'public'),
    fields: fc.record(
      Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
          name,
          fc.array(fc.record({ value, sure: pick<Sure>(1, 2, 3) }), { maxLength: 3 }),
        ]),
      ),
      { requiredKeys: [] },
    ),
  })
  .map(({ url: at, from, fields }) => ({
    url: at,
    from,
    fields: Object.fromEntries(
      Object.entries(fields).map(([name, entries]) => [
        name,
        (entries ?? []).map((entry) => ({ ...entry, url: at })),
      ]),
    ) as FoundFields,
  }));
const anyPages = fc.array(anyPage, { maxLength: 8 });
const anyOld = fc.record(
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      fc
        .tuple(
          ['names', 'languages', 'colors', 'social'].includes(name)
            ? fc.array(value, { maxLength: 3 })
            : value,
          pick('website', 'public', 'answer', 'person' as const),
        )
        .map(([v, from]) => stored(v, from as 'person')),
    ]),
  ),
  { requiredKeys: [] },
) as fc.Arbitrary<KnownProfile>;

describe('for any pages', () => {
  it('gives the same answer in any order', async () => {
    await fc.assert(
      fc.property(
        anyOld,
        anyPages.chain((pages) =>
          fc.tuple(
            fc.constant(pages),
            fc.shuffledSubarray(pages, { minLength: pages.length, maxLength: pages.length }),
          ),
        ),
        (old, [pages, shuffled]) => {
          expect(mergeProfile(old, shuffled)).toEqual(mergeProfile(old, pages));
        },
      ),
      { numRuns: 500 },
    );
  });
  it('never touches a field of a person or an answer', async () => {
    await fc.assert(
      fc.property(anyOld, anyPages, (old, pages) => {
        const result = mergeProfile(old, pages);
        const touched = [...Object.keys(result.fields), ...result.questions.map((q) => q.field)];
        for (const name of touched) {
          expect(['person', 'answer']).not.toContain(old[name as keyof KnownProfile]?.from);
        }
      }),
    );
  });
  it('changes nothing when the result is merged again', async () => {
    await fc.assert(
      fc.property(anyOld, anyPages, (old, pages) => {
        const first = mergeProfile(old, pages);
        const again = mergeProfile(written(old, first), pages);
        expect(again.fields).toEqual({});
        expect(again.questions).toEqual(first.questions);
      }),
      { numRuns: 500 },
    );
  });
  it('throws on no input of the JSON shapes', async () => {
    const json = fc.jsonValue();
    const loose = fc.record(
      { url: fc.oneof(url, json), from: fc.oneof(pick('website', 'public'), json), fields: json },
      { requiredKeys: [] },
    );
    const nested = fc.record({
      url,
      from: pick('website', 'public'),
      fields: fc.record(
        Object.fromEntries(
          Object.keys(values).map((name) => [
            name,
            fc.array(fc.record({ value: json, url, sure: fc.oneof(pick(1, 2, 3), json) }, {}), {
              maxLength: 4,
            }),
          ]),
        ),
        { requiredKeys: [] },
      ),
    });
    const oldJson = fc.oneof(anyOld, fc.dictionary(pick(...Object.keys(values)), json), json);
    await fc.assert(
      fc.property(
        oldJson,
        fc.array(fc.oneof(loose, nested, json), { maxLength: 6 }),
        (old, pages) => {
          expect(() => mergeProfile(old as KnownProfile, pages as PageFound[])).not.toThrow();
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('time', () => {
  /** 300 pages with 5 finds in every field, each find its own value: the most groups there are. */
  function large(shape: (n: number) => FoundAddress): PageFound[] {
    return Array.from({ length: 300 }, (_, p) => {
      const five = <T>(value: (n: number) => T) =>
        Array.from({ length: 5 }, (_, i) => value(p * 5 + i));
      return own(`/${p}`, {
        names: five((n) => `Bakery number ${n}`),
        legalName: five((n) => `Bakery ${n} AB`),
        registerNumber: five((n) => `556000-${n}`),
        vatNumber: five((n) => `SE556000${n}01`),
        address: five(shape),
        phone: five((n) => `+46 8 465 ${n}`),
        email: five((n) => `info${n}@bakery.example`),
        hours: five((n) => week(`0${n % 10}:${String(n % 60).padStart(2, '0')}`)),
        languages: five((n) => `x-${n}`),
        colors: five((n) => `#${n.toString(16).padStart(6, '0')}`),
        social: five((n) => `https://social.example/${n}`),
      });
    });
  }
  it.each<[string, (n: number) => FoundAddress]>([
    ['whole', (n) => address({ lines: [`Storgatan ${n}`] })],
    ['partial', (n) => address({ postalCode: null, lines: [`Storgatan ${n}`] })],
    ['of one street', (n) => address({ city: `Town ${n}` })],
  ])('joins 300 pages with addresses %s within 200 ms', (_, shape) => {
    const pages = large(shape);
    mergeProfile({}, pages);
    const times = [1, 2, 3].map(() => {
      const start = process.cpuUsage();
      mergeProfile({}, pages);
      const used = process.cpuUsage(start);
      return (used.user + used.system) / 1000;
    });
    expect(Math.min(...times)).toBeLessThan(200);
  });
});

describe('a public page taken back', () => {
  const A = `${DIRECTORY}/a`;
  const B = `${DIRECTORY}/b`;
  const from = (url: string | null, value: unknown) => ({ ...stored(value, 'public'), url });
  const taken = (spec: Spec = {}) => ({
    found: [open('/a', spec)],
    isOwn: (url: string | null) => url === null || url === A,
  });

  it('takes its value, and leaves those of the website, an answer, a person and another page', () => {
    const old: KnownProfile = {
      phone: from(A, '08-465 00 41'),
      email: from(B, 'b@bakery.example'),
      legalName: { ...stored('Bakery AB', 'website'), url: A },
      registerNumber: { ...stored('556000-0001', 'answer'), url: A },
      vatNumber: { ...stored(null, 'person'), url: A },
    };
    const spec: Spec = { phone: ['08-465 00 41'], email: ['b@bakery.example'] };
    expect(withoutPage(old, taken(spec), [])).toEqual({ phone: null });
    // Also when the page's last reading gave nothing, and when no address is kept.
    expect(withoutPage(old, taken(), [])).toEqual({ phone: null });
    expect(withoutPage({ phone: from(null, '08-465 00 41') }, taken(), [])).toEqual({
      phone: null,
    });
  });

  it('keeps a value another page gives too, with the address and whatever else pages say', () => {
    const old = { phone: from(A, '08-465 00 41') };
    const rest = [
      open('/b', {
        phone: [
          ['0846500 41', 1],
          ['08-465 00 49', 3],
        ],
      }),
      open('/c', { phone: ['08-465 00 49'] }),
    ];
    expect(withoutPage(old, taken(), rest)).toEqual({
      phone: { value: '08-465 00 41', url: B },
    });
  });

  it('gives a field nothing is left of what the other public pages say, and never the website’s', () => {
    const old = { phone: from(A, '08-465 00 41') };
    const other = open('/b', { phone: ['08-465 00 42'] });
    expect(withoutPage(old, taken(), [other])).toEqual({
      phone: { value: '08-465 00 42', url: B },
    });
    // What the website says is for the next reading to write: the field is cleared until then.
    const website = own('/', { phone: ['08-465 00 43'] });
    expect(withoutPage(old, taken(), [website])).toEqual({ phone: null });
    expect(withoutPage(old, taken(), [other, website])).toEqual({ phone: null });
    // The website's word alone bears nothing out; another public page's does.
    const same = { phone: ['08-465 00 41'] };
    expect(withoutPage(old, taken(), [own('/', same)])).toEqual({ phone: null });
    expect(withoutPage(old, taken(), [website, open('/b', same)])).toEqual({
      phone: { value: '08-465 00 41', url: B },
    });
  });

  it('takes only its own entries out of a list, whichever page the list names', () => {
    const names = ['Bakery', 'The Other Bakery', 'Bakery Ltd'];
    const page = taken({ names: ['BAKERY', 'The Other Bakery'] });
    const rest = [open('/b', { names: ['Bakery', 'Bakery Ltd'] })];
    const left = { value: ['Bakery', 'Bakery Ltd'], url: B };
    expect(withoutPage({ names: from(A, names) }, page, rest)).toEqual({ names: left });
    expect(withoutPage({ names: from(B, names) }, page, rest)).toEqual({ names: left });
    // The other page's last reading failed: what this page did not say stays.
    expect(withoutPage({ names: from(B, names) }, page, [])).toEqual({
      names: { ...left, value: ['Bakery Ltd'] },
    });
    expect(withoutPage({ names: from(B, ['Bakery Ltd']) }, page, rest)).toEqual({});
    expect(withoutPage({ names: from(A, names) }, page, [])).toEqual({ names: null });
  });

  it('a value of another shape than its field’s goes with its page', () => {
    const old = { phone: from(A, 7), names: from(A, 'x'), hours: from(A, null) };
    expect(withoutPage(old, taken(), [])).toEqual({ phone: null, names: null, hours: null });
  });
});

describe('answers compared', () => {
  it.each<[Parameters<typeof sameAnswer>[0], unknown, unknown, boolean]>([
    ['phone', '08-465 00 41', '0846500 41', true],
    ['phone', '08-465 00 41', '08-465 00 42', false],
    ['legalName', 'Bakery AB', 'BAKERY  ab', true],
    ['email', 'a@bakery.example', 'A@bakery.example', true],
    ['address', address(), address({ region: 'Uppland' }), true],
    ['address', address(), address({ postalCode: null }), true],
    ['address', address(), address({ lines: ['Storgatan 2'] }), false],
    ['hours', week(), week(), true],
    ['hours', week(), week('10:00'), false],
    ['names', ['Bakery', 'The Bakery'], ['bakery', 'the bakery'], true],
    ['names', ['Bakery'], ['Bakery', 'The Bakery'], false],
    ['names', [], [], false],
    ['phone', 7, 7, false],
    ['phone', '', '', false],
  ])('%s: %j and %j: %s', (field, one, other, same) => {
    expect(sameAnswer(field, one, other)).toBe(same);
    expect(sameAnswer(field, other, one)).toBe(same);
  });

  it('one says all of the other only when it leaves out no part the other has', () => {
    const part = address({ postalCode: null });
    expect(saysAll('address', address(), part)).toBe(true);
    expect(saysAll('address', part, address())).toBe(false);
    expect(saysAll('address', address(), address({ lines: ['Storgatan 2'] }))).toBe(false);
    expect(saysAll('phone', '08-465 00 41', '0846500 41')).toBe(true);
    expect(saysAll('names', ['Bakery', 'The Bakery'], ['Bakery'])).toBe(false);
  });

  it('are given by a page of either kind that says all of them', () => {
    const pages = [
      own('/', { phone: ['08-465 00 41'], names: ['Bakery'] }),
      open('/a', { phone: ['08-465 00 42'], address: [address({ postalCode: null })] }),
    ];
    const phones = ['0846500 41', '08-465 00 43', '08-465 00 42', 7];
    expect(givenByPages('phone', phones, pages)).toEqual(['0846500 41', '08-465 00 42']);
    expect(givenByPages('phone', phones, [])).toEqual([]);
    // A page with a part of an address does not give the whole one.
    expect(givenByPages('address', [address()], pages)).toEqual([]);
    expect(
      givenByPages('address', [address({ postalCode: null, city: null })], pages),
    ).toHaveLength(1);
    expect(givenByPages('names', [['Bakery'], ['Bakery', 'Other']], pages)).toEqual([['Bakery']]);
  });
});
