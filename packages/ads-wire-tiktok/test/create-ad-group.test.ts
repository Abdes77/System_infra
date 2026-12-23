// @vitest-environment node
// Creating an ad group (Q41.910) beyond the fixtures: nothing asked is lost, what TikTok cannot do
// is refused before any request, and which answers are no success.
import { describe, expect, it } from 'vitest';
import { createAdGroup } from '../src/create-ad-group.ts';
import type { Refusal } from '../src/refuse.ts';
import type { CreateAdGroupInput, WireBid, WireContext, WireTargeting } from '../src/wire.ts';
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
const input: CreateAdGroupInput = {
  campaignId: '7300000000000000001',
  name: 'Spring [mk12345678]',
  marker: 'mk12345678',
  status: 'active',
  campaignKind: 'feed',
  goal: 'visits',
  dailyMinor: null,
  startDay: '2027-01-10',
  endDay: '2027-02-10',
  bid,
  targeting,
  categories: [],
  requestId: '0123456789abcdef0123456789abcdef',
};

type Changes = { [K in keyof CreateAdGroupInput]?: unknown };
const build = (changes: Changes = {}, context = ctx) =>
  createAdGroup.build(context, { ...input, ...changes } as CreateAdGroupInput);
const bodyOf = (changes: Changes = {}, context = ctx) =>
  JSON.parse(build(changes, context).body as string);
const refused = (changes: Changes, code: Refusal, field: string) =>
  expectRefusal(() => build(changes), code, field);
const aimed = (changes: object) => ({ targeting: { ...targeting, ...changes } });
const target = (facet: string, id = '26100') => ({ facet, id, label: 'Made up' });
const click = { ...bid, strategy: 'max_clicks', maxClickMinor: 150 };
const cost = { ...bid, strategy: 'target_cost', targetMinor: 1200 };

/** The fields of the body that change, all of them, or the refusal: its code and field. */
type Effect = [change: Changes, effect: string[] | `${Refusal}: ${string}`];

describe('no member of the input is lost', () => {
  const spec = ['targeting_spec'];
  const mode = ['suggestion_audience_enabled', 'targeting_optimization_mode', 'targeting_spec'];
  // By member, so that a new one in the contract does not compile here until it has its lines.
  const effects: Record<keyof CreateAdGroupInput, Effect[]> = {
    campaignId: [[{ campaignId: '7300000000000000002' }, ['campaign_id']]],
    name: [[{ name: 'Summer [mk12345678]' }, ['adgroup_name']]],
    marker: [
      [{ marker: 'mk87654321' }, 'marker_missing: name'],
      [{ marker: 'mk87654321', name: 'Spring [mk87654321]' }, ['adgroup_name']],
      // It has no field of its own: a shorter one that also stands in the name changes nothing.
      [{ marker: 'Spring' }, []],
    ],
    status: [
      [{ status: 'paused' }, ['operation_status']],
      [{ status: 'removed' }, 'not_supported: status'],
      [{ status: undefined }, 'not_supported: status'],
    ],
    campaignKind: ['search', 'performance_max', 'demand_gen', 'product', undefined].map(
      (campaignKind): Effect => [{ campaignKind }, 'not_supported: campaignKind'],
    ),
    goal: [
      [{ goal: 'leads' }, ['optimization_goal', 'promotion_target_type', 'promotion_type']],
      [{ goal: 'calls' }, 'not_supported: goal'],
      [{ goal: 'constructor' }, 'not_supported: goal'],
      // TikTok sees no sale without a pixel, for which the contract has no field.
      [{ goal: 'sales' }, []],
    ],
    dailyMinor: [5000, 0, undefined].map(
      (dailyMinor): Effect => [{ dailyMinor }, 'not_supported: dailyMinor'],
    ),
    startDay: [
      [{ startDay: '2027-01-11' }, ['schedule_start_time']],
      [{ startDay: '2027-02-30' }, 'day_invalid: startDay'],
    ],
    endDay: [
      [{ endDay: '2027-02-11' }, ['schedule_end_time']],
      [{ endDay: '2027-01-09' }, 'day_invalid: endDay'],
      [{ endDay: '2027-02-30' }, 'day_invalid: endDay'],
      [{ endDay: null }, 'day_invalid: endDay'],
      [{ endDay: undefined }, 'day_invalid: endDay'],
      [{ startDay: '2026-12-01', endDay: '2027-01-04' }, 'day_invalid: endDay'],
    ],
    bid: [
      [{ bid: { ...click, maxClickMinor: null } }, ['billing_event', 'optimization_goal']],
      [{ bid: click }, ['bid_price', 'bid_type', 'billing_event', 'optimization_goal']],
      [{ bid: cost }, ['bid_type', 'conversion_bid_price']],
      [{ goal: 'leads', bid: click }, 'bid_not_supported: strategy'],
      [{ goal: 'leads', bid: { ...click, maxClickMinor: null } }, 'bid_not_supported: strategy'],
      [{ bid: { ...cost, targetMinor: null } }, 'bid_not_supported: targetMinor'],
      [{ bid: { ...bid, targetMinor: 1200 } }, 'bid_not_supported: targetMinor'],
      [{ bid: { ...click, targetMinor: 1200 } }, 'bid_not_supported: targetMinor'],
      [{ bid: { ...bid, maxClickMinor: 150 } }, 'bid_not_supported: maxClickMinor'],
      [{ bid: { ...cost, maxClickMinor: 150 } }, 'bid_not_supported: maxClickMinor'],
      [{ bid: { ...bid, strategy: 'max_views' } }, 'bid_not_supported: strategy'],
      [{ bid: { ...click, maxClickMinor: 0 } }, 'amount_zero: maxClickMinor'],
      [{ bid: { ...cost, targetMinor: 1.5 } }, 'amount_invalid: targetMinor'],
      [{ bid: { ...cost, targetMinor: -1 } }, 'amount_invalid: targetMinor'],
    ],
    // `label`, of a place and of a target, is only the text a person was shown.
    targeting: [
      [aimed({ places: [{ kind: 'platform', id: '6251999', label: 'Canada' }] }), spec],
      [aimed({ places: [] }), 'place_missing: places'],
      [
        aimed({ places: [{ kind: 'radius', latitude: 59.3, longitude: 18.1, km: 10 }] }),
        'place_radius: places',
      ],
      [aimed({ places: [{ kind: 'platform', id: 'US', label: '' }] }), 'id_invalid: places'],
      [aimed({ excludedPlaces: targeting.places }), 'place_excluded: excludedPlaces'],
      [aimed({ languages: ['es'] }), spec],
      [aimed({ languages: [] }), spec],
      ...['da', 'no', 'nb', 'nn', 'da-DK', 'xx'].map(
        (tag): Effect => [aimed({ languages: ['en', tag] }), 'not_supported: languages'],
      ),
      [aimed({ ageMin: 25 }), spec],
      [aimed({ ageMin: 35 }), mode],
      [aimed({ ageMax: 54 }), mode],
      [aimed({ ageMin: 20 }), 'age_range: ageMin'],
      [aimed({ ageMin: 13 }), 'age_range: ageMin'],
      [aimed({ ageMax: 65 }), 'age_range: ageMax'],
      // What TikTok does without being asked.
      [aimed({ ageMin: 18 }), []],
      [aimed({ gender: 'female' }), mode],
      [aimed({ gender: 'other' }), 'not_supported: gender'],
      [aimed({ targets: [target('interest')] }), mode],
      [aimed({ targets: [target('audience')] }), mode],
      [aimed({ targets: [target('audience', 'x')] }), 'id_invalid: targets'],
      ...['industry', 'job_function', 'seniority', 'firm_size'].map(
        (facet): Effect => [aimed({ targets: [target(facet)] }), 'not_supported: targets'],
      ),
    ],
    categories: [
      ...['housing', 'employment', 'credit'].map(
        (category): Effect => [{ categories: [category] }, mode],
      ),
      [{ categories: ['political'] }, 'political_not_allowed: categories'],
      [{ categories: ['gambling'] }, 'not_supported: categories'],
      [
        { categories: ['housing'], ...aimed({ gender: 'female' }) },
        'restricted_targeting: targeting',
      ],
    ],
    requestId: [
      [{ requestId: 'fedcba9876543210fedcba9876543210' }, ['request_id']],
      [{ requestId: '' }, 'id_invalid: requestId'],
    ],
  };
  const rows = Object.values(effects).flat();

  it.each(rows)('%j: %j', (changes, effect) => {
    if (typeof effect === 'string') {
      const [code, field] = effect.split(': ') as [Refusal, string];
      refused(changes, code, field);
      return;
    }
    const [before, after] = [bodyOf(), bodyOf(changes)];
    const names = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    const changed = names.filter((n) => JSON.stringify(before[n]) !== JSON.stringify(after[n]));
    expect(changed.sort()).toEqual(effect);
  });
});

describe('the request', () => {
  const variants: Changes[] = [
    {},
    { goal: 'leads' },
    { goal: 'leads', bid: cost },
    { goal: 'sales', bid: click },
    { status: 'paused', categories: ['employment'] },
    aimed({ ageMin: 35, gender: 'male', targets: [target('interest'), target('audience')] }),
    { startDay: '2026-12-01', endDay: '2027-01-05' },
  ];

  it('always has the end, only TikTok as its place, and no budget', () => {
    for (const variant of variants) {
      const body = bodyOf(variant);
      expect(body).toMatchObject({
        schedule_type: 'SCHEDULE_START_END',
        schedule_end_time: expect.stringMatching(/^2027-0[12]-\d\d 04:59:59$/),
        placement_type: 'PLACEMENT_TYPE_NORMAL',
        placements: ['PLACEMENT_TIKTOK'],
      });
      expect(Object.keys(body).filter((key) => key.includes('budget'))).toEqual([]);
    }
  });

  it('never has a field of the other targeting mode', () => {
    for (const variant of variants) {
      const { targeting_optimization_mode, targeting_spec, ...rest } = bodyOf(variant);
      const automatic = targeting_optimization_mode === 'AUTOMATIC';
      expect('spc_audience_age' in targeting_spec).toBe(automatic);
      expect('suggestion_audience_enabled' in rest).toBe(automatic);
      const own = ['age_groups', 'gender'].filter((key) => key in targeting_spec);
      expect(own).toEqual(automatic ? [] : ['age_groups', 'gender']);
    }
  });

  it('is the same for the same requestId', () => {
    expect(build()).toEqual(build());
  });

  it('needs the account, a name TikTok takes and a clock', () => {
    const wrong = (changes: Partial<WireContext>) => () => build({}, { ...ctx, ...changes });
    expectRefusal(wrong({ accountId: 'act_1' }), 'id_invalid', 'accountId');
    expectRefusal(wrong({ timeZone: '' }), 'day_invalid', 'timeZone');
    refused({ campaignId: 'c1' }, 'id_invalid', 'campaignId');
    refused({ name: 'Spring' }, 'marker_missing', 'name');
    refused({ marker: '' }, 'marker_missing', 'marker');
    refused({ name: 'Spring \u{1F337} [mk12345678]' }, 'emoji', 'name');
    refused({ name: `${'x'.repeat(500)} [mk12345678]` }, 'too_long', 'name');
  });
});

describe('the answer', () => {
  const made = {
    adgroup_id: '7300000000000000005',
    operation_status: 'ENABLE',
    schedule_type: 'SCHEDULE_START_END',
    schedule_end_time: '2027-02-11 04:59:59',
    bid_type: 'BID_TYPE_NO_BID',
    targeting_optimization_mode: 'AUTOMATIC',
  };
  const parse = (data: object, changes: Changes = {}) =>
    createAdGroup.parse(ctx, { ...input, ...changes } as CreateAdGroupInput, {
      status: 200,
      headers: {},
      body: bytesOf(JSON.stringify({ code: 0, data })),
    });
  const success = { ok: true, value: { id: made.adgroup_id } };
  const differs = {
    ok: false,
    error: {
      class: 'unknown',
      code: 'answer_differs',
      message: `TikTok made ad group ${made.adgroup_id} with another status, end, bid or targeting mode than asked`,
      retryAfterMs: null,
      field: null,
      outcome: 'unknown',
    },
  };
  const priced = { ...made, bid_type: 'BID_TYPE_CUSTOM' };

  it('is success with the id and nothing that differs', () => {
    expect(parse(made)).toEqual(success);
    expect(parse({ adgroup_id: made.adgroup_id })).toEqual(success);
    expect(parse({ ...priced, bid_price: 1.5 }, { bid: click })).toEqual(success);
    expect(parse({ ...priced, conversion_bid_price: '12.00' }, { bid: cost })).toEqual(success);
    // A price that was not sent may come back as none: null or 0.
    for (const none of [null, 0, '0.00']) {
      expect(parse({ ...made, bid_price: none, conversion_bid_price: none })).toEqual(success);
    }
  });

  it.each<[string, object, Changes?]>([
    ['another status', { ...made, operation_status: 'DISABLE' }],
    ['a running one asked for stopped', made, { status: 'paused' }],
    ['another schedule type', { ...made, schedule_type: 'SCHEDULE_FROM_NOW' }],
    ['a later end', { ...made, schedule_end_time: '2027-02-12 04:59:59' }],
    ['no end', { ...made, schedule_end_time: null }],
    ['another bid type', priced],
    ['a bid that is gone', { ...made, bid_price: 0 }, { bid: click }],
    ['another price of a click', { ...priced, bid_price: 15 }, { bid: click }],
    ['a price of 0', { ...priced, bid_price: 0 }, { bid: click }],
    ['a price that was not asked', { ...made, bid_price: 1.5 }],
    ['another cost of a result', { ...priced, conversion_bid_price: 120 }, { bid: cost }],
    ['another targeting mode', made, { categories: ['housing'] }],
  ])('is unknown with %s', (_what, data, changes) => {
    expect(parse(data, changes)).toEqual(differs);
  });

  it('is unknown without the id', () => {
    for (const adgroup_id of [undefined, null, '', '0', 0, 'x', 7.5, []]) {
      const answer = parse({ ...made, adgroup_id });
      expect(answer).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
    }
  });
});
