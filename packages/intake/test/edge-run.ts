// The amounts and dates a hostile or careless file holds. `edge.test.ts` (happy-dom) and
// `edge.node.test.ts` (node) both call this, so the two environments give the same answers.
import { expect, it } from 'vitest';
import { applyPlan, type RowIssue, type Transform } from '../src/index.ts';

type Answer = { value: unknown } | { issue: RowIssue['code'] };

/** What `applyPlan` makes of one cell; a second cell is the currency beside it. */
function answer(transform: Transform, cell: string, beside?: string): Answer {
  const { values, issues } = applyPlan(
    {
      source: 't',
      target: { typeKey: 'thing' },
      match: { by: 'link' },
      fields: [{ to: { fieldKey: 'f' }, from: { column: 'a' }, transform, onError: 'skip_value' }],
    },
    ['a', 'b'],
    [cell, beside ?? null],
  );
  const [issue] = issues;
  if (issue === undefined) return { value: values.f };
  expect(issue.value).toBe(cell);
  return { issue: issue.code };
}

const amountIn = (
  code: string,
  decimal: '.' | ',' = '.',
  thousands?: string,
): Extract<Transform, { kind: 'money' }> => ({
  kind: 'money',
  decimal,
  ...(thousands !== undefined && { thousands }),
  currency: { fixed: code },
});

/** Amounts in minor units, or the issue. */
const MONEY: Record<string, [Transform, string, number | RowIssue['code']][]> = {
  'signs, brackets and marks in every place': [
    [amountIn('SEK', ',', ' '), '(1 234,50) kr', -123_450],
    [amountIn('SEK', ',', ' '), '(1 234,50 kr)', -123_450],
    [amountIn('USD'), '-$5', -500],
    [amountIn('USD'), '$-5', -500],
    [amountIn('USD'), '($5)', -500],
    [amountIn('EUR', ',', '.'), '1.234,5678 EUR', 123_457],
  ],
  'a sign said twice or in no known place is no amount': [
    [amountIn('USD'), '--5', 'invalid_money'],
    [amountIn('USD'), '-$-5', 'invalid_money'],
    [amountIn('USD'), '-(5)', 'invalid_money'],
    [amountIn('USD'), '(-5)', 'invalid_money'],
    [amountIn('USD'), '5-', 'invalid_money'],
    [amountIn('USD'), '$5 USD', 'invalid_money'],
  ],
  'digits of other scripts are no amount, never another one': [
    [amountIn('SEK'), '\uff11\uff12', 'invalid_money'],
    [amountIn('SEK'), '\u0661\u0662', 'invalid_money'],
    [amountIn('SEK'), '1\u0662', 'invalid_money'],
  ],
  'a half goes away from zero on both sides': [
    [amountIn('SEK', ','), '0,005', 1],
    [amountIn('SEK', ','), '-0,005', -1],
    [amountIn('SEK', ','), '(0,005)', -1],
    [amountIn('SEK', ','), '0,0049', 0],
    [amountIn('SEK', ','), '0,015', 2],
  ],
  'currencies without digits and with three': [
    [amountIn('JPY'), '0.5', 1],
    [amountIn('JPY'), '-0.5', -1],
    [amountIn('JPY'), '0.4999999', 0],
    [amountIn('KWD'), '0.0005', 1],
    [amountIn('KWD'), '-0.0005', -1],
    [amountIn('KWD'), '1', 1000],
  ],
  'the safe limit and one beyond, after the rounding': [
    [amountIn('KWD'), '9007199254740.991', 9_007_199_254_740_991],
    [amountIn('KWD'), '9007199254740.992', 'out_of_range'],
    [amountIn('JPY'), '9007199254740991.4', 9_007_199_254_740_991],
    [amountIn('JPY'), '9007199254740991.5', 'out_of_range'],
    [amountIn('JPY'), '-9007199254740991.4', -9_007_199_254_740_991],
    [amountIn('JPY'), '-9007199254740991.5', 'out_of_range'],
  ],
  'a mark against the currency of the plan': [
    [amountIn('SEK'), '\u20ac5', 'unknown_currency'],
    [amountIn('SEK'), '5 $', 'unknown_currency'],
    [amountIn('EUR'), '5 kr', 'unknown_currency'],
    [amountIn('sek'), '5', 'unknown_currency'],
  ],
};

const date = (format: string): Transform => ({ kind: 'date', format });
const at = (zone: string, format = 'yyyy-MM-dd HH:mm'): Transform => ({
  kind: 'dateTime',
  format,
  zone,
});
const ISO = "yyyy-MM-dd'T'HH:mm:ss";
const HALF_DAY = 'yyyy-MM-dd h:mm a';

/** A day, an instant without its seconds, or null for the issue `invalid_date`. */
const DATES: Record<string, [Transform, string, string | null][]> = {
  '29 February, by the calendar': [
    [date('yyyy-MM-dd'), '2000-02-29', '2000-02-29'],
    [date('yyyy-MM-dd'), '1900-02-29', null],
    [date('yyyy-MM-dd'), '2100-02-29', null],
    [date('dd/MM/yy'), '29/02/00', '2000-02-29'],
    [date('dd/MM/yy'), '29/02/01', null],
  ],
  'years, months and days outside the calendar': [
    [date('yyyy-MM-dd'), '0999-12-31', null],
    [date('yyyy-MM-dd'), '10000-01-01', null],
    [date('yyyy-MM-dd'), '2024-00-10', null],
    [date('yyyy-MM-dd'), '2024-13-01', null],
    [date('yyyy-MM-dd'), '2024-04-31', null],
  ],
  'patterns with quotes': [
    [date("'v' yyyy-MM-dd"), 'v 2024-05-06', '2024-05-06'],
    [date("yyyy'\u00e5r' MM'm\u00e5n' dd"), '2024\u00e5r 05m\u00e5n 06', '2024-05-06'],
    [date("yyyy''MM''dd"), "2024'05'06", '2024-05-06'],
    [date("yyyy-MM-dd'"), '2024-05-06', null],
  ],
  'midnight and noon': [
    [at('UTC'), '2024-01-01 24:00', null],
    [at('UTC', HALF_DAY), '2024-01-01 12:00 AM', '2024-01-01T00:00'],
    [at('UTC', HALF_DAY), '2024-01-01 12:00 p.m.', '2024-01-01T12:00'],
    [at('UTC', HALF_DAY), '2024-01-01 0:00 AM', null],
  ],
  'both clock changes of a southern zone': [
    [at('Australia/Sydney'), '2024-04-07 02:30', '2024-04-06T15:30'], // twice: the first
    [at('Australia/Sydney'), '2024-10-06 02:30', '2024-10-05T16:30'], // skipped: 03:30
  ],
  'clock changes at midnight': [
    [at('America/Santiago'), '2024-04-06 23:30', '2024-04-07T02:30'],
    [at('America/Santiago'), '2024-09-08 00:30', '2024-09-08T04:30'],
    [at('America/Sao_Paulo', 'dd/MM/yyyy'), '04/11/2018', '2018-11-04T03:00'],
  ],
  'a clock that changes by half an hour': [
    [at('Australia/Lord_Howe'), '2024-04-07 01:45', '2024-04-06T14:45'],
    [at('Australia/Lord_Howe'), '2024-10-06 02:15', '2024-10-05T15:45'],
  ],
  'zones of half and quarter hours': [
    [at('Asia/Kathmandu'), '2024-06-05 10:00', '2024-06-05T04:15'],
    [at('Australia/Adelaide'), '2024-04-07 02:30', '2024-04-06T16:00'],
    [at('America/St_Johns'), '2024-03-10 02:30', '2024-03-10T06:00'],
  ],
  'offsets up to 14 hours on both sides': [
    [at('Asia/Tokyo', ISO), '2024-01-01T00:00:00-14:00', '2024-01-01T14:00'],
    [at('Asia/Tokyo', ISO), '2024-01-01T00:00:00 +1400', '2023-12-31T10:00'],
    [at('Asia/Tokyo', ISO), '2024-01-01T00:00:00-14:01', null],
    [at('Asia/Tokyo', ISO), '2024-01-01T00:00:00+15', null],
    [at('Asia/Tokyo', ISO), '2024-01-01T00:00:00+99:99', null],
  ],
};

export function registerMoneyAndDateTests(windowType: 'object' | 'undefined'): void {
  for (const [title, cases] of Object.entries(MONEY)) {
    it(`edge: money, ${title}`, () => {
      expect(typeof window).toBe(windowType);
      for (const [transform, cell, expected] of cases) {
        const code = 'currency' in transform && 'fixed' in transform.currency;
        const currency = code ? (transform as ReturnType<typeof amountIn>).currency : {};
        const wanted =
          typeof expected === 'number'
            ? { value: { amount: expected, currency: (currency as { fixed: string }).fixed } }
            : { issue: expected };
        expect({ cell, ...answer(transform, cell) }).toStrictEqual({ cell, ...wanted });
      }
    });
  }
  it('edge: money, the cell beside it is asked first and may be no currency', () => {
    const transform: Transform = { kind: 'money', decimal: '.', currency: { column: 'b' } };
    expect(answer(transform, 'kr 5', ' SEK ')).toEqual({ value: { amount: 500, currency: 'SEK' } });
    const { issues } = applyPlan(
      {
        source: 't',
        target: { typeKey: 'thing' },
        match: { by: 'link' },
        fields: [{ to: { fieldKey: 'f' }, from: { column: 'a' }, transform, onError: 'skip_row' }],
      },
      ['a', 'b'],
      ['5', '__proto__'],
      { defaultCurrency: 'SEK' },
    );
    expect(issues).toEqual([
      { to: 'f', column: 'a', value: '__proto__', code: 'unknown_currency' },
    ]);
  });
  for (const [title, cases] of Object.entries(DATES)) {
    it(`edge: dates, ${title}`, () => {
      expect(typeof window).toBe(windowType);
      for (const [transform, cell, expected] of cases) {
        const instant = transform.kind === 'dateTime' ? `${expected}:00.000Z` : expected;
        const wanted = expected === null ? { issue: 'invalid_date' } : { value: instant };
        expect({ cell, ...answer(transform, cell) }).toStrictEqual({ cell, ...wanted });
      }
    });
  }
}
