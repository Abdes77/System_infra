// @vitest-environment node
// Q41.1015: what the fixtures of the figures do not show: that no day is missed or counted twice,
// that no answer is silently short, and that no cost is ever read lower than it is.
import { describe, expect, it } from 'vitest';
import { minorDown } from '../src/amounts.ts';
import { addDays, dayStart } from '../src/days.ts';
import { readFigures } from '../src/figures.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { FiguresInput, WireContext, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';
import { mulberry32 } from './random.ts';

type Level = FiguresInput['level'];

const ID = '140000001';
const DAY = '2026-12-02';
const WEEK: FiguresInput = {
  cursor: null,
  level: 'ad_group',
  from: '2026-12-01',
  to: '2026-12-20',
};
const LEVELS: [Level, string, string, number][] = [
  ['account', 'ACCOUNT', 'sponsoredAccount', 31],
  ['campaign', 'CAMPAIGN_GROUP', 'sponsoredCampaignGroup', 7],
  ['ad_group', 'CAMPAIGN', 'sponsoredCampaign', 7],
  ['ad', 'CREATIVE', 'sponsoredCreative', 1],
];

const date = (day: string) => {
  const [year, month, d] = day.split('-').map(Number);
  return { year, month, day: d };
};
const row = (more: object = {}, day = DAY, id = ID) => ({
  pivotValues: [`urn:li:sponsoredCampaign:${id}`],
  dateRange: { start: date(day), end: date(day) },
  costInLocalCurrency: '1.0',
  ...more,
});
const answer = (text: string, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(text),
});
const rows = (...elements: unknown[]) => answer(JSON.stringify({ elements }));
const parse = (response: WireResponse, input: Partial<FiguresInput> = {}, ctx: object = {}) =>
  readFigures.parse({ ...BASE_CONTEXT, ...ctx }, { ...WEEK, ...input }, response);
const failure = (code: string) => ({
  ok: false,
  error: { class: 'unknown', code, retryAfterMs: null, field: null, outcome: 'unknown' },
});
/** A currency with so many digits: the wire takes no other pair. */
const contextWith = (digits: number): Partial<WireContext> => ({
  currency: { 0: 'JPY', 2: 'USD', 3: 'KWD', 4: 'CLF' }[digits] ?? 'none',
  currencyDigits: digits,
});
/** The one figure of an answer with this row. */
const figure = (more: object, ctx: Partial<WireContext> = {}) => {
  const read = parse(rows(row(more)), {}, ctx);
  return read.ok ? read.value.items[0] : read.error.code;
};

/** First and last day of a request, read back from its address. */
function daysOf(url: string): [string, string] {
  const part = '\\(year:(\\d+),month:(\\d+),day:(\\d+)\\)';
  const found = new RegExp(`dateRange=\\(start:${part},end:${part}\\)`).exec(url)?.slice(1) ?? [];
  const day = (at: number) =>
    found
      .slice(at, at + 3)
      .map((n) => n.padStart(2, '0'))
      .join('-');
  return [day(0), day(3)];
}

describe('the windows', () => {
  it.each(LEVELS)('of %s hold each day of a year once', (level, pivot, _, most) => {
    // Over the leap day of 2028 and two ends of a year.
    const [from, to] = ['2027-12-20', '2029-01-05'];
    const read: string[] = [];
    let cursor: string | null = null;
    do {
      const input: FiguresInput = { cursor, level, from, to };
      const request = readFigures.build(BASE_CONTEXT, input);
      expect(request.url).toContain(`&pivot=${pivot}&timeGranularity=DAILY&`);
      expect(wire.accountOf(request)).toBe(BASE_CONTEXT.accountId);
      const [first, last] = daysOf(request.url);
      const before = read.length;
      for (let day = first; day <= last; day = addDays(day, 1)) read.push(day);
      expect(read.length - before).toBeLessThanOrEqual(most);
      expect(read.length - before === most || last === to).toBe(true);
      // The answer has no rows: the cursor comes from the input alone.
      const page = readFigures.parse(BASE_CONTEXT, input, rows());
      if (!page.ok) throw new Error(page.error.message);
      expect(page.value.items).toEqual([]);
      cursor = page.value.nextCursor;
    } while (cursor !== null && read.length < 1_000);
    const days = (dayStart(to) - dayStart(from)) / 86_400_000 + 1;
    expect(read).toEqual(Array.from({ length: days }, (_day, i) => addDays(from, i)));
    expect(read).toContain('2028-02-29');
  });

  it.each<[string, Partial<FiguresInput>, string | null]>([
    ['a period of one day', { to: '2026-12-01' }, null],
    ['a window that ends with the period', { to: '2026-12-07' }, null],
    ['one day more', { to: '2026-12-08' }, '2026-12-08'],
    ['a cursor on the last day', { cursor: '2026-12-20' }, null],
  ])('%s', (_, input, next) => {
    expect(parse(rows(), input)).toEqual({ ok: true, value: { items: [], nextCursor: next } });
  });

  it.each<[string, object]>([
    ['the level keyword', { level: 'keyword' }],
    ['a level nobody knows', { level: 'constructor' }],
    ['a cursor before the period', { cursor: '2026-11-30' }],
    ['a cursor after the period', { cursor: '2026-12-21' }],
    ['a cursor that is no day', { cursor: '7' }],
    ['an empty cursor', { cursor: '' }],
    ['a period that ends before it starts', { from: '2026-12-21' }],
    ['the same with a cursor between', { from: '2026-12-22', cursor: '2026-12-21' }],
    ['a day that does not exist', { from: '2026-02-30' }],
    ['a last day that does not exist', { to: '2026-12-32' }],
  ])('refuse %s, and an answer to it is an error', (_, change) => {
    const input = { ...WEEK, ...change } as FiguresInput;
    expect(() => readFigures.build(BASE_CONTEXT, input)).toThrow(TypeError);
    expect(parse(rows(), input)).toMatchObject(failure('unreadable'));
  });

  it('refuse an account that is no number', () => {
    const ctx = { ...BASE_CONTEXT, accountId: '1),urn:li:sponsoredAccount:2' };
    expect(() => readFigures.build(ctx, WEEK)).toThrow(TypeError);
  });
});

describe('the rows', () => {
  const many = (n: number) =>
    rows(...Array.from({ length: n }, (_, i) => row({}, DAY, `${140000001 + i}`)));

  it('14,999 are all read, 15,000 and more are an error', () => {
    const read = parse(many(14_999));
    expect(read.ok && read.value.items).toHaveLength(14_999);
    expect(read.ok && read.value.items.reduce((sum, f) => sum + f.spendMinor, 0)).toBe(1_499_900);
    for (const n of [15_000, 15_001]) {
      expect(parse(many(n))).toMatchObject(failure('truncated'));
    }
    // Also when the rows cannot be read.
    expect(parse(rows(...Array(15_000).fill(null)))).toMatchObject(failure('truncated'));
  });

  it.each(LEVELS)('of %s take only its own URN', (level, _, own) => {
    const id = BASE_CONTEXT.accountId;
    for (const [, , kind] of LEVELS) {
      const response = rows(row({ pivotValues: [`urn:li:${kind}:${id}`] }, '2026-12-01'));
      const read = parse(response, { level });
      if (kind === own) expect(read).toMatchObject({ ok: true, value: { items: [{ level, id }] } });
      else expect(read).toMatchObject(failure('unreadable'));
    }
  });

  it('of another account are an error', () => {
    const response = rows(row({ pivotValues: ['urn:li:sponsoredAccount:510000002'] }));
    expect(parse(response, { level: 'account' })).toMatchObject(failure('unreadable'));
  });

  it('the first and the last day of the window count', () => {
    const response = rows(row({}, '2026-12-01'), row({}, '2026-12-07'));
    expect(parse(response)).toMatchObject({
      ok: true,
      value: { items: [{ day: '2026-12-01' }, { day: '2026-12-07' }], nextCursor: '2026-12-08' },
    });
  });

  const range = (start: unknown, end: unknown = start) => row({ dateRange: { start, end } });
  const { dateRange: _, ...noRange } = row();
  it.each<[string, unknown]>([
    ['the day before the window', row({}, '2026-11-30')],
    ['the day after the window', row({}, '2026-12-08')],
    ['two days', range(date(DAY), date('2026-12-03'))],
    ['the same day of two months', range(date(DAY), date('2026-11-02'))],
    ['the same day of two years', range(date(DAY), date('2027-12-02'))],
    ['no end', row({ dateRange: { start: date(DAY) } })],
    ['no range', noRange],
    ['no month', range({ year: 2026, day: 2 })],
    ['a day as text', range({ year: 2026, month: 12, day: '2' })],
    ['half a day', range({ year: 2026, month: 12, day: 2.5 })],
    ['no pivot', row({ pivotValues: [] })],
    ['two pivots', row({ pivotValues: Array(2).fill(`urn:li:sponsoredCampaign:${ID}`) })],
    ['a bare id', row({ pivotValues: [ID] })],
    ['a pivot that is no list', row({ pivotValues: `urn:li:sponsoredCampaign:${ID}` })],
    ['a row that is null', null],
    ['a row that is a list', [row()]],
    ['the same object and day twice', row({}, '2026-12-01')],
  ])('%s makes the answer an error', (_name, bad) => {
    // The good row beside it is not returned alone.
    expect(parse(rows(row({}, '2026-12-01'), bad))).toMatchObject(failure('unreadable'));
  });

  it('a day that does not exist inside the window makes the answer an error', () => {
    const response = rows(range({ year: 2027, month: 2, day: 30 }));
    const february = { from: '2027-02-26', to: '2027-03-04' };
    expect(parse(response, february)).toMatchObject(failure('unreadable'));
  });

  it.each(['', '{', 'null', '[]', '{}', '{"elements":null}', '{"elements":{}}'])(
    'the body %j is an error',
    (text) => {
      expect(parse(answer(text))).toMatchObject(failure('unreadable'));
    },
  );

  it('only a 200 is read, and no cut answer is', () => {
    const text = JSON.stringify({ elements: [row()], paging: { start: 0, count: 10, links: [] } });
    for (let status = 100; status < 600; status += 1) {
      expect(parse(answer(text, status)).ok, `${status}`).toBe(status === 200);
    }
    for (let end = 0; end < text.length; end += 1) {
      expect(parse(answer(text.slice(0, end))).ok, `${end}`).toBe(false);
    }
  });

  it('`paging` is not read, whatever it says', () => {
    const paging = { start: 0, count: 1, total: 900, links: [{ rel: 'next', href: '/x' }] };
    expect(parse(answer(JSON.stringify({ elements: [row()], paging })))).toEqual(
      parse(rows(row())),
    );
  });
});

describe('the numbers', () => {
  it.each<[string, number, number, number]>([
    // the text, the digits of the currency, the cost, the value of conversions
    ['19.91833', 2, 1992, 1991],
    ['0.0', 2, 0, 0],
    ['0.00000001', 2, 1, 0],
    ['0.29', 2, 29, 29],
    ['1250.0', 0, 1250, 1250],
    ['1250.01', 0, 1251, 1250],
    ['1.2345', 3, 1235, 1234],
    ['1.234', 3, 1234, 1234],
    ['12', 3, 12000, 12000],
    ['0E-10', 2, 0, 0],
    ['1E-7', 2, 1, 0],
    ['1.5E+3', 2, 150000, 150000],
    ['1.23456e2', 2, 12346, 12345],
    ['12.5e-1', 2, 125, 125],
    ['12e-2', 3, 120, 120],
    // More digits than `amounts.ts` takes: none is lost, and the answer is not refused.
    [`19.${'9'.repeat(40)}`, 2, 2000, 1999],
    [`5.${'0'.repeat(40)}`, 2, 500, 500],
    [`0.10${'0'.repeat(40)}1`, 2, 11, 10],
    [`1.2345${'0'.repeat(36)}`, 4, 12345, 12345],
    [`1.2345${'0'.repeat(36)}7`, 4, 12346, 12345],
    ['0E-40', 2, 0, 0],
    ['1E-40', 2, 1, 0],
  ])('%s with %s digits: cost %s, value %s, as text and as a number', (text, digits, up, down) => {
    const ctx = contextWith(digits);
    const wanted = { spendMinor: up, valueMinor: down };
    const amounts = { costInLocalCurrency: text, conversionValueInLocalCurrency: text };
    expect(figure(amounts, ctx)).toMatchObject(wanted);
    const json = JSON.stringify({ elements: [row(amounts)] }).replaceAll(`"${text}"`, text);
    expect(json).toContain(`:${text}`);
    expect(parse(answer(json), {}, ctx)).toMatchObject({ ok: true, value: { items: [wanted] } });
  });

  it('a metric that is missing is 0', () => {
    expect(figure({})).toStrictEqual({
      day: DAY,
      level: 'ad_group',
      id: ID,
      spendMinor: 100,
      impressions: 0,
      clicks: 0,
      leads: 0,
      valueMinor: 0,
    });
  });

  it('minus nothing is 0', () => {
    const text = JSON.stringify({ elements: [row({ clicks: 7 })] }).replace(':7}', ':-0}');
    const read = parse(answer(text));
    expect(read.ok && Object.is(read.value.items[0]?.clicks, 0)).toBe(true);
  });

  const AMOUNTS = ['', '-1', '-0.01', '+1', '1,5', '1.', '.5', 'NaN', '1e', 'e3', '1e999', '1 '];
  const NO_AMOUNTS = [...AMOUNTS, '90071992547409.92', -1, true, {}, ['1']];
  it.each<[string, unknown[]]>([
    ['costInLocalCurrency', [undefined, null, ...NO_AMOUNTS]],
    ['conversionValueInLocalCurrency', NO_AMOUNTS],
    ...['impressions', 'clicks', 'oneClickLeads'].map((name): [string, unknown[]] => [
      name,
      [-1, 1.5, '7', '', 2 ** 60, true, {}],
    ]),
  ])('a wrong %s makes the answer an error', (name, values) => {
    for (const wrong of values) {
      expect(figure({ [name]: wrong }), JSON.stringify(wrong)).toBe('unreadable');
    }
  });

  it('2,000 generated costs are never read lower, nor a whole unit higher', () => {
    const random = mulberry32(410_1015);
    for (let i = 0; i < 2_000; i += 1) {
      // No currency has one digit.
      const digits = [0, 2, 2, 3][Math.floor(random() * 4)] as number;
      const places = 1 + Math.floor(random() * 8);
      const units = BigInt(Math.floor(random() * 10 ** (1 + Math.floor(random() * 14))));
      const text = `${units}`.padStart(places + 1, '0');
      const amount = `${text.slice(0, -places)}.${text.slice(-places)}`;
      const read = figure({ costInLocalCurrency: amount }, contextWith(digits));
      const spent = typeof read === 'object' ? BigInt(read.spendMinor) : -1n;
      // Both sides in units of ten to the minus (places + digits).
      const real = units * 10n ** BigInt(digits);
      const over = spent * 10n ** BigInt(places) - real;
      expect(over >= 0n && over < 10n ** BigInt(places), `${amount} ${digits}`).toBe(true);
      const down = minorDown(amount, digits);
      expect(BigInt(down ?? -1), amount).toBe(over === 0n ? spent : spent - 1n);
    }
  });
});

it('the note says what an empty answer can mean, and how long LinkedIn keeps the days', () => {
  const { note } = WIRE_NOTES.readFigures ?? { note: '' };
  expect(note).toMatch(/empty answer .*may not read the account.*days without activity.*no row/);
  expect(note).toContain('6 months');
});
