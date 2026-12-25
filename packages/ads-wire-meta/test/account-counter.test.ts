// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getAccount } from '../src/accounts.ts';
import { metaAds } from '../src/dsa.ts';
import type { WireContext } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext } from './conformance/context.ts';

const { readAccountCounter } = metaAds;
const inCurrency = (currency: string, currencyDigits: number): WireContext => ({
  ...{ ...defaultContext, currency, currencyDigits },
});
const account = { id: 'act_1001', account_id: '1001', currency: 'USD', amount_spent: '12345' };
const parse = (more: object, ctx: WireContext = defaultContext) =>
  readAccountCounter.parse(ctx, {}, respond({ ...account, currency: ctx.currency, ...more }));
const read = (more: object, ctx?: WireContext) => goodOf(parse(more, ctx));
const badCurrency = { class: 'invalid', code: 'bad_currency', outcome: 'not_applied' };

describe('readAccountCounter', () => {
  it('counter: asks the account for four fields', () => {
    const { url } = readAccountCounter.build(defaultContext, {});
    expect(new URL(url).pathname).toBe('/v27.0/act_1001');
    expect(queryOf(url).fields).toBe('account_id,currency,spend_cap,amount_spent');
  });

  it.each([[undefined], [null], ['0'], [0]])(
    'counter: with the limit %j there is none, and the count is told',
    (spend_cap) => {
      expect(read({ spend_cap })).toEqual({ counterMinor: 12_345, limitMinor: null });
    },
  );

  it('counter: with a limit both are told, and a count of 0 is one', () => {
    expect(read({ spend_cap: '235000' })).toEqual({ counterMinor: 12_345, limitMinor: 235_000 });
    expect(read({ spend_cap: 235_000, amount_spent: 7 })).toEqual({
      counterMinor: 7,
      limitMinor: 235_000,
    });
    expect(read({ amount_spent: '0' })).toEqual({ counterMinor: 0, limitMinor: null });
  });

  it.each<[string, number, string, number]>([
    // Meta's unit is finer than ours: down.
    ['PKR', 0, '10040', 100],
    ['PKR', 0, '10099', 100],
    ['PKR', 0, '10000', 100],
    ['PKR', 0, '99', 0],
    // Whole units at Meta, hundredths with us.
    ['TWD', 2, '320', 32_000],
    // Hundredths at Meta, thousandths with us.
    ['BHD', 3, '1234', 12_340],
    ['JPY', 0, '1500', 1_500],
  ])('counter: %s with %i digits reads %s as %i', (currency, digits, amount, minor) => {
    const ctx = inCurrency(currency, digits);
    expect(read({ amount_spent: amount, spend_cap: amount }, ctx)).toEqual({
      ...{ counterMinor: minor, limitMinor: minor },
    });
  });

  it('counter: never more than getAccount says is spent, and less only by the rest', () => {
    const ctx = inCurrency('PKR', 0);
    const whole = { name: 'A', timezone_name: 'Asia/Karachi', account_status: 1 };
    for (const spent of [0, 1, 99, 100, 101, 10_040, 7_654_321]) {
      const more = { ...account, ...whole, currency: 'PKR', spend_cap: '900000000' };
      const body = { ...more, amount_spent: `${spent}` };
      const up = goodOf(getAccount.parse(ctx, {}, respond(body))).cap?.spentMinor ?? -1;
      const { counterMinor } = read(body, ctx);
      expect(counterMinor * 100).toBeLessThanOrEqual(spent);
      expect(up - counterMinor).toBe(spent % 100 === 0 ? 0 : 1);
    }
  });

  it.each([['1002'], ['act_1001'], [''], [null], [undefined], [{}]])(
    'counter: an answer about the account %j is unreadable',
    (account_id) => {
      expect(errorOf(parse({ account_id }))).toMatchObject(unreadable);
    },
  );

  it.each([undefined, null, '', '-5', '12.5', 'many', -1, 1.5, true, [], '9'.repeat(40)])(
    'counter: the count %j is an error, and never 0',
    (amount_spent) => {
      expect(errorOf(parse({ amount_spent }))).toMatchObject(unreadable);
    },
  );

  it('counter: a limit that is no amount is an error, and never "no limit"', () => {
    for (const spend_cap of ['', '-1', '12.5', false, {}]) {
      expect(errorOf(parse({ spend_cap })), String(spend_cap)).toMatchObject(unreadable);
    }
  });

  it('counter: another currency, an unknown one and one Meta does not list are bad_currency', () => {
    expect(errorOf(parse({ currency: 'EUR' }))).toMatchObject(badCurrency);
    expect(errorOf(parse({}, inCurrency('EUR', 3)))).toMatchObject(badCurrency);
    // Withdrawn: Meta lists it, we do not know it. AMD: the other way round.
    for (const [currency, digits] of [
      ['BGN', 2],
      ['QQQ', 2],
      ['AMD', 2],
    ] as const) {
      expect(errorOf(parse({}, inCurrency(currency, digits))), currency).toMatchObject(badCurrency);
    }
    for (const currency of [null, '', 'usd', 'US', 7]) {
      expect(errorOf(parse({ currency })), String(currency)).toMatchObject(unreadable);
    }
    expect(() => readAccountCounter.build(inCurrency('QQQ', 2), {})).toThrow(TypeError);
  });

  it("counter: Meta's own error stays what it is", () => {
    const response = respond({ ...account, error: { code: 190 } }, 401);
    expect(errorOf(readAccountCounter.parse(defaultContext, {}, response)).code).toBe('190');
  });

  it('counter: 5,000 broken answers', () => {
    expectSturdy(readAccountCounter, {}, [account, { ...account, spend_cap: '235000' }]);
  });
});
