// @vitest-environment node
// The speaker of Meta against changes that cost money when they are wrong: amounts, the last day and the
// id they are sent to, for many generated inputs; and what it refuses to take for one of ours.
import type { WireRequest, WireResponse } from '@erp/ads-wire-meta';
import { describe, expect, it } from 'vitest';
import { type AnyOperation, allOperations } from './fixtures.ts';
import { type Json, metaSpeaker } from './speaker.ts';
import { checkSpeaker, lookOf } from './speaker-check.ts';

const base = {
  accountId: '1001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: '3001',
  now: '2026-12-22T12:00:00.000Z',
};
type Context = typeof base;
type Input = Record<string, unknown>;
type Build = (name: string, ctx: Context, input: Input) => WireRequest;

const operationOf = (name: string): AnyOperation => {
  const found = allOperations.get(name);
  if (!found) throw new Error(`${name} is no operation`);
  return found;
};
const build: Build = (name, ctx, input) => operationOf(name).build(ctx, input);
const hear = (request: WireRequest, ctx: Context = base) =>
  metaSpeaker(lookOf(ctx)).hear(request, { asPage: null });
const jsonOf = ({ body }: WireResponse) => JSON.parse(new TextDecoder().decode(body));

/** Numbers below `most`, the same ones in every run (mulberry32). */
function seeded(seed: number): (most: number) => number {
  let state = seed;
  return (most) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * most);
  };
}

/** `unit`: the smallest amount of Meta in our minor units. */
const MONEY = [
  { currency: 'USD', currencyDigits: 2, unit: 1 },
  { currency: 'JPY', currencyDigits: 0, unit: 1 },
  { currency: 'TWD', currencyDigits: 2, unit: 100 },
  { currency: 'BHD', currencyDigits: 3, unit: 10 },
];
/** With the days of 2027 on which the clock changes; in Santiago it does so at midnight. */
const ZONES = [
  { timeZone: 'America/New_York', changes: ['2027-03-14', '2027-11-07'] },
  { timeZone: 'Europe/Berlin', changes: ['2027-03-28', '2027-10-31'] },
  { timeZone: 'America/Santiago', changes: ['2027-04-03', '2027-09-04'] },
];
const dayAfter = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

interface Case {
  name: 'setBudget' | 'setAccountCap' | 'setEndDay';
  ctx: Context;
  unit: number;
  input: Input;
  /** What Meta gets to know of it. */
  heard: Json;
}

function generated(count: number): Case[] {
  const next = seeded(20270131);
  const pick = <T>(list: readonly T[]) => list[next(list.length)] as T;
  return Array.from({ length: count }, (_none, index) => {
    const { unit, ...money } = pick(MONEY);
    const { timeZone, changes } = pick(ZONES);
    const at = { ctx: { ...base, ...money, timeZone }, unit };
    const id = String(4000 + next(1000));
    const adGroupId = String(5000 + next(1000));
    if (index % 3 === 0) {
      const dailyMinor = unit + next(pick([500, 100_000, 50_000_000]));
      const heard = { id, dailyMinor: dailyMinor - (dailyMinor % unit) };
      return { ...at, name: 'setBudget', input: { kind: 'campaign', id, dailyMinor }, heard };
    }
    if (index % 3 === 1) {
      const moreMinor = next(pick([20, 100_000, 50_000_000]));
      const spentMinor = next(pick([20, 9_000_000]));
      const sum = moreMinor + spentMinor;
      const heard = { moreMinor: Math.max(sum - (sum % unit), unit), spentMinor: 0 };
      return { ...at, name: 'setAccountCap', input: { moreMinor, spentMinor }, heard };
    }
    // Every other end lies within a day of a change of the clocks.
    const near = next(2) === 0;
    const endDay = near ? dayAfter(pick(changes), next(3) - 1) : dayAfter('2027-01-01', next(720));
    const input = { campaignId: id, adGroupIds: [adGroupId], endDay };
    return { ...at, name: 'setEndDay', input, heard: { adGroupIds: [adGroupId], endDay } };
  });
}

/** The cases that are not heard as they should be, or not under the id they are about. */
function wrongIn(cases: readonly Case[], from: Build): Case[] {
  return cases.filter(({ name, ctx, input, heard }) => {
    try {
      const got = hear(from(name, ctx, input), ctx);
      expect(got).toEqual({
        operation: name,
        accountId: '1001',
        managerId: null,
        asPage: null,
        objectIds: name === 'setAccountCap' ? [] : [input.id ?? (input.adGroupIds as string[])[0]],
        input: heard,
      });
      return false;
    } catch {
      return true;
    }
  });
}

describe('300 generated changes', () => {
  const cases = generated(300);
  const of = (name: Case['name']) => cases.filter((one) => one.name === name);

  it('are heard as what was meant, rounded down to the unit of Meta', () => {
    expect(wrongIn(cases, build)).toEqual([]);
    // Each currency and each zone is among them, and amounts that had to be rounded.
    expect(new Set(of('setBudget').map(({ ctx }) => ctx.currency)).size).toBe(4);
    expect(new Set(of('setAccountCap').map(({ ctx }) => ctx.currency)).size).toBe(4);
    for (const { timeZone, changes } of ZONES) {
      const ends = of('setEndDay').filter(({ ctx }) => ctx.timeZone === timeZone);
      const days = ends.map(({ input }) => input.endDay);
      expect(days).toEqual(expect.arrayContaining(changes));
    }
    const rounded = of('setBudget').filter(
      ({ input, heard }) => (heard as Input).dailyMinor !== input.dailyMinor,
    );
    expect(rounded.length).toBeGreaterThan(20);
  });
  it('show a budget or a limit in the wrong unit, wherever the unit is another one', () => {
    // Taken for a currency with our own decimals.
    const wrongUnit: Build = (name, ctx, input) =>
      build(name, { ...ctx, currency: 'USD', currencyDigits: 2 }, input);
    for (const name of ['setBudget', 'setAccountCap'] as const) {
      const wrong = wrongIn(of(name), wrongUnit);
      const other = of(name).filter(({ ctx }) => ctx.currency !== 'USD');
      expect(other.length).toBeGreaterThan(50);
      if (name === 'setBudget') {
        // Yen have no decimals on either side, so for a budget the two units are the same.
        expect(wrong).toEqual(other.filter(({ ctx }) => ctx.currency !== 'JPY'));
      } else expect(wrong).toEqual(other);
    }
    // The limit is set in whole units and read in cents: the two must not be mixed up.
    const inCents: Build = (name, ctx, input) => {
      const { moreMinor, spentMinor } = input as { moreMinor: number; spentMinor: number };
      const request = build(name, ctx, input);
      return { ...request, body: JSON.stringify({ spend_cap: `${moreMinor + spentMinor}` }) };
    };
    const cents = of('setAccountCap').filter(({ ctx }) => ctx.currency !== 'JPY');
    expect(wrongIn(cents, inCents)).toEqual(cents);
  });
  it('show a limit that forgets what is spent', () => {
    const forgets: Build = (name, ctx, input) => build(name, ctx, { ...input, spentMinor: 0 });
    const counts = of('setAccountCap').filter(
      ({ input, unit }) => (input.spentMinor as number) >= 2 * unit,
    );
    expect(counts.length).toBeGreaterThan(50);
    expect(wrongIn(counts, forgets)).toEqual(counts);
  });
  it('show a swapped id of an ad set, and an end one day later', () => {
    const ends = of('setEndDay');
    const swapped: Build = (name, ctx, input) =>
      build(name, ctx, { ...input, adGroupIds: [input.campaignId] });
    expect(wrongIn(ends, swapped)).toEqual(ends);
    const later: Build = (name, ctx, input) =>
      build(name, ctx, { ...input, endDay: dayAfter(input.endDay as string, 1) });
    expect(wrongIn(ends, later)).toEqual(ends);
  });
});

describe('the check finds a wire that', () => {
  /** Changes the body before it is sent. */
  const sending = (name: string, change: (body: Record<string, Json>) => object) => {
    const real = operationOf(name);
    const faulty: AnyOperation = {
      ...real,
      build(ctx, input) {
        const request = real.build(ctx, input);
        return { ...request, body: JSON.stringify(change(JSON.parse(String(request.body)))) };
      },
    };
    return checkSpeaker(metaSpeaker, new Map([[name, faulty]])).join('\n');
  };
  const taking = (name: string, change: (input: Input) => Input) => {
    const real = operationOf(name);
    const faulty: AnyOperation = { ...real, build: (ctx, input) => real.build(ctx, change(input)) };
    return checkSpeaker(metaSpeaker, new Map([[name, faulty]])).join('\n');
  };

  it('makes an ad set or an ad below another object, or for another Page', () => {
    expect(taking('createAdGroup', (input) => ({ ...input, campaignId: '5001' }))).toContain(
      '"campaignId" is heard as "5001", not as "4001"',
    );
    expect(
      taking('createAd', ({ adGroupId, campaignId, ...input }) => ({
        ...input,
        adGroupId: campaignId,
        campaignId: adGroupId,
      })),
    ).toContain('"adGroupId" is heard as "4001", not as "5001"');
    const page = sending('createAdGroup', (body) => ({
      ...body,
      ...(body.promoted_object ? { promoted_object: { page_id: '3002' } } : {}),
    }));
    expect(page).toContain('the id 3002 is heard, which is not in the input');
  });
  it('names an id of ours as the Page, where the Page belongs', () => {
    // Each of these ids stands in the input or the context, so only its place tells that it is wrong.
    const forAd = (id: string) =>
      sending('createAd', ({ creative, ...body }) => {
        const text = JSON.stringify(creative).replace(/"page_id":"\d+"/, `"page_id":"${id}"`);
        return { ...body, creative: JSON.parse(text) };
      });
    expect(forAd('1001')).toContain('the ids are heard as ["5001","1001"], not as ["5001","3001"]');
    expect(forAd('5001')).toContain('the ids are heard as ["5001","5001"], not as ["5001","3001"]');
    const forAdSet = sending('createAdGroup', (body) => ({
      ...body,
      ...(body.promoted_object ? { promoted_object: { page_id: '4001' } } : {}),
    }));
    expect(forAdSet).toContain('the ids are heard as ["4001","4001"], not as ["4001","3001"]');
  });
  it('sends a bid times 1,000, the budget in another unit, or no strategy with a cap', () => {
    const bid = sending('createAdGroup', ({ bid_amount, ...body }) => ({
      ...body,
      ...(bid_amount ? { bid_amount: Number(bid_amount) * 1000 } : {}),
    }));
    expect(bid).toContain('build-bid-cap.json: "bid" is heard as {"maxClickMinor":300000}');
    const whole = sending('createCampaign', (body) => ({ ...body, daily_budget: 60000 }));
    expect(whole).toContain('build-whole-unit.json: "dailyMinor" is heard as 6000000');
    const strategy = sending('createCampaign', (body) => ({
      ...body,
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    }));
    expect(strategy).toContain('build-bid-cap.json: "bid" is heard as');
    expect(strategy).toContain('build-target-cost.json: "bid" is heard as');
  });
  it('makes a campaign that runs at once, or calls that are leads', () => {
    const active = sending('createCampaign', (body) => ({ ...body, status: 'ACTIVE' }));
    expect(active).toContain('"status" is heard as "active", not as "paused"');
    const calls = taking('createAdGroup', (input) =>
      input.goal === 'calls' ? { ...input, goal: 'leads' } : input,
    );
    expect(calls).toContain('build-calls.json: "goal" is heard as "leads", not as "calls"');
  });
});

describe('a picture', () => {
  const file = { mime: 'image/jpeg', url: null, uploadUrl: null };
  const upload = (name: string, bytes: Uint8Array) =>
    build('uploadImage', base, { ...file, name, bytes });

  it('of the largest size, with a name of 100 characters, passes', () => {
    const bytes = new Uint8Array(4_718_000).fill(255);
    const name = `${'x'.repeat(96)}.jpg`;
    const request = upload(name, bytes);
    expect(new TextEncoder().encode(String(request.body)).length).toBeLessThanOrEqual(6_291_456);
    const { input } = hear(request);
    expect(input).toMatchObject({ name, mime: 'image/jpeg' });
    const { $bytes } = (input as { bytes: { $bytes: string } }).bytes;
    expect(Buffer.from($bytes, 'base64').equals(bytes)).toBe(true);
  });
  it('is refused with a body of one byte more than the largest', () => {
    const request = upload('a.jpg', new Uint8Array([1, 2, 3]));
    const bodyOf = (length: number) => {
      const { length: rest } = JSON.stringify({ name: 'a.jpg', bytes: '' });
      return JSON.stringify({ name: 'a.jpg', bytes: 'A'.repeat(length - rest) });
    };
    // At the largest size only the text itself is wrong: its length is no multiple of four.
    expect(() => hear({ ...request, body: bodyOf(6_291_456) })).toThrow('no base64');
    const over = bodyOf(6_291_457);
    expect(() => hear({ ...request, body: over })).toThrow('a body of 6291457 bytes');
    const asBytes = new TextEncoder().encode(over);
    expect(() => hear({ ...request, body: asBytes })).toThrow('a body of 6291457 bytes');
  });
  it('comes through byte by byte, with each filling, and the wire reads its hash', () => {
    for (const length of [255, 256, 257, 1024]) {
      const bytes = Uint8Array.from({ length }, (_none, index) => (index * 167 + 13) % 256);
      const input = { ...file, name: 'Frühling', bytes };
      const heard = hear(build('uploadImage', base, input));
      expect(heard.input).toEqual({
        ...file,
        name: 'Frühling.jpg',
        bytes: { $bytes: Buffer.from(bytes).toString('base64') },
      });
      const value = { id: '0a1b2c3d4e5f60718293a4b5c6d7e8f9' };
      const response = metaSpeaker(lookOf(base)).say(heard, { ok: true, value });
      expect(operationOf('uploadImage').parse(base, input, response)).toEqual({ ok: true, value });
    }
  });
});

const targeting = {
  places: [{ kind: 'platform', id: 'country:US', label: 'United States' }],
  excludedPlaces: [],
  languages: [],
  ageMin: null,
  ageMax: null,
  gender: 'all',
  targets: [],
};
const shared = { name: 'Spring [k3x9m2p7q4wd]', marker: 'k3x9m2p7q4wd', requestId: 'a1' };
const noCap = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null };
const dates = { startDay: '2027-01-04', endDay: '2027-01-31' };
const campaign = build('createCampaign', base, {
  ...{ ...shared, ...dates, kind: 'feed', goal: 'leads', status: 'paused', dailyMinor: 2500 },
  ...{ bid: noCap, targeting, categories: ['housing'], negativeKeywords: [], localServices: false },
});
const adGroupInput = {
  ...{ ...shared, ...dates, campaignId: '4001', status: 'active', campaignKind: 'feed' },
  ...{ goal: 'visits', dailyMinor: null, bid: { ...noCap, maxClickMinor: 300 }, categories: [] },
  targeting: { ...targeting, ageMin: 25 },
};
const adGroup = build('createAdGroup', base, adGroupInput);
const media = { platformId: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', ratio: '1:1' };
const adInput = {
  ...{ ...shared, campaignId: '4001', adGroupId: '5001', status: 'active', campaignKind: 'feed' },
  ...{ finalUrl: 'https://example.com/l/a', businessName: 'Example', headlines: ['Coffee'] },
  ...{ longHeadlines: [], descriptions: [], primaryTexts: ['Open'], paths: [], logos: [] },
  ...{ callToAction: 'learn_more', images: [media], videos: [], productIds: [] },
  ...{ leadFormId: null, phone: null },
};
const ad = build('createAd', base, adInput);
const form = build('createAd', base, { ...adInput, leadFormId: '9001' });
const call = build('createAd', base, { ...adInput, phone: '+12125550123' });
const budget = build('setBudget', base, { kind: 'campaign', id: '4001', dailyMinor: 2000 });
const end = build('setEndDay', base, {
  campaignId: '1',
  adGroupIds: ['5001'],
  endDay: '2027-01-31',
});
const cap = build('setAccountCap', base, { moreMinor: 1350, spentMinor: 1000 });
const image = build('uploadImage', base, {
  ...{ name: 'a.jpg', mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]), url: null },
  uploadUrl: null,
});
const video = build('uploadVideo', base, { name: 'Spring', url: 'https://example.com/a.mp4' });

/** The request with its body changed as text, so that a member deep inside can be reached. */
const but = (from: WireRequest, what: string | RegExp, by: string): WireRequest => {
  const body = String(from.body).replace(what, by);
  if (body === from.body) throw new Error(`${what} is not in the body`);
  return { ...from, body };
};
const withBody = (from: WireRequest, body: object): WireRequest => ({
  ...from,
  body: JSON.stringify(body),
});
const headed = (from: WireRequest, key: string | null): WireRequest => {
  const { 'x-client-idempotent-key': _key, ...headers } = from.headers;
  const own: Record<string, string> = key === null ? {} : { 'x-client-idempotent-key': key };
  return { ...from, headers: { ...headers, ...own } };
};

describe('a request that is not what was meant', () => {
  const OUT = '{"enroll_status":"OPT_OUT"}';
  it.each<[string, RegExp, WireRequest]>([
    [
      'no strategy, so that Meta takes the one with a cap',
      /bid_strategy/,
      but(campaign, /"bid_strategy":"\w+",/, ''),
    ],
    ['a strategy nobody knows', /bid_strategy is/, but(campaign, 'WITHOUT_CAP', 'WITH_MIN_ROAS')],
    ['budgets that ad sets share', /share/, but(campaign, '_enabled":0', '_enabled":1')],
    [
      'a category without its country',
      /category_country/,
      but(campaign, /,"special_ad_category_country":\["US"\]/, ''),
    ],
    ['a country without a category', /category_country/, but(campaign, '["HOUSING"]', '["NONE"]')],
    ['the old name of a category', /CREDIT/, but(campaign, 'HOUSING', 'CREDIT')],
    [
      'a day on a campaign',
      /stop_time/,
      but(campaign, '{', '{"stop_time":"2027-01-31T23:59:59-0500",'),
    ],
    ['an old objective', /objective is/, but(campaign, 'OUTCOME_LEADS', 'LEAD_GENERATION')],
    ['a budget as text', /daily_budget/, but(campaign, ':2500', ':"2500"')],
    ['a name without its marker', /marker/, but(campaign, ' [k3x9m2p7q4wd]', '')],
    ['a marker that is not at the end', /marker/, but(campaign, '7q4wd]', '7q4wd] copy')],
    ['no key against repeats', /idempotent-key is missing/, headed(campaign, null)],
    ['a malformed key', /malformed/, headed(campaign, 'a b')],
    ['a goal Meta does not have', /goal/, but(adGroup, 'LINK_CLICKS', 'LEAD_GENERATION')],
    [
      'a Page for visits',
      /promoted_object/,
      but(adGroup, '{', '{"promoted_object":{"page_id":"3001"},'),
    ],
    ['no end', /end_time is missing/, but(adGroup, /"end_time":"[^"]+",/, '')],
    ['the end 0, which is no end', /end_time/, but(adGroup, /"end_time":"[^"]+"/, '"end_time":0')],
    [
      'a start that is not the first second',
      /first second/,
      but(adGroup, 'T00:00:00', 'T00:00:01'),
    ],
    ['a wider audience', /widen/, but(adGroup, '"advantage_audience":0', '"advantage_audience":1')],
    [
      'no word on a wider audience',
      /automation is missing/,
      but(adGroup, /,"targeting_automation":\{[^}]*\}/, ''),
    ],
    [
      'people of unknown age beside a limit',
      /user_age_unknown/,
      but(adGroup, '"user_age_unknown":false,', ''),
    ],
    [
      'a kind of place that is no longer taken',
      /location_types/,
      but(adGroup, '"countries"', '"location_types":["home"],"countries"'),
    ],
    ['no place at all', /without a place/, but(adGroup, '"countries":["US"]', '')],
    ['a place that is left out wrongly', /no list/, but(adGroup, '["US"]', '[]')],
    [
      'a language without a known number',
      /language is 51/,
      but(adGroup, '"age_min"', '"locales":[51],"age_min"'),
    ],
    [
      'a radius in miles',
      /kilometres/,
      but(
        adGroup,
        '"countries":["US"]',
        '"custom_locations":[{"latitude":1,"longitude":1,"radius":25,"distance_unit":"mile"}]',
      ),
    ],
    [
      'a switch of Meta that stays on',
      /inline_comment is missing/,
      but(ad, `"inline_comment":${OUT},`, ''),
    ],
    [
      'a switch that is on',
      /music_generation is not/,
      but(
        ad,
        '"music_generation":{"enroll_status":"OPT_OUT"',
        '"music_generation":{"enroll_status":"OPT_IN"',
      ),
    ],
    ['a switch Meta does not know', /imagetemplate/, but(ad, 'image_templates', 'imagetemplate')],
    [
      'no word on other advertisers',
      /contextual_multi_ads/,
      but(ad, `"contextual_multi_ads":${OUT},`, ''),
    ],
    ['a way to the shop', /shop/, but(ad, 'WEBSITE_AND_SHOP_OPT_OUT', 'WEBSITE_AND_SHOP')],
    [
      'no description, so that Meta takes one',
      /description is missing/,
      but(ad, '"description":" ",', ''),
    ],
    [
      'two different links',
      /two different/,
      but(ad, '"link":"https://example.com/l/a"', '"link":"https://example.com/l/b"'),
    ],
    [
      'a form with a link of ours',
      /another link/,
      but(form, 'https://fb.me/', 'https://example.com/'),
    ],
    ['a button that no form takes', /shop_now with a form/, but(form, 'LEARN_MORE', 'SHOP_NOW')],
    ['a phone behind another button', /to call/, but(call, 'CALL_NOW', 'LEARN_MORE')],
    ['a button to call without a phone', /to call/, but(ad, 'LEARN_MORE', 'CALL_NOW')],
    [
      'two changes at once',
      /daily_budget is not known/,
      withBody(budget, { daily_budget: 2000, status: 'ACTIVE' }),
    ],
    ['a budget with a fraction', /whole number/, withBody(budget, { daily_budget: 20.5 })],
    ['a budget of nothing', /an amount of 0/, withBody(budget, { daily_budget: 0 })],
    [
      'a member that Meta does not have',
      /nothing is known.*"day_budget"/,
      withBody(budget, { day_budget: 2000 }),
    ],
    ['a key on a change, which Meta ignores', /not known/, headed(budget, 'a1')],
    ['deleting, which takes the figures along', /DELETED/, withBody(budget, { status: 'DELETED' })],
    [
      'a strategy with a cap on a campaign',
      /BID_CAP/,
      withBody(budget, { bid_strategy: 'LOWEST_COST_WITH_BID_CAP' }),
    ],
    ['an end one second early', /last second/, but(end, '23:59:59', '23:59:58')],
    ['an end at midnight', /last second/, but(end, 'T23:59:59', 'T00:00:00')],
    ['an end with the offset of summer', /no time in/, but(end, '-0500', '-0400')],
    ['an end in UTC', /no time in/, but(end, '-0500', '+0000')],
    ['an end without an offset', /no time/, but(end, '-0500', '')],
    ['a day no month has', /no time/, but(end, '01-31', '02-30')],
    ['a limit of 0, which is none', /an amount of 0/, but(cap, '23.50', '0.00')],
    ['a limit as a number', /spend_cap is 23.5/, but(cap, '"23.50"', '23.50')],
    ['a limit with three decimals', /spend_cap/, but(cap, '23.50', '23.500')],
    ['a limit that starts again', /not known/, but(cap, '{', '{"spend_cap_action":"reset",')],
    ['a picture without an ending', /ending/, but(image, 'a.jpg', 'a')],
    ['a picture that is neither JPEG nor PNG', /gif/, but(image, 'a.jpg', 'a.gif')],
    ['bytes that are no base64', /base64/, but(image, 'AQID', 'AQI_')],
    [
      'a picture by a link',
      /url is not known/,
      but(image, '"bytes"', '"url":"https://example.com/a","bytes"'),
    ],
    ['a video without a public link', /the link/, but(video, 'https:', 'file:')],
  ])('%s', (_what, why, request) => {
    expect(() => hear(request)).toThrow(why);
  });

  it('is told from the ones it is made of', () => {
    for (const one of [campaign, adGroup, ad, form, call, budget, end, cap, image, video]) {
      expect(() => hear(one)).not.toThrow();
    }
  });
  it('a limit with decimals of a currency that has none is refused', () => {
    const yen = { ...base, currency: 'JPY', currencyDigits: 0 };
    expect(() => hear(cap, yen)).toThrow('spend_cap is "23.50" in JPY');
  });
  it('an amount is not heard without its account, nor in a currency nobody knows', () => {
    const nobody = { account: () => null, owner: () => null, pageOf: () => null };
    const deaf = (request: WireRequest) => metaSpeaker(nobody).hear(request, { asPage: null });
    for (const one of [budget, end]) expect(() => deaf(one)).toThrow('nobody knows the account of');
    expect(() => deaf(cap)).toThrow('nobody knows the account of 1001');
    const status = withBody(budget, { status: 'PAUSED' });
    expect(deaf(status)).toMatchObject({
      accountId: null,
      input: { id: '4001', status: 'paused' },
    });
    expect(() => hear(budget, { ...base, currency: 'KWD' })).toThrow("Meta's unit of KWD");
  });
});

describe('what no fixture shows', () => {
  it('most conversions without a cap are heard as most clicks', () => {
    const bid = { ...noCap, strategy: 'max_conversions' };
    const request = build('setBid', base, { kind: 'campaign', id: '4001', bid });
    expect(hear(request).input).toEqual({ id: '4001', bid: noCap });
  });
  it('places of each kind come back in one order, and the Page stands among the ids', () => {
    const places = ['zip:US:00501', 'country:DE', 'city:US:2430536'].map((id) => ({
      kind: 'platform',
      id,
      label: id,
    }));
    const input = { ...adGroupInput, goal: 'leads', bid: noCap };
    const request = build('createAdGroup', base, {
      ...input,
      targeting: { ...adGroupInput.targeting, places },
    });
    const heard = hear(request);
    expect(heard.objectIds).toEqual(['4001', '3001']);
    expect(heard.input).toMatchObject({
      targeting: {
        places: [{ id: 'country:DE' }, { id: 'city:2430536' }, { id: 'zip:US:00501' }],
        ageMin: 25,
        ageMax: null,
      },
    });
  });
  it('a start on a day without midnight is its first second', () => {
    const timeZone = 'America/Santiago';
    const input = { ...adGroupInput, startDay: '2027-09-05', endDay: '2027-10-05' };
    const request = build('createAdGroup', { ...base, timeZone }, input);
    expect(String(request.body)).toContain('"start_time":"2027-09-05T01:00:00-0300"');
    expect(hear(request, { ...base, timeZone }).input).toMatchObject({ startDay: '2027-09-05' });
  });
  it('a change of another object, or an id that is none, cannot be said', () => {
    const speaker = metaSpeaker(lookOf(base));
    const say = (request: WireRequest, value: Json) =>
      speaker.say(hear(request), { ok: true, value });
    expect(jsonOf(say(budget, { id: '4001' }))).toEqual({ success: true });
    expect(() => say(budget, { id: '4002' })).toThrow('no way to say');
    expect(() => say(campaign, { id: '04001' })).toThrow('no way to say');
    expect(() => say(image, { id: '8001' })).toThrow('no way to say');
  });
  it('an error about a payor names the member it is about, as Meta does', () => {
    const response = metaSpeaker(lookOf(base)).say(hear(adGroup), {
      ok: false,
      code: '100/3858079',
    });
    expect(operationOf('createAdGroup').parse(base, adGroupInput, response)).toMatchObject({
      ok: false,
      error: { code: '100/3858079', field: 'dsa_payor' },
    });
  });
});
