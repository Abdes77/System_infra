// @vitest-environment node
// Changing what runs (Q41.911) beyond the fixtures. The safety pause sends a stop again only when it
// is seen as failed, so an answer that does not say our object was changed is never a success.
import { describe, expect, it } from 'vitest';
import { setBid, setBudget, setEndDay, setStatus } from '../src/change.ts';
import { WIRE_NOTES } from '../src/index.ts';
import type { Refusal } from '../src/refuse.ts';
import type { WireBid, WireContext, WireObjectKind, WireOperation } from '../src/wire.ts';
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
const id = '7300000000000000001';
const other = '7300000000000000009';
const API = 'https://business-api.tiktok.com/open_api/v1.3';
const success = { ok: true, value: { id } };

type Operation = WireOperation<never, { id: string }>;
const built = (operation: Operation, input: object, context = ctx) => {
  const { url, method, body } = operation.build(context, input as never);
  expect(method).toBe('POST');
  return { path: url.replace(API, ''), body: JSON.parse(body as string) };
};
const refused = (
  operation: Operation,
  input: object,
  code: Refusal,
  field: string,
  context = ctx,
) => expectRefusal(() => operation.build(context, input as never), code, field);

const read = (operation: Operation, input: object, body: string) =>
  operation.parse(ctx, input as never, { status: 200, headers: {}, body: bytesOf(body) });
/** The answer to `data` with code 0; left out when undefined. */
const parse = (operation: Operation, input: object, data: unknown) =>
  read(operation, input, JSON.stringify({ code: 0, message: 'OK', request_id: 'r', data }));
/** `id` and `other` as TikTok writes them in some answers: 19 digits as a number. */
const asNumbers = (data: unknown) =>
  JSON.stringify({ code: 0, data }).replace(/"(73\d{17})"/g, '$1');

const unknown = (code: string, field: string | null) => ({
  ok: false,
  error: { class: 'unknown', code, field, outcome: 'unknown', retryAfterMs: null },
});

describe('the status', () => {
  it.each([
    ['campaign', '/smart_plus/campaign/status/update/', 'campaign_ids'],
    ['ad_group', '/smart_plus/adgroup/status/update/', 'adgroup_ids'],
    ['ad', '/smart_plus/ad/status/update/', 'smart_plus_ad_ids'],
  ])('of a %s is sent with one id and nothing else', (kind, path, ids) => {
    const words = { active: 'ENABLE', paused: 'DISABLE', removed: 'DELETE' };
    for (const [status, operation_status] of Object.entries(words)) {
      const { body, ...rest } = built(setStatus, { kind, id, parentId: other, status });
      expect(rest).toEqual({ path });
      expect(body).toStrictEqual({ advertiser_id: ctx.accountId, [ids]: [id], operation_status });
    }
  });

  it('refuses what TikTok has not', () => {
    const input = { kind: 'campaign', id, parentId: null, status: 'paused' };
    for (const kind of ['keyword', 'constructor', undefined]) {
      refused(setStatus, { ...input, kind }, 'not_supported', 'kind');
    }
    for (const status of ['DISABLE', 'constructor', undefined]) {
      refused(setStatus, { ...input, status }, 'not_supported', 'status');
    }
    for (const wrong of ['', 'c1', `${id},${other}`, 73]) {
      refused(setStatus, { ...input, id: wrong }, 'id_invalid', 'id');
    }
    refused(setStatus, input, 'id_invalid', 'accountId', { ...ctx, accountId: 'act_1' });
  });
});

interface Shape {
  kind: WireObjectKind;
  key: string;
  /** The `data` that lists `ids` as changed to `status`. */
  changed(ids: unknown[], status?: unknown): Record<string, unknown>;
}
const shape = (kind: WireObjectKind, list: string, key: string): Shape => ({
  kind,
  key,
  changed: (ids, status) => ({ [list]: ids.map((entry) => ({ [key]: entry, status })) }),
});
const SHAPES: Shape[] = [
  shape('campaign', 'campaign_list', 'campaign_id'),
  shape('ad_group', 'adgroup_list', 'adgroup_id'),
  {
    kind: 'ad',
    key: 'smart_plus_ad_id',
    changed: (ids, status) => ({ smart_plus_ad_ids: ids, status }),
  },
];
const stop = ({ kind }: Shape) => ({ kind, id, parentId: null, status: 'paused' });

describe('a stop that TikTok did not make', () => {
  const notMade = ({ key, changed }: Shape): [string, unknown][] => {
    const done = changed([id], 'DISABLE');
    const none = changed([], 'DISABLE');
    const [list] = Object.keys(done) as [string];
    const failed = (of: unknown) => ({ error_list: [{ [key]: of, error_message: 'No.' }] });
    return [
      ['our id in error_list', { ...none, ...failed(id) }],
      ['our id in error_list, without the other list', failed(id)],
      ['our id in both lists', { ...done, ...failed(id) }],
      [
        'our id in both lists, among others',
        { ...done, error_list: [{}, ...failed(id).error_list] },
      ],
      ['our id in no list', { ...none, error_list: [] }],
      ['another id only', { ...changed([other], 'DISABLE'), error_list: [] }],
      ['the other status', { ...changed([id], 'ENABLE'), error_list: [] }],
      ['the status of a removal', { ...changed([id], 'DELETE'), error_list: [] }],
      ['a status of null', { ...changed([id], null), error_list: [] }],
      ['a status in another form', { ...changed([id], ['DISABLE']), error_list: [] }],
      ['an empty data', {}],
      ['no data', undefined],
      ['data of null', null],
      ['data as a list', [done]],
      ['data as text', JSON.stringify(done)],
      ['a list of null', { [list]: null, error_list: [] }],
      ['an object in place of the list', { [list]: { [key]: id, status: 'DISABLE' } }],
      ['the id in place of the list', { [list]: id, status: 'DISABLE' }],
      ['a list of nulls', { [list]: [null], status: 'DISABLE' }],
      ['the id one digit longer', changed([`${id}0`], 'DISABLE')],
      ['a failure of another id', { ...done, ...failed(other) }],
      ['a failure without an id', { ...done, error_list: [{ error_message: 'No.' }] }],
      ['a failure that is only a text', { ...done, error_list: ['No.'] }],
      ['an error_list that is no list', { ...done, error_list: { [id]: 'No.' } }],
      ['the ids of the request only', { [`${key}s`]: [], [key]: id, status: 'DISABLE' }],
    ];
  };

  describe.each(SHAPES)('of a $kind', (given) => {
    const input = stop(given);

    it.each(notMade(given))('is not success with %s', (_what, data) => {
      expect(parse(setStatus, input, data)).toMatchObject({
        ok: false,
        error: { class: 'unknown', outcome: 'unknown' },
      });
      // With the ids as numbers no other reading may come out.
      expect(read(setStatus, input, asNumbers(data))).toMatchObject({
        ok: false,
        error: { class: 'unknown', outcome: 'unknown' },
      });
    });

    it('is not success with a list outside data', () => {
      const body = JSON.stringify({ code: 0, ...given.changed([id], 'DISABLE') });
      expect(read(setStatus, input, body)).toMatchObject(unknown('answer_incomplete', given.key));
    });

    it('is not success with another code, whatever the lists say', () => {
      const data = { ...given.changed([id], 'DISABLE'), error_list: [] };
      for (const code of [20001, 40002, 50000, '0', null, true]) {
        const answer = read(setStatus, input, JSON.stringify({ code, message: 'OK', data }));
        expect(answer.ok).toBe(false);
      }
    });
  });

  // Ads have one status for all of them.
  it.each(SHAPES.filter(({ kind }) => kind !== 'ad'))(
    'of a $kind is not success when the id is stated twice with different statuses',
    (given) => {
      const [list] = Object.keys(given.changed([])) as [string];
      const entries = ['DISABLE', 'ENABLE'].map((status) => ({ [given.key]: id, status }));
      for (const both of [entries, [...entries].reverse()]) {
        const answer = parse(setStatus, stop(given), { [list]: both, error_list: [] });
        expect(answer).toMatchObject(unknown('answer_differs', 'status'));
      }
    },
  );
});

describe('a change of status that TikTok made', () => {
  it.each(SHAPES)('of a $kind is success', (given) => {
    const words = { active: 'ENABLE', paused: 'DISABLE', removed: 'DELETE' };
    for (const [status, word] of Object.entries(words)) {
      const input = { ...stop(given), status };
      const data = given.changed([other, id], word);
      for (const extra of [{}, { error_list: [] }, { error_list: null }]) {
        expect(parse(setStatus, input, { ...data, ...extra })).toEqual(success);
      }
      // The status counts only where the answer states one.
      expect(parse(setStatus, input, given.changed([id]))).toEqual(success);
      expect(read(setStatus, input, asNumbers(data))).toEqual(success);
      // The next id is the same number for a double.
      const next = asNumbers(given.changed(['7300000000000000002'], word));
      expect(JSON.parse(next)).toEqual(JSON.parse(asNumbers(given.changed([id], word))));
      expect(read(setStatus, input, next).ok).toBe(false);
    }
  });
});

describe('an entry of error_list', () => {
  const [campaign] = SHAPES as [Shape];
  const errorOf = (entry: object, data: object = {}) => {
    const answer = parse(setStatus, stop(campaign), {
      ...data,
      error_list: [{ campaign_id: other }, { campaign_id: id, ...entry }],
    });
    return answer.ok ? null : answer.error;
  };

  it('gives its message, and the code error_list', () => {
    expect(errorOf({ error_message: 'Campaign does not exist.' })).toEqual({
      class: 'unknown',
      code: 'error_list',
      message: 'Campaign does not exist.',
      retryAfterMs: null,
      field: null,
      outcome: 'unknown',
    });
    for (const entry of [{}, { error_message: '' }, { error_message: null }]) {
      const message = `TikTok did not change campaign_id ${id}`;
      expect(errorOf(entry)).toMatchObject({ code: 'error_list', message });
    }
  });

  it('gives its own code, which decides the class and the outcome', () => {
    const error_message = 'No.';
    const missing = { class: 'notFound', code: '40007', message: 'No.', outcome: 'not_applied' };
    expect(errorOf({ error_code: 40007, error_message })).toMatchObject(missing);
    expect(errorOf({ code: '40007', error_message })).toMatchObject(missing);
    const busy = { class: 'transient', code: '50000', outcome: 'unknown' };
    expect(errorOf({ error_code: 50000, error_message })).toMatchObject(busy);
    // Not in the table of codes, and 0, which would be a success.
    for (const code of [12345, 0]) {
      const strange = { class: 'unknown', code: String(code), outcome: 'unknown' };
      expect(errorOf({ code, error_message })).toMatchObject(strange);
    }
    for (const code of ['', 'NOT_FOUND', {}, null]) {
      expect(errorOf({ code, error_message })).toMatchObject({ code: 'error_list' });
    }
  });

  it('does not say that nothing was done when the object is listed as changed too', () => {
    const changed = campaign.changed([id], 'DISABLE');
    const error = errorOf({ error_code: 40007 }, changed);
    expect(error).toMatchObject({ class: 'notFound', code: '40007', outcome: 'unknown' });
  });
});

describe('the budget', () => {
  const campaign = { kind: 'campaign', id, dailyMinor: 2550 };
  const adGroup = { kind: 'ad_group', id, dailyMinor: 2550 };

  it('is all that is sent, once, and never for later', () => {
    const advertiser_id = ctx.accountId;
    expect(built(setBudget, campaign)).toStrictEqual({
      path: '/smart_plus/campaign/update/',
      body: { advertiser_id, campaign_id: id, budget: 25.5 },
    });
    expect(built(setBudget, adGroup)).toStrictEqual({
      path: '/smart_plus/adgroup/budget/update/',
      body: { advertiser_id, budget: [{ adgroup_id: id, budget: 25.5 }] },
    });
  });

  it.each([campaign, adGroup])('is refused when it is no amount or no object: $kind', (input) => {
    refused(setBudget, { ...input, dailyMinor: 0 }, 'amount_zero', 'dailyMinor');
    for (const dailyMinor of [-1, 0.5, Number.NaN, 2 ** 53, null, '2550']) {
      refused(setBudget, { ...input, dailyMinor }, 'amount_invalid', 'dailyMinor');
    }
    const yen = { ...ctx, currency: 'JPY' };
    refused(setBudget, input, 'amount_precision', 'dailyMinor', yen);
    refused(setBudget, { ...input, id: 'c1' }, 'id_invalid', 'id');
    refused(setBudget, input, 'id_invalid', 'accountId', { ...ctx, accountId: '' });
  });

  it('is refused for an ad and a keyword', () => {
    for (const kind of ['ad', 'keyword', undefined]) {
      refused(setBudget, { ...campaign, kind }, 'not_supported', 'kind');
    }
  });

  it('of a campaign is success when the answer states it', () => {
    const daily = { campaign_id: id, budget: 25.5 };
    const modes = ['BUDGET_MODE_DYNAMIC_DAILY_BUDGET', 'BUDGET_MODE_DAY'];
    for (const budget_mode of modes) {
      const data = { ...daily, budget_mode, budget_auto_adjust_strategy: 'UNSET' };
      expect(parse(setBudget, campaign, data)).toEqual(success);
    }
    expect(parse(setBudget, campaign, daily)).toEqual(success);
    expect(parse(setBudget, campaign, { ...daily, budget: '25.50' })).toEqual(success);
    expect(read(setBudget, campaign, asNumbers(daily))).toEqual(success);
  });

  const good = { campaign_id: id, budget: 25.5 };
  it.each<[string, unknown, string, string]>([
    ['no budget', { campaign_id: id }, 'answer_incomplete', 'budget'],
    ['a budget of null', { ...good, budget: null }, 'answer_differs', 'budget'],
    ['the old budget', { ...good, budget: 50 }, 'answer_differs', 'budget'],
    ['ten times the budget', { ...good, budget: 255 }, 'answer_differs', 'budget'],
    ['a budget in minor units', { ...good, budget: 2550 }, 'answer_differs', 'budget'],
    ['no id', { budget: 25.5 }, 'answer_incomplete', 'campaign_id'],
    ['another id', { ...good, campaign_id: other }, 'answer_incomplete', 'campaign_id'],
    ['an empty data', {}, 'answer_incomplete', 'campaign_id'],
    ['no data', undefined, 'answer_incomplete', 'campaign_id'],
    ['data as a list', [good], 'answer_incomplete', 'campaign_id'],
    [
      'a lifetime budget',
      { ...good, budget_mode: 'BUDGET_MODE_TOTAL' },
      'answer_differs',
      'budget_mode',
    ],
    ['no limit', { ...good, budget_mode: 'BUDGET_MODE_INFINITE' }, 'answer_differs', 'budget_mode'],
    [
      'a budget that raises itself',
      { ...good, budget_auto_adjust_strategy: 'SCALE_BUDGET' },
      'answer_differs',
      'budget_auto_adjust_strategy',
    ],
    [
      'one that raised itself',
      { ...good, current_budget: 30.6 },
      'answer_differs',
      'current_budget',
    ],
    [
      'one that may be raised',
      { ...good, scale_budget_setting: { increase_budget: 50 } },
      'answer_differs',
      'scale_budget_setting',
    ],
  ])('of a campaign is unknown with %s', (_what, data, code, field) => {
    expect(parse(setBudget, campaign, data)).toMatchObject(unknown(code, field));
  });

  it('of a campaign is no success with an error_list', () => {
    const failed = { ...good, error_list: [{ campaign_id: id, error_message: 'Too low.' }] };
    expect(parse(setBudget, campaign, failed)).toMatchObject(unknown('error_list', null));
  });

  it('of an ad group is never success, and the note says so', () => {
    const row = { adgroup_id: id, budget: 25.5 };
    const lists = { adgroup_list: [row], budget: [row] };
    for (const data of [{}, undefined, null, [], row, lists, { error_list: [] }]) {
      const answer = parse(setBudget, adGroup, data);
      expect(answer).toMatchObject(unknown('answer_incomplete', 'adgroup_id'));
    }
    const failed = { error_list: [{ adgroup_id: id, error_message: 'Too low.' }] };
    const answer = parse(setBudget, adGroup, failed);
    expect(answer).toMatchObject({ ok: false, error: { message: 'Too low.', outcome: 'unknown' } });
    expect(WIRE_NOTES.setBudget?.note).toContain('NEVER answers success');
  });
});

describe('the end day', () => {
  const input = { campaignId: other, adGroupIds: [id], endDay: '2027-02-10' };

  it('is all that is sent: the last second of the day in the zone of the account', () => {
    const body = { advertiser_id: ctx.accountId, adgroup_id: id };
    expect(built(setEndDay, input)).toStrictEqual({
      path: '/smart_plus/adgroup/update/',
      body: { ...body, schedule_end_time: '2027-02-11 04:59:59' },
    });
    const berlin = built(setEndDay, input, { ...ctx, timeZone: 'Europe/Berlin' });
    expect(berlin.body).toStrictEqual({ ...body, schedule_end_time: '2027-02-10 22:59:59' });
  });

  it('is refused when it is over already, or is no day', () => {
    const at = (endDay: unknown, now = ctx.now) =>
      refused(setEndDay, { ...input, endDay }, 'day_invalid', 'endDay', { ...ctx, now });
    at('2027-01-04');
    at('2020-02-29');
    // The day ends at 04:59:59 in UTC.
    at('2027-01-04', '2027-01-05T04:59:59.000Z');
    const lastSecond = { ...ctx, now: '2027-01-05T04:59:58.000Z' };
    const { body } = built(setEndDay, { ...input, endDay: '2027-01-04' }, lastSecond);
    expect(body.schedule_end_time).toBe('2027-01-05 04:59:59');
    // Today is still a day to end on.
    expect(built(setEndDay, { ...input, endDay: '2027-01-05' }).body.schedule_end_time).toBe(
      '2027-01-06 04:59:59',
    );
    for (const endDay of ['2027-02-30', '2027-13-01', '10.02.2027', '', null]) at(endDay);
    refused(setEndDay, input, 'day_invalid', 'now', { ...ctx, now: 'today' });
    refused(setEndDay, input, 'day_invalid', 'timeZone', { ...ctx, timeZone: '' });
  });

  it('is refused for none or several ad groups, and for ids that are none', () => {
    for (const adGroupIds of [[], [id, other], [id, id]]) {
      refused(setEndDay, { ...input, adGroupIds }, 'ad_group_count', 'adGroupIds');
    }
    refused(setEndDay, { ...input, adGroupIds: ['g1'] }, 'id_invalid', 'adGroupIds');
    refused(setEndDay, { ...input, campaignId: 'c1' }, 'id_invalid', 'campaignId');
    refused(setEndDay, input, 'id_invalid', 'accountId', { ...ctx, accountId: 'x' });
  });

  const good = {
    adgroup_id: id,
    campaign_id: other,
    schedule_type: 'SCHEDULE_START_END',
    schedule_end_time: '2027-02-11 04:59:59',
  };
  it('is success when the answer states it, also when the day ended meanwhile', () => {
    expect(parse(setEndDay, input, good)).toEqual(success);
    expect(read(setEndDay, input, asNumbers(good))).toEqual(success);
    expect(parse(setEndDay, input, { ...good, campaign_id: undefined })).toEqual(success);
    const body = bytesOf(JSON.stringify({ code: 0, data: good }));
    const later = { ...ctx, now: '2027-02-11T05:00:00.000Z' };
    expect(setEndDay.parse(later, input, { status: 200, headers: {}, body })).toEqual(success);
  });

  it.each<[string, unknown, string, string]>([
    ['no end', { ...good, schedule_end_time: undefined }, 'answer_incomplete', 'schedule_end_time'],
    ['an end of null', { ...good, schedule_end_time: null }, 'answer_differs', 'schedule_end_time'],
    [
      'the old end',
      { ...good, schedule_end_time: '2027-03-11 04:59:59' },
      'answer_differs',
      'schedule_end_time',
    ],
    [
      'no schedule type',
      { ...good, schedule_type: undefined },
      'answer_incomplete',
      'schedule_type',
    ],
    [
      'an ad group that runs on',
      { ...good, schedule_type: 'SCHEDULE_FROM_NOW' },
      'answer_differs',
      'schedule_type',
    ],
    ['another campaign', { ...good, campaign_id: id }, 'answer_differs', 'campaign_id'],
    ['no id', { ...good, adgroup_id: undefined }, 'answer_incomplete', 'adgroup_id'],
    ['another id', { ...good, adgroup_id: other }, 'answer_incomplete', 'adgroup_id'],
    ['an empty data', {}, 'answer_incomplete', 'adgroup_id'],
    ['no data', undefined, 'answer_incomplete', 'adgroup_id'],
    ['data as a list', [good], 'answer_incomplete', 'adgroup_id'],
  ])('is unknown with %s', (_what, data, code, field) => {
    expect(parse(setEndDay, input, data)).toMatchObject(unknown(code, field));
  });
});

describe('the bid', () => {
  const cost: WireBid = { strategy: 'target_cost', targetMinor: 1200, maxClickMinor: null };
  const click: WireBid = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 150 };
  const input = { kind: 'ad_group', id, bid: cost };

  it.each<[string, WireBid, object]>([
    ['the cost of a result', cost, { conversion_bid_price: 12 }],
    ['the price of a click', click, { bid_price: 1.5 }],
  ])('is all that is sent: %s', (_what, bid, price) => {
    expect(built(setBid, { ...input, bid })).toStrictEqual({
      path: '/smart_plus/adgroup/update/',
      body: { advertiser_id: ctx.accountId, adgroup_id: id, ...price },
    });
  });

  it('is refused where TikTok cannot change it', () => {
    const none: WireBid = { strategy: 'max_conversions', targetMinor: null, maxClickMinor: null };
    const cases: [object, Refusal, string][] = [
      [none, 'bid_not_supported', 'strategy'],
      [{ ...none, strategy: 'cheapest' }, 'bid_not_supported', 'strategy'],
      [{ ...none, targetMinor: 1200 }, 'bid_not_supported', 'targetMinor'],
      [{ ...click, maxClickMinor: null }, 'bid_not_supported', 'maxClickMinor'],
      [{ ...click, targetMinor: 1200 }, 'bid_not_supported', 'targetMinor'],
      [{ ...cost, targetMinor: null }, 'bid_not_supported', 'targetMinor'],
      [{ ...cost, maxClickMinor: 150 }, 'bid_not_supported', 'maxClickMinor'],
      [{ ...cost, targetMinor: 0 }, 'amount_zero', 'targetMinor'],
      [{ ...click, maxClickMinor: 0 }, 'amount_zero', 'maxClickMinor'],
      [{ ...cost, targetMinor: -1 }, 'amount_invalid', 'targetMinor'],
      [{ ...click, maxClickMinor: 1.5 }, 'amount_invalid', 'maxClickMinor'],
    ];
    for (const [bid, code, field] of cases) refused(setBid, { ...input, bid }, code, field);
    for (const kind of ['campaign', 'ad', undefined]) {
      refused(setBid, { ...input, kind }, 'not_supported', 'kind');
    }
    refused(setBid, { ...input, id: 'g1' }, 'id_invalid', 'id');
    refused(setBid, input, 'id_invalid', 'accountId', { ...ctx, accountId: 'x' });
  });

  const good = { adgroup_id: id, bid_type: 'BID_TYPE_CUSTOM', conversion_bid_price: 12 };
  const clicks = { adgroup_id: id, bid_type: 'BID_TYPE_CUSTOM', bid_price: '1.50' };
  it('is success when the answer states it', () => {
    expect(parse(setBid, input, good)).toEqual(success);
    expect(read(setBid, input, asNumbers(good))).toEqual(success);
    expect(parse(setBid, { ...input, bid: click }, clicks)).toEqual(success);
    // The type counts only where the answer states one.
    expect(parse(setBid, input, { ...good, bid_type: undefined })).toEqual(success);
  });

  const PRICE = 'conversion_bid_price';
  it.each<[string, unknown, string, string]>([
    ['no amount', { ...good, [PRICE]: undefined }, 'answer_incomplete', PRICE],
    ['the price of a click instead', clicks, 'answer_incomplete', PRICE],
    ['an amount of null', { ...good, [PRICE]: null }, 'answer_differs', PRICE],
    ['an amount of 0', { ...good, [PRICE]: 0 }, 'answer_differs', PRICE],
    ['ten times the amount', { ...good, [PRICE]: 120 }, 'answer_differs', PRICE],
    ['no way of bidding', { ...good, bid_type: 'BID_TYPE_NO_BID' }, 'answer_differs', 'bid_type'],
    ['a type of null', { ...good, bid_type: null }, 'answer_differs', 'bid_type'],
    [
      'a goal the amount is not for',
      { ...good, optimization_goal: 'CLICK' },
      'answer_differs',
      'optimization_goal',
    ],
    ['no id', { ...good, adgroup_id: undefined }, 'answer_incomplete', 'adgroup_id'],
    ['another id', { ...good, adgroup_id: other }, 'answer_incomplete', 'adgroup_id'],
    ['an empty data', {}, 'answer_incomplete', 'adgroup_id'],
    ['no data', undefined, 'answer_incomplete', 'adgroup_id'],
    ['data as a list', [good], 'answer_incomplete', 'adgroup_id'],
  ])('is unknown with %s', (_what, data, code, field) => {
    expect(parse(setBid, input, data)).toMatchObject(unknown(code, field));
  });

  it('counts for the goals TikTok names, and for a lead form', () => {
    const goals = { TRAFFIC_LANDING_PAGE_VIEW: cost, LEAD_GENERATION: cost, CONVERT: cost };
    for (const [optimization_goal, bid] of Object.entries({ ...goals, CLICK: click })) {
      const answer = { ...good, ...clicks, optimization_goal };
      expect(parse(setBid, { ...input, bid }, answer)).toEqual(success);
      // Both amounts are stated; the other one has no effect with this goal.
      const wrong = { ...input, bid: bid === click ? cost : click };
      expect(parse(setBid, wrong, answer)).toMatchObject(
        unknown('answer_differs', 'optimization_goal'),
      );
    }
  });

  it('changes every ad group of the campaign, and the note says so', () => {
    const { note, confirmed } = WIRE_NOTES.setBid as { note: string; confirmed: boolean };
    expect(note).toContain('EVERY ad group of the campaign');
    expect(note).toContain('LEAD_GENERATION');
    expect(confirmed).toBe(false);
  });
});
