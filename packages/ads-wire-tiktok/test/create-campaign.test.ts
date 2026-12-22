// @vitest-environment node
// Creating a campaign (Q41.910) beyond the fixtures: what is always sent, what is refused before
// any request, and which answers are no success.
import { describe, expect, it } from 'vitest';
import { sameAsSent } from '../src/answer.ts';
import { bidOf } from '../src/bid.ts';
import { createCampaign } from '../src/create-campaign.ts';
import type { Refusal } from '../src/refuse.ts';
import { targetingOf } from '../src/targeting.ts';
import type {
  CreateCampaignInput,
  WireBid,
  WireCategory,
  WireContext,
  WireTargeting,
} from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-05T15:00:00.000Z',
};
const targeting: WireTargeting = {
  places: [{ kind: 'platform', id: '6252001', label: 'United States' }],
  excludedPlaces: [],
  languages: ['en'],
  ageMin: null,
  ageMax: null,
  gender: 'all',
  targets: [],
};
const bid: WireBid = { strategy: 'max_conversions', targetMinor: null, maxClickMinor: null };
const input: CreateCampaignInput = {
  name: 'Spring [mk12345678]',
  marker: 'mk12345678',
  kind: 'feed',
  goal: 'visits',
  status: 'paused',
  dailyMinor: 2550,
  startDay: '2027-01-10',
  endDay: '2027-02-10',
  bid,
  targeting,
  categories: [],
  negativeKeywords: [],
  localServices: false,
  requestId: '0123456789abcdef0123456789abcdef',
};

type Changes = { [K in keyof CreateCampaignInput]?: unknown };
const build = (changes: Changes = {}, context = ctx) =>
  createCampaign.build(context, { ...input, ...changes } as CreateCampaignInput);
const bodyOf = (changes: Changes = {}, context = ctx) =>
  JSON.parse(build(changes, context).body as string);
const refused = (changes: Changes, code: Refusal, field: string) =>
  expectRefusal(() => build(changes), code, field);
const aimed = (changes: object) => ({ targeting: { ...targeting, ...changes } });
const target = (facet: string, id = '26100') => ({ facet, id, label: 'Made up' });

describe('the request', () => {
  const variants: Changes[] = [
    {},
    { goal: 'leads' },
    { goal: 'sales', bid: { ...bid, strategy: 'target_cost', targetMinor: 1200 } },
    { bid: { ...bid, strategy: 'max_clicks', maxClickMinor: 150 } },
    { bid: { ...bid, strategy: 'max_clicks' } },
    { categories: ['employment'] },
    aimed({ ageMin: 25, gender: 'male', targets: [target('interest'), target('audience')] }),
    { startDay: '2026-12-01', endDay: '2027-01-05' },
  ];

  it('is always for a stopped campaign with exactly the budget asked, which never raises itself', () => {
    for (const variant of variants) {
      expect(bodyOf(variant)).toMatchObject({
        operation_status: 'DISABLE',
        budget_optimize_on: true,
        budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',
        budget: 25.5,
        budget_auto_adjust_strategy: 'UNSET',
      });
    }
    for (const status of ['active', 'removed', '', undefined, null]) {
      refused({ status }, 'not_supported', 'status');
    }
  });

  it('has these fields and no other', () => {
    const always = [
      'advertiser_id',
      'budget',
      'budget_auto_adjust_strategy',
      'budget_mode',
      'budget_optimize_on',
      'campaign_name',
      'objective_type',
      'operation_status',
      'request_id',
    ];
    const keys = (changes: Changes) => Object.keys(bodyOf(changes)).sort();
    expect(keys({ goal: 'leads' })).toEqual(always);
    expect(keys({ goal: 'visits' })).toEqual([...always, 'sales_destination'].sort());
    expect(keys({ goal: 'leads', categories: ['housing'] })).toEqual(
      [...always, 'special_industries'].sort(),
    );
  });

  it('is the same for the same requestId and has another request_id for another', () => {
    expect(build()).toEqual(build());
    const other = bodyOf({ requestId: 'fedcba9876543210fedcba9876543210' });
    const { request_id: first, ...rest } = bodyOf();
    expect(other).toEqual({ ...rest, request_id: other.request_id });
    expect(other.request_id).not.toBe(first);
    refused({ requestId: '' }, 'id_invalid', 'requestId');
  });

  it('names the restricted categories, each once', () => {
    const industries = (...categories: WireCategory[]) => bodyOf({ categories }).special_industries;
    expect(industries('housing', 'employment', 'credit', 'housing')).toEqual([
      'HOUSING',
      'EMPLOYMENT',
      'CREDIT',
    ]);
    expect(industries()).toBeUndefined();
  });
});

describe('a campaign TikTok cannot make is refused', () => {
  it.each([
    ['kind', 'search'],
    ['kind', 'performance_max'],
    ['kind', 'demand_gen'],
    ['kind', 'product'],
    ['goal', 'calls'],
    ['goal', 'constructor'],
    ['dailyMinor', null],
    ['negativeKeywords', ['free']],
    ['localServices', true],
  ])('%s %j', (field, value) => refused({ [field]: value }, 'not_supported', field));

  it('for its categories', () => {
    refused({ categories: ['political'] }, 'political_not_allowed', 'categories');
    refused({ categories: ['housing', 'political'] }, 'political_not_allowed', 'categories');
    refused({ categories: ['gambling'] }, 'not_supported', 'categories');
  });

  it('for its budget', () => {
    refused({ dailyMinor: 0 }, 'amount_zero', 'dailyMinor');
    for (const dailyMinor of [-1, 25.5, 2 ** 53, Number.NaN]) {
      refused({ dailyMinor }, 'amount_invalid', 'dailyMinor');
    }
    const forint = { ...ctx, currency: 'HUF' };
    expectRefusal(() => build({ dailyMinor: 2_000_050 }, forint), 'amount_precision', 'dailyMinor');
    expect(bodyOf({ dailyMinor: 2_000_000 }, forint).budget).toBe(20_000);
  });

  it('for its name', () => {
    refused({ name: 'Spring' }, 'marker_missing', 'name');
    refused({ marker: '' }, 'marker_missing', 'marker');
    refused({ name: 'Spring 🌷 [mk12345678]' }, 'emoji', 'name');
    refused({ name: `${'字'.repeat(250)} [mk12345678]` }, 'too_long', 'name');
    refused({ name: '{{secret:clientId}} [mk12345678]' }, 'not_supported', 'campaign_name');
    refused({ name: '\ud83d [mk12345678]' }, 'text_not_supported', 'campaign_name');
  });

  it('for its days', () => {
    refused({ startDay: '2027-02-30' }, 'day_invalid', 'startDay');
    refused({ endDay: '2027-02-30' }, 'day_invalid', 'endDay');
    refused({ endDay: '2027-01-09' }, 'day_invalid', 'endDay');
    refused({ endDay: null }, 'day_invalid', 'endDay');
    // It would be over before it is made.
    refused({ startDay: '2026-12-01', endDay: '2027-01-04' }, 'day_invalid', 'endDay');
  });

  it('for its account', () => {
    const run = () => build({}, { ...ctx, accountId: 'act_1' });
    expectRefusal(run, 'id_invalid', 'accountId');
  });
});

describe('the bid', () => {
  const of = (goal: 'leads' | 'visits', changes: Partial<WireBid>, context = ctx) =>
    bidOf(goal, { ...bid, ...changes }, context);

  it('is none, for a click or for a result', () => {
    expect(of('leads', {})).toEqual({ on: 'none' });
    expect(of('visits', { strategy: 'max_clicks' })).toEqual({ on: 'none' });
    expect(of('visits', { strategy: 'max_clicks', maxClickMinor: 150 })).toEqual({
      on: 'click',
      amount: 1.5,
    });
    for (const goal of ['leads', 'visits'] as const) {
      const cost = of(goal, { strategy: 'target_cost', targetMinor: 1200 });
      expect(cost).toEqual({ on: 'result', amount: 12 });
    }
  });

  it.each([
    ['leads', { strategy: 'max_clicks' }, 'bid_not_supported', 'strategy'],
    ['leads', { strategy: 'max_clicks', maxClickMinor: 150 }, 'bid_not_supported', 'strategy'],
    ['visits', { strategy: 'target_cost' }, 'bid_not_supported', 'targetMinor'],
    ['visits', { maxClickMinor: 150 }, 'bid_not_supported', 'maxClickMinor'],
    ['visits', { targetMinor: 1200 }, 'bid_not_supported', 'targetMinor'],
    [
      'visits',
      { strategy: 'target_cost', targetMinor: 1200, maxClickMinor: 150 },
      'bid_not_supported',
      'maxClickMinor',
    ],
    ['visits', { strategy: 'max_clicks', targetMinor: 1 }, 'bid_not_supported', 'targetMinor'],
    ['visits', { strategy: 'max_views' }, 'bid_not_supported', 'strategy'],
    ['visits', { strategy: 'max_clicks', maxClickMinor: 0 }, 'amount_zero', 'maxClickMinor'],
    ['visits', { strategy: 'max_clicks', maxClickMinor: -1 }, 'amount_invalid', 'maxClickMinor'],
    ['visits', { strategy: 'target_cost', targetMinor: 0 }, 'amount_zero', 'targetMinor'],
    ['visits', { strategy: 'target_cost', targetMinor: 1.5 }, 'amount_invalid', 'targetMinor'],
  ] as const)('for %s, %j is refused: %s', (goal, changes, code, field) => {
    expectRefusal(() => of(goal, changes as Partial<WireBid>), code, field);
    refused({ goal, bid: { ...bid, ...changes } }, code, field);
  });

  it('is lower than the daily budget', () => {
    const cost = (targetMinor: number) => ({
      bid: { ...bid, strategy: 'target_cost', targetMinor },
    });
    refused(cost(2550), 'bid_not_supported', 'bid');
    refused(cost(2551), 'bid_not_supported', 'bid');
    expect(() => build(cost(2549))).not.toThrow();
  });
});

describe('the targeting', () => {
  const of = (changes: object, categories: WireCategory[] = []) =>
    targetingOf(ctx, { targeting: { ...targeting, ...changes }, categories });

  it('comes as ids and words of TikTok', () => {
    const place = (id: string) => ({ kind: 'platform', id, label: 'Made up' });
    const targets = [target('interest'), target('audience', '7'), target('interest')];
    expect(of({ places: [place('1'), place('2'), place('1')], targets })).toEqual({
      placeIds: ['1', '2'],
      languages: ['en'],
      ageGroups: null,
      gender: 'all',
      interestIds: ['26100'],
      audienceIds: ['7'],
      industries: [],
    });
    expect(of({}, ['credit']).industries).toEqual(['CREDIT']);
  });

  it.each([
    [{ places: [] }, 'place_missing', 'places'],
    [
      { places: [{ kind: 'radius', latitude: 59.3, longitude: 18.1, km: 10 }] },
      'place_radius',
      'places',
    ],
    [{ places: [{ kind: 'zip', id: '1' }] }, 'not_supported', 'places'],
    [{ places: [{ kind: 'platform', id: 'US', label: '' }] }, 'id_invalid', 'places'],
    [{ excludedPlaces: targeting.places }, 'place_excluded', 'excludedPlaces'],
    [{ gender: 'other' }, 'not_supported', 'gender'],
    [{ targets: [target('industry')] }, 'not_supported', 'targets'],
    [{ targets: [target('job_function')] }, 'not_supported', 'targets'],
    [{ targets: [target('seniority')] }, 'not_supported', 'targets'],
    [{ targets: [target('firm_size')] }, 'not_supported', 'targets'],
    [{ targets: [target('interest', 'x')] }, 'id_invalid', 'targets'],
  ] as const)('%j is refused: %s', (changes, code, field) => {
    expectRefusal(() => of(changes), code, field);
    refused(aimed(changes), code, field);
  });

  it('knows the languages TikTok has, by the language of the tag', () => {
    const tags = 'en en-US EN-gb sv-SE pt-BR iw bh raj zh zh-CN zh-Hans-TW zh-TW zh-HK zh-Hant';
    expect(tags.split(' ').map((tag) => of({ languages: [tag] }).languages[0])).toEqual(
      'en en en sv pt he bh raj zh zh zh zh-Hant zh-Hant zh-Hant'.split(' '),
    );
    expect(of({ languages: ['en-US', 'en-GB', 'de'] }).languages).toEqual(['en', 'de']);
    expect(of({ languages: [] }).languages).toEqual([]);
    for (const tag of ['da', 'no', 'nb-NO', 'nn', 'yue', 'und', 'English', 'en_US', '', null]) {
      expectRefusal(() => of({ languages: ['en', tag] }), 'not_supported', 'languages');
    }
  });

  it.each([
    [18, null, 'AGE_18_24 AGE_25_34 AGE_35_44 AGE_45_54 AGE_55_100'],
    [25, null, 'AGE_25_34 AGE_35_44 AGE_45_54 AGE_55_100'],
    [55, null, 'AGE_55_100'],
    [55, 100, 'AGE_55_100'],
    [18, 24, 'AGE_18_24'],
    [25, 44, 'AGE_25_34 AGE_35_44'],
    [null, 34, 'AGE_18_24 AGE_25_34'],
  ])('has the ages %s to %s as groups of adults', (ageMin, ageMax, groups) => {
    expect(of({ ageMin, ageMax }).ageGroups).toEqual(groups.split(' '));
  });

  it('refuses every other span of ages', () => {
    const starts = [18, 25, 35, 45, 55];
    const ends = [24, 34, 44, 54, 100];
    for (let ageMin = 0; ageMin <= 101; ageMin++) {
      for (let ageMax = 0; ageMax <= 101; ageMax++) {
        const good = starts.includes(ageMin) && ends.includes(ageMax) && ageMin < ageMax;
        if (good) expect(of({ ageMin, ageMax }).ageGroups).not.toBeNull();
        else {
          const field = starts.includes(ageMin) ? 'ageMax' : 'ageMin';
          expectRefusal(() => of({ ageMin, ageMax }), 'age_range', field);
        }
      }
    }
    refused(aimed({ ageMin: 20 }), 'age_range', 'ageMin');
    refused(aimed({ ageMin: 13 }), 'age_range', 'ageMin');
    refused(aimed({ ageMax: 65 }), 'age_range', 'ageMax');
  });

  it('has no age, gender or target in a restricted category', () => {
    for (const category of ['housing', 'employment', 'credit'] as const) {
      for (const changes of [
        { ageMin: 18 },
        { ageMax: 54 },
        { gender: 'female' },
        { targets: [target('interest')] },
        { targets: [target('audience')] },
      ]) {
        const wrong = { ...aimed(changes), categories: [category] };
        refused(wrong, 'restricted_targeting', 'targeting');
      }
      expect(() => build({ categories: [category] })).not.toThrow();
    }
  });
});

describe('the answer', () => {
  const made = {
    campaign_id: '7300000000000000001',
    operation_status: 'DISABLE',
    budget: 25.5,
    budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',
    budget_optimize_on: true,
    budget_auto_adjust_strategy: 'UNSET',
  };
  const parse = (data: object | string) => {
    const text = typeof data === 'string' ? data : JSON.stringify({ code: 0, data });
    return createCampaign.parse(ctx, input, { status: 200, headers: {}, body: bytesOf(text) });
  };
  const success = { ok: true, value: { id: made.campaign_id } };

  it('is success with the id, whatever of the campaign TikTok returns', () => {
    expect(parse(made)).toEqual(success);
    expect(parse({ campaign_id: made.campaign_id })).toEqual(success);
    expect(parse({ ...made, current_budget: null, scale_budget_setting: null })).toEqual(success);
    expect(parse(`{"code":0,"data":{"campaign_id":${made.campaign_id}}}`)).toEqual(success);
    for (const budget of ['25.5', '25.50', '"25.5"', '"25.50"', '2.55e1']) {
      const text = `{"code":0,"data":{"campaign_id":"${made.campaign_id}","budget":${budget}}}`;
      expect(parse(text), budget).toEqual(success);
    }
  });

  it.each([
    ['another status', { operation_status: 'ENABLE' }],
    ['no known status', { operation_status: null }],
    ['a higher budget', { budget: 255 }],
    ['a lower budget', { budget: 25.49 }],
    ['a budget below zero', { budget: -25.5 }],
    ['no readable budget', { budget: '25.5 USD' }],
    ['another budget mode', { budget_mode: 'BUDGET_MODE_TOTAL' }],
    ['a budget on the ad groups', { budget_optimize_on: false }],
    ['a budget that raises itself', { budget_auto_adjust_strategy: 'AUTO_BUDGET_INCREASE' }],
    ['a budget that is scaled', { budget_auto_adjust_strategy: 'SCALE_BUDGET' }],
    // The example of the page has no strategy: then only these fields tell it.
    [
      'the budget of today, which comes only when it raises itself',
      { budget_auto_adjust_strategy: undefined, current_budget: 25.5 },
    ],
    [
      'the settings of a scaled budget',
      {
        budget_auto_adjust_strategy: undefined,
        scale_budget_setting: { target_cpa: 20, increase_budget: 50 },
      },
    ],
  ])('is unknown with %s', (_what, changes) => {
    expect(parse({ ...made, ...changes })).toEqual({
      ok: false,
      error: {
        class: 'unknown',
        code: 'answer_differs',
        message: `TikTok made campaign ${made.campaign_id} with another status or budget than asked`,
        retryAfterMs: null,
        field: null,
        outcome: 'unknown',
      },
    });
  });

  it('is unknown without the id', () => {
    for (const campaign_id of [undefined, null, '', '0', 0, 'x', 7.5, []]) {
      const answer = parse({ ...made, campaign_id });
      expect(answer).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
    }
  });
});

describe('sameAsSent', () => {
  it('compares only what is asked and returned', () => {
    const sent = { a: 1, b: 'x', c: true };
    expect(sameAsSent(sent, { a: 1, b: 'y' }, ['a', 'c'])).toBe(true);
    expect(sameAsSent(sent, { a: 1, b: 'y' }, ['a', 'b'])).toBe(false);
    expect(sameAsSent(sent, undefined, ['a'])).toBe(true);
    expect(sameAsSent(sent, { c: 'true' }, ['c'])).toBe(false);
    // A field that was not sent and comes back is another one too.
    expect(sameAsSent(sent, { d: 'x' }, ['d'])).toBe(false);
    // Null: there is none, as asked when it was not sent.
    expect(sameAsSent(sent, { d: null }, ['d'])).toBe(true);
    expect(sameAsSent(sent, { a: null }, ['a'])).toBe(false);
  });

  it('compares amounts as amounts, and no others', () => {
    const same = (sent: number, got: unknown) => sameAsSent({ a: sent }, { a: got }, ['a']);
    for (const got of [25.5, '25.5', '25.50', '025.5', '2.55e1'])
      expect(same(25.5, got)).toBe(true);
    for (const got of [25.51, 255, -25.5, '-25.5', '', '25,5', ' 25.5', '0x19', null, [25.5]]) {
      expect(same(25.5, got), String(got)).toBe(false);
    }
    expect(same(0, 0)).toBe(true);
    expect(same(0, '')).toBe(false);
  });
});
