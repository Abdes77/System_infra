// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFigures } from '../src/figures.ts';
import type { FiguresInput, WireContext } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';

const LEVELS = ['account', 'campaign', 'ad_group', 'ad'] as const;
const input = (more: Partial<FiguresInput> = {}): FiguresInput => ({
  level: 'account',
  from: '2026-12-01',
  to: '2026-12-07',
  cursor: null,
  ...more,
});
const query = (more: Partial<FiguresInput>) => queryOf(readFigures.build(ctx, input(more)).url);

const row = (more: object = {}) => ({
  account_id: '1001',
  campaign_id: '4001',
  adset_id: '5001',
  ad_id: '6001',
  date_start: '2026-12-01',
  date_stop: '2026-12-01',
  spend: '12.34',
  impressions: '1000',
  inline_link_clicks: '25',
  ...more,
});
const parse = (rows: unknown[], more: Partial<FiguresInput> = {}, context: WireContext = ctx) =>
  readFigures.parse(context, input(more), respond({ data: rows }));
function first(more: object, context?: WireContext) {
  const [figure] = goodOf(parse([row(more)], {}, context)).items;
  if (!figure) throw new Error('no row');
  return figure;
}

describe('requests', () => {
  it('figures-windows: windows and one row a day at every level, with and without cursor', () => {
    for (const level of LEVELS) {
      for (const cursor of [null, 'Qg']) {
        const sent = query({ level, cursor });
        expect(JSON.parse(sent.action_attribution_windows ?? '')).toEqual(['7d_click', '1d_view']);
        expect(sent.time_increment).toBe('1');
        expect(sent.after).toBe(cursor ?? undefined);
      }
    }
  });

  it('figures-filter: none for the account; below it archived ones and never DELETED', () => {
    for (const cursor of [null, 'Qg']) {
      expect(query({ cursor })).not.toHaveProperty('filtering');
      for (const [level, field] of [
        ['campaign', 'campaign.effective_status'],
        ['ad_group', 'adset.effective_status'],
        ['ad', 'ad.effective_status'],
      ] as const) {
        const [filter, ...others] = JSON.parse(query({ level, cursor }).filtering ?? '');
        expect(others).toEqual([]);
        expect(filter).toMatchObject({ field, operator: 'IN' });
        expect(filter.value).toEqual(expect.arrayContaining(['ACTIVE', 'PAUSED', 'ARCHIVED']));
        expect(filter.value).not.toContain('DELETED');
      }
    }
  });

  it('figures-keyword: keyword throws TypeError, and parse gives an error', () => {
    expect(() => readFigures.build(ctx, input({ level: 'keyword' }))).toThrow(TypeError);
    expect(errorOf(parse([row()], { level: 'keyword' }))).toMatchObject(unreadable);
  });

  it('figures: days that do not exist or stand in the wrong order throw', () => {
    for (const days of [{ from: '2026-12-08' }, { to: '2026-02-30' }, { from: '' }]) {
      expect(() => readFigures.build(ctx, input(days))).toThrow(TypeError);
    }
    expect(query({ to: '2026-12-01' }).time_range).toBe(
      '{"since":"2026-12-01","until":"2026-12-01"}',
    );
  });
});

describe('what is missing', () => {
  it.each([
    ['date_start', { date_start: undefined }],
    ['spend', { spend: undefined }],
    ['spend', { spend: null }],
  ])('figures-missing: a row without %s makes the answer unknown', (name, more) => {
    for (const level of LEVELS) {
      const error = errorOf(parse([row(), row(more)], { level }));
      expect(error).toMatchObject(unreadable);
      expect(error.message).toContain(`${name} is missing`);
    }
  });

  it('figures-missing: a row without the id of its level makes the answer unknown', () => {
    const ids = {
      account: 'account_id',
      campaign: 'campaign_id',
      ad_group: 'adset_id',
      ad: 'ad_id',
    };
    for (const level of LEVELS) {
      expect(goodOf(parse([row()], { level })).items[0]?.id).toBe(row()[ids[level] as 'ad_id']);
      for (const id of [undefined, null, '', 'x']) {
        const error = errorOf(parse([row(), row({ [ids[level]]: id })], { level }));
        expect(error).toMatchObject(unreadable);
      }
    }
  });

  it('figures-missing: another absent number is 0, one that cannot be read is an error', () => {
    const bare = { impressions: undefined, inline_link_clicks: undefined };
    expect(first(bare)).toEqual({
      day: '2026-12-01',
      level: 'account',
      id: '1001',
      spendMinor: 1234,
      impressions: 0,
      clicks: 0,
      leads: 0,
      valueMinor: 0,
    });
    for (const more of [
      { impressions: 'many' },
      { inline_link_clicks: '-1' },
      { actions: 'x' },
      { actions: [{ action_type: 'lead', value: 'x' }] },
      { action_values: [{ action_type: 'omni_purchase', value: 'x' }] },
    ]) {
      expect(errorOf(parse([row(more)]))).toMatchObject(unreadable);
    }
  });

  it('figures-missing: other purchase and lead actions change nothing', () => {
    const others = [
      ...['leadgen_grouped', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'],
      ...['purchase', 'onsite_conversion.purchase', 'offsite_conversion.fb_pixel_purchase'],
    ].map((action_type) => ({ action_type, value: '7', '7d_click': '7' }));
    const none = first({ actions: others, action_values: others });
    expect([none.leads, none.valueMinor]).toEqual([0, 0]);
    const own = first({
      actions: [...others, { action_type: 'lead', value: '3', '7d_click': '2', '1d_view': '1' }],
      action_values: [{ action_type: 'omni_purchase', value: '250.5' }, ...others],
    });
    expect([own.leads, own.valueMinor]).toEqual([3, 25_050]);
  });

  it('figures-missing: no list, a lost cursor or a row of several days is an error', () => {
    const lost = { data: [row()], paging: { next: 'https://graph.facebook.com/x' } };
    for (const body of [{}, { data: null }, lost, { data: [row({ date_stop: '2026-12-07' })] }]) {
      expect(errorOf(readFigures.parse(ctx, input(), respond(body)))).toMatchObject(unreadable);
    }
  });
});

it('figures-too-much: 100/1487534 is invalid with that code', () => {
  const error = { message: 'Please reduce the amount of data.', code: 100, error_subcode: 1487534 };
  expect(errorOf(readFigures.parse(ctx, input(), respond({ error }, 400)))).toMatchObject({
    class: 'invalid',
    code: '100/1487534',
    outcome: 'not_applied',
  });
});

describe('money', () => {
  const jpy = { ...ctx, currency: 'JPY', currencyDigits: 0 };

  it.each([
    ['12.345', ctx, 1235],
    ['12.340', ctx, 1234],
    ['0.001', ctx, 1],
    ['5339.5', ctx, 533_950],
    ['7', ctx, 700],
    [12.345, ctx, 1235],
    ['0', ctx, 0],
    ['1234', jpy, 1234],
    ['980.4', jpy, 981],
  ])(
    'figures-money: spend %j becomes whole minor units, rounded up (case %#)',
    (spend, context, want) => {
      expect(first({ spend }, context).spendMinor).toBe(want);
    },
  );

  it.each([['9'.repeat(17)], ['90071992547409.92'], ['1e3'], ['1,234.50'], ['-1'], [''], [1e21]])(
    'figures-money: spend %j is an error, also beside good rows',
    (spend) => {
      expect(errorOf(parse([row(), row({ spend })]))).toMatchObject(unreadable);
    },
  );

  it('figures-money: a value of sales is rounded down', () => {
    const sold = (value: string) => ({ action_values: [{ action_type: 'omni_purchase', value }] });
    expect(first(sold('12.349')).valueMinor).toBe(1234);
    expect(first(sold('12.34')).valueMinor).toBe(1234);
    expect(first(sold('5000.9'), jpy).valueMinor).toBe(5000);
  });
});

it('figures-page-size: 250 of the longest rows stay under maxResponseBytes and are read', () => {
  const windows = ['value', '1d_click', '7d_click', '28d_click', '1d_view', '7d_view', '28d_view'];
  const types = Array.from(
    { length: 59 },
    (_, i) => `offsite_conversion.custom.${10n ** 16n + BigInt(i)}`,
  );
  const list = (own: string, value: string) =>
    [...types, own].map((action_type) => ({
      action_type,
      ...Object.fromEntries(windows.map((name) => [name, value])),
    }));
  const long = row({
    account_id: '12345678901234567',
    spend: '1234567.89',
    impressions: '123456789',
    inline_link_clicks: '12345678',
    actions: list('lead', '1234567'),
    action_values: list('omni_purchase', '1234567.89'),
  });
  const request = readFigures.build(ctx, input());
  const rows = Array.from({ length: Number(queryOf(request.url).limit) }, () => long);
  const response = respond({ data: rows, paging: { cursors: { after: 'Qg' }, next: 'x' } });
  expect(rows).toHaveLength(250);
  expect(response.body.length).toBeLessThan(request.maxResponseBytes ?? 0);
  const { items, nextCursor } = goodOf(readFigures.parse(ctx, input(), response));
  expect(items).toHaveLength(250);
  expect(items[249]).toMatchObject({
    spendMinor: 123_456_789,
    leads: 1_234_567,
    valueMinor: 123_456_789,
  });
  expect(nextCursor).toBe('Qg');
});

it('sturdy: 5,000 broken answers never make parse throw', () => {
  const full = row({
    actions: [{ action_type: 'lead', value: '3' }],
    action_values: [{ action_type: 'omni_purchase', value: '2.50' }],
  });
  const body = { data: [full, row()], paging: { cursors: { after: 'Qg' }, next: 'x' } };
  expectSturdy(readFigures, input({ level: 'ad' }), [body]);
});

describe('currencies', () => {
  it.each([2, 0])(
    'figures-currency: an unknown currency with %i digits is never an amount, neither asked for nor read',
    (currencyDigits) => {
      const odd = { ...ctx, currency: 'QQQ', currencyDigits };
      expect(() => readFigures.build(odd, input())).toThrow(TypeError);
      expect(errorOf(parse([row()], {}, odd))).toMatchObject({
        class: 'invalid',
        code: 'bad_currency',
      });
    },
  );
});
