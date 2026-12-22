// @vitest-environment node
// Q18.10: the fixed case tables run in vitest's `browser` project (happy-dom) through their own
// test files and once more here in node, each exactly as its own file runs it, one test per case.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  balanceSheet,
  checkEntry,
  cp437Decode,
  cp437Encode,
  ecSalesList,
  incomeStatement,
  invoiceEntry,
  mergeLines,
  parseSie,
  paymentEntry,
  runningBalance,
  type SieExport,
  type SieFile,
  settlementLine,
  splitRange,
  trialBalance,
  wholeUnits,
  writeSie4,
} from '../src/index.ts';
import { ENTRY_CASES, MERGE_CASES } from './entry-cases.ts';
import { accountMap } from './helpers/account-map.ts';
import { INVOICE_CASES } from './rules/invoice-cases.ts';
import { PAYMENT_CASES, SETTLEMENT_CASES } from './rules/payment-cases.ts';
import { DIMS, DIMS_TEXT, SMALL, SMALL_TEXT } from './sie/fixtures.ts';
import { PARSE_CASES, type ParseCase } from './sie/parse-cases.ts';
import {
  INCOME_CASES,
  RUNNING_CASES,
  SHEET_CASES,
  SPLIT_CASES,
  TRIAL_CASES,
} from './sums-cases.ts';
import { EC_CASES, WHOLE_UNIT_CASES } from './vat-cases.ts';

const golden = join(dirname(fileURLToPath(import.meta.url)), 'sie', 'golden');
const read = (name: string): number[] => Array.from(readFileSync(join(golden, name)));
const encode = (lines: string[]): number[] =>
  Array.from(cp437Encode(lines.map((l) => `${l}\r\n`).join('')));

/** The text lines `writeSie4` gives for `input` (as write.test.ts). */
function lines(input: SieExport): string[] {
  const text = cp437Decode(writeSie4(input));
  expect(text.endsWith('\r\n')).toBe(true);
  return text.slice(0, -2).split('\r\n');
}

/** As parse.test.ts. */
function parse(c: ParseCase) {
  return parseSie(cp437Encode(c.text), c.digits === undefined ? undefined : { digits: c.digits });
}

function data(file: SieFile) {
  const { flag, format, sieType, warnings, ...rest } = file;
  return rest;
}

function withoutDigits(input: SieExport) {
  const { digits, ...rest } = input;
  return rest;
}

describe('node: checkEntry', () => {
  it.each(ENTRY_CASES)('$name', ({ lines, opts, expected }) => {
    expect(checkEntry(lines, opts)).toEqual(expected);
  });
});

describe('node: mergeLines', () => {
  it.each(MERGE_CASES)('$name', ({ lines, expected }) => {
    const before = structuredClone(lines);
    expect(mergeLines(lines)).toEqual(expected);
    expect(lines).toEqual(before);
  });
});

describe('node: invoiceEntry', () => {
  it.each(INVOICE_CASES)('$name', ({ input, roles, taxAccounts, expected }) => {
    expect(invoiceEntry(input, accountMap(roles, taxAccounts))).toStrictEqual(expected);
  });
});

describe('node: paymentEntry', () => {
  it.each(PAYMENT_CASES)('$name', ({ input, roles, expected }) => {
    expect(paymentEntry(input, accountMap(roles))).toStrictEqual(expected);
  });
});

describe('node: settlementLine', () => {
  it.each(SETTLEMENT_CASES)('$name', ({ left, roles, customerId, expected }) => {
    const result =
      customerId === undefined
        ? settlementLine(left, accountMap(roles))
        : settlementLine(left, accountMap(roles), customerId);
    expect(result).toStrictEqual(expected);
  });
});

describe('node: splitRange', () => {
  it.each(SPLIT_CASES)('$name', (c) => {
    if ('throws' in c) expect(() => splitRange(c.from, c.to)).toThrow(RangeError);
    else expect(splitRange(c.from, c.to)).toEqual(c.expected);
  });
});

describe('node: trialBalance', () => {
  it.each(TRIAL_CASES)('$name', ({ accounts, opening, period, opts, expected }) => {
    expect(trialBalance(accounts, opening, period, opts)).toEqual(expected);
  });
});

describe('node: balanceSheet', () => {
  it.each(SHEET_CASES)('$name', ({ accounts, upTo, resultOfYear, resultEarlier, expected }) => {
    expect(balanceSheet(accounts, upTo, resultOfYear, resultEarlier)).toEqual(expected);
  });
});

describe('node: incomeStatement', () => {
  it.each(INCOME_CASES)('$name', ({ accounts, sums, expected }) => {
    expect(incomeStatement(accounts, sums)).toEqual(expected);
  });
});

describe('node: runningBalance', () => {
  it.each(RUNNING_CASES)('$name', ({ opening, lines, expected }) => {
    expect(runningBalance(opening, lines)).toEqual(expected);
  });
});

describe('node: wholeUnits', () => {
  it.each(WHOLE_UNIT_CASES)('$name', (c) => {
    if ('throws' in c) {
      expect(() => wholeUnits(c.minor, c.digits)).toThrow(RangeError);
    } else {
      expect(Object.is(wholeUnits(c.minor, c.digits), c.expected)).toBe(true);
    }
  });
});

describe('node: ecSalesList', () => {
  it.each(EC_CASES)('$name', ({ rows, digits, expected }) => {
    const before = JSON.stringify(rows);
    const got = digits === undefined ? ecSalesList(rows) : ecSalesList(rows, digits);
    expect(got).toEqual(expected);
    for (const r of got) {
      expect(Object.is(r.goods, -0)).toBe(false);
      expect(Object.is(r.services, -0)).toBe(false);
    }
    expect(JSON.stringify(rows)).toBe(before);
  });
});

describe('node: PARSE_CASES', () => {
  it.each(PARSE_CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const r = parse(c);
    if (c.issues !== undefined) expect(r).toEqual({ ok: false, issues: c.issues });
    else expect(r.ok ? r.file.warnings : r).toEqual(c.warnings ?? []);
  });
});

describe('node: golden files', () => {
  it.each([
    ['small.se', SMALL, SMALL_TEXT],
    ['dims.se', DIMS, DIMS_TEXT],
  ] as const)('%s is the hand-written text and what writeSie4 gives', (file, input, text) => {
    const bytes = read(file);
    expect(encode(text)).toEqual(bytes);
    const got = writeSie4(input);
    expect(got).toBeInstanceOf(Uint8Array);
    expect(lines(input)).toEqual(text);
    expect(Array.from(got)).toEqual(bytes);
  });

  it('reads golden/small.se back to SMALL', () => {
    const r = parseSie(readFileSync(join(golden, 'small.se')));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(data(r.file)).toEqual(withoutDigits(SMALL));
    expect([r.file.flag, r.file.format, r.file.sieType, r.file.warnings]).toEqual([
      0,
      'PC8',
      4,
      [],
    ]);
  });

  it('reads golden/dims.se back to DIMS with the ? and space the writer put in', () => {
    const r = parseSie(readFileSync(join(golden, 'dims.se')), { digits: 2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const want = structuredClone(withoutDigits(DIMS));
    (want.accounts[0] as { name: string }).name = 'Bank konto';
    (want.accounts[2] as { name: string }).name = 'Försäljning ?';
    expect(data(r.file)).toEqual(want);
    expect(r.file.entity).toEqual({ name: 'Dims "Test" AB', orgNumber: null });
    expect(r.file.vouchers[0]?.series).toBe('B 2');
    expect(r.file.vouchers[0]?.text).toBe('Faktura "12" \\ kund');
  });
});
