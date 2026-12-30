// The wire of Microsoft Advertising imports no workspace package (Q41.802), so it has its own table
// of currencies. Our minor units are counted with `@erp/money`: a code or a number of digits that
// differs would send or read an amount wrong by ten times or more. The file is read as text, no import.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';

const FILE = fileURLToPath(
  new URL('../../../ads-wire-microsoft/src/vendor/currencies.json', import.meta.url),
);

describe('the currencies of the Microsoft wire', () => {
  const table: Record<string, unknown> = JSON.parse(readFileSync(FILE, 'utf8'));

  it('are the codes of @erp/money, none missing and none more', () => {
    expect(CURRENCY_CODES.length).toBeGreaterThan(150);
    expect(CURRENCY_CODES.filter((code) => !Object.hasOwn(table, code))).toEqual([]);
    expect(Object.keys(table).filter((code) => !CURRENCY_CODES.includes(code))).toEqual([]);
  });

  it('have the digits of @erp/money, also where ISO 4217 prints others', () => {
    const ours = Object.fromEntries(CURRENCY_CODES.map((code) => [code, currencyDigits(code)]));
    expect(table).toEqual(ours);
    expect(table).toMatchObject({ USD: 2, JPY: 0, KWD: 3, CLF: 4, HUF: 0, IDR: 0, COP: 0, IQD: 0 });
  });
});
