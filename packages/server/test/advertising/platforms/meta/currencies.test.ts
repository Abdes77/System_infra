// The currencies of the Meta wire against those of `@erp/money`: the wire keeps its own table, so a
// test holds the two together. An amount of a code with other digits would be wrong by a power of ten.
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { readFigures } from '../../../../../ads-wire-meta/src/figures.ts';
import { digitsOf } from '../../../../../ads-wire-meta/src/tables.ts';
import currencies from '../../../../../ads-wire-meta/src/vendor/currencies.json' with {
  type: 'json',
};
import { errorOf, goodOf, respond } from '../../../../../ads-wire-meta/test/answer.ts';
import { defaultContext } from '../../../../../ads-wire-meta/test/conformance/context.ts';

const WIRE: Readonly<Record<string, number>> = currencies.digits;
const input = { level: 'account', from: '2026-12-01', to: '2026-12-01', cursor: null } as const;
const row = { account_id: '1001', date_start: '2026-12-01', date_stop: '2026-12-01', spend: '7' };

const read = (currency: string, digits: number) =>
  readFigures.parse(
    { ...defaultContext, currency, currencyDigits: digits },
    input,
    respond({ data: [row] }),
  );

describe('the currencies of the wire and of @erp/money', () => {
  it('every code of @erp/money is in the wire, with the same digits', () => {
    expect(CURRENCY_CODES).toHaveLength(176);
    const differ = CURRENCY_CODES.filter((code) => digitsOf(code) !== currencyDigits(code));
    expect(differ).toEqual([]);
  });

  it('every code of the wire is in @erp/money, with the same digits', () => {
    const extra = Object.keys(WIRE).filter((code) => !CURRENCY_CODES.includes(code));
    expect(extra).toEqual([]);
    for (const [code, digits] of Object.entries(WIRE)) {
      expect(digits, code).toBe(currencyDigits(code));
    }
  });

  it.each(CURRENCY_CODES)('%s: read with its own digits, refused with one more', (code) => {
    const digits = currencyDigits(code);
    expect(goodOf(read(code, digits)).items[0]?.spendMinor).toBe(7 * 10 ** digits);
    expect(errorOf(read(code, digits + 1))).toMatchObject({ class: 'invalid' });
  });
});
