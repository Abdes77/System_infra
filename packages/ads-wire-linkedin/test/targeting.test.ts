// @vitest-environment node
// Q41.1014 and Q41.1018: who is reached, exactly or not at all, and the places and groups LinkedIn
// knows, beyond what the fixtures show.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wire } from '../src/index.ts';
import { localeOf, targetingCriteria } from '../src/targeting.ts';
import type {
  CreateAdGroupInput,
  WireAnswer,
  WireCategory,
  WirePlace,
  WireTarget,
  WireTargeting,
} from '../src/wire.ts';
import { buildFixture, BASE_CONTEXT as ctx, fixtureFiles } from './fixtures.ts';

const { findTargets } = wire.operations;
const place = (id: string): WirePlace => ({ kind: 'platform', id, label: 'Example' });
const target = (facet: WireTarget['facet'], id: string): WireTarget => ({ facet, id, label: 'E' });
const BASE: WireTargeting = {
  places: [place('urn:li:geo:103644278')],
  excludedPlaces: [],
  languages: [],
  ageMin: null,
  ageMax: null,
  gender: 'all',
  targets: [],
};
const FACET = 'urn:li:adTargetingFacet:';
const criteria = (change: object, categories: WireCategory[] = []) =>
  targetingCriteria({ ...BASE, ...change }, categories);
/** The values of one facet, undefined when it is not there. */
const included = (change: object, facet: string): string[] | undefined =>
  criteria(change).include.and.find(({ or }) => Object.hasOwn(or, FACET + facet))?.or[
    FACET + facet
  ];

describe('the targeting of the fixtures of createAdGroup', () => {
  const files = fixtureFiles('createAdGroup').filter(({ name }) => name.startsWith('build'));
  it.each(files.map((f) => [f.name, f] as const))('%s', (_, file) => {
    const { input, request } = buildFixture<CreateAdGroupInput>(file);
    const body = JSON.parse(String(request.body));
    expect(targetingCriteria(input.targeting, input.categories)).toStrictEqual(
      body.targetingCriteria,
    );
    expect(localeOf(input.targeting.languages[0])).toStrictEqual(body.locale);
  });

  it('are three', () => {
    expect(files).toHaveLength(3);
  });
});

describe('the groups', () => {
  it('has places and languages always, nothing else without being asked', () => {
    expect(criteria({})).toStrictEqual({
      include: {
        and: [
          { or: { [`${FACET}locations`]: ['urn:li:geo:103644278'] } },
          { or: { [`${FACET}interfaceLocales`]: ['urn:li:locale:en_US'] } },
        ],
      },
    });
  });

  it('puts one group per facet, whatever the order, and each value once', () => {
    const targets = [
      target('industry', 'urn:li:industry:9'),
      target('seniority', 'urn:li:seniority:7'),
      target('industry', 'urn:li:industry:4'),
      target('industry', 'urn:li:industry:9'),
    ];
    const places = [place('urn:li:geo:1'), place('urn:li:geo:2'), place('urn:li:geo:1')];
    const { include, exclude } = criteria({ targets, places, excludedPlaces: places.slice(1) });
    expect(include.and.map(({ or }) => or)).toStrictEqual([
      { [`${FACET}locations`]: ['urn:li:geo:1', 'urn:li:geo:2'] },
      { [`${FACET}interfaceLocales`]: ['urn:li:locale:en_US'] },
      { [`${FACET}industries`]: ['urn:li:industry:9', 'urn:li:industry:4'] },
      { [`${FACET}seniorities`]: ['urn:li:seniority:7'] },
    ]);
    expect(exclude).toStrictEqual({
      or: { [`${FACET}locations`]: ['urn:li:geo:2', 'urn:li:geo:1'] },
    });
  });
});

const RIGHT: [WireTarget['facet'], string, string][] = [
  ['interest', 'interests', 'urn:li:interest:689290'],
  ['industry', 'industries', 'urn:li:industry:9'],
  ['job_function', 'jobFunctions', 'urn:li:function:22'],
  ['seniority', 'seniorities', 'urn:li:seniority:7'],
  ['firm_size', 'staffCountRanges', 'urn:li:staffCountRange:(10001,2147483647)'],
  ['audience', 'audienceMatchingSegments', 'urn:li:adSegment:10001'],
];
const GEO = 'urn:li:geo:103644278';

describe('the URN of a facet', () => {
  it.each(RIGHT)('%s goes to %s as %s', (facet, name, id) => {
    expect(included({ targets: [target(facet, id)] }, name)).toEqual([id]);
  });

  it.each(RIGHT)('%s refuses every other facet and form', (facet, _, id) => {
    const others = [GEO, ...RIGHT.map(([, , other]) => other)].filter((other) => other !== id);
    const number = id.slice(id.lastIndexOf(':') + 1);
    const forms = [number, 'Example', '', ` ${id}`, `${id} `, `${id}\n`, `${id},${id}`];
    forms.push(id.toUpperCase(), encodeURIComponent(id), `${id.slice(0, -number.length)}x`);
    for (const wrong of [...others, ...forms, [id], undefined]) {
      const targets = [target(facet, wrong as string)];
      expect(() => criteria({ targets }), String(wrong)).toThrow(TypeError);
    }
  });

  it.each([
    ['job_function', 'urn:li:jobFunction:22'],
    ['firm_size', 'urn:li:staffCountRange:(2, 10)'],
    ['firm_size', 'urn:li:staffCountRange:(2,10'],
    ['firm_size', 'urn:li:staffCountRange:2'],
    ['place', GEO],
    ['constructor', GEO],
    ['age', 'urn:li:ageRange:(18,24)'],
  ])('refuses the target %s with %s', (facet, id) => {
    const targets = [{ facet, id, label: 'E' }];
    expect(() => criteria({ targets })).toThrow(TypeError);
  });

  it.each<[string, unknown]>([
    ['a country group', place('urn:li:countryGroup:NA')],
    ['a country', place('urn:li:country:us')],
    ['a state', place('urn:li:state:(urn:li:country:us,CA)')],
    ['a region', place('urn:li:region:84')],
    ['another facet', place('urn:li:industry:9')],
    ['a bare number', place('103644278')],
    ['a text', place('United States')],
    ['a radius', { kind: 'radius', latitude: 40.7, longitude: -74, km: 25 }],
  ])('refuses %s as a place, also beside a right one and among the excluded', (_, wrong) => {
    expect(() => criteria({ places: [wrong] })).toThrow(TypeError);
    expect(() => criteria({ places: [place(GEO), wrong] })).toThrow(TypeError);
    expect(() => criteria({ excludedPlaces: [wrong] })).toThrow(TypeError);
    expect(() => criteria({ excludedPlaces: [place(GEO), wrong] })).toThrow(TypeError);
  });

  it('needs a place', () => {
    const excludedPlaces = [place(GEO)];
    expect(() => criteria({ places: [], excludedPlaces })).toThrow(TypeError);
  });
});

describe('age and gender', () => {
  const A = '(18,24)';
  const B = '(25,34)';
  const C = '(35,54)';
  const D = '(55,2147483647)';
  it.each<[number | null, number | null, string[] | undefined]>([
    [null, null, undefined],
    [18, null, [A, B, C, D]],
    [null, 24, [A]],
    [null, 25, [A, B]],
    [24, 25, [A, B]],
    [25, 34, [B]],
    [30, 30, [B]],
    [34, 35, [B, C]],
    [20, 60, [A, B, C, D]],
    [54, null, [C, D]],
    [55, null, [D]],
    [65, 99, [D]],
    [13, 18, [A]],
  ])('from %s to %s is %j', (ageMin, ageMax, ranges) => {
    const urns = ranges?.map((range) => `urn:li:ageRange:${range}`);
    expect(included({ ageMin, ageMax }, 'ageRanges')).toEqual(urns);
  });

  it.each([
    [null, 17],
    [13, 17],
    [40, 30],
    [30, 28],
    [2 ** 31, null],
    [24.5, 24.7],
    [Number.NaN, null],
    [null, Number.POSITIVE_INFINITY],
    ['25', 34],
    [undefined, undefined],
  ])('from %s to %s throws', (ageMin, ageMax) => {
    expect(() => criteria({ ageMin, ageMax })).toThrow(TypeError);
  });

  it.each([
    ['female', ['urn:li:gender:FEMALE']],
    ['male', ['urn:li:gender:MALE']],
    ['all', undefined],
  ])('the gender %s is %j', (gender, urns) => {
    expect(included({ gender }, 'genders')).toEqual(urns);
  });

  it('refuses a gender it does not know, and never reaches all instead', () => {
    expect(() => criteria({ gender: 'FEMALE' })).toThrow(TypeError);
  });

  it.each<WireCategory>(['housing', 'employment', 'credit'])('are refused for %s', (category) => {
    for (const change of [
      { ageMin: 18 },
      { ageMax: 54 },
      { gender: 'female' },
      { gender: 'male' },
    ]) {
      expect(() => criteria(change, [category])).toThrow(TypeError);
      expect(() => criteria(change, ['political', category])).toThrow(TypeError);
      expect(() => criteria(change, ['political'])).not.toThrow();
    }
    expect(criteria({}, [category])).toEqual(criteria({}));
  });
});

/** LinkedIn's 25 (question 11 of the research document). */
const LINKEDIN =
  'en_US ar_AE zh_CN zh_TW cs_CZ da_DK in_ID ms_MY nl_NL fr_FR fi_FI de_DE it_IT ja_JP ko_KR no_NO pl_PL pt_BR ro_RO ru_RU es_ES sv_SE th_TH tl_PH tr_TR';

describe('languages', () => {
  it("the table has LinkedIn's 25 locales and no other, and only tags of BCP 47", () => {
    const file = new URL('../src/vendor/locales.json', import.meta.url);
    const table: Record<string, string> = JSON.parse(readFileSync(file, 'utf8'));
    expect([...new Set(Object.values(table))].sort()).toEqual(LINKEDIN.split(' ').sort());
    for (const tag of Object.keys(table)) expect(() => new Intl.Locale(tag), tag).not.toThrow();
  });

  it.each([
    ['en', 'US', 'en'],
    ['en-US', 'US', 'en'],
    ['EN-us', 'US', 'en'],
    ['es', 'ES', 'es'],
    ['de-DE', 'DE', 'de'],
    ['id', 'ID', 'in'],
    ['no', 'NO', 'no'],
    ['nb', 'NO', 'no'],
    ['nn', 'NO', 'no'],
    ['fil', 'PH', 'tl'],
    ['tl', 'PH', 'tl'],
    ['ar', 'AE', 'ar'],
    ['pt', 'BR', 'pt'],
    ['zh', 'CN', 'zh'],
    ['zh-Hans', 'CN', 'zh'],
    ['zh-Hant', 'TW', 'zh'],
  ])('%s is the country %s and the language %s', (tag, country, language) => {
    expect(localeOf(tag)).toStrictEqual({ country, language });
    const urns = included({ languages: [tag] }, 'interfaceLocales');
    expect(urns).toEqual([`urn:li:locale:${language}_${country}`]);
  });

  it('keeps the order and names a locale once', () => {
    const urns = included({ languages: ['nb', 'en', 'nn'] }, 'interfaceLocales');
    expect(urns).toEqual(['urn:li:locale:no_NO', 'urn:li:locale:en_US']);
  });

  it.each(['el', 'en-GB', 'pt-PT', 'zh-HK', 'en_US', 'English', '', 'constructor'])(
    'refuses %j, also beside a right one',
    (tag) => {
      expect(() => localeOf(tag)).toThrow(TypeError);
      expect(() => criteria({ languages: ['en', tag] })).toThrow(TypeError);
    },
  );
});

type Kind = Parameters<typeof findTargets.build>[1]['kind'];
const ask = (kind: Kind, query: string, country: string | null = null) =>
  new URL(findTargets.build(ctx, { kind, query, country }).url).searchParams;

describe('the request of findTargets', () => {
  it.each<[Kind, string, string, string]>([
    ['place', 'locations', 'typeahead', 'adTargetingFacet'],
    ['interest', 'interests', 'typeahead', 'adTargetingFacet'],
    ['industry', 'industries', 'typeahead', 'adTargetingFacet'],
    ['audience', 'audienceMatchingSegments', 'typeahead', 'adTargetingFacet'],
    ['job_function', 'jobFunctions', 'adTargetingFacet', 'adTargetingFacet'],
    ['seniority', 'seniorities', 'adTargetingFacet', 'adTargetingFacet'],
    ['firm_size', 'staffCountRanges', 'adTargetingFacet', 'adTargetingFacet'],
  ])('%s asks for %s by %s, without a query by %s', (kind, facet, typed, empty) => {
    const always = { queryVersion: 'QUERY_USES_URNS', facet: FACET + facet };
    const locale = '(language:en,country:US)';
    const query = typed === 'typeahead' ? { query: 'New York' } : {};
    const sent = Object.fromEntries(ask(kind, '  New York ', 'US'));
    expect(sent).toStrictEqual({ q: typed, ...always, ...query, locale });
    for (const nothing of ['', ' \t\n']) {
      const plain = Object.fromEntries(ask(kind, nothing));
      expect(plain).toStrictEqual({ q: empty, ...always, locale });
    }
  });

  it('writes what was typed encoded in full', () => {
    const { url } = findTargets.build(ctx, { kind: 'place', query: "a&q=(b),'ü", country: null });
    expect(url).toContain('&query=a%26q%3D%28b%29%2C%27%C3%BC&locale=');
  });

  it('asks the gate for the largest answer: there are no pages, and no number of rows is named', () => {
    const request = findTargets.build(ctx, { kind: 'industry', query: '', country: null });
    expect(request.maxResponseBytes).toBe(8_388_608);
  });

  it('refuses a kind that is no facet', () => {
    for (const kind of ['age', 'constructor'])
      expect(() => ask(kind as Kind, '')).toThrow(TypeError);
  });
});

describe('the answer of findTargets', () => {
  const parse = (kind: Kind, query: string, body: unknown, status = 200) => {
    const bytes = new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
    return findTargets.parse(
      ctx,
      { kind, query, country: null },
      { status, headers: {}, body: bytes },
    );
  };
  const labels = (parsed: WireAnswer<{ id: string; label: string }[]>) =>
    parsed.ok ? parsed.value.map(({ label }) => label) : parsed.error;
  const rows = (...names: string[]) => ({
    elements: names.map((name, i) => ({ urn: `urn:li:function:${i}`, name })),
  });
  const MANY = [...Array.from({ length: 150 }, (_, i) => `Row ${i}`), 'Sales', 'Presales'];

  it.each<Kind>(['job_function', 'seniority', 'firm_size'])('%s: filters, then cuts', (kind) => {
    expect(labels(parse(kind, ' SALES ', rows(...MANY)))).toEqual(['Sales', 'Presales']);
    expect(labels(parse(kind, 'row', rows(...MANY)))).toEqual(MANY.slice(0, 100));
    expect(labels(parse(kind, ' ', rows(...MANY)))).toEqual(MANY.slice(0, 100));
    expect(labels(parse(kind, 'nothing', rows(...MANY)))).toEqual([]);
  });

  it.each<Kind>(['place', 'interest', 'industry', 'audience'])(
    '%s: keeps what LinkedIn found, at most 100',
    (kind) => {
      expect(labels(parse(kind, 'typed', rows('Another word')))).toEqual(['Another word']);
      expect(labels(parse(kind, 'typed', rows(...MANY)))).toEqual(MANY.slice(0, 100));
    },
  );

  it.each<[string, unknown]>([
    ['no JSON', '<html>'],
    ['no rows', {}],
    ['a row that is none', { elements: [null] }],
    ['a row without a URN', { elements: [{ name: 'Sales' }] }],
    ['a row without a name', { elements: [{ urn: 'urn:li:function:1' }] }],
    ['an empty name', { elements: [{ urn: 'urn:li:function:1', name: '' }] }],
  ])('with %s is unknown', (_, body) => {
    const error = { class: 'unknown', code: 'unreadable', outcome: 'unknown' };
    expect(parse('job_function', 'x', body)).toMatchObject({ ok: false, error });
  });

  it('a refusal is an error, as for audiences', () => {
    const parsed = parse('audience', '', { message: 'No finder', status: 400 }, 400);
    expect(parsed).toMatchObject({ ok: false, error: { class: 'invalid', message: 'No finder' } });
  });
});
