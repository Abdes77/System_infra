// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { setAccountCap, setBid, setBudget, setEndDay, setStatus } from '../src/change.ts';
import { manager, operations } from '../src/registry.ts';
import type { WireAnswer, WireBid, WireContext, WireOperation, WireRequest } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { seeded } from './broken.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import type { AnyOperations } from './conformance/run.ts';
import { bid, bodyOf } from './create-inputs.ts';
import { fixtureFiles } from './fixture-files.ts';

type Input<O> = O extends WireOperation<infer I, unknown> ? I : never;

const MAX = Number.MAX_SAFE_INTEGER;
const BROKEN = [-1, -2_000, 0.5, 20.01, Number.NaN, Infinity, -Infinity, MAX + 1, 1e300];
/** What a caller without types could hand in. */
const NO_NUMBER = ['2000', '', null, undefined, [2_000], {}, true] as unknown as number[];

/** Our digits and Meta's: TWD has two with us and none at Meta, JOD three with us and two there. */
const CURRENCIES = [
  ['USD', 2, 2],
  ['JPY', 0, 0],
  ['HUF', 0, 0],
  ['TWD', 2, 0],
  ['JOD', 3, 2],
] as const;
const inCurrency = (currency: string, currencyDigits: number): WireContext => ({
  ...ctx,
  currency,
  currencyDigits,
});

describe('setStatus', () => {
  const build = (more: object) =>
    setStatus.build(ctx, {
      ...{ kind: 'campaign', id: '4001', parentId: null, status: 'paused' },
      ...more,
    } as Input<typeof setStatus>);

  it('status-archived: removed is ARCHIVED for a campaign, an ad set and an ad, never DELETED', () => {
    for (const kind of ['campaign', 'ad_group', 'ad']) {
      expect(bodyOf(build({ kind, status: 'removed' }))).toEqual({ status: 'ARCHIVED' });
      expect(bodyOf(build({ kind, status: 'active' }))).toEqual({ status: 'ACTIVE' });
      expect(bodyOf(build({ kind, status: 'paused' }))).toEqual({ status: 'PAUSED' });
    }
  });

  it.each([
    ['a keyword', { kind: 'keyword' }],
    ['a removed keyword', { kind: 'keyword', status: 'removed' }],
    ['a kind that does not exist', { kind: 'account' }],
    ['a status of Meta', { status: 'DELETED' }],
    ['a status by the name of a member', { status: 'constructor' }],
    ['no status', { status: undefined }],
    ['an id that is none', { id: 'act_1001' }],
    ['an empty id', { id: '' }],
  ])('status-archived: %s throws', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });
});

describe('setBudget', () => {
  const build = (at: WireContext, dailyMinor: number, kind: 'campaign' | 'ad_group' = 'campaign') =>
    setBudget.build(at, { kind, id: '4001', dailyMinor });

  // By hand from Meta's page of currencies: offset 100 for USD and JOD, 1 for JPY, HUF and TWD.
  it.each([
    ['USD', 2, 2_000, 2_000],
    ['USD', 2, 1, 1],
    ['USD', 2, 1_999, 1_999],
    ['JPY', 0, 1, 1],
    ['JPY', 0, 3_001, 3_001],
    ['HUF', 0, 4_501, 4_501],
    ['TWD', 2, 100, 1],
    ['TWD', 2, 199, 1],
    ['TWD', 2, 60_050, 600],
    ['TWD', 2, 60_099, 600],
    ['JOD', 3, 10, 1],
    ['JOD', 3, 12_345, 1_234],
    ['JOD', 3, 12_349, 1_234],
  ])('budget-units: %s with %i digits: %i goes out as %i', (currency, digits, asked, sent) => {
    const { url, body } = build(inCurrency(currency, digits), asked);
    expect(new URL(url).pathname).toBe('/v27.0/4001');
    expect(body).toBe(`{"daily_budget":${sent}}`);
  });

  it('budget-units: never more than was asked, and less by under one unit of Meta', () => {
    const pick = seeded(8);
    for (const [currency, ours, theirs] of CURRENCIES) {
      const at = inCurrency(currency, ours);
      const unit = 10 ** (ours - theirs);
      for (let n = 0; n < 500; n += 1) {
        const asked = unit + pick(10 ** (1 + pick(9)));
        const lost = asked - bodyOf(build(at, asked)).daily_budget * unit;
        expect(lost).toBeGreaterThanOrEqual(0);
        expect(lost).toBeLessThan(unit);
      }
    }
  });

  it('budget-zero: an amount that becomes 0 throws in every currency', () => {
    for (const [currency, ours, theirs] of CURRENCIES) {
      const at = inCurrency(currency, ours);
      const unit = 10 ** (ours - theirs);
      for (let asked = 0; asked < unit; asked += 1) {
        expect(() => build(at, asked)).toThrow(TypeError);
      }
      expect(bodyOf(build(at, unit))).toEqual({ daily_budget: 1 });
    }
  });

  it('budget-zero: a negative, broken or unsafe number throws, and so does an ad set', () => {
    for (const [currency, ours] of CURRENCIES) {
      for (const asked of [...BROKEN, ...NO_NUMBER]) {
        expect(() => build(inCurrency(currency, ours), asked)).toThrow(TypeError);
      }
    }
    expect(() => build(ctx, 2_000, 'ad_group')).toThrow(TypeError);
    expect(() => build(ctx, 2_000, 'ad' as 'ad_group')).toThrow(TypeError);
  });

  it('budget-zero: a currency Meta does not list throws', () => {
    expect(() => build(inCurrency('XXX', 2), 2_000)).toThrow(TypeError);
  });
});

describe('setEndDay', () => {
  const build = (more: Partial<Input<typeof setEndDay>>, at: Partial<WireContext> = {}) =>
    setEndDay.build(
      { ...ctx, ...at },
      { campaignId: '4001', adGroupIds: ['5001'], endDay: '2027-01-31', ...more },
    );

  it('end-day-one: none or two ad sets throw, in the answer too', () => {
    for (const adGroupIds of [[], ['5001', '5002'], ['5001', '5001'], [''], ['x']]) {
      expect(() => build({ adGroupIds })).toThrow(TypeError);
      const input = { campaignId: '4001', adGroupIds, endDay: '2027-01-31' };
      expect(errorOf(setEndDay.parse(ctx, input, respond({ success: true })))).toMatchObject(
        unreadable,
      );
    }
  });

  it.each([
    ['America/New_York', '2027-01-31', '2027-01-31T23:59:59-0500'],
    ['America/New_York', '2027-07-31', '2027-07-31T23:59:59-0400'],
    ['Asia/Tokyo', '2027-01-31', '2027-01-31T23:59:59+0900'],
    ['Asia/Kolkata', '2028-02-29', '2028-02-29T23:59:59+0530'],
  ])('end-day-one: in %s the end of %s is %s, on the ad set', (timeZone, endDay, end) => {
    const request = build({ endDay }, { timeZone });
    expect(new URL(request.url).pathname).toBe('/v27.0/5001');
    expect(bodyOf(request)).toEqual({ end_time: end });
  });

  it.each([
    ['empty', ''],
    ['0', '0'],
    ['the number 0', 0 as unknown as string],
    ['absent', undefined as unknown as string],
    ['null', null as unknown as string],
    ['30 February', '2027-02-30'],
    ['29 February of a common year', '2027-02-29'],
    ['a month 13', '2027-13-01'],
    ['an instant', '2027-01-31T00:00:00Z'],
    ['another way of writing', '31-01-2027'],
    ['yesterday', '2026-12-21'],
    ['long past', '1970-01-01'],
  ])('end-day-bad: %s throws', (_, endDay) => {
    expect(() => build({ endDay })).toThrow(TypeError);
  });

  it('end-day-bad: today can be the end until its last second, by the clock of the account', () => {
    const today = { endDay: '2026-12-22' };
    const end = '2026-12-22T23:59:59-0500';
    expect(bodyOf(build(today))).toEqual({ end_time: end });
    expect(bodyOf(build(today, { now: '2026-12-23T04:59:58.999Z' }))).toEqual({ end_time: end });
    expect(() => build(today, { now: '2026-12-23T04:59:59.000Z' })).toThrow(TypeError);
    // The same instant is already the 23rd in Tokyo.
    const now = '2026-12-22T15:00:00.000Z';
    expect(() => build(today, { now, timeZone: 'Asia/Tokyo' })).toThrow(TypeError);
  });

  it('end-day-bad: every end that goes out is a full instant after now', () => {
    const now = Date.parse(ctx.now);
    let sent = 0;
    for (let day = -40; day <= 400; day += 1) {
      const endDay = new Date(now + day * 86_400_000).toISOString().slice(0, 10);
      if (day < 0) expect(() => build({ endDay })).toThrow(TypeError);
      else {
        const end = bodyOf(build({ endDay })).end_time;
        expect(end).toMatch(/^\d{4}-\d\d-\d\dT23:59:59-0[45]00$/);
        expect(Date.parse(end.replace(/00$/, ':00'))).toBeGreaterThan(now);
        sent += 1;
      }
    }
    expect(sent).toBe(401);
  });
});

describe('setBid', () => {
  const build = (kind: 'campaign' | 'ad_group', wanted: WireBid, at: WireContext = ctx) =>
    setBid.build(at, { kind, id: '5001', bid: wanted });
  const target = (targetMinor: number | null) => bid({ strategy: 'target_cost', targetMinor });

  it('bid-change: a new amount on an ad set, 300 is 300 and never times 1,000', () => {
    expect(build('ad_group', bid({ maxClickMinor: 300 })).body).toBe('{"bid_amount":300}');
    expect(build('ad_group', target(1_800)).body).toBe('{"bid_amount":1800}');
    const capped = bid({ strategy: 'max_conversions', maxClickMinor: 301 });
    expect(build('ad_group', capped).body).toBe('{"bid_amount":301}');
  });

  it.each([
    ['JPY', 0, 301, 301],
    ['HUF', 0, 301, 301],
    ['TWD', 2, 1_250, 12],
    ['TWD', 2, 1_299, 12],
    ['JOD', 3, 309, 30],
  ])('bid-change: %s with %i digits: %i goes out as %i', (currency, digits, asked, sent) => {
    const at = inCurrency(currency, digits);
    expect(bodyOf(build('ad_group', bid({ maxClickMinor: asked }), at))).toEqual({
      bid_amount: sent,
    });
    expect(bodyOf(build('ad_group', target(asked), at))).toEqual({ bid_amount: sent });
  });

  it('bid-change: on a campaign only the cap is taken away', () => {
    for (const strategy of ['max_clicks', 'max_conversions'] as const) {
      const request = build('campaign', bid({ strategy }));
      expect(request.body).toBe('{"bid_strategy":"LOWEST_COST_WITHOUT_CAP"}');
    }
  });

  it.each<[string, 'campaign' | 'ad_group', WireBid]>([
    ['a cap on a campaign', 'campaign', bid({ maxClickMinor: 300 })],
    [
      'a cap for results on a campaign',
      'campaign',
      bid({ strategy: 'max_conversions', maxClickMinor: 300 }),
    ],
    ['a target on a campaign', 'campaign', target(1_800)],
    ['no cap on an ad set', 'ad_group', bid()],
    ['no cap for results on an ad set', 'ad_group', bid({ strategy: 'max_conversions' })],
    ['a target without its amount on an ad set', 'ad_group', target(null)],
    ['a target without its amount on a campaign', 'campaign', target(null)],
    ['a target and a cap', 'ad_group', { ...target(1_800), maxClickMinor: 300 }],
    ['clicks with a target', 'ad_group', bid({ targetMinor: 1_800 })],
    ['an ad', 'ad' as 'ad_group', bid({ maxClickMinor: 300 })],
    ['an ad without a cap', 'ad' as 'ad_group', bid()],
    ['a strategy Meta does not have', 'ad_group', bid({ strategy: 'manual' as 'max_clicks' })],
  ])('bid-change: %s throws', (_, kind, wanted) => {
    expect(() => build(kind, wanted)).toThrow(TypeError);
  });

  it('bid-change: an amount that is 0, becomes 0 or is broken throws', () => {
    for (const amount of [0, ...BROKEN, '300' as unknown as number]) {
      expect(() => build('ad_group', bid({ maxClickMinor: amount }))).toThrow(TypeError);
      expect(() => build('ad_group', target(amount))).toThrow(TypeError);
    }
    const twd = inCurrency('TWD', 2);
    expect(() => build('ad_group', bid({ maxClickMinor: 99 }), twd)).toThrow(TypeError);
  });
});

describe('setAccountCap', () => {
  const cap = (at: WireContext, spentMinor: number, moreMinor: number): string =>
    bodyOf(setAccountCap.build(at, { moreMinor, spentMinor })).spend_cap;

  it('cap-units: 1000 spent and 1350 more USD minor units are "23.50" on the account', () => {
    const { url, body } = setAccountCap.build(ctx, { moreMinor: 1_350, spentMinor: 1_000 });
    expect(new URL(url).pathname).toBe('/v27.0/act_1001');
    expect(body).toBe('{"spend_cap":"23.50"}');
  });

  // By hand from "Value specified in standard denomination of the currency, e.g. 23.50".
  it.each([
    ['USD', 2, 1, 0, '0.01'],
    ['USD', 2, 99, 1, '1.00'],
    ['USD', 2, 100_005, 5, '1000.10'],
    ['JPY', 0, 5_000, 3_001, '8001'],
    ['JPY', 0, 0, 1, '1'],
    ['HUF', 0, 123_456, 1, '123457'],
    ['TWD', 2, 32_000, 118_050, '1500'],
    ['TWD', 2, 32_000, 118_099, '1500'],
    ['TWD', 2, 32_000, 118_100, '1501'],
    ['JOD', 3, 1_230, 9, '1.23'],
    ['JOD', 3, 12_340, 1_005, '13.34'],
  ])(
    'cap-units: %s with %i digits: %i spent and %i more are %s',
    (code, digits, spent, more, sent) => {
      expect(cap(inCurrency(code, digits), spent, more)).toBe(sent);
    },
  );

  it('cap-units: the sum is rounded down, not its parts', () => {
    // 1.50 and 1.50 TWD are 3, not 1 and 1; 0.015 and 0.015 JOD are 0.03, not 0.01 and 0.01.
    expect(cap(inCurrency('TWD', 2), 150, 150)).toBe('3');
    expect(cap(inCurrency('JOD', 3), 15, 15)).toBe('0.03');
  });

  it('cap-units: never more than asked, and never under what Meta said was spent', () => {
    const pick = seeded(80);
    for (const [currency, ours, theirs] of CURRENCIES) {
      const at = inCurrency(currency, ours);
      const unit = 10 ** (ours - theirs);
      for (let n = 0; n < 500; n += 1) {
        // Meta counts the spending in its own unit.
        const spent = (1 + pick(1_000_000)) * unit;
        const more = pick(10 ** (1 + pick(8)));
        const text = cap(at, spent, more);
        expect(text).toMatch(theirs === 0 ? /^[1-9]\d*$/ : /^\d+\.\d\d$/);
        const sent = Number(text.replace('.', '')) * unit;
        expect(sent).toBeLessThanOrEqual(spent + more);
        expect(sent).toBeGreaterThan(spent + more - unit);
        expect(sent).toBeGreaterThanOrEqual(spent);
      }
    }
  });

  it('cap-never-zero: 0 and 0 is the smallest amount, 0.01 or 1', () => {
    const smallest = CURRENCIES.map(([code, digits]) => cap(inCurrency(code, digits), 0, 0));
    expect(smallest).toEqual(['0.01', '1', '1', '1', '0.01']);
  });

  it('cap-never-zero: no small sum in five currencies gives a cap equal to 0', () => {
    for (const [currency, ours, theirs] of CURRENCIES) {
      const at = inCurrency(currency, ours);
      const unit = 10 ** (ours - theirs);
      for (let sum = 0; sum <= 250; sum += 1) {
        const whole = Math.max(1, Math.floor(sum / unit));
        for (const spent of new Set([0, Math.floor(sum / 3), sum])) {
          const text = cap(at, spent, sum - spent);
          expect(Number(text)).toBeGreaterThan(0);
          expect(Number(text.replace('.', ''))).toBe(whole);
        }
      }
    }
  });

  it('cap-broken: a negative, broken or unsafe number throws, on either side', () => {
    for (const [currency, ours] of CURRENCIES) {
      const at = inCurrency(currency, ours);
      for (const wrong of [...BROKEN, ...NO_NUMBER]) {
        for (const other of [0, 1, 5_000]) {
          expect(() => cap(at, wrong, other)).toThrow(TypeError);
          expect(() => cap(at, other, wrong)).toThrow(TypeError);
        }
      }
    }
  });

  it('cap-broken: two wrong numbers with a good sum throw, and so does a sum that is unsafe', () => {
    expect(() => cap(ctx, 0.5, 0.5)).toThrow(TypeError);
    expect(() => cap(ctx, -1_000, 3_000)).toThrow(TypeError);
    expect(() => cap(ctx, MAX, 1)).toThrow(TypeError);
    expect(() => cap(ctx, MAX, MAX)).toThrow(TypeError);
    expect(cap(ctx, MAX, 0)).toBe('90071992547409.91');
  });

  it('cap-broken: a currency Meta does not list throws, also for 0 and 0', () => {
    expect(() => cap(inCurrency('XXX', 2), 0, 0)).toThrow(TypeError);
  });
});

describe('every request of the package', () => {
  interface Build {
    ctx?: Partial<WireContext>;
    input: object;
  }
  const built = { ...operations, ...manager } as AnyOperations;
  const bytes = (_key: string, value: unknown) =>
    typeof value === 'object' && value !== null && '$bytes' in value
      ? new Uint8Array(Buffer.from(String(value.$bytes), 'base64'))
      : value;
  const requests = fixtureFiles<Build>('build').flatMap(([file, fixture]) => {
    const name = file.split('/')[0] ?? '';
    const input = JSON.parse(JSON.stringify(fixture.input), bytes) as never;
    const request = built[name]?.build({ ...ctx, ...fixture.ctx }, input);
    return request ? [[name, request] as [string, WireRequest]] : [];
  });
  /** The operations with a member of this name anywhere in a request that they send. */
  const senders = (member: RegExp) => [
    ...new Set(
      requests
        .filter(([, { url, body }]) => {
          const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
          return new RegExp(`"(?:${member.source})"\\s*:|[?&](?:${member.source})=`).test(
            `${decodeURIComponent(url)}\n${text}`,
          );
        })
        .map(([name]) => name),
    ),
  ];

  it('cap-no-action: none holds spend_cap_action, not even as a text', () => {
    expect(new Set(requests.map(([name]) => name))).toEqual(new Set(Object.keys(built)));
    expect(JSON.stringify(requests)).not.toContain('spend_cap_action');
    const more = { moreMinor: 1, spentMinor: 1, spend_cap_action: 'reset' };
    expect(setAccountCap.build(ctx, more).body).toBe('{"spend_cap":"0.02"}');
  });

  it('cap-no-action: cap, budget and bid are sent by the operations made for them alone', () => {
    expect(senders(/spend_cap/)).toEqual(['setAccountCap']);
    expect(senders(/daily_budget|lifetime_budget/)).toEqual(['createCampaign', 'setBudget']);
    expect(senders(/bid_amount|bid_strategy/)).toEqual([
      ...['createAdGroup', 'createCampaign', 'setBid'],
    ]);
  });
});

describe('the answer to a change', () => {
  const change = <I, O>(operation: WireOperation<I, O>, input: I, value: O) =>
    [
      (body: unknown, status?: number): WireAnswer<unknown> =>
        operation.parse(ctx, input, respond(body, status)),
      value,
      () => expectSturdy(operation, input, [{ success: true }]),
    ] as const;
  const five = {
    setStatus: change(
      setStatus,
      { kind: 'ad', id: '6001', parentId: '5001', status: 'removed' },
      { id: '6001' },
    ),
    setBudget: change(
      setBudget,
      { kind: 'campaign', id: '4001', dailyMinor: 2_000 },
      { id: '4001' },
    ),
    setEndDay: change(
      setEndDay,
      { campaignId: '4001', adGroupIds: ['5001'], endDay: '2027-01-31' },
      { id: '5001' },
    ),
    setBid: change(
      setBid,
      { kind: 'ad_group', id: '5001', bid: bid({ maxClickMinor: 300 }) },
      { id: '5001' },
    ),
    setAccountCap: change(setAccountCap, { moreMinor: 1_350, spentMinor: 1_000 }, { ok: true }),
  };

  it.each(Object.entries(five))(
    'change-no-success: %s: a 200 without success true is unknown, unknown',
    (_, [parse, value, sturdy]) => {
      expect(goodOf(parse({ success: true }))).toEqual(value);
      expect(goodOf(parse({ success: 'true' }))).toEqual(value);
      for (const success of [false, 'false', null, 0, 1, '', {}, [true]]) {
        expect(errorOf(parse({ success }))).toMatchObject(unreadable);
      }
      for (const body of [{}, { id: '4001' }, [], [{ success: true }], 'true', '', '{']) {
        expect(errorOf(parse(body))).toMatchObject(unreadable);
      }
      // A status that is no success wins over what the body says.
      expect(errorOf(parse({ success: true }, 500)).outcome).toBe('unknown');
      sturdy();
    },
  );
});
