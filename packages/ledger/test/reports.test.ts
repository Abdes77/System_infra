import { describe, expect, it } from 'vitest';
import {
  addSums,
  balanceSheet,
  balanceSheetReport,
  incomeStatement,
  incomeStatementReport,
  type LedgerAccount,
  REPORT_LINES,
  type ReportSection,
  reportRangeIssue,
  type Section,
  type StatementFormat,
  type SumRow,
  trialBalance,
  trialBalanceReport,
} from '../src/index.ts';
import {
  dayNumber,
  dayText,
  type GeneratedLedger,
  generateLedgers,
  LEDGER_SEED,
} from './sums-generate.ts';

const PLAIN: StatementFormat = { statementLayout: 'by_function' };
const LEDGERS = generateLedgers(LEDGER_SEED, 200);

const sumsOf = (ledger: GeneratedLedger, wanted: (date: string) => boolean): SumRow[] =>
  addSums(
    ledger.entries.filter((e) => wanted(e.date)).flatMap((e) => e.lines),
    [],
  );

/** The sums of the balance sheet at `at`, in the fiscal year starting on `start`. */
const sheetSums = (ledger: GeneratedLedger, start: string, at: string) => ({
  earlier: sumsOf(ledger, (d) => d < start),
  year: sumsOf(ledger, (d) => d >= start && d <= at),
});

/** A report's sections as the separate report of one of its two periods would give them. */
const side = (sections: ReportSection[], member: 'amount' | 'compare'): Section[] =>
  sections
    .map(({ line, label, accounts, ...section }) => ({
      line,
      label,
      amount: section[member] as number,
      accounts: accounts
        .filter((a) => a[member] !== 0)
        .map(({ accountId, number, name, ...a }) => ({
          accountId,
          number,
          name,
          amount: a[member] as number,
        })),
    }))
    .filter((s) => s.accounts.length > 0);

describe('statements over generated ledgers', () => {
  it('equal the plain arithmetic without labels and comparison', () => {
    for (const ledger of LEDGERS) {
      const sums = sheetSums(ledger, ledger.fiscalYearStart, ledger.at);
      const upTo = sumsOf(ledger, (d) => d <= ledger.at);
      expect(balanceSheetReport(ledger.accounts, sums, PLAIN)).toStrictEqual(
        balanceSheet(ledger.accounts, upTo, sums.year, sums.earlier),
      );
      const { layout, ...income } = incomeStatementReport(ledger.accounts, sums.year, PLAIN);
      expect(layout).toBe('by_function');
      expect(income).toStrictEqual(incomeStatement(ledger.accounts, sums.year));
    }
  });

  it('give both periods of a comparison as the two separate reports', () => {
    for (const ledger of LEDGERS) {
      const start = ledger.fiscalYearStart;
      const before = `${Number(start.slice(0, 4)) - 1}${start.slice(4)}`;
      const now = sheetSums(ledger, start, ledger.at);
      const then = sheetSums(ledger, before, dayText(dayNumber(start) - 1));

      const both = balanceSheetReport(ledger.accounts, now, PLAIN, then);
      const a = balanceSheetReport(ledger.accounts, now, PLAIN);
      const b = balanceSheetReport(ledger.accounts, then, PLAIN);
      expect(side(both.assets, 'amount')).toEqual(a.assets);
      expect(side(both.assets, 'compare')).toEqual(b.assets);
      expect(side(both.equityAndLiabilities, 'amount')).toEqual(a.equityAndLiabilities);
      expect(side(both.equityAndLiabilities, 'compare')).toEqual(b.equityAndLiabilities);
      expect([both.resultOfYear, both.resultEarlier, both.totals]).toEqual([
        a.resultOfYear,
        a.resultEarlier,
        a.totals,
      ]);
      expect(both.compare).toEqual({
        resultOfYear: b.resultOfYear,
        resultEarlier: b.resultEarlier,
        totals: b.totals,
      });

      const income = incomeStatementReport(ledger.accounts, now.year, PLAIN, then.year);
      const x = incomeStatementReport(ledger.accounts, now.year, PLAIN);
      const y = incomeStatementReport(ledger.accounts, then.year, PLAIN);
      expect(side(income.sections, 'amount')).toEqual(x.sections);
      expect(side(income.sections, 'compare')).toEqual(y.sections);
      expect(income.subtotals.map(({ key, amount }) => ({ key, amount }))).toEqual(x.subtotals);
      expect(income.subtotals.map((s) => ({ key: s.key, amount: s.compare }))).toEqual(y.subtotals);
    }
  });

  it('open the trial balance with the result of earlier years carried apart', () => {
    for (const ledger of LEDGERS) {
      const { accounts, fiscalYearStart: start, at: from } = ledger;
      const report = trialBalanceReport(accounts, {
        earlier: sumsOf(ledger, (d) => d < start),
        year: sumsOf(ledger, (d) => d >= start && d < from),
        period: sumsOf(ledger, (d) => d >= from),
      });
      expect(report.totals.opening).toBe(report.resultEarlier);
      const all = trialBalance(
        accounts,
        sumsOf(ledger, (d) => d < from),
        sumsOf(ledger, (d) => d >= from),
      );
      const bs = (r: { reportLine: string }) => r.reportLine.startsWith('bs.');
      expect(report.rows.filter(bs)).toEqual(all.rows.filter(bs));
    }
  });
});

const account = (
  number: string,
  kind: LedgerAccount['kind'],
  reportLine: string,
): LedgerAccount => ({ id: `a${number}`, number, name: `N${number}`, kind, reportLine });

const ACCOUNTS = [
  account('5000', 'expense', 'pl.goods'),
  account('1920', 'asset', 'bs.assets.cash'),
  account('1900', 'asset', 'bs.assets.cash'),
  account('2400', 'liability', 'bs.liabilities.payables'),
  account('4000', 'income', 'pl.revenue'),
];

const row = (number: string, debit: number, credit: number): SumRow => ({
  accountId: `a${number}`,
  debit,
  credit,
});

const freeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) freeze(member);
    Object.freeze(value);
  }
  return value;
};

describe('labels, layout and comparison', () => {
  const now = [row('4000', 0, 100), row('1900', 100, 0)];

  it("takes a pack's label as a copy", () => {
    const format: StatementFormat = {
      statementLayout: 'by_nature',
      reportLabels: { 'bs.assets.cash': { en: 'Money', sv: 'Pengar' } },
    };
    const sheet = balanceSheetReport(ACCOUNTS, { earlier: [], year: now }, format);
    expect(sheet.assets[0]?.label).toStrictEqual({ en: 'Money', sv: 'Pengar' });
    expect(sheet.assets[0]?.label).not.toBe(format.reportLabels?.['bs.assets.cash']);
    const income = incomeStatementReport(ACCOUNTS, now, format);
    expect(income.sections[0]?.label).toStrictEqual({ en: 'Net sales' });
    expect(income.sections[0]?.label).not.toBe(
      REPORT_LINES.find((l) => l.key === 'pl.revenue')?.label,
    );
  });

  it('ignores a label of the prototype', () => {
    const reportLabels = Object.create({ 'pl.revenue': { en: 'Inherited' } });
    const format: StatementFormat = { statementLayout: 'by_nature', reportLabels };
    expect(incomeStatementReport(ACCOUNTS, now, format).sections[0]?.label.en).toBe('Net sales');
  });

  it('shows the gross profit by function only and refuses another layout', () => {
    const keys = (statementLayout: StatementFormat['statementLayout']) =>
      incomeStatementReport(ACCOUNTS, now, { statementLayout }).subtotals.map((s) => s.key);
    expect(keys('by_function')[0]).toBe('gross_profit');
    expect(keys('by_nature')).not.toContain('gross_profit');
    const other = { statementLayout: 'other' } as unknown as StatementFormat;
    expect(() => incomeStatementReport(ACCOUNTS, now, other)).toThrow(RangeError);
    expect(() => balanceSheetReport(ACCOUNTS, { earlier: [], year: now }, other)).toThrow(
      RangeError,
    );
  });

  it('keeps a line that only the comparison has, in the order of the lines', () => {
    const report = balanceSheetReport(
      ACCOUNTS,
      { earlier: [], year: [row('2400', 0, 30), row('5000', 30, 0)] },
      PLAIN,
      { earlier: [], year: now },
    );
    expect(report.assets.map((s) => [s.line, s.amount, s.compare])).toEqual([
      ['bs.assets.cash', 0, 100],
    ]);
    expect(report.equityAndLiabilities.map((s) => [s.line, s.amount, s.compare])).toEqual([
      ['bs.liabilities.payables', 30, 0],
    ]);
  });

  it('orders the accounts of both periods by number', () => {
    const report = balanceSheetReport(ACCOUNTS, { earlier: [], year: [row('1920', 7, 0)] }, PLAIN, {
      earlier: [],
      year: [row('1900', 9, 0)],
    });
    expect(report.assets[0]?.accounts.map((a) => [a.number, a.amount, a.compare])).toEqual([
      ['1900', 0, 9],
      ['1920', 7, 0],
    ]);
  });

  it('gives empty reports for an empty ledger', () => {
    const none = { earlier: [], year: [] };
    const totals = { assets: 0, equityAndLiabilities: 0, difference: 0 };
    expect(trialBalanceReport([], { ...none, period: [] })).toEqual({
      rows: [],
      totals: { opening: 0, debit: 0, credit: 0, closing: 0 },
      resultEarlier: 0,
    });
    expect(balanceSheetReport([], none, PLAIN, none)).toEqual({
      assets: [],
      equityAndLiabilities: [],
      resultOfYear: 0,
      resultEarlier: 0,
      totals,
      compare: { resultOfYear: 0, resultEarlier: 0, totals },
    });
    const income = incomeStatementReport([], [], PLAIN);
    expect(income.sections).toEqual([]);
    expect(income.subtotals.map((s) => s.amount)).toEqual([0, 0, 0, 0, 0]);
  });

  it('refuses a row on an account that is not given, in every part', () => {
    const stray = [row('9999', 1, 0)];
    for (const part of ['earlier', 'year', 'period']) {
      const sums = { earlier: [], year: [], period: [], [part]: stray };
      expect(() => trialBalanceReport(ACCOUNTS, sums)).toThrow(RangeError);
    }
  });

  it('works on frozen inputs', () => {
    const accounts = freeze(structuredClone(ACCOUNTS));
    const sums = freeze({ earlier: structuredClone(now), year: structuredClone(now) });
    const format = freeze<StatementFormat>({
      statementLayout: 'by_function',
      reportLabels: { 'pl.revenue': { en: 'Sales' } },
    });
    const trial = trialBalanceReport(accounts, freeze({ ...sums, period: sums.year }));
    expect(trial.resultEarlier).toBe(100);
    expect(balanceSheetReport(accounts, sums, format, sums).totals.assets).toBe(200);
    expect(incomeStatementReport(accounts, sums.year, format, sums.earlier).sections).toHaveLength(
      1,
    );
  });
});

describe('reportRangeIssue', () => {
  it.each([
    ['2026-03-01', '2026-03-01', null],
    ['2026-03-02', '2026-03-01', 'invalid_range'],
    ['2016-07-01', '2026-06-30', null],
    ['2016-07-01', '2026-07-01', 'range_too_long'],
    ['2020-02-29', '2030-02-28', null],
    ['2020-02-29', '2030-03-01', 'range_too_long'],
    ['9995-01-01', '9999-12-31', null],
  ] as const)('%s to %s is %s', (from, to, want) => {
    expect(reportRangeIssue(from, to)).toBe(want);
  });

  it.each([
    ['2026-02-30', '2026-03-01'],
    ['2026-03-01', '2026-13-01'],
    ['today', '2026-03-01'],
  ])('refuses %s to %s', (from, to) => {
    expect(() => reportRangeIssue(from, to)).toThrow(RangeError);
  });
});
