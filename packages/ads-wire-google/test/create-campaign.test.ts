// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { type Bid, bidOf } from '../src/create/bid.ts';
import { createCampaign } from '../src/create/campaign.ts';
import {
  accepted,
  ageExclusions,
  campaignCriteria,
  genderExclusions,
  isKeyword,
  languageNumber,
} from '../src/create/criteria.ts';
import { kindFields } from '../src/create/settings.ts';
import { type CampaignLetter, readCampaignId } from '../src/ids.ts';
import type { JsonObject } from '../src/read.ts';
import { refusal } from '../src/refuse.ts';
import languages from '../src/vendor/languages.json' with { type: 'json' };
import type {
  CreateCampaignInput,
  WireAnswer,
  WireBid,
  WireContext,
  WirePlace,
  WireResponse,
  WireTargeting,
} from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

const PLACE: WirePlace = { kind: 'platform', id: '21167', label: 'New York,United States' };
const OTHER: WirePlace = { kind: 'platform', id: '9040011', label: 'Lyon,France' };
const RADIUS: WirePlace = { kind: 'radius', latitude: 40.7128, longitude: -74.006, km: 10 };
const INPUT: CreateCampaignInput = {
  name: 'Spring [abcdefghijkl]',
  marker: 'abcdefghijkl',
  kind: 'search',
  goal: 'leads',
  status: 'paused',
  dailyMinor: 5000,
  startDay: '2027-01-05',
  endDay: '2027-02-05',
  bid: { strategy: 'max_conversions', targetMinor: null, maxClickMinor: null },
  targeting: {
    places: [PLACE],
    excludedPlaces: [],
    languages: [],
    ageMin: null,
    ageMax: null,
    gender: 'all',
    targets: [],
  },
  categories: [],
  negativeKeywords: [],
  localServices: false,
  requestId: '0123456789abcdef0123456789abcdef',
};
const HARMLESS = { query: 'SELECT customer.id FROM customer LIMIT 1' };
const withBid = (bid: Partial<WireBid>, more: Partial<CreateCampaignInput> = {}) => ({
  ...INPUT,
  ...more,
  bid: { ...INPUT.bid, ...bid },
});
const aimed = (targeting: Partial<WireTargeting>, more: Partial<CreateCampaignInput> = {}) => ({
  ...INPUT,
  ...more,
  targeting: { ...INPUT.targeting, ...targeting },
});

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const CRITERION_MADE = {
  campaignCriterionResult: { resourceName: 'customers/1234567890/campaignCriteria/111~21167' },
};
const made = (budget: unknown, campaign: unknown) => ({
  mutateOperationResponses: [
    { campaignBudgetResult: { resourceName: budget } },
    { campaignResult: { resourceName: campaign } },
    // `INPUT` has one place, and Google answers every operation.
    CRITERION_MADE,
  ],
});
const MADE = made('customers/1234567890/campaignBudgets/777', 'customers/1234567890/campaigns/111');

const bodyOf = (input: CreateCampaignInput, ctx: WireContext = CONTEXT): unknown => {
  const request = createCampaign.build(ctx, input);
  expect(unknownNames(request)).toEqual([]);
  expect(accountOf(request)).toBe(ctx.accountId);
  return jsonBody(request);
};
interface Parts {
  budget: JsonObject;
  campaign: JsonObject;
  criteria: JsonObject[];
}
const partsOf = (body: unknown): Parts => {
  const { mutateOperations, ...rest } = body as { mutateOperations: Record<string, unknown>[] };
  expect(rest).toEqual({});
  const created = mutateOperations.map((made) => {
    const [[name, value], ...more] = Object.entries(made) as [[string, { create: JsonObject }]];
    expect(more).toEqual([]);
    expect(Object.keys(value)).toEqual(['create']);
    return [name, value.create] as const;
  });
  expect(created.map(([name]) => name)).toEqual(
    created.map((_, i) =>
      i === 0
        ? 'campaignBudgetOperation'
        : i === 1
          ? 'campaignOperation'
          : 'campaignCriterionOperation',
    ),
  );
  const [budget, campaign, ...criteria] = created.map(([, create]) => create);
  return { budget: budget as JsonObject, campaign: campaign as JsonObject, criteria };
};
const built = (input: CreateCampaignInput, ctx?: WireContext): Parts => partsOf(bodyOf(input, ctx));
/** The criteria of a campaign without the campaign's name. */
const limitsOf = (input: CreateCampaignInput): JsonObject[] =>
  built(input).criteria.map(({ campaign, ...limit }) => {
    expect(campaign).toBe('customers/1234567890/campaigns/-2');
    return limit;
  });

/** The answer that made the campaign, with a result for each operation that is sent. */
const madeFor = (input: CreateCampaignInput, ctx: WireContext) => {
  const { mutateOperations = [] } = bodyOf(input, ctx) as { mutateOperations?: unknown[] };
  const criteria = mutateOperations.slice(2).map(() => CRITERION_MADE);
  return { mutateOperationResponses: [...MADE.mutateOperationResponses.slice(0, 2), ...criteria] };
};

/** The code and field of the refusal, which holds whatever comes back; null when there is none. */
function refusedAs(input: CreateCampaignInput, ctx = CONTEXT): [string, string | null] | null {
  const answers = [
    answered(madeFor(input, ctx)),
    answered({ error: {} }, 500),
    answered('<html>', 403),
  ].map((response): WireAnswer<{ id: string }> => createCampaign.parse(ctx, input, response));
  const [first] = answers;
  if (first === undefined || first.ok) return null;
  for (const answer of answers) expect(answer).toEqual(first);
  expect(first.error).toMatchObject({
    class: 'invalid',
    outcome: 'not_applied',
    retryAfterMs: null,
  });
  expect(bodyOf(input, ctx)).toEqual(HARMLESS);
  return [first.error.code, first.error.field];
}

describe('createCampaign, the fixtures', () => {
  const fixtures = fixturesOf('createCampaign');

  it('changes', () => {
    expect(createCampaign.effect).toBe('change');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const input = f.input as CreateCampaignInput;
    const request = createCampaign.build(f.context, input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(createCampaign.parse(f.context, input, responseOf(f))).toEqual(f.answer);
  });
});

describe('createCampaign, the refusals', () => {
  // Each step takes one reason away, so at every step the later ones apply too.
  it('answers the first that fits, in the order of the brief', () => {
    let input: CreateCampaignInput = {
      ...INPUT,
      kind: 'feed',
      localServices: true,
      categories: ['housing', 'political'],
      bid: { strategy: 'target_cost', targetMinor: 4000, maxClickMinor: 100 },
      negativeKeywords: ['jobs', 'a'.repeat(81)],
      targeting: {
        places: [],
        excludedPlaces: [RADIUS],
        languages: ['zu'],
        ageMin: 21,
        ageMax: 60,
        gender: 'female',
        targets: [{ facet: 'industry', id: '12', label: 'Builders' }],
      },
    };
    const fix = (more: Partial<CreateCampaignInput>, targeting: Partial<WireTargeting> = {}) => {
      input = { ...input, ...more, targeting: { ...input.targeting, ...targeting } };
      return refusedAs(input);
    };
    expect(fix({})).toEqual(['kind_not_supported', 'kind']);
    expect(fix({ kind: 'product' })).toEqual(['kind_not_supported', 'kind']);
    expect(fix({ kind: 'demand_gen' })).toEqual(['local_services_not_supported', 'localServices']);
    expect(fix({ localServices: false })).toEqual(['political_not_supported', 'categories']);
    expect(fix({ categories: ['housing'] })).toEqual(['places_required', 'targeting.places']);
    expect(fix({}, { places: [RADIUS] })).toEqual(['radius_not_supported', 'targeting.places']);
    expect(fix({}, { places: [PLACE] })).toEqual([
      'radius_not_supported',
      'targeting.excludedPlaces',
    ]);
    expect(fix({}, { excludedPlaces: [] })).toEqual(['target_not_supported', 'targeting.targets']);
    expect(fix({}, { targets: [] })).toEqual(['age_not_supported', 'targeting.ageMin']);
    expect(fix({}, { ageMin: 25 })).toEqual(['age_not_supported', 'targeting.ageMax']);
    expect(fix({}, { ageMax: 54 })).toEqual(['language_not_supported', 'targeting.languages']);
    expect(fix({}, { languages: ['en'] })).toEqual(['bid_not_supported', 'bid.maxClickMinor']);
    expect(fix({ bid: { ...input.bid, maxClickMinor: null } })).toEqual([
      'keyword_not_supported',
      'negativeKeywords',
    ]);
    expect(fix({ kind: 'performance_max' })).toEqual(['keyword_not_valid', 'negativeKeywords']);
    expect(fix({ negativeKeywords: ['jobs'] })).toBeNull();
  });

  it.each(['search', 'performance_max', 'demand_gen'] as const)('refuses on %s', (kind) => {
    const interest = { facet: 'interest', id: '80432', label: 'Home improvement' } as const;
    expect(refusedAs({ ...INPUT, kind })).toBeNull();
    // On Demand Gen too, as long as its ad group does not take them (OP6).
    expect(refusedAs(aimed({ targets: [interest] }, { kind }))?.[0]).toBe('target_not_supported');
    expect(refusedAs({ ...INPUT, kind, localServices: true })?.[0]).toBe(
      'local_services_not_supported',
    );
    expect(refusedAs({ ...INPUT, kind, categories: ['political'] })?.[0]).toBe(
      'political_not_supported',
    );
    expect(refusedAs(aimed({ places: [], excludedPlaces: [OTHER] }, { kind }))?.[0]).toBe(
      'places_required',
    );
    expect(refusedAs(aimed({ ageMin: 21 }, { kind }))?.[0]).toBe('age_not_supported');
    expect(refusedAs({ ...INPUT, kind, negativeKeywords: [' '] })?.[0]).toBe(
      kind === 'demand_gen' ? 'keyword_not_supported' : 'keyword_not_valid',
    );
  });

  it('changes nothing for the other categories', () => {
    const categories: CreateCampaignInput['categories'] = ['housing', 'employment', 'credit'];
    expect(bodyOf({ ...INPUT, categories })).toEqual(bodyOf(INPUT));
  });

  it('leaves languages out on search, also one Google does not know', () => {
    expect(bodyOf(aimed({ languages: ['fr', 'zu'] }))).toEqual(bodyOf(INPUT));
  });
});

describe('createCampaign, broken input', () => {
  const place = (id: unknown) => ({ kind: 'platform', id, label: 'x' }) as WirePlace;
  const circle = (more: object) => ({ ...RADIUS, ...more }) as WirePlace;
  it.each<[string, CreateCampaignInput]>([
    ['no amount', { ...INPUT, dailyMinor: null }],
    ['an amount of 0', { ...INPUT, dailyMinor: 0 }],
    ['a negative amount', { ...INPUT, dailyMinor: -5 }],
    ['half a cent', { ...INPUT, dailyMinor: 10.5 }],
    ['an amount that is not finite', { ...INPUT, dailyMinor: Number.POSITIVE_INFINITY }],
    ['a start after the end', { ...INPUT, startDay: '2027-02-06' }],
    ['no real end', { ...INPUT, endDay: '2027-02-30' }],
    ['no end', { ...INPUT, endDay: null as unknown as string }],
    ['a name without its marker', { ...INPUT, name: 'Spring' }],
    ['another marker in the name', { ...INPUT, marker: 'abcdefghijkm' }],
    ['a place that is no number', aimed({ places: [PLACE, place('Lyon')] })],
    ['a place that leads elsewhere', aimed({ places: [place('1/../2')] })],
    ['an excluded place that is no number', aimed({ excludedPlaces: [place('')] })],
    ['a place of no known kind', aimed({ places: [circle({ kind: 'square' })] })],
    ['a latitude past the pole', aimed({ places: [circle({ latitude: 90.1 })] })],
    ['a longitude past the circle', aimed({ places: [circle({ longitude: -180.1 })] })],
    ['a radius of 0', aimed({ places: [circle({ km: 0 })] })],
    ['a radius that is no number', aimed({ places: [circle({ km: Number.NaN })] })],
    ['no gender', aimed({ gender: undefined as unknown as 'all' })],
    ['a target cost without its amount', withBid({ strategy: 'target_cost' })],
    ['a target cost of 0', withBid({ strategy: 'target_cost', targetMinor: 0 })],
    ['a click of 0', withBid({ strategy: 'max_clicks', maxClickMinor: 0 })],
    ['a bid of no known kind', withBid({ strategy: 'clicks' as 'max_clicks' })],
  ])('%s throws, and never quotes a value', (_what, input) => {
    let thrown: unknown;
    try {
      createCampaign.build(CONTEXT, input);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TypeError);
    expect((thrown as TypeError).message).not.toMatch(/\d{2}|Lyon|Spring|square|abcdef/);
    const answer = createCampaign.parse(CONTEXT, input, answered(MADE));
    expect(answer).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
  });
});

describe('createCampaign, the answer', () => {
  const parse = (body: unknown) => createCampaign.parse(CONTEXT, INPUT, answered(body));

  it('gives the id from the two names', () => {
    expect(parse(MADE)).toEqual({ ok: true, value: { id: '111~777~S' } });
    expect(readCampaignId('111~777~S')).toEqual({ campaign: '111', budget: '777', letter: 'S' });
  });

  const budget = 'customers/1234567890/campaignBudgets/777';
  const campaign = 'customers/1234567890/campaigns/111';
  it.each<[string, unknown]>([
    ['nothing', {}],
    ['no campaign', { mutateOperationResponses: MADE.mutateOperationResponses.slice(0, 1) }],
    ['no budget', { mutateOperationResponses: [{}, MADE.mutateOperationResponses[1]] }],
    ['the wrong order', { mutateOperationResponses: MADE.mutateOperationResponses.toReversed() }],
    ['no name of the budget', made(undefined, campaign)],
    ['an empty name', made(budget, '')],
    ['another account', made(budget, 'customers/9876543210/campaigns/111')],
    ['a number that is not final', made(budget, 'customers/1234567890/campaigns/-2')],
    ['a budget where the campaign is', made(budget, budget)],
  ])('with %s is unknown, because the campaign may be there', (_what, body) => {
    expect(parse(body)).toMatchObject({
      ok: false,
      error: { class: 'unknown', code: 'unreadable_answer', outcome: 'unknown' },
    });
  });
});

describe('amounts', () => {
  it.each([
    ['USD', 2, 5000, '50000000'],
    ['USD', 2, 1, '10000'],
    ['JPY', 0, 5000, '5000000000'],
    ['JPY', 0, 1, '1000000'],
    ['KWD', 3, 15500, '15500000'],
    ['KWD', 3, 1, '1000'],
  ])('%s with %i digits, %i', (currency, currencyDigits, minor, micros) => {
    const ctx = { ...CONTEXT, currency, currencyDigits };
    expect(built({ ...INPUT, dailyMinor: minor }, ctx).budget.amountMicros).toBe(micros);
    const click = built(withBid({ strategy: 'max_clicks', maxClickMinor: minor }), ctx);
    expect(click.campaign.targetSpend).toEqual({ cpcBidCeilingMicros: micros });
    const target = withBid({ strategy: 'target_cost', targetMinor: minor });
    expect(built(target, ctx).campaign.maximizeConversions).toEqual({ targetCpaMicros: micros });
    const demandGen = built({ ...target, kind: 'demand_gen' }, ctx).campaign;
    expect(demandGen.targetCpa).toEqual({ targetCpaMicros: micros });
    expect(demandGen).not.toHaveProperty('maximizeConversions');
  });
});

describe('bidOf', () => {
  it('makes the changes of the setBid fixtures', () => {
    const letters = { '111~777~S': 'S', '112~778~P': 'P', '113~779~D': 'D' } as const;
    let compared = 0;
    for (const f of fixturesOf('setBid', 'build')) {
      const { id, bid } = f.input as { id: keyof typeof letters; bid: WireBid };
      const letter = letters[id];
      if (letter === undefined) continue;
      const result = bidOf(letter, bid, f.context);
      const [change] = (f.request as { body: { mutateOperations?: JsonObject[] } }).body
        .mutateOperations ?? [undefined];
      if (change === undefined) {
        const code = f.file.includes('amount_too_small') ? 'amount_too_small' : 'bid_not_supported';
        expect(result).toMatchObject({ code });
      } else {
        const { update, updateMask } = change.campaignOperation as {
          update: JsonObject;
          updateMask: string;
        };
        const { resourceName: _name, ...fields } = update;
        const { mask, fields: made } = result as Bid;
        expect(mask.join(',')).toBe(updateMask);
        // A change leaves an empty strategy out; the mask alone names it.
        const [[strategy, value]] = Object.entries(made) as [[string, JsonObject]];
        expect(Object.keys(value).length === 0 ? {} : { [strategy]: value }).toEqual(fields);
      }
      compared += 1;
    }
    expect(compared).toBeGreaterThanOrEqual(11);
  });

  it.each<[CampaignLetter, Partial<WireBid>, string]>([
    ['P', { strategy: 'max_clicks', maxClickMinor: 100 }, 'bid.strategy'],
    ['O', {}, 'bid.strategy'],
    ['S', { maxClickMinor: 100 }, 'bid.maxClickMinor'],
    ['D', { strategy: 'target_cost', targetMinor: 100, maxClickMinor: 100 }, 'bid.maxClickMinor'],
    // A target the strategy does not use would be lost without a word.
    ['S', { targetMinor: 100 }, 'bid.targetMinor'],
    ['D', { strategy: 'max_clicks', targetMinor: 100 }, 'bid.targetMinor'],
  ])('refuses on %s %j', (letter, bid, field) => {
    expect(bidOf(letter, { ...INPUT.bid, ...bid }, CONTEXT)).toEqual(
      expect.objectContaining({ code: 'bid_not_supported', field }),
    );
  });
});

describe('ages and gender', () => {
  const G = ['18_24', '25_34', '35_44', '45_54', '55_64', '65_UP', 'UNDETERMINED'];
  const only = (...at: number[]) => at.map((i) => `AGE_RANGE_${G[i]}`);
  it.each([
    [null, null, []],
    // Any limit leaves out the people of unknown age too.
    [18, null, only(6)],
    [18, 64, only(5, 6)],
    [null, 34, only(2, 3, 4, 5, 6)],
    [null, 24, only(1, 2, 3, 4, 5, 6)],
    [25, null, only(0, 6)],
    [35, 44, only(0, 1, 3, 4, 5, 6)],
    [65, null, only(0, 1, 2, 3, 4, 6)],
  ])('from %s to %s', (min, max, expected) => {
    expect(ageExclusions(min, max)).toEqual(expected);
  });

  it.each([
    [17, null, 'ageMin'],
    [0, null, 'ageMin'],
    [26, 30, 'ageMin'],
    [18, 65, 'ageMax'],
    [25, 0, 'ageMax'],
    // Nobody would be left.
    [45, 34, 'ageMin'],
    [65, 64, 'ageMin'],
  ])('from %s to %s is refused', (min, max, field) => {
    expect(ageExclusions(min, max)).toMatchObject({
      code: 'age_not_supported',
      field: `targeting.${field}`,
    });
  });

  it('excludes the other gender and the unknown', () => {
    expect(genderExclusions('all')).toEqual([]);
    expect(genderExclusions('female')).toEqual(['MALE', 'UNDETERMINED']);
    expect(genderExclusions('male')).toEqual(['FEMALE', 'UNDETERMINED']);
  });

  it('are the ad group’s on Demand Gen, and still checked', () => {
    const limited = aimed({ ageMin: 25, gender: 'male' }, { kind: 'demand_gen' });
    expect(limitsOf(limited)).toEqual(limitsOf({ ...INPUT, kind: 'demand_gen' }));
  });
});

describe('languages', () => {
  it('has Google’s numbers', () => {
    for (const [code, number] of Object.entries(languages)) {
      expect(code).toMatch(/^[a-z]{2,3}(-[a-z]{2,4})?$/);
      expect(number).toMatch(/^1\d{3}$/);
    }
    // Google's table has 51 languages.
    expect(new Set(Object.values(languages)).size).toBe(51);
  });

  it.each([
    ['en', '1000'],
    ['en-US', '1000'],
    ['PT-br', '1014'],
    ['de-Latn-CH-1996', '1001'],
    // Google writes these by older codes.
    ['he', '1027'],
    ['fil-PH', '1042'],
    ['nb-NO', '1013'],
    ['nn', '1013'],
    // The two Chinese scripts are never mixed up.
    ['zh', '1017'],
    ['zh-SG', '1017'],
    ['zh-Hans-HK', '1017'],
    ['zh-TW', '1018'],
    ['zh-HK', '1018'],
    ['zh-Hant-HK', '1018'],
  ])('%s is %s', (tag, number) => {
    expect(languageNumber(tag)).toBe(number);
  });

  it.each(['zu', '', '-', 'en_US', 'constructor', '__proto__', 'english'])(
    '%j is not known',
    (tag) => {
      expect(languageNumber(tag)).toBeNull();
    },
  );
});

describe('keywords', () => {
  it.each([
    ['a', true],
    ['a'.repeat(80), true],
    ['é'.repeat(80), true],
    ['🏠'.repeat(80), true],
    ['a'.repeat(81), false],
    ['one two three four five six seven eight nine ten', true],
    ['one two three four five six seven eight nine ten eleven', false],
    ['', false],
    [' \t\n', false],
    [null as unknown as string, false],
  ])('%j: %s', (text, valid) => {
    expect(isKeyword(text)).toBe(valid);
  });
});

describe('criteria', () => {
  it('sends the same limit once: Google refuses the whole request for a repeated one', () => {
    const twice = aimed(
      {
        places: [PLACE, OTHER, { ...PLACE, label: 'another label' }],
        excludedPlaces: [PLACE],
        languages: ['en-US', 'en-GB', 'fr'],
      },
      { kind: 'performance_max', negativeKeywords: ['jobs', 'jobs'] },
    );
    const location = (id: string) => ({ geoTargetConstant: `geoTargetConstants/${id}` });
    expect(limitsOf(twice)).toEqual([
      { location: location('21167') },
      { location: location('9040011') },
      { negative: true, location: location('21167') },
      { language: { languageConstant: 'languageConstants/1000' } },
      { language: { languageConstant: 'languageConstants/1002' } },
      { negative: true, keyword: { text: 'jobs', matchType: 'PHRASE' } },
    ]);
  });

  it('is never built without a limit that was refused', () => {
    const refused = refusal('age_not_supported', null, '');
    expect(() => accepted(refused)).toThrow(TypeError);
    expect(accepted([])).toEqual([]);
    const { targeting } = aimed({ ageMin: 21 });
    expect(() => campaignCriteria('S', targeting, [])).toThrow(TypeError);
    expect(() => campaignCriteria('P', { ...targeting, languages: ['zu'] }, [])).toThrow(TypeError);
    expect(() => kindFields('O')).toThrow(TypeError);
  });
});

// ---------- generated ----------

/** mulberry32: a 32-bit seeded generator returning numbers in [0, 1). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Case = { ctx: WireContext; input: CreateCampaignInput };

/** Mostly inputs that can be built, each with a chance of anything that cannot. */
function generate(count: number): Case[] {
  const random = mulberry32(41613);
  const below = (n: number): number => Math.floor(random() * n);
  const pick = <T>(list: readonly T[]): T => list[below(list.length)] as T;
  const rarely = (): boolean => random() < 0.03;
  const some = <T>(most: number, make: () => T): T[] =>
    Array.from({ length: below(most + 1) }, make);
  const amount = (): number => 1 + below(10 ** (1 + below(9)));
  const day = (): string => `20${27 + below(3)}-0${1 + below(9)}-${10 + below(19)}`;
  const place = (): WirePlace => ({ kind: 'platform', id: String(1 + below(9e6)), label: 'x' });
  const radius = (): WirePlace => ({
    kind: 'radius',
    latitude: random() * 180 - 90,
    longitude: random() * 360 - 180,
    km: 1 + random() * 50,
  });
  const word = (): string => pick(['jobs', 'free', 'repair', 'été', 'second hand', 'diy']);

  return Array.from({ length: count }, () => {
    const [currency, currencyDigits] = pick([
      ['USD', 2],
      ['JPY', 0],
      ['KWD', 3],
    ] as const);
    const kind = rarely() ? pick(['feed', 'product'] as const) : pick(KINDS);
    const search = kind === 'search';
    const strategy = pick(
      kind === 'performance_max' && !rarely()
        ? (['max_conversions', 'target_cost'] as const)
        : (['max_clicks', 'max_conversions', 'target_cost'] as const),
    );
    const [startDay = '', endDay = ''] = [day(), day()].sort();
    const input: CreateCampaignInput = {
      ...INPUT,
      kind,
      goal: pick(['leads', 'calls', 'sales', 'visits']),
      dailyMinor: amount(),
      startDay,
      endDay,
      bid: {
        strategy,
        targetMinor: strategy === 'target_cost' || rarely() ? amount() : null,
        maxClickMinor: (strategy === 'max_clicks' && random() < 0.5) || rarely() ? amount() : null,
      },
      targeting: {
        places: rarely()
          ? []
          : [
              ...some(3, () => ((search && random() < 0.3) || rarely() ? radius() : place())),
              place(),
            ],
        excludedPlaces: some(2, () => (rarely() ? radius() : place())),
        languages: some(3, () => (rarely() ? 'zu' : pick(['en-US', 'fr', 'de', 'zh-Hant', 'es']))),
        ageMin: rarely() ? 21 : pick([null, null, 18, 25, 35]),
        ageMax: rarely() ? 60 : pick([null, null, 44, 54, 64]),
        gender: pick(['all', 'all', 'female', 'male']),
        targets: rarely() ? [{ facet: 'interest', id: '80432', label: 'x' }] : [],
      },
      categories: rarely() ? ['political'] : some(1, () => 'housing' as const),
      negativeKeywords:
        kind === 'demand_gen' && !rarely() ? [] : some(3, () => (rarely() ? ' ' : word())),
      localServices: rarely(),
    };
    return { ctx: { ...CONTEXT, currency, currencyDigits }, input };
  });
}
const KINDS = ['search', 'performance_max', 'demand_gen'] as const;
const CHANNELS: Record<string, string> = {
  search: 'SEARCH',
  performance_max: 'PERFORMANCE_MAX',
  demand_gen: 'DEMAND_GEN',
};

/** Whether anything in the input must be refused, written again without the code under test. */
function mustRefuse({ kind, bid, targeting: t, ...input }: CreateCampaignInput): boolean {
  const known = Object.hasOwn(CHANNELS, kind);
  const clicks = bid.strategy === 'max_clicks';
  return (
    !known ||
    input.localServices ||
    input.categories.includes('political') ||
    t.places.length === 0 ||
    t.excludedPlaces.some((p) => p.kind === 'radius') ||
    (kind !== 'search' && t.places.some((p) => p.kind === 'radius')) ||
    t.targets.length > 0 ||
    t.ageMin === 21 ||
    t.ageMax === 60 ||
    (kind !== 'search' && t.languages.includes('zu')) ||
    (clicks && kind === 'performance_max') ||
    (!clicks && bid.maxClickMinor !== null) ||
    (bid.strategy !== 'target_cost' && bid.targetMinor !== null) ||
    (kind === 'demand_gen' && input.negativeKeywords.length > 0) ||
    input.negativeKeywords.includes(' ')
  );
}

describe('createCampaign, 500 generated inputs', () => {
  const cases = generate(500);
  const building = cases.filter(({ input }) => !mustRefuse(input));

  it('refuses exactly what cannot be built safely', () => {
    for (const { ctx, input } of cases) {
      expect(refusedAs(input, ctx) !== null, JSON.stringify(input)).toBe(mustRefuse(input));
    }
    expect(cases.length - building.length).toBeGreaterThan(80);
    for (const kind of KINDS) {
      expect(building.filter(({ input }) => input.kind === kind).length).toBeGreaterThan(60);
    }
  });

  it('never runs at once, without an end, everywhere, or on another amount', () => {
    for (const { ctx, input } of building) {
      const body = bodyOf(input, ctx);
      const { budget, campaign, criteria } = partsOf(body);
      const micros = (minor: number): string =>
        (BigInt(minor) * BigInt(10 ** (6 - ctx.currencyDigits))).toString();

      expect(budget).toEqual({
        resourceName: 'customers/1234567890/campaignBudgets/-1',
        name: input.name,
        amountMicros: micros(input.dailyMinor as number),
        period: 'DAILY',
        deliveryMethod: 'STANDARD',
        explicitlyShared: false,
      });
      expect(campaign).toMatchObject({
        name: input.name,
        status: 'PAUSED',
        campaignBudget: budget.resourceName,
        advertisingChannelType: CHANNELS[input.kind],
        startDateTime: `${input.startDay} 00:00:00`,
        endDateTime: `${input.endDay} 23:59:59`,
        containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
        geoTargetTypeSetting: {
          positiveGeoTargetType: 'PRESENCE',
          negativeGeoTargetType: 'PRESENCE',
        },
      });
      expect(JSON.stringify(body)).not.toMatch(/paymentMode|ENABLED|OPTED_IN/);
      expect(campaign.demandGenCampaignSettings).toEqual(
        input.kind === 'demand_gen' ? { upgradedTargeting: false } : undefined,
      );

      // One strategy, and its amount is that of the input.
      const strategies = ['targetSpend', 'maximizeConversions', 'targetCpa'].filter((s) =>
        Object.hasOwn(campaign, s),
      );
      expect(strategies).toHaveLength(1);
      const amount = input.bid.targetMinor ?? input.bid.maxClickMinor;
      expect(Object.values(campaign[strategies[0] as string] as object)).toEqual(
        amount === null ? [] : [micros(amount)],
      );

      // Every limit of the input is there, or named here as the ad group's or Google's.
      const ofForm = (member: string, negative: boolean) =>
        criteria.filter((c) => Object.hasOwn(c, member) && (c.negative === true) === negative);
      const { places, excludedPlaces, languages: tags, ageMin, ageMax, gender } = input.targeting;
      const distinct = (list: readonly unknown[]) =>
        new Set(list.map((item) => JSON.stringify(item))).size;
      const chosen = ofForm('location', false).length + ofForm('proximity', false).length;
      expect(chosen).toBeGreaterThan(0);
      expect(chosen).toBe(distinct(places));
      expect(ofForm('location', true)).toHaveLength(distinct(excludedPlaces));
      expect(ofForm('language', false)).toHaveLength(input.kind === 'search' ? 0 : distinct(tags));
      const here = input.kind !== 'demand_gen';
      const aged = ageMin !== null || ageMax !== null;
      expect(ofForm('ageRange', true).length > 0).toBe(here && aged);
      expect(ofForm('gender', true)).toHaveLength(here && gender !== 'all' ? 2 : 0);
      expect(ofForm('keyword', true)).toHaveLength(distinct(input.negativeKeywords));
      for (const positive of ['ageRange', 'gender', 'keyword']) {
        expect(ofForm(positive, false)).toEqual([]);
      }
    }
  });
});
