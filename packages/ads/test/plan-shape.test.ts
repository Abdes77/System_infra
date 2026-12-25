// @vitest-environment node
// `checkPlan`, size and shape (Q41.104): a plan comes from an AI, so broken and hostile input is
// normal. Every value gets an answer; none makes it throw.
import { describe, expect, it } from 'vitest';
import { type AdPlan, checkPlan, type PlanProblemCode, planHash } from '../src/index.ts';
import { inPlanOrder } from '../src/plan.ts';
import { aCampaign, aContext, aLeadForm, anAd, anAdGroup, aPlace, aPlan } from './plans.ts';
import { expectEqual, expectSame } from './same.ts';

const MAX_BYTES = 262_144;
type Members = Record<string, unknown>;

const check = (value: unknown) => checkPlan(value, aContext());

/** The paths of the problems; every one must be a `shape` error, and there is no plan. */
function shapePaths(value: unknown): string[] {
  const { plan, problems } = check(value);
  expectSame(plan, null);
  for (const p of problems) {
    expectEqual(p, { code: 'shape', path: p.path, severity: 'error', params: {} });
  }
  return problems.map((p) => p.path);
}

function expectShapeOk(value: unknown): void {
  const { plan, problems } = check(value);
  expectEqual(
    problems.filter((p) => p.code === 'shape' || p.code === 'too_large'),
    [],
  );
  expectEqual(plan, value);
}

const tooLarge = {
  plan: null,
  problems: [{ code: 'too_large', path: '', severity: 'error', params: {} }],
};

/** Every list has one entry, so every object of the format occurs. */
function fullPlan(): AdPlan {
  const file = { fileId: 'f', ratio: '1:1' } as const;
  const campaign = aCampaign({
    negativeKeywords: ['free'],
    categories: ['credit'],
    adGroups: [
      anAdGroup({
        ads: [anAd({ images: [{ ...file }], logos: [{ ...file }], videos: [{ ...file }] })],
      }),
    ],
  });
  campaign.targeting.excludedPlaces = [aPlace()];
  campaign.targeting.languages = ['nl'];
  campaign.targeting.targets = [{ facet: 'interest', words: 'houses' }];
  return aPlan({ campaigns: [campaign], leadForms: [aLeadForm()] });
}

/** The value at a pointer without escapes. */
function at(value: unknown, path: string): unknown {
  return path
    .split('/')
    .slice(1)
    .reduce((v, step) => (v as Members)[step], value);
}

function withValue(path: string, value: unknown): AdPlan {
  const plan = fullPlan();
  const cut = path.lastIndexOf('/');
  (at(plan, path.slice(0, cut)) as Members)[path.slice(cut + 1)] = value;
  return plan;
}

const C = '/campaigns/0';
const G = `${C}/adGroups/0`;
const A = `${G}/ads/0`;
const PLACE = ['country', 'region', 'city', 'postalCode', 'radiusKm', 'latitude', 'longitude'];

/** Every object of design 14.4 with its members in the order of the type. */
const LEVELS: [path: string, members: string[]][] = [
  ['', ['version', 'goal', 'language', 'campaigns', 'leadForms']],
  [
    C,
    [
      ...[
        'key',
        'accountId',
        'platform',
        'kind',
        'name',
        'dailyMinor',
        'startDay',
        'endDay',
        'bid',
      ],
      ...['targeting', 'categories', 'localServices', 'negativeKeywords', 'adGroups'],
    ],
  ],
  [`${C}/bid`, ['strategy', 'targetMinor', 'maxClickMinor']],
  [
    `${C}/targeting`,
    ['places', 'excludedPlaces', 'languages', 'ageMin', 'ageMax', 'gender', 'targets'],
  ],
  [`${C}/targeting/places/0`, PLACE],
  [`${C}/targeting/excludedPlaces/0`, PLACE],
  [`${C}/targeting/targets/0`, ['facet', 'words']],
  [G, ['key', 'name', 'keywords', 'ads']],
  [`${G}/keywords/0`, ['text', 'match']],
  [
    A,
    [
      ...['key', 'finalUrl', 'businessName', 'headlines', 'longHeadlines', 'descriptions'],
      ...['primaryTexts', 'paths', 'callToAction', 'images', 'logos', 'videos', 'leadFormKey'],
      ...['phone', 'productIds'],
    ],
  ],
  [`${A}/images/0`, ['fileId', 'ratio']],
  [`${A}/logos/0`, ['fileId', 'ratio']],
  [`${A}/videos/0`, ['fileId', 'ratio']],
  [
    '/leadForms/0',
    [
      ...['key', 'accountId', 'name', 'headline', 'description', 'privacyUrl', 'thankYouUrl'],
      'fields',
    ],
  ],
];
const NUMBERS =
  /\/(version|dailyMinor|targetMinor|maxClickMinor|radiusKm|latitude|longitude|ageMin|ageMax)$/;
const NULLABLE =
  /\/(endDay|targetMinor|maxClickMinor|region|city|postalCode|radiusKm|latitude|longitude|ageMin|ageMax|leadFormKey|phone)$/;
const MEMBERS = LEVELS.flatMap(([path, members]) => members.map((m) => `${path}/${m}`));

describe('a valid plan', () => {
  it('comes back equal, without a problem', () => {
    expect(check(aPlan())).toEqual({ plan: aPlan(), problems: [] });
    expectShapeOk(fullPlan());
  });

  it('comes back as a copy', () => {
    const value = aPlan();
    const { plan } = check(value);
    value.campaigns[0] = aCampaign({ dailyMinor: 1 });
    expect(plan?.campaigns[0]?.dailyMinor).toBe(2000);
  });
});

describe('members', () => {
  it('the table names every member of a full plan', () => {
    for (const [path, members] of LEVELS) {
      expect(Object.keys(at(fullPlan(), path) as object)).toEqual(members);
    }
  });

  it.each(LEVELS)('of "%s": all missing, in the order of the type', (path, members) => {
    const empty = path === '' ? {} : withValue(path, {});
    expect(shapePaths(empty)).toEqual(members.map((m) => `${path}/${m}`));
  });

  it.each(LEVELS)('of "%s": an unknown one', (path) => {
    expect(shapePaths(withValue(`${path}/extra`, 1))).toEqual([`${path}/extra`]);
  });

  it.each(LEVELS)('"%s" itself of a wrong type', (path) => {
    for (const wrong of [null, 'x', 7, true, []]) {
      expect(shapePaths(path === '' ? wrong : withValue(path, wrong))).toEqual([path]);
    }
  });

  it.each(MEMBERS)('%s: missing, undefined or of a wrong type', (path) => {
    const cut = path.lastIndexOf('/');
    const missing = fullPlan();
    delete (at(missing, path.slice(0, cut)) as Members)[path.slice(cut + 1)];
    expect(shapePaths(missing)).toEqual([path]);
    expect(shapePaths(withValue(path, undefined))).toEqual([path]);
    // A list or an object gets the other one of the two.
    const other = Array.isArray(at(fullPlan(), path)) ? { x: 1 } : [];
    const wrong = [other, true, NUMBERS.test(path) ? '7' : 7];
    if (path.endsWith('/localServices')) wrong[1] = 'true';
    if (!NULLABLE.test(path)) wrong.push(null as never);
    for (const value of wrong) expect(shapePaths(withValue(path, value))).toEqual([path]);
  });
});

describe('list limits', () => {
  const times = <T>(n: number, item: (i: number) => T) =>
    Array.from({ length: n }, (_, i) => item(i));
  const word = (i: number) => `w${i}`;
  const target = () => ({ facet: 'interest', words: 'w' });
  const keyword = (i: number) => ({ text: word(i), match: 'exact' });

  it.each([
    ['/campaigns', 1, 20, () => aCampaign()],
    ['/leadForms', 0, 10, () => aLeadForm()],
    [`${C}/adGroups`, 1, 20, () => anAdGroup()],
    [`${C}/negativeKeywords`, 0, 200, word],
    [`${C}/targeting/places`, 0, 100, () => aPlace()],
    [`${C}/targeting/excludedPlaces`, 0, 100, () => aPlace()],
    [`${C}/targeting/targets`, 0, 50, target],
    [`${G}/keywords`, 0, 100, keyword],
  ] as [string, number, number, (i: number) => unknown][])(
    '%s: %i to %i',
    (path, min, max, item) => {
      expectShapeOk(withValue(path, times(min, item)));
      expectShapeOk(withValue(path, times(max, item)));
      expect(shapePaths(withValue(path, times(max + 1, item)))).toEqual([path]);
      if (min > 0) expect(shapePaths(withValue(path, []))).toEqual([path]);
    },
  );

  it.each(MEMBERS.filter((path) => path.startsWith(`${C}/`)))(
    'a list that is too long is named beside a wrong %s',
    (path) => {
      const values = [undefined, -1.5, '', '2027-02-30', []];
      for (const value of values) {
        const plan = withValue(path, value);
        const { problems } = check(plan);
        const alone = problems.filter((p) => p.code === 'shape').map((p) => p.path);
        plan.campaigns.push(...times(20, () => aCampaign()));
        expect(shapePaths(plan)).toEqual(['/campaigns', ...alone]);
      }
    },
  );

  it('leaves the counts and lengths with a code of their own to the rules', () => {
    expectShapeOk(withValue(`${G}/ads`, []));
    expectShapeOk(
      withValue(
        `${G}/ads`,
        times(7, () => anAd()),
      ),
    );
    expectShapeOk(withValue(`${A}/headlines`, times(40, word)));
    expectShapeOk(withValue(`${A}/headlines`, ['x'.repeat(500), '']));
    expectShapeOk(withValue(`${G}/keywords/0/text`, 'x'.repeat(500)));
    expectShapeOk(withValue(`${C}/negativeKeywords`, ['', 'x'.repeat(81)]));
    expectShapeOk(withValue('/leadForms/0/fields', []));
  });
});

describe('values', () => {
  it.each([[`${C}/dailyMinor`], [`${C}/bid/targetMinor`], [`${C}/bid/maxClickMinor`]])(
    '%s is a whole number from 0 to 100,000,000,000',
    (path) => {
      for (const good of [0, 1, 100_000_000_000]) expectShapeOk(withValue(path, good));
      for (const bad of [-1, 1.5, -1.5, 100_000_000_001, 1e300, '1']) {
        expect(shapePaths(withValue(path, bad)), String(bad)).toEqual([path]);
      }
    },
  );

  it.each([[`${C}/startDay`], [`${C}/endDay`]])('%s is a day that exists', (path) => {
    for (const good of ['2027-02-28', '2028-02-29']) expectShapeOk(withValue(path, good));
    const bad = [
      '2027-02-30',
      '2027-02-29',
      '2100-02-29',
      '2027-13-01',
      '2027-00-10',
      '2027-04-31',
    ];
    const badForm = [
      '2027-1-1',
      '2027-01-01T00:00:00Z',
      '2027-01-01\n',
      ' 2027-01-01',
      '',
      '20270101',
    ];
    for (const value of [...bad, ...badForm]) {
      expect(shapePaths(withValue(path, value)), value).toEqual([path]);
    }
  });

  it.each([[`${C}/key`], [`${G}/key`], [`${A}/key`], ['/leadForms/0/key']])(
    '%s keeps the key pattern',
    (path) => {
      for (const good of ['a', `a${'9_'.repeat(19)}b`]) expectShapeOk(withValue(path, good));
      for (const bad of ['', 'A', '1a', 'a-b', 'a/b', 'a\n', 'a'.repeat(41)]) {
        expect(shapePaths(withValue(path, bad)), bad).toEqual([path]);
      }
    },
  );

  it('a campaign name has 1 to 80 characters, counted as code points', () => {
    const path = `${C}/name`;
    for (const good of ['x', 'x'.repeat(80), '😀'.repeat(80)]) expectShapeOk(withValue(path, good));
    for (const bad of ['', 'x'.repeat(81), '😀'.repeat(81)]) {
      expect(shapePaths(withValue(path, bad))).toEqual([path]);
    }
  });

  it('a language is a BCP 47 tag, a country two capitals, an age whole years', () => {
    for (const good of ['en', 'nl-NL', 'zh-Hant-TW']) expectShapeOk(withValue('/language', good));
    for (const bad of ['', 'en_US', 'English language', 'e']) {
      expect(shapePaths(withValue('/language', bad)), bad).toEqual(['/language']);
      const path = `${C}/targeting/languages/0`;
      expect(shapePaths(withValue(path, bad)), bad).toEqual([path]);
    }
    const country = `${C}/targeting/places/0/country`;
    for (const bad of ['', 'nl', 'NLD', '**']) {
      expect(shapePaths(withValue(country, bad)), bad).toEqual([country]);
    }
    const age = `${C}/targeting/ageMin`;
    expectShapeOk(withValue(age, 18));
    expect(shapePaths(withValue(age, 18.5))).toEqual([age]);
  });

  it('a word outside a fixed list is refused', () => {
    const paths = ['/goal', `${C}/platform`, `${C}/kind`, `${C}/bid/strategy`, `${C}/categories/0`];
    paths.push(`${C}/targeting/gender`, `${G}/keywords/0/match`, `${A}/callToAction`);
    paths.push(`${A}/images/0/ratio`, '/leadForms/0/fields/0');
    for (const path of paths) expect(shapePaths(withValue(path, 'toString'))).toEqual([path]);
    expect(shapePaths(withValue('/version', 2))).toEqual(['/version']);
  });
});

describe('several problems', () => {
  it('all come back in the order of the plan, whatever the order of the value', () => {
    const plan = {
      zebra: 1,
      leadForms: 'none',
      campaigns: [
        ...Array.from({ length: 10 }, () => aCampaign()),
        { ...aCampaign({ key: '-', dailyMinor: -1.5 }), aardvark: 1, adGroups: [] },
        ...Array.from({ length: 10 }, () => aCampaign()),
      ],
      language: 'en',
      goal: 'fame',
      version: 1,
    };
    (plan.campaigns[2] as unknown as Members).localServices = 'no';
    expect(shapePaths(plan)).toEqual([
      '/goal',
      '/campaigns',
      '/campaigns/2/localServices',
      '/campaigns/10/key',
      '/campaigns/10/dailyMinor',
      '/campaigns/10/adGroups',
      '/campaigns/10/aardvark',
      '/leadForms',
      '/zebra',
    ]);
  });

  it('escapes ~ and / in a path', () => {
    expect(shapePaths({ ...aPlan(), 'a/b~c': 1, '': 1, '~1': 1 })).toEqual([
      '/',
      '/a~1b~0c',
      '/~01',
    ]);
  });

  it('unknown members come by name, numbers too', () => {
    expect(shapePaths({ ...aPlan(), b: 1, 9: 1, 10: 1, '-': 1 })).toEqual([
      '/-',
      '/10',
      '/9',
      '/b',
    ]);
  });

  it('at one path they come in the order of PlanProblemCode', () => {
    const problem = (code: PlanProblemCode, path: string) =>
      ({ code, path, severity: 'error', params: {} }) as const;
    const sorted = [
      problem('account_unknown', `${C}/accountId`),
      problem('budget_below_minimum', `${C}/dailyMinor`),
      problem('keywords_missing', `${G}/keywords`),
      problem('keyword_text', `${G}/keywords/2`),
      problem('keyword_text', `${G}/keywords/10`),
      problem('url', `${A}/finalUrl`),
      problem('url_domain', `${A}/finalUrl`),
      problem('key_duplicate', '/leadForms/1/key'),
    ];
    expect(inPlanOrder([...sorted].reverse())).toEqual(sorted);
  });
});

describe('hostile values', () => {
  const cycle: Members = { ...aPlan() };
  cycle.campaigns = [cycle];
  const throwing = {
    ...aPlan(),
    get goal(): string {
      throw new Error('no');
    },
  };
  const refuse = () => {
    throw 'not even an Error';
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  let deep: unknown = [];
  for (let i = 0; i < 100_000; i++) deep = [deep];
  /** A getter that makes itself anew: no cycle and no end. */
  const endless = (): object => ({
    get a() {
      return endless();
    },
    get b() {
      return endless();
    },
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a text', 'plan'],
    ['a number', 1],
    ['NaN', Number.NaN],
    ['a BigInt', 1n],
    ['a symbol', Symbol('x')],
    ['a function', () => aPlan()],
    ['a list', [aPlan()]],
    ['a cycle', cycle],
    ['a BigInt inside', withValue(`${C}/dailyMinor`, 2000n)],
    ['Infinity inside', withValue(`${C}/dailyMinor`, Number.POSITIVE_INFINITY)],
    ['a function inside', withValue(`${A}/phone`, () => '+31')],
    ['a getter that throws', throwing],
    ['a Proxy that throws on get', new Proxy(aPlan(), { get: refuse })],
    ['a Proxy that throws on ownKeys', new Proxy(aPlan(), { ownKeys: refuse })],
    [
      'a getter that throws a revoked Proxy',
      {
        get a() {
          throw revoked.proxy;
        },
      },
    ],
    ['a revoked Proxy', revoked.proxy],
    ['a revoked Proxy inside', withValue(C, revoked.proxy)],
    ['a deeply nested value', deep],
    ['a deeply nested value inside', withValue(`${A}/phone`, deep)],
    ['getters without an end', endless()],
  ])('%s gives one problem at the top', (_, value) => {
    expect(shapePaths(value)).toEqual(['']);
  });

  it('a Date, a Map and a boxed text are of a wrong type where they stand', () => {
    for (const value of [new Date(0), new Map(), Object('2027-01-11')]) {
      expect(shapePaths(withValue(`${C}/startDay`, value))).toEqual([`${C}/startDay`]);
    }
  });

  it('a hole in a list is of a wrong type', () => {
    const holes = new Array(2);
    holes[1] = 'x';
    expect(shapePaths(withValue(`${A}/paths`, holes))).toEqual([`${A}/paths/0`]);
  });

  it.each([[''], [C], [A]])('__proto__ as a member of "%s" is unknown', (path) => {
    const plan = fullPlan();
    Object.defineProperty(at(plan, path) as object, '__proto__', {
      value: { polluted: true },
      enumerable: true,
    });
    expect(shapePaths(plan)).toEqual([`${path}/__proto__`]);
    expect(shapePaths(JSON.parse(JSON.stringify(plan)))).toEqual([`${path}/__proto__`]);
    expect(({} as Members).polluted).toBeUndefined();
  });

  it('members that are only inherited are missing', () => {
    expect(shapePaths(Object.create(aPlan()))).toEqual(LEVELS[0]?.[1].map((m) => `/${m}`));
  });

  it('members named as those of every object are unknown', () => {
    const names = ['constructor', 'hasOwnProperty', 'toString'];
    const extra = Object.fromEntries(names.map((name) => [name, 1]));
    expect(shapePaths({ ...aPlan(), ...extra })).toEqual(names.map((name) => `/${name}`));
  });

  it('a getter is read once, so the plan is what was checked', () => {
    let reads = 0;
    const campaign = Object.defineProperty(aCampaign(), 'dailyMinor', {
      enumerable: true,
      get: () => (reads++ === 0 ? 2000 : 9e9),
    });
    const { plan } = check(aPlan({ campaigns: [campaign] }));
    expect(reads).toBe(1);
    expect(plan).toEqual(aPlan());
  });
});

describe('size', () => {
  /** A plan whose canonical JSON has exactly `bytes` bytes, filled with `character`. */
  function sized(bytes: number, character: string): AdPlan {
    const encoder = new TextEncoder();
    const width = encoder.encode(character).length;
    const rest = bytes - encoder.encode(JSON.stringify(aPlan())).length;
    const plan = aPlan();
    const ad = plan.campaigns[0]?.adGroups[0]?.ads[0];
    if (ad) ad.businessName += character.repeat(rest / width) + 'x'.repeat(rest % width);
    expect(encoder.encode(JSON.stringify(plan)).length).toBe(bytes);
    return plan;
  }

  it.each([['x'], ['é'], ['€'], ['😀']])('262,144 bytes of "%s" pass, one more does not', (c) => {
    expectShapeOk(sized(MAX_BYTES, c));
    expect(check(sized(MAX_BYTES + 1, c))).toEqual(tooLarge);
  });

  it('counts what JSON escapes', () => {
    // 50,000 control characters are 300,000 bytes of canonical JSON.
    expect(check(withValue(`${A}/phone`, '\u0001'.repeat(50_000)))).toEqual(tooLarge);
  });

  it('comes alone, before the shape', () => {
    expect(check('x'.repeat(MAX_BYTES))).toEqual(tooLarge);
    expect(check({ extra: 'x'.repeat(MAX_BYTES) })).toEqual(tooLarge);
    expect(shapePaths('x'.repeat(MAX_BYTES - 2))).toEqual(['']);
  });

  it('does not walk a value that is far too large to its end', () => {
    expect(check(new Array(4_000_000_000))).toEqual(tooLarge);
    let doubled: unknown = 'x';
    for (let i = 0; i < 60; i++) doubled = [doubled, doubled];
    expect(check(doubled)).toEqual(tooLarge);
  });

  it('answers for as many problems as fit', () => {
    const { plan, problems } = check(aPlan({ campaigns: new Array(50_000).fill(1) }));
    expect(plan).toBeNull();
    // The list itself and each entry.
    expect(problems).toHaveLength(50_001);
  });

  it('answers for more problems than a call takes arguments', () => {
    const words = withValue(`${C}/negativeKeywords`, new Array(129_000).fill(1));
    expect(check(words).problems).toHaveLength(129_001);
    // Each has 15 members missing.
    const ads = withValue(`${G}/ads`, new Array(20_000).fill({}));
    expect(check(ads).problems).toHaveLength(300_000);
  });
});

describe('planHash', () => {
  /** The same value with the members of every object in the other order. */
  const reversed = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(reversed);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([name, v]) => [name, reversed(v)]),
    );
  };

  it('is the same whatever the order of the members', () => {
    const other = reversed(fullPlan()) as AdPlan;
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(fullPlan()));
    expect(planHash(other)).toBe(planHash(fullPlan()));
    expect(planHash(check(other).plan as AdPlan)).toBe(planHash(fullPlan()));
  });

  it('is SHA-256 in hex of the canonical JSON', async () => {
    const sorted = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(sorted);
      if (typeof value !== 'object' || value === null) return value;
      const names = Object.keys(value).sort();
      return Object.fromEntries(names.map((name) => [name, sorted((value as Members)[name])]));
    };
    const bytes = new TextEncoder().encode(JSON.stringify(sorted(fullPlan())));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(planHash(fullPlan())).toBe(hex);
  });

  it('differs for another value and another order of a list', () => {
    const hashes = [
      fullPlan(),
      withValue(`${C}/dailyMinor`, 2001),
      withValue(`${A}/paths`, ['a', 'b']),
      withValue(`${A}/paths`, ['b', 'a']),
    ].map(planHash);
    expect(new Set(hashes).size).toBe(4);
  });
});
