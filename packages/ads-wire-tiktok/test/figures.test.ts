// @vitest-environment node
// The figures per day (Q41.915) beyond the fixtures. The question behind every test: can the
// spending come out too low without an error?
import { describe, expect, it } from 'vitest';
import { readFigures } from '../src/figures.ts';
import type { FiguresInput, WireContext, WireFigure, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const AD = '7300000000000000003';
const input: FiguresInput = { level: 'ad', from: '2026-12-01', to: '2026-12-30', cursor: null };

type Row = Record<string, unknown>;
const METRICS: Row = {
  spend: '14.68',
  impressions: '1079',
  clicks: '21',
  onsite_form: '3',
  form: '1',
  total_complete_payment_rate: '25.50',
};
/** A row of an ad; what is undefined is left out. */
const row = (metrics: Row = {}, dimensions: Row = {}): Row => ({
  dimensions: { ad_id_v2: AD, stat_time_day: '2026-12-03 00:00:00', ...dimensions },
  metrics: { ...METRICS, ...metrics },
});
function answer(list: unknown[], info: Row = {}, headers = {}): WireResponse {
  const page_info = {
    page: 1,
    page_size: 1000,
    total_number: list.length,
    total_page: 1,
    ...info,
  };
  const body = bytesOf(JSON.stringify({ code: 0, data: { list, page_info } }));
  return { status: 200, headers, body };
}

const parse = (response: WireResponse, more: Partial<FiguresInput> = {}, context = ctx) =>
  readFigures.parse(context, { ...input, ...more }, response);
function readOne(metrics: Row, context = ctx): WireFigure {
  const result = parse(answer([row(metrics)]), {}, context);
  if (!result.ok) throw new Error(result.error.message);
  const [figure] = result.value.items;
  if (figure === undefined) throw new Error('the row was dropped');
  return figure;
}
function expectUnknown(response: WireResponse, field: string, more: Partial<FiguresInput> = {}) {
  expect(parse(response, more)).toMatchObject({
    ok: false,
    error: { class: 'unknown', code: 'answer_incomplete', field, outcome: 'unknown' },
  });
}
const queryOf = (more: Partial<FiguresInput>) =>
  new URL(readFigures.build(ctx, { ...input, ...more }).url).searchParams;

describe('spending', () => {
  it.each([
    ['1.2301', 124],
    ['1.2300', 123],
    ['0.0001', 1],
    ['0.0000', 0],
    ['14.68', 1468],
    ['1e1', 1000],
    [14.6801, 1469],
  ])('%s is rounded up to %d cents', (spend, minor) => {
    expect(readOne({ spend }).spendMinor).toBe(minor);
  });

  it.each([
    ['1234', 1234],
    ['1234.0001', 1235],
  ])('%s of a currency without decimals is %d', (spend, minor) => {
    const yen = { ...ctx, currency: 'JPY', currencyDigits: 0 };
    expect(readOne({ spend }, yen).spendMinor).toBe(minor);
  });

  it.each([undefined, null, '-', '', ' ', 'abc', '1,234.50', '-0.01', '-0.0001', true, {}, '1e99'])(
    'that is %j makes the whole answer an error',
    (spend) => {
      expectUnknown(answer([row(), row({ spend }, { ad_id_v2: '9' })]), 'spend');
    },
  );

  it('is missing when the row has no metrics', () => {
    expectUnknown(answer([{ dimensions: row().dimensions }]), 'spend');
  });

  it('is never taken from another metric', () => {
    expect(readOne({ billed_cost: '1.00', cash_spend: '2.00' }).spendMinor).toBe(1468);
    expect(JSON.parse(queryOf({}).get('metrics') ?? '')).not.toContain('billed_cost');
  });
});

describe('the other metrics', () => {
  const full = { impressions: 1079, clicks: 21, leads: 4, valueMinor: 2550 };
  it.each<[string, Partial<WireFigure>]>([
    ['impressions', { impressions: 0 }],
    ['clicks', { clicks: 0 }],
    ['onsite_form', { leads: 1 }],
    ['form', { leads: 3 }],
    ['total_complete_payment_rate', { valueMinor: 0 }],
  ])('%s is 0 when it is "-" or missing, and an error when it cannot be read', (name, none) => {
    for (const value of ['-', undefined, null]) {
      expect(readOne({ [name]: value })).toMatchObject({ spendMinor: 1468, ...full, ...none });
    }
    for (const value of ['abc', '', '-1', {}])
      expectUnknown(answer([row({ [name]: value })]), name);
  });

  it('leads are never the conversions, and the value is rounded down', () => {
    expect(readOne({ conversion: '99' }).leads).toBe(4);
    expect(readOne({ total_complete_payment_rate: '25.5099' }).valueMinor).toBe(2550);
  });
});

describe('the days', () => {
  it('are at most 30, first and last included', () => {
    const query = queryOf({});
    expect([query.get('start_date'), query.get('end_date')]).toEqual(['2026-12-01', '2026-12-30']);
    expectRefusal(() => queryOf({ to: '2026-12-31' }), 'range_too_long', 'to');
    expect(queryOf({ from: '2028-02-01', to: '2028-03-01' }).get('end_date')).toBe('2028-03-01');
    expectRefusal(() => queryOf({ from: '2027-02-01', to: '2027-03-03' }), 'range_too_long', 'to');
  });

  it('are refused when they do not exist or end before they start', () => {
    expect(queryOf({ to: '2026-12-01' }).get('end_date')).toBe('2026-12-01');
    expectRefusal(() => queryOf({ to: '2026-11-30' }), 'day_invalid', 'to');
    expectRefusal(() => queryOf({ from: '2026-11-31' }), 'day_invalid', 'from');
    expectRefusal(() => queryOf({ to: '2026-12-1' }), 'day_invalid', 'to');
  });

  it.each(['2026-12-01', '2026-12-30'])('%s, an end of the range, is read', (day) => {
    const result = parse(answer([row({}, { stat_time_day: `${day} 00:00:00` })]));
    expect(result).toMatchObject({ ok: true, value: { items: [{ day, id: AD }] } });
  });

  it.each([
    '2026-11-30 00:00:00',
    '2026-12-31 00:00:00',
    '2026-12-1',
    '',
    '-',
    undefined,
    20261203,
  ])('a row of %j is an error', (stat_time_day) => {
    expectUnknown(answer([row(), row({}, { stat_time_day })]), 'stat_time_day');
  });

  it('a row of a day that does not exist is an error', () => {
    const list = [row({}, { stat_time_day: '2026-11-31 00:00:00' })];
    expectUnknown(answer(list), 'stat_time_day', { from: '2026-11-15', to: '2026-12-05' });
  });
});

describe('the levels', () => {
  it.each([
    ['account', 'advertiser_id', null],
    ['campaign', 'campaign_id', 'campaign_status'],
    ['ad_group', 'adgroup_id', 'adgroup_status'],
    ['ad', 'ad_id_v2', 'ad_status'],
  ] as const)('%s asks for %s and for removed objects', (level, id, status) => {
    const query = queryOf({ level });
    expect(JSON.parse(query.get('dimensions') ?? '')).toEqual([id, 'stat_time_day']);
    const filter = { field_name: status, filter_type: 'IN', filter_value: '["STATUS_ALL"]' };
    expect(JSON.parse(query.get('filtering') ?? 'null')).toEqual(status === null ? null : [filter]);
  });

  it('there is none for keywords', () => {
    expectRefusal(() => queryOf({ level: 'keyword' }), 'not_supported', 'level');
    expect(parse(answer([row()]), { level: 'keyword' })).toMatchObject({ ok: false });
  });

  it.each([undefined, null, '', '-', 'abc', '12a', 12])(
    'an ad with the id %j is an error',
    (id) => {
      expectUnknown(answer([row(), row({}, { ad_id_v2: id })]), 'ad_id_v2');
    },
  );

  it('a creative is not taken for an ad, nor another account for ours', () => {
    expectUnknown(answer([row({}, { ad_id_v2: undefined, ad_id: AD })]), 'ad_id_v2');
    const other = row({}, { advertiser_id: '7000000000000000002' });
    expectUnknown(answer([other]), 'advertiser_id', { level: 'account' });
  });

  it('an id that TikTok writes as a number keeps its last digit', () => {
    const { body, ...rest } = answer([row()]);
    const text = new TextDecoder().decode(body).replace(`"${AD}"`, AD);
    const result = parse({ ...rest, body: bytesOf(text) });
    expect(result).toMatchObject({ ok: true, value: { items: [{ id: AD }] } });
  });
});

describe('an answer that is not whole', () => {
  it.each(['Number of ad ids is equal or more than 20k', ''])(
    'is an error with the header %j',
    (text) => {
      const headers = { 'x-tt-ads-throttle': text };
      for (const level of ['account', 'campaign', 'ad_group', 'ad'] as const) {
        expect(parse(answer([], {}, headers), { level })).toMatchObject({
          ok: false,
          error: { class: 'unknown', code: 'x_tt_ads_throttle', outcome: 'unknown' },
        });
      }
    },
  );

  it('is an error when an id and day come twice, not when only one of them does', () => {
    expectUnknown(answer([row(), row({ spend: '1.00' })]), 'dimensions');
    const [day, ad] = [{ stat_time_day: '2026-12-04 00:00:00' }, { ad_id_v2: '9' }];
    const result = parse(answer([row(), row({}, day), row({}, ad)]));
    expect(result.ok && result.value.items).toHaveLength(3);
  });

  it.each<[string, Row]>([
    ['TikTok counts more rows', { total_number: 2 }],
    ['TikTok counts more pages than it gives', { total_number: 1001 }],
    ['a page before the last is short', { total_number: 1001, total_page: 2 }],
    ['the count is missing', { total_number: undefined }],
    ['the count is negative', { total_number: -1 }],
    ['the size of a page is missing', { page_size: undefined }],
    ['the size of a page is zero', { page_size: 0 }],
  ])('is an error when %s', (_, info) => {
    expectUnknown(answer([row()], info), 'list');
  });

  it('is an error without a list or page_info', () => {
    const body = (data: unknown) => bytesOf(JSON.stringify({ code: 0, data }));
    const empty = { status: 200, headers: {} };
    const { page_info } = JSON.parse(new TextDecoder().decode(answer([]).body)).data;
    expectUnknown({ ...empty, body: body({ page_info }) }, 'list');
    expectUnknown({ ...empty, body: body({ list: [] }) }, 'page_info');
  });
});

describe('the pages', () => {
  it('are walked to the end, each row once', () => {
    const rows = Array.from({ length: 2003 }, (_, i) => row({}, { ad_id_v2: String(100 + i) }));
    const seen: string[] = [];
    const pages: string[] = [];
    const cursors: (string | null)[] = [];
    let cursor: string | null = null;
    do {
      const query = queryOf({ cursor });
      const [page, size] = [Number(query.get('page')), Number(query.get('page_size'))];
      pages.push(`${page}/${size}`);
      const list = rows.slice((page - 1) * size, page * size);
      const result = parse(answer(list, { page, total_number: rows.length, total_page: 3 }), {
        cursor,
      });
      if (!result.ok) throw new Error(result.error.message);
      seen.push(...result.value.items.map(({ id }) => id));
      cursor = result.value.nextCursor;
      cursors.push(cursor);
    } while (cursor !== null);
    expect(cursors).toEqual(['page:2:2003', 'page:3:2003', null]);
    expect(pages).toEqual(['1/1000', '2/1000', '3/1000']);
    expect(seen).toEqual(rows.map((_, i) => String(100 + i)));
  });

  it.each([1, 3, undefined, null])(
    'the page %j is an error where the second was asked for',
    (page) => {
      const info = { page, total_number: 1001, total_page: 2 };
      expectUnknown(answer([row()], info), 'page_info', { cursor: 'page:2:1001' });
    },
  );

  it('that lost rows since the page before are an error: others moved up unread', () => {
    const cursor = 'page:2:1003';
    const two = [row({}, { ad_id_v2: '1002' }), row({}, { ad_id_v2: '1003' })];
    // One of the first page is gone, so the ad 1001 stands there now.
    expectUnknown(answer(two, { page: 2, total_number: 1002, total_page: 2 }), 'list', { cursor });
    // So many are gone that there is no second page any more.
    expectUnknown(answer([], { page: 2, total_number: 999, total_page: 1 }), 'list', { cursor });
  });

  it('an answer that states larger pages than asked for is an error', () => {
    const info = { page: 2, page_size: 2000, total_number: 1900, total_page: 2 };
    expectUnknown(answer([row()], info), 'list', { cursor: 'page:2:1900' });
  });

  it('that gained rows are read on: a row that moved down comes twice, none is lost', () => {
    const rows = Array.from({ length: 4 }, (_, i) => row({}, { ad_id_v2: String(1000 + i) }));
    const info = { page: 2, total_number: 1004, total_page: 2 };
    const result = parse(answer(rows, info), { cursor: 'page:2:1003' });
    expect(result.ok && result.value.items).toHaveLength(4);
  });

  it.each(['page:0:1', 'page:02:1', 'page', 'page:2', '2', 'smart:2:1', 'page:2:-1', 'page:2:1:1'])(
    'refuses the cursor %s',
    (cursor) => {
      expectRefusal(() => queryOf({ cursor }), 'cursor', 'cursor');
    },
  );
});
