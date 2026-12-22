// @vitest-environment node
// Q41.1016 and Q41.1017: what the fixtures of the two creates do not show: every row of the table of
// bids, the schedule at its edges, and every input that must be refused.
import { describe, expect, it } from 'vitest';
import { bidFields } from '../src/bids.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type {
  CreateAdGroupInput,
  CreateCampaignInput,
  WireBid,
  WireContext,
  WireResponse,
} from '../src/wire.ts';
import { BASE_CONTEXT, buildFixture, fixtureFile } from './fixtures.ts';

const { createAdGroup, createCampaign } = wire.operations;
const { input: CAMPAIGN } = buildFixture<CreateCampaignInput>(
  fixtureFile('createCampaign', 'build'),
);
const { input: AD_GROUP } = buildFixture<CreateAdGroupInput>(
  fixtureFile('createAdGroup', 'build-leads'),
);

/** What a row changes: members of the context, and members of the input, wrong ones too. */
type Change = [ctx: Partial<WireContext>, input: object];
const campaign = ([ctx, input]: Change) =>
  createCampaign.build({ ...BASE_CONTEXT, ...ctx }, { ...CAMPAIGN, ...input });
const adGroup = ([ctx, input]: Change) =>
  createAdGroup.build({ ...BASE_CONTEXT, ...ctx }, { ...AD_GROUP, ...input });
const bodyOf = (request: { body?: string | Uint8Array }) => JSON.parse(String(request.body));

const bid = (strategy: string, targetMinor: number | null, maxClickMinor: number | null) =>
  ({ strategy, targetMinor, maxClickMinor }) as WireBid;

/** Bids that must be refused, for both columns. */
const WRONG_BIDS: [string, WireBid][] = [
  ['a target cost without its target', bid('target_cost', null, null)],
  ['a target of zero', bid('target_cost', 0, null)],
  ['a target below zero', bid('target_cost', -1, null)],
  ['a target that is no whole number', bid('target_cost', 1.5, null)],
  ['a target that is not a number', bid('target_cost', Number.NaN, null)],
  ['a click limit of zero', bid('max_clicks', null, 0)],
  ['a click limit below zero', bid('max_clicks', null, -450)],
  ['a click limit outside the safe range', bid('max_clicks', null, 2 ** 53)],
  ['a click limit with max_conversions', bid('max_conversions', null, 450)],
  ['a click limit with a target cost', bid('target_cost', 625, 450)],
  ['a target with max_clicks', bid('max_clicks', 625, null)],
  ['a target beside a click limit', bid('max_clicks', 625, 450)],
  ['a target with max_conversions', bid('max_conversions', 625, null)],
  ['a target of zero with max_conversions', bid('max_conversions', 0, null)],
  ['a strategy nobody knows', bid('lowest_cost', null, null)],
];

describe('the bids', () => {
  it.each<[WireBid, string, string]>([
    [bid('max_clicks', null, null), 'MAX_LEAD CPM 0.00', 'MAX_CLICK CPM 0.00'],
    [bid('max_clicks', null, 450), 'NONE CPC 4.50', 'NONE CPC 4.50'],
    [bid('max_conversions', null, null), 'MAX_LEAD CPM 0.00', 'MAX_CLICK CPM 0.00'],
    [
      bid('target_cost', 625, null),
      'CAP_COST_AND_MAXIMIZE_LEADS CPM 6.25',
      'TARGET_COST_PER_CLICK CPC 6.25',
    ],
  ])('%j is "%s" for leads, else "%s"', (wanted, leads, other) => {
    const written = (column: 'leads' | 'other') => {
      const { optimizationTargetType, costType, unitCost } = bidFields(
        BASE_CONTEXT,
        wanted,
        column,
      );
      expect(unitCost.currencyCode).toBe('USD');
      return `${optimizationTargetType} ${costType} ${unitCost.amount}`;
    };
    expect([written('leads'), written('other')]).toEqual([leads, other]);
    for (const goal of ['leads', 'visits', 'calls', 'sales'] as const) {
      expect(bodyOf(adGroup([{}, { goal, bid: wanted }]))).toMatchObject({
        objectiveType: goal === 'leads' ? 'LEAD_GENERATION' : 'WEBSITE_VISIT',
        ...bidFields(BASE_CONTEXT, wanted, goal === 'leads' ? 'leads' : 'other'),
      });
    }
  });

  it.each(WRONG_BIDS)('refuses %s', (_, wrong) => {
    expect(() => bidFields(BASE_CONTEXT, wrong, 'leads')).toThrow(TypeError);
    expect(() => bidFields(BASE_CONTEXT, wrong, 'other')).toThrow(TypeError);
    expect(() => adGroup([{}, { bid: wrong }])).toThrow(TypeError);
  });
});

describe('the schedule', () => {
  // The clock of the base context stands at 2026-12-21T10:00Z.
  it.each<[string, Change, string, string]>([
    ['a start to come', [{}, {}], '2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z'],
    [
      'a start of today: now',
      [{}, { startDay: '2026-12-21' }],
      BASE_CONTEXT.now,
      '2027-02-01T00:00:00.000Z',
    ],
    [
      'a start long past: now',
      [{}, { startDay: '2020-01-01' }],
      BASE_CONTEXT.now,
      '2027-02-01T00:00:00.000Z',
    ],
    [
      'one day, the one that is running',
      [{}, { startDay: '2026-12-21', endDay: '2026-12-21' }],
      BASE_CONTEXT.now,
      '2026-12-22T00:00:00.000Z',
    ],
    [
      'the last millisecond of the last day',
      [{ now: '2026-12-31T23:59:59.999Z' }, { startDay: '2026-12-01', endDay: '2026-12-31' }],
      '2026-12-31T23:59:59.999Z',
      '2027-01-01T00:00:00.000Z',
    ],
    [
      'a leap day in an account of another zone',
      [{ timeZone: 'America/Los_Angeles' }, { startDay: '2028-02-28', endDay: '2028-02-28' }],
      '2028-02-28T00:00:00.000Z',
      '2028-02-29T00:00:00.000Z',
    ],
  ])('%s', (_, change, start, end) => {
    const wanted = { start: Date.parse(start), end: Date.parse(end) };
    expect(bodyOf(adGroup(change)).runSchedule).toStrictEqual(wanted);
    expect(bodyOf(campaign(change)).runSchedule).toStrictEqual({ start: wanted.start });
  });
});

/** Refused by both creates. */
const WRONG: [string, Change][] = [
  ['an end before the start', [{}, { endDay: '2026-12-31' }]],
  ['an end that is over', [{}, { startDay: '2026-12-01', endDay: '2026-12-20' }]],
  ['an end at this instant', [{ now: '2027-02-01T00:00:00.000Z' }, {}]],
  ['no end', [{}, { endDay: null }]],
  ['an end that is no day', [{}, { endDay: '2027-02-30' }]],
  ['an end with a time', [{}, { endDay: '2027-01-31T00:00:00Z' }]],
  ['no start', [{}, { startDay: '' }]],
  ['a clock that is no instant', [{ now: 'today' }, {}]],
  ['a clock without its zone', [{ now: '2026-12-21T10:00:00.000' }, {}]],
  ['a name without its marker', [{}, { name: 'Roofers' }]],
  ["a name with another's marker", [{}, { marker: 'ffff' }]],
  ['an account that is no number', [{ accountId: '1/../2' }, {}]],
];

describe('createCampaign', () => {
  it('sends a draft with its start and nothing about money', () => {
    expect(bodyOf(campaign([{}, {}]))).toStrictEqual({
      account: 'urn:li:sponsoredAccount:510000001',
      name: 'Spring [ab12]',
      runSchedule: { start: Date.parse('2027-01-01') },
      status: 'DRAFT',
    });
  });

  it.each<[string, Change]>([
    ...WRONG,
    ...['search', 'performance_max', 'demand_gen', 'product'].map((kind): [string, Change] => [
      `the kind ${kind}`,
      [{}, { kind }],
    ]),
    ['a daily budget', [{}, { dailyMinor: 1800 }]],
    ['a daily budget of zero', [{}, { dailyMinor: 0 }]],
    ['local services', [{}, { localServices: true }]],
    ['another status than paused', [{}, { status: 'active' }]],
  ])('refuses %s', (_, change) => {
    expect(() => campaign(change)).toThrow(TypeError);
  });
});

describe('createAdGroup', () => {
  it.each<[string, string]>([
    ['paused', 'DRAFT'],
    ['active', 'ACTIVE'],
  ])('sends %s as %s', (status, word) => {
    expect(bodyOf(adGroup([{}, { status }])).status).toBe(word);
  });

  it('has the locale of the first language, and all of them in the targeting', () => {
    const localed = (languages: string[]) => {
      const body = bodyOf(adGroup([{}, { targeting: { ...AD_GROUP.targeting, languages } }]));
      const groups: { or: Record<string, string[]> }[] = body.targetingCriteria.include.and;
      const reached = groups.flatMap(
        ({ or }) => or['urn:li:adTargetingFacet:interfaceLocales'] ?? [],
      );
      return [body.locale, reached];
    };
    const [de, en, fr] = ['de_DE', 'en_US', 'fr_FR'].map((word) => `urn:li:locale:${word}`);
    expect(localed(['de', 'fr'])).toStrictEqual([{ country: 'DE', language: 'de' }, [de, fr]]);
    expect(localed(['fr', 'de'])).toStrictEqual([{ country: 'FR', language: 'fr' }, [fr, de]]);
    expect(localed([])).toStrictEqual([{ country: 'US', language: 'en' }, [en]]);
  });

  it('always states the political intent', () => {
    const intent = (categories: string[]) => bodyOf(adGroup([{}, { categories }])).politicalIntent;
    expect(intent([])).toBe('NOT_POLITICAL');
    expect(intent(['housing', 'employment', 'credit'])).toBe('NOT_POLITICAL');
    expect(intent(['housing', 'political'])).toBe('POLITICAL');
  });

  it.each<[string, Change]>([
    ...WRONG,
    ...['search', 'performance_max', 'demand_gen', 'product'].map((kind): [string, Change] => [
      `the kind ${kind}`,
      [{}, { campaignKind: kind }],
    ]),
    ['no page', [{ identityId: null }, {}]],
    ['a page that is no number', [{ identityId: 'example' }, {}]],
    ['a campaign that is no number', [{}, { campaignId: 'urn:li:sponsoredCampaignGroup:1' }]],
    ...[null, undefined, 0, -1, 0.5, Number.NaN, 2 ** 53, '1800'].map(
      (dailyMinor): [string, Change] => [`the daily budget ${dailyMinor}`, [{}, { dailyMinor }]],
    ),
    ['the status removed', [{}, { status: 'removed' }]],
    ['a goal nobody knows', [{}, { goal: 'awareness' }]],
    ['no place', [{}, { targeting: { ...AD_GROUP.targeting, places: [] } }]],
    ['a category nobody knows', [{}, { categories: ['Housing'] }]],
    ['a category nobody knows beside a right one', [{}, { categories: ['political', 'x'] }]],
    [
      'an age limit for housing',
      [{}, { categories: ['housing'], targeting: { ...AD_GROUP.targeting, ageMin: 25 } }],
    ],
  ])('refuses %s', (_, change) => {
    expect(() => adGroup(change)).toThrow(TypeError);
  });
});

describe('the answers', () => {
  const answer = (status: number, headers: Record<string, string>): WireResponse => ({
    status,
    headers,
    body: new Uint8Array(),
  });
  const parses = [
    [
      'sponsoredCampaignGroup',
      (r: WireResponse) => createCampaign.parse(BASE_CONTEXT, CAMPAIGN, r),
    ],
    ['sponsoredCampaign', (r: WireResponse) => createAdGroup.parse(BASE_CONTEXT, AD_GROUP, r)],
  ] as const;

  it.each(parses)('of a %s: a bare number, a URN and an encoded URN', (kind, parse) => {
    for (const id of ['7', `urn:li:${kind}:7`, encodeURIComponent(`urn:li:${kind}:7`)]) {
      expect(parse(answer(201, { 'x-restli-id': id }))).toEqual({ ok: true, value: { id: '7' } });
    }
  });

  it.each(parses)('of a %s: it may exist when no id can be read', (_, parse) => {
    const unknown = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };
    const id = { 'x-restli-id': '7' };
    for (const response of [
      answer(201, {}),
      answer(201, { 'x-restli-id': 'urn:li:sponsoredAccount:7' }),
      answer(200, id),
      answer(204, id),
      answer(302, id),
    ]) {
      expect(parse(response)).toMatchObject(unknown);
    }
  });
});

describe('the notes', () => {
  it('are not confirmed, and name the order to start', () => {
    for (const name of ['createCampaign', 'createAdGroup']) {
      const { confirmed, note } = WIRE_NOTES[name] ?? {};
      expect(confirmed).toBe(false);
      expect(note).toContain(
        'setStatus active for the campaign, then for its ad groups, then for the ads',
      );
    }
    expect(WIRE_NOTES.createAdGroup?.note).toContain('A refusal is a 400 that creates nothing');
    // The page promises a total only under a pacing that the request does not ask for.
    expect(bodyOf(adGroup([{}, {}]))).not.toHaveProperty('pacingStrategy');
    expect(WIRE_NOTES.createAdGroup?.note).toContain('only under lifetime pacing');
  });
});
