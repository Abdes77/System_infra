import { describe, expect, it } from 'vitest';
import { amountOf, resultValue } from '../../../src/advertising/results/value.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';

/** What the case says the function returns. */
const expected = (attack: ResultAttack): unknown =>
  JSON.parse(
    / returns (\{.*\}|"[^"]*"|true|false|null)/.exec(attack.expect[0] ?? '')?.[1] ?? 'not said',
  );

const of = (valueMinor: number, currency: string, accountCurrency: string, rate: string | null) =>
  resultValue({ kind: 'won', amount: { valueMinor, currency }, accountCurrency, rate });

describe('amountOf', () => {
  it('reads the money of a record, also below zero, and nothing else as money', () => {
    expect(amountOf({ amount: 125_000, currency: 'USD' })).toEqual({
      valueMinor: 125_000,
      currency: 'USD',
    });
    expect(amountOf({ amount: -5, currency: 'EUR' })).toEqual({ valueMinor: -5, currency: 'EUR' });
    for (const value of [undefined, null, 5, '5', true, ['5']]) expect(amountOf(value)).toBeNull();
  });
});

describe('resultValue', () => {
  it("names the amount in the account's currency", () => {
    expect(of(125_000, 'USD', 'USD', null)).toEqual({ valueMinor: 125_000, currency: 'USD' });
    expect(of(0, 'EUR', 'EUR', null)).toEqual({ valueMinor: 0, currency: 'EUR' });
  });

  it('converts across other numbers of decimals, half away from zero', () => {
    // 1,000 yen are 6.50 euros; 1.000 dinar is 3 euros; 0.05 euros at 100 are 5 yen.
    expect(of(1_000, 'JPY', 'EUR', '0.0065')).toEqual({ valueMinor: 650, currency: 'EUR' });
    expect(of(1_000, 'KWD', 'EUR', '3')).toEqual({ valueMinor: 300, currency: 'EUR' });
    expect(of(5, 'EUR', 'JPY', '100')).toEqual({ valueMinor: 5, currency: 'JPY' });
    expect(of(1, 'EUR', 'KWD', '0.3335')).toEqual({ valueMinor: 3, currency: 'KWD' });
    expect(of(1, 'EUR', 'USD', '1.5')).toEqual({ valueMinor: 2, currency: 'USD' });
  });

  it('has no value without a rate, an amount or a sound one', () => {
    expect(of(100, 'SEK', 'USD', null)).toBeNull();
    expect(of(100, 'SEK', 'USD', 'soon')).toBeNull();
    expect(of(100, 'SEK', 'USD', '0')).toBeNull();
    expect(of(-1, 'USD', 'USD', null)).toBeNull();
    expect(of(Number.MAX_SAFE_INTEGER + 1, 'USD', 'USD', null)).toBeNull();
    expect(of(1.5, 'USD', 'USD', null)).toBeNull();
    expect(of(Number.MAX_SAFE_INTEGER, 'EUR', 'USD', '2')).toBeNull();
    expect(of(1, 'Ann Example', 'Ann Example', null)).toBeNull();
    expect(of(1, 'USD', 'Ann Example', '1')).toBeNull();
    const none = { kind: 'won', accountCurrency: 'USD', rate: null } as const;
    expect(resultValue({ ...none, amount: null })).toBeNull();
    expect(resultValue({ ...none, amount: undefined as never })).toBeNull();
  });

  it('gives only a won result a value', () => {
    const amount = { valueMinor: 1, currency: 'USD' };
    const input = { kind: 'qualified', amount, accountCurrency: 'USD', rate: null } as const;
    expect(resultValue(input)).toBeNull();
  });
});

type Input = Parameters<typeof resultValue>[0];
const run = (attack: ResultAttack) => {
  const got = resultValue(factsOf(attack, 'resultValue') as unknown as Input);
  expect(got).toEqual(expected(attack));
};

describe('attack cases', () => {
  it('leaks-13: A name in the amount', () => {
    run(resultAttack('leaks-13'));
  });
  it('leaks-14: A name in the currency', () => {
    run(resultAttack('leaks-14'));
  });
  it('leaks-15: A foreign currency without a rate', () => {
    run(resultAttack('leaks-15'));
  });
  it('leaks-16: An amount below 0', () => {
    run(resultAttack('leaks-16'));
  });
});
