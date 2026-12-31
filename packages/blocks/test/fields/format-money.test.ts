// An amount shows the digits of `@erp/money`, whatever the browser's own table says: Chromium's
// shows RSD without decimals, so a price of 1,299.40 read as 1,299 while 1,299.40 was charged.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '../../src/fields/format.ts';

const Real = Intl.NumberFormat;

/** A browser whose table gives every currency no decimals, unless the caller says how many. */
class NoDecimals extends Real {
  constructor(lang?: string, options?: Intl.NumberFormatOptions) {
    super(lang, { minimumFractionDigits: 0, maximumFractionDigits: 0, ...options });
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('formatMoney', () => {
  it.each([
    ['RSD', 129940, '1,299.40'],
    ['EUR', 1234, '12.34'],
    ['EUR', 1200, '12.00'],
    ['JPY', 1299, '1,299'],
    ['KWD', 1234, '1.234'],
  ])('%s %i reads %s in a browser with another table', (currency, amount, shown) => {
    const plain = formatMoney({ amount, currency }, 'en');
    expect(plain).toContain(shown);
    vi.stubGlobal('Intl', { ...Intl, NumberFormat: NoDecimals });
    expect(formatMoney({ amount, currency }, 'en')).toBe(plain);
  });
});
