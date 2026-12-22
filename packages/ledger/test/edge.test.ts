// T18PS10: the edge cases the build steps and their reviews left open. Correctness probes only,
// no time bound (the timing probes are in edge.slow.test.ts); one test per probe that found
// something or pins a corner. Runs in the `browser` project (happy-dom).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_KINDS,
  ACCOUNT_ROLES,
  addSums,
  balanceSheet,
  checkChart,
  checkEntry,
  cp437Encode,
  type EntryLine,
  ecSalesList,
  entryTotals,
  type InvoicePostingInput,
  incomeStatement,
  invoiceEntry,
  type LedgerAccount,
  mergeLines,
  type PaymentPostingInput,
  parseSie,
  paymentEntry,
  REPORT_LINES,
  reportLine,
  reverseLines,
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
import { int, random } from './helpers/random.ts';
import { INVOICE_CASES } from './rules/invoice-cases.ts';
import { PAYMENT_CASES, SETTLEMENT_CASES } from './rules/payment-cases.ts';
import { DIMS, SMALL } from './sie/fixtures.ts';
import {
  INCOME_CASES,
  RUNNING_CASES,
  SHEET_CASES,
  SPLIT_CASES,
  TRIAL_CASES,
} from './sums-cases.ts';
import { EC_CASES, WHOLE_UNIT_CASES } from './vat-cases.ts';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** `value` frozen all the way down (a caller's frozen data). */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** A deep copy, frozen all the way down. */
const frozen = <T>(value: T): T => deepFreeze(structuredClone(value));

/** Values passed where a number is expected. */
const NOT_NUMBERS: unknown[] = [
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  Number.NaN,
  '100',
  '',
  undefined,
  null,
  true,
  10n,
  {},
];

/** Whether a -0 appears anywhere in `value`. */
function hasNegativeZero(value: unknown): boolean {
  if (typeof value === 'number') return Object.is(value, -0);
  if (value !== null && typeof value === 'object')
    return Object.values(value).some(hasNegativeZero);
  return false;
}

const L = (accountId: string, debit: number, credit: number, x: Partial<EntryLine> = {}) => ({
  accountId,
  debit,
  credit,
  ...x,
});

// --- purity ------------------------------------------------------------------------------------

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe('purity of src', () => {
  it('uses no clock, randomness, locale or code from data in any file', () => {
    const files = sourceFiles(src);
    expect(files.length).toBeGreaterThanOrEqual(10);
    const banned = /Date\.now|new Date\(\s*\)|Math\.random|Intl\.|toLocale|eval\(|new Function/;
    const found = files.filter((f) => banned.test(readFileSync(f, 'utf8')));
    expect(found).toEqual([]);
  });
});

// --- the exported tables -----------------------------------------------------------------------

describe('the exported tables', () => {
  it('are frozen all the way down, so a caller cannot change them', () => {
    const tables = [ACCOUNT_KINDS, REPORT_LINES, ACCOUNT_ROLES];
    for (const table of tables) expect(Object.isFrozen(table)).toBe(true);
    for (const l of REPORT_LINES) {
      expect([Object.isFrozen(l), Object.isFrozen(l.kinds), Object.isFrozen(l.label)]).toEqual([
        true,
        true,
        true,
      ]);
    }
    for (const r of ACCOUNT_ROLES) {
      expect([Object.isFrozen(r), Object.isFrozen(r.kinds), Object.isFrozen(r.label)]).toEqual([
        true,
        true,
        true,
      ]);
    }
    expect(() => {
      (ACCOUNT_KINDS as string[]).push('x');
    }).toThrow(TypeError);
    expect(() => {
      (REPORT_LINES[0] as { order: number }).order = 1;
    }).toThrow(TypeError);
    expect(() => {
      (ACCOUNT_ROLES[0]?.label as Record<string, string>).en = 'x';
    }).toThrow(TypeError);
    expect(reportLine('bs.assets.cash')).toBe(REPORT_LINES[6]);
  });

  it('hands statements a copy of a report line label, never the frozen table entry', () => {
    const bank: LedgerAccount = {
      id: 'b',
      number: '1930',
      name: 'Bank',
      kind: 'asset',
      reportLine: 'bs.assets.cash',
    };
    const sheet = balanceSheet([bank], [{ accountId: 'b', debit: 5, credit: 0 }], [], []);
    const label = sheet.assets[0]?.label as Record<string, string>;
    expect(label).toEqual({ en: 'Cash and bank' });
    expect(label).not.toBe(reportLine('bs.assets.cash')?.label);
    label.en = 'changed';
    expect(reportLine('bs.assets.cash')?.label.en).toBe('Cash and bank');
  });
});

// --- frozen inputs, never mutated --------------------------------------------------------------

describe('frozen inputs give the same results and are not changed', () => {
  it('checkEntry, mergeLines, reverseLines and entryTotals', () => {
    for (const c of ENTRY_CASES) {
      const lines = frozen(c.lines);
      expect(checkEntry(lines, c.opts === undefined ? undefined : frozen(c.opts))).toEqual(
        c.expected,
      );
      expect(entryTotals(lines)).toEqual(entryTotals(c.lines));
      expect(reverseLines(lines)).toEqual(reverseLines(c.lines));
      expect(lines).toEqual(c.lines);
    }
    for (const c of MERGE_CASES) {
      const lines = frozen(c.lines);
      expect(mergeLines(lines)).toEqual(c.expected);
      expect(lines).toEqual(c.lines);
    }
  });

  it('invoiceEntry, paymentEntry and settlementLine', () => {
    for (const c of INVOICE_CASES) {
      const input = frozen(c.input);
      expect(invoiceEntry(input, accountMap(c.roles, c.taxAccounts))).toStrictEqual(c.expected);
      expect(input).toEqual(c.input);
    }
    for (const c of PAYMENT_CASES) {
      const input = frozen(c.input);
      expect(paymentEntry(input, accountMap(c.roles))).toStrictEqual(c.expected);
      expect(input).toEqual(c.input);
    }
    for (const c of SETTLEMENT_CASES) {
      const got = settlementLine(c.left, accountMap(c.roles), c.customerId ?? null);
      expect(got).toStrictEqual(c.expected);
    }
  });

  it('the report arithmetic', () => {
    for (const c of SPLIT_CASES) {
      if ('throws' in c) expect(() => splitRange(c.from, c.to)).toThrow(RangeError);
      else expect(splitRange(c.from, c.to)).toEqual(c.expected);
    }
    for (const c of TRIAL_CASES) {
      const args = frozen([c.accounts, c.opening, c.period] as const);
      expect(trialBalance(args[0], args[1], args[2], c.opts)).toEqual(c.expected);
      expect(args).toEqual([c.accounts, c.opening, c.period]);
    }
    for (const c of SHEET_CASES) {
      const args = frozen([c.accounts, c.upTo, c.resultOfYear, c.resultEarlier] as const);
      expect(balanceSheet(...args)).toEqual(c.expected);
      expect(args).toEqual([c.accounts, c.upTo, c.resultOfYear, c.resultEarlier]);
    }
    for (const c of INCOME_CASES) {
      const args = frozen([c.accounts, c.sums] as const);
      expect(incomeStatement(...args)).toEqual(c.expected);
      expect(args).toEqual([c.accounts, c.sums]);
    }
    for (const c of RUNNING_CASES) {
      const lines = frozen(c.lines);
      expect(runningBalance(c.opening, lines)).toEqual(c.expected);
    }
    const a = frozen([{ accountId: 'a', debit: 1, credit: 0 }]);
    const b = frozen([{ accountId: 'a', debit: 2, credit: 3 }]);
    expect(addSums(a, b)).toEqual([{ accountId: 'a', debit: 3, credit: 3 }]);
    expect(a).toEqual([{ accountId: 'a', debit: 1, credit: 0 }]);
  });

  it('the VAT figures', () => {
    for (const c of WHOLE_UNIT_CASES) {
      if ('throws' in c) expect(() => wholeUnits(c.minor, c.digits)).toThrow(RangeError);
      else expect(Object.is(wholeUnits(c.minor, c.digits), c.expected)).toBe(true);
    }
    for (const c of EC_CASES) {
      const rows = frozen(c.rows);
      expect(c.digits === undefined ? ecSalesList(rows) : ecSalesList(rows, c.digits)).toEqual(
        c.expected,
      );
      expect(rows).toEqual(c.rows);
    }
  });

  it('checkChart', () => {
    const chart = frozen({
      accounts: [
        { number: '1510', kind: 'asset', reportLine: 'bs.assets.receivables' },
        { number: '1510', kind: 'asset', reportLine: 'bs.assets.receivables' },
      ],
      roles: { receivables: '1510' },
      taxAccounts: { S25: { output: '2611' } },
    });
    const copy = structuredClone(chart);
    expect(checkChart(chart, frozen({ roles: ['receivables'] }))).toEqual([
      { path: 'accounts.1.number', code: 'duplicate_number' },
      { path: 'taxAccounts.S25.output', code: 'unknown_account' },
    ]);
    expect(chart).toEqual(copy);
  });

  it('writeSie4 and parseSie', () => {
    for (const x of [SMALL, DIMS]) {
      const input = frozen(x);
      expect(Array.from(writeSie4(input))).toEqual(Array.from(writeSie4(x)));
      expect(input).toEqual(x);
    }
    const bytes = writeSie4(SMALL);
    const copy = Uint8Array.from(bytes);
    parseSie(bytes);
    expect(bytes).toEqual(copy);
  });
});

// --- amounts that are not safe integers --------------------------------------------------------

describe('-0, Infinity, strings and missing members', () => {
  it('checkEntry counts -0 as 0 and refuses every other non-number as out_of_range', () => {
    expect(checkEntry([L('a', -0, -0)])).toEqual([{ path: 'lines.0', code: 'line_empty' }]);
    expect(checkEntry([L('a', 5, -0), L('b', -0, 5)])).toEqual([]);
    for (const bad of NOT_NUMBERS) {
      const lines = [
        { accountId: 'a', debit: bad, credit: 0 },
        { accountId: 'b', debit: 0, credit: bad },
      ] as unknown as EntryLine[];
      expect(checkEntry(lines), String(bad)).toEqual([
        { path: 'lines.0.debit', code: 'out_of_range' },
        { path: 'lines.1.credit', code: 'out_of_range' },
      ]);
    }
    const missing = [{ accountId: 'a' }, { accountId: 'b', debit: 1 }] as unknown as EntryLine[];
    expect(checkEntry(missing)).toEqual([
      { path: 'lines.0.debit', code: 'out_of_range' },
      { path: 'lines.0.credit', code: 'out_of_range' },
      { path: 'lines.1.credit', code: 'out_of_range' },
    ]);
  });

  it('entryTotals never gives -0 and never concatenates a string (found: "0100")', () => {
    const t = entryTotals([L('a', -0, 0), L('b', 0, -0)]);
    expect(Object.is(t.debit, 0) && Object.is(t.credit, 0) && Object.is(t.difference, 0)).toBe(
      true,
    );
    const lines = [{ accountId: 'a', debit: '100', credit: 0 }] as unknown as EntryLine[];
    const got = entryTotals(lines);
    expect(typeof got.debit).toBe('number');
    expect(got.debit).toBeNaN();
    expect(got.difference).toBeNaN();
    const none = entryTotals([{ accountId: 'a' }] as unknown as EntryLine[]);
    expect([none.debit, none.credit]).toEqual([Number.NaN, Number.NaN]);
  });

  it('mergeLines turns no non-number into a sound amount, so checkEntry refuses it (found)', () => {
    // Before the fix `'100' - 0` gave a line of debit 100 that checkEntry accepted.
    for (const bad of ['100', null, true, undefined, {}]) {
      const lines = [
        { accountId: 'a', debit: bad, credit: 0 },
        { accountId: 'b', debit: 0, credit: 100 },
      ] as unknown as EntryLine[];
      const merged = mergeLines(lines);
      expect(merged, String(bad)).toHaveLength(2);
      expect(merged[0]?.debit).toBeNaN();
      expect(checkEntry(merged).map((i) => i.code)).toContain('out_of_range');
    }
    const inf = mergeLines([L('a', Number.POSITIVE_INFINITY, 0), L('b', 0, 1)]);
    expect(checkEntry(inf)).toEqual([{ path: 'lines.0.debit', code: 'out_of_range' }]);
    expect(mergeLines([L('a', -0, 0), L('b', 0, -0)])).toEqual([]);
    const kept = mergeLines([L('a', 7, -0)]);
    expect(Object.is(kept[0]?.credit, 0)).toBe(true);
  });

  it('invoiceEntry: -0 is 0 and gives no -0; every non-number throws RangeError', () => {
    const map = accountMap({ receivables: 'r', sales_goods: 's', output_vat: 'v' });
    const input = (totalBase: number, netBase: number, taxBase: number): InvoicePostingInput => ({
      kind: 'invoice',
      customerId: 'c',
      buyerVatNumber: null,
      totalBase,
      lines: [{ netBase, taxCode: 'S25', category: 'S', supply: 'goods', revenueAccountId: null }],
      taxRows: [{ taxCode: 'S25', category: 'S', taxableBase: netBase, taxBase }],
    });
    const zero = invoiceEntry(input(0, 0, 0), map);
    expect(zero).toStrictEqual({ ok: true, lines: [] });
    expect(invoiceEntry(input(-0, -0, -0), map)).toStrictEqual(zero);
    const credit = invoiceEntry({ ...input(-0, -0, -0), kind: 'credit_note' }, map);
    expect(credit).toStrictEqual(zero);
    const mixed = invoiceEntry({ ...input(1000, 1000, -0), kind: 'credit_note' }, map);
    expect(hasNegativeZero(mixed)).toBe(false);
    for (const bad of NOT_NUMBERS) {
      const n = bad as number;
      expect(() => invoiceEntry(input(n, 100, 0), map), String(bad)).toThrow(RangeError);
      expect(() => invoiceEntry(input(100, n, 0), map), String(bad)).toThrow(RangeError);
      expect(() => invoiceEntry(input(100, 100, n), map), String(bad)).toThrow(RangeError);
    }
  });

  it('paymentEntry: -0 is 0; non-numbers throw RangeError', () => {
    const map = accountMap({ bank: 'b', receivables: 'r', fx_gain: 'g', fx_loss: 'l' });
    const pay = (bankBase: number, clearedBase: number): PaymentPostingInput => ({
      method: 'bank',
      bankBase,
      clearedBase,
      customerId: null,
      refund: true,
    });
    expect(paymentEntry(pay(-0, 100), map)).toStrictEqual(paymentEntry(pay(0, 100), map));
    expect(hasNegativeZero(paymentEntry(pay(-0, 100), map))).toBe(false);
    expect(() => paymentEntry(pay(-0, -0), map)).toThrow(RangeError);
    for (const bad of NOT_NUMBERS) {
      expect(() => paymentEntry(pay(bad as number, 100), map), String(bad)).toThrow(RangeError);
      expect(() => paymentEntry(pay(100, bad as number), map), String(bad)).toThrow(RangeError);
      expect(() => settlementLine(bad as number, map), String(bad)).toThrow(RangeError);
    }
    expect(settlementLine(-0, map)).toStrictEqual({ ok: true, lines: [] });
  });

  it('paymentEntry refuses a method outside the four, even a prototype member (found)', () => {
    // Before the fix `toString` looked up `Object.prototype.toString` as the role key.
    const map = accountMap({ bank: 'b', receivables: 'r' });
    for (const method of ['toString', 'constructor', '__proto__', 'cheque', '']) {
      const input = {
        method,
        bankBase: 100,
        clearedBase: 100,
        customerId: null,
        refund: false,
      } as unknown as PaymentPostingInput;
      expect(() => paymentEntry(input, map), method).toThrow(RangeError);
    }
  });

  it('the report arithmetic gives +0 for -0 and throws RangeError for every non-number', () => {
    const bank: LedgerAccount = {
      id: 'b',
      number: '1930',
      name: 'Bank',
      kind: 'asset',
      reportLine: 'bs.assets.cash',
    };
    const negZero = [{ accountId: 'b', debit: -0, credit: -0 }];
    const tb = trialBalance([bank], negZero, negZero, { includeZero: true });
    expect(tb.rows).toHaveLength(1);
    expect(hasNegativeZero(tb)).toBe(false);
    expect(hasNegativeZero(addSums(negZero, negZero))).toBe(false);
    expect(hasNegativeZero(runningBalance(-0, [{ debit: -0, credit: 0 }]))).toBe(false);
    expect(hasNegativeZero(balanceSheet([bank], negZero, negZero, negZero))).toBe(false);
    for (const bad of NOT_NUMBERS) {
      const rows = [{ accountId: 'b', debit: bad as number, credit: 0 }];
      expect(() => addSums(rows, []), String(bad)).toThrow(RangeError);
      expect(() => trialBalance([bank], rows, []), String(bad)).toThrow(RangeError);
      expect(() => balanceSheet([bank], [], [], rows), String(bad)).toThrow(RangeError);
      expect(() => incomeStatement([bank], rows), String(bad)).toThrow(RangeError);
      expect(() => runningBalance(bad as number, []), String(bad)).toThrow(RangeError);
      expect(() => runningBalance(0, [{ debit: 0, credit: bad as number }])).toThrow(RangeError);
    }
    const missing = [{ accountId: 'b' }] as unknown as { accountId: string; debit: number }[];
    expect(() => addSums(missing as never, [])).toThrow(RangeError);
  });

  it('the VAT figures give +0 for -0 and throw RangeError for every non-number', () => {
    expect(Object.is(wholeUnits(-0, 2), 0)).toBe(true);
    expect(Object.is(wholeUnits(-99, 2), 0)).toBe(true);
    expect(ecSalesList([{ vatNumber: 'DE1', category: 'K', amount: -0 }])).toEqual([]);
    for (const bad of NOT_NUMBERS) {
      expect(() => wholeUnits(bad as number, 2), String(bad)).toThrow(RangeError);
      expect(() => wholeUnits(100, bad as number), String(bad)).toThrow(RangeError);
      expect(() =>
        ecSalesList([{ vatNumber: 'DE1', category: 'K', amount: bad as number }]),
      ).toThrow(RangeError);
    }
    expect(() =>
      ecSalesList([{ vatNumber: 'DE1', category: 'K' }] as unknown as Parameters<
        typeof ecSalesList
      >[0]),
    ).toThrow(RangeError);
  });

  it('checkChart reports non-string numbers, role targets and tax sides as issues', () => {
    const chart = {
      accounts: [
        { number: 1930, kind: 'asset', reportLine: 'bs.assets.cash' },
        { number: '1931' },
        { number: '1932', kind: 'asset' },
      ],
      roles: { bank: 1930, cash: null },
      taxAccounts: { X: { output: null, input: 1931 }, Y: null },
    } as unknown as Parameters<typeof checkChart>[0];
    expect(checkChart(chart, { roles: [] })).toEqual([
      { path: 'accounts.0.number', code: 'bad_number' },
      { path: 'accounts.1.reportLine', code: 'unknown_report_line' },
      { path: 'accounts.2.reportLine', code: 'unknown_report_line' },
      { path: 'roles.bank', code: 'unknown_account' },
      { path: 'roles.cash', code: 'unknown_account' },
      { path: 'taxAccounts.X.output', code: 'unknown_account' },
      { path: 'taxAccounts.X.input', code: 'unknown_account' },
    ]);
    const proto = JSON.parse('{"accounts":[],"roles":{"__proto__":"1","toString":"2"}}');
    expect(checkChart(proto, { roles: [] })).toEqual([
      { path: 'roles.__proto__', code: 'unknown_role' },
      { path: 'roles.toString', code: 'unknown_role' },
    ]);
  });

  it('writeSie4 writes -0 as 0 and throws RangeError for a non-number amount or digits', () => {
    const x = structuredClone(SMALL);
    (x.opening[0] as { amount: number }).amount = -0;
    const r = parseSie(writeSie4(x));
    expect(r.ok && r.file.opening).toEqual([{ year: 0, account: '1930', amount: 0 }]);
    expect(r.ok && Object.is(r.file.opening[0]?.amount, 0)).toBe(true);
    for (const bad of NOT_NUMBERS) {
      const y = structuredClone(SMALL);
      (y.closing[0] as { amount: unknown }).amount = bad;
      expect(() => writeSie4(y), String(bad)).toThrow(RangeError);
      expect(() => writeSie4({ ...SMALL, digits: bad as number })).toThrow(RangeError);
      // `undefined` and `null` digits of `parseSie` mean the default, 2.
      if (bad == null) continue;
      expect(() => parseSie(new Uint8Array(), { digits: bad as number })).toThrow(RangeError);
    }
    expect(parseSie(writeSie4(SMALL), { digits: null as unknown as number })).toEqual(
      parseSie(writeSie4(SMALL)),
    );
  });
});

// --- sizes -------------------------------------------------------------------------------------

describe('mergeLines of 1,000 lines', () => {
  it('nets 1,000 lines over four accounts in first-appearance order', () => {
    const lines = Array.from({ length: 1000 }, (_, i) =>
      i % 2 === 0 ? L(`acc-${i % 4}`, 10, 0) : L(`acc-${i % 4}`, 0, 10),
    );
    expect(checkEntry(lines)).toEqual([]);
    const merged = mergeLines(lines);
    expect(merged).toEqual([
      L('acc-0', 2500, 0),
      L('acc-1', 0, 2500),
      L('acc-2', 2500, 0),
      L('acc-3', 0, 2500),
    ]);
    expect(checkEntry(merged)).toEqual([]);
  });

  it('drops 1,000 lines that cancel and keeps 1,000 different keys', () => {
    const cancel = Array.from({ length: 1000 }, (_, i) =>
      i % 2 === 0 ? L('a', 7, 0, { taxCode: 'S25' }) : L('a', 0, 7, { taxCode: 'S25' }),
    );
    expect(mergeLines(cancel)).toEqual([]);
    const distinct = Array.from({ length: 1000 }, (_, i) =>
      L('a', i + 1, 0, { partnerId: `p${i}` }),
    );
    expect(mergeLines(distinct)).toEqual(distinct);
  });
});

// --- days --------------------------------------------------------------------------------------

describe('splitRange', () => {
  it('splits ten years into the full months and two edges', () => {
    expect(splitRange('2015-03-15', '2025-03-14')).toEqual({
      months: { first: '2015-04-01', last: '2025-02-01' },
      edges: [
        { from: '2015-03-15', to: '2015-03-31' },
        { from: '2025-03-01', to: '2025-03-14' },
      ],
    });
    expect(splitRange('2016-01-01', '2025-12-31')).toEqual({
      months: { first: '2016-01-01', last: '2025-12-01' },
      edges: [],
    });
  });

  it('handles 29 February as a day, a month end and a start', () => {
    expect(splitRange('2024-02-29', '2024-02-29')).toEqual({
      months: null,
      edges: [{ from: '2024-02-29', to: '2024-02-29' }],
    });
    expect(splitRange('2024-02-01', '2024-02-29')).toEqual({
      months: { first: '2024-02-01', last: '2024-02-01' },
      edges: [],
    });
    expect(splitRange('2024-02-29', '2028-02-29')).toEqual({
      months: { first: '2024-03-01', last: '2028-02-01' },
      edges: [{ from: '2024-02-29', to: '2024-02-29' }],
    });
    expect(splitRange('2000-02-29', '2000-03-01')).toEqual({
      months: null,
      edges: [{ from: '2000-02-29', to: '2000-03-01' }],
    });
    for (const day of ['2023-02-29', '2100-02-29', '1900-02-29', '2024-02-30']) {
      expect(() => splitRange(day, '2101-01-01'), day).toThrow(RangeError);
    }
  });
});

// --- empty statements --------------------------------------------------------------------------

describe('statements with no rows', () => {
  const accounts: LedgerAccount[] = [
    { id: 'b', number: '1930', name: 'Bank', kind: 'asset', reportLine: 'bs.assets.cash' },
    { id: 's', number: '3001', name: 'Sales', kind: 'income', reportLine: 'pl.revenue' },
  ];
  const emptySheet = {
    assets: [],
    equityAndLiabilities: [],
    resultOfYear: 0,
    resultEarlier: 0,
    totals: { assets: 0, equityAndLiabilities: 0, difference: 0 },
  };
  const emptyIncome = {
    sections: [],
    subtotals: [
      { key: 'gross_profit', amount: 0 },
      { key: 'operating_result', amount: 0 },
      { key: 'result_after_financial', amount: 0 },
      { key: 'result_before_tax', amount: 0 },
      { key: 'result', amount: 0 },
    ],
  };

  it('the balance sheet is empty and sound, with or without accounts', () => {
    expect(balanceSheet([], [], [], [])).toStrictEqual(emptySheet);
    expect(balanceSheet(accounts, [], [], [])).toStrictEqual(emptySheet);
    expect(hasNegativeZero(balanceSheet(accounts, [], [], []))).toBe(false);
  });

  it('the income statement has no sections and five zero subtotals', () => {
    expect(incomeStatement([], [])).toStrictEqual(emptyIncome);
    expect(incomeStatement(accounts, [])).toStrictEqual(emptyIncome);
    expect(trialBalance(accounts, [], [])).toStrictEqual({
      rows: [],
      totals: { opening: 0, debit: 0, credit: 0, closing: 0 },
    });
  });
});

// --- SIE ---------------------------------------------------------------------------------------

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** An export with `trans` (a multiple of 4) `#TRANS` lines in vouchers of four, with objects and texts. */
function bigExport(trans: number): SieExport {
  const accounts = ['1910', '1930', '2611', '3001', '5010'];
  const vouchers: SieExport['vouchers'] = [];
  for (let v = 0; v * 4 < trans; v++) {
    const a = 100 + v * 7;
    const b = 1 + ((v * 13) % 10_000);
    const amounts = [a, -a, b, -b];
    vouchers.push({
      series: v % 3 === 0 ? 'B 2' : 'A',
      number: String(v + 1),
      date: `2026-${pad2(1 + (v % 12))}-${pad2(1 + (v % 28))}`,
      text: `Verifikation ${v} "å" \\ ö`,
      lines: amounts.map((amount, k) => ({
        account: accounts[(v + k) % accounts.length] as string,
        amount,
        costCenter: k === 0 ? '100' : null,
        project: k === 1 ? 'P 1' : null,
        text: k === 2 ? `rad ${v}` : null,
      })),
    });
  }
  return {
    ...structuredClone(SMALL),
    dimensions: [
      { dim: 1, name: 'Kostnadsställe' },
      { dim: 6, name: 'Projekt' },
    ],
    objects: [
      { dim: 1, code: '100', name: 'Sälj' },
      { dim: 6, code: 'P 1', name: 'Projekt 1' },
    ],
    vouchers,
  };
}

function data(file: SieFile) {
  const { flag, format, sieType, warnings, ...rest } = file;
  return rest;
}

function withoutDigits(input: SieExport) {
  const { digits, ...rest } = input;
  return rest;
}

/** `bytes` with `extra` appended. */
const append = (bytes: Uint8Array, ...extra: number[]): Uint8Array =>
  Uint8Array.from([...bytes, ...extra]);

describe('SIE edges', () => {
  it('writes and reads back an export of 10,000 #TRANS lines equal', () => {
    const x = bigExport(10_000);
    expect(x.vouchers.reduce((n, v) => n + v.lines.length, 0)).toBe(10_000);
    const r = parseSie(writeSie4(x));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.warnings).toEqual([]);
    expect(data(r.file)).toEqual(withoutDigits(x));
  });

  it('reads random bytes without a throw, with sorted issues on existing lines', () => {
    const next = random(0x1a10);
    const alphabet = cp437Encode('#VER #TRANS #KONTO #FLAGGA {}"\\ \t\r\n0123456789.-åÄ\u001a');
    for (let n = 0; n < 300; n++) {
      const length = int(next, 0, 3000);
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        bytes[i] =
          n % 2 === 0 ? int(next, 0, 255) : (alphabet[int(next, 0, alphabet.length - 1)] as number);
      }
      const r = parseSie(bytes);
      if (r.ok) continue;
      const lineCount = Math.max(1, bytes.filter((b) => b === 0x0a).length + 1);
      const at = r.issues.map((i) => i.line);
      expect(at).toEqual([...new Set(at)].sort((p, q) => p - q));
      expect(at.every((l) => l >= 1 && l <= lineCount)).toBe(true);
    }
  });

  it('gives flag_missing at line 1 for an empty file and one of blank lines', () => {
    const flagMissing = { ok: false, issues: [{ line: 1, code: 'flag_missing' }] };
    expect(parseSie(new Uint8Array())).toEqual(flagMissing);
    expect(parseSie(cp437Encode('\r\n\r\n  \n'))).toEqual(flagMissing);
    expect(parseSie(Uint8Array.of(0x1a))).toEqual(flagMissing);
  });

  it('drops a run of 0x1A (Ctrl-Z) at the very end of a file (found: it was syntax)', () => {
    const bytes = writeSie4(SMALL);
    const want = parseSie(bytes);
    expect(want.ok).toBe(true);
    expect(parseSie(append(bytes, 0x1a))).toEqual(want);
    expect(parseSie(append(bytes, 0x1a, 0x1a))).toEqual(want);
    // Without the last CR LF: `}` then 0x1A.
    expect(parseSie(append(bytes.subarray(0, bytes.length - 2), 0x1a))).toEqual(want);
  });

  it('reads a 0x1A that is not at the very end as any other byte', () => {
    const bytes = writeSie4(SMALL);
    // A line of 0x1A then CR LF at the end: the run is not at the very end, the line is syntax.
    const r = parseSie(append(bytes, 0x1a, 0x0d, 0x0a));
    const line = bytes.filter((b) => b === 0x0a).length + 1;
    expect(r).toEqual({ ok: false, issues: [{ line, code: 'syntax' }] });
    // Inside a quoted text it is kept.
    const named = parseSie(cp437Encode('#FLAGGA 0\r\n#FNAMN "A\u001aB"\r\n'));
    expect(named.ok && named.file.entity.name).toBe('A\u001aB');
  });
});
