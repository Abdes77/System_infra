// The finished trial balance, balance sheet and income statement from given sums (design part 18,
// D8, section 4.4, L2): the opening rule of income and expense accounts, a country pack's labels and
// layout, a comparison merged line by line, and the range rule. Every figure comes from `sums.ts`.
import { REPORT_LINES, reportLine } from './accounts.ts';
import {
  addSums,
  type BalanceSheet,
  balanceSheet,
  type IncomeStatement,
  incomeStatement,
  type LedgerAccount,
  type Section,
  type SumRow,
  splitRange,
  type TrialBalance,
  trialBalance,
} from './sums.ts';
import type { LanguageMap } from './types.ts';

/** What a country pack says about the statements (its `ChartSection` fits it). */
export type StatementFormat = {
  reportLabels?: Readonly<Record<string, LanguageMap>>;
  statementLayout: 'by_nature' | 'by_function';
};

/** `earlier`: the sums before the fiscal year of the date; `year`: from its first day to the date. */
export type BalanceSheetSums = { earlier: readonly SumRow[]; year: readonly SumRow[] };

/** A `Section`; with a comparison it and each of its accounts carry `compare`. */
export type ReportSection = Omit<Section, 'accounts'> & {
  compare?: number;
  accounts: (Section['accounts'][number] & { compare?: number })[];
};

export type BalanceSheetReport = Omit<BalanceSheet, 'assets' | 'equityAndLiabilities'> & {
  assets: ReportSection[];
  equityAndLiabilities: ReportSection[];
  compare?: Pick<BalanceSheet, 'resultOfYear' | 'resultEarlier' | 'totals'>;
};

export type IncomeStatementReport = {
  layout: StatementFormat['statementLayout'];
  sections: ReportSection[];
  subtotals: { key: string; amount: number; compare?: number }[];
};

function layoutOf(format: StatementFormat): StatementFormat['statementLayout'] {
  const layout: unknown = format.statementLayout;
  if (layout !== 'by_nature' && layout !== 'by_function') {
    throw new RangeError('unknown statement layout');
  }
  return layout;
}

/** The sections with a copy of the pack's label where the pack has one of its own for the line. */
function labelled(sections: ReportSection[], format: StatementFormat): ReportSection[] {
  const labels = format.reportLabels;
  if (labels === undefined) return sections;
  return sections.map((section) => {
    const label = Object.hasOwn(labels, section.line) ? labels[section.line] : undefined;
    return label === undefined ? section : { ...section, label: { ...label } };
  });
}

/**
 * The lines of both periods in `REPORT_LINES` order and their accounts by number; the side without
 * a line or an account has 0 there.
 */
function compared(
  accounts: readonly LedgerAccount[],
  now: readonly Section[],
  before: readonly Section[],
): ReportSection[] {
  // The order of `sums.ts`: plain string order of the number.
  const sorted = [...accounts].sort((a, b) =>
    a.number < b.number ? -1 : a.number > b.number ? 1 : 0,
  );
  const out: ReportSection[] = [];
  for (const { key } of REPORT_LINES) {
    const a = now.find((s) => s.line === key);
    const b = before.find((s) => s.line === key);
    const either = a ?? b;
    if (either === undefined) continue;
    const here = new Map(a?.accounts.map((x) => [x.accountId, x.amount]));
    const there = new Map(b?.accounts.map((x) => [x.accountId, x.amount]));
    out.push({
      line: key,
      label: either.label,
      amount: a?.amount ?? 0,
      compare: b?.amount ?? 0,
      accounts: sorted
        .filter((x) => here.has(x.id) || there.has(x.id))
        .map((x) => ({
          accountId: x.id,
          number: x.number,
          name: x.name,
          amount: here.get(x.id) ?? 0,
          compare: there.get(x.id) ?? 0,
        })),
    });
  }
  return out;
}

/**
 * The trial balance of a range (design D8, no closing entries). `earlier` are the sums before the
 * fiscal year that holds the range's first day, `year` those from its first day to the day before
 * the range, `period` the range. Balance sheet accounts open with `earlier` and `year`, income and
 * expense accounts with `year` only; what the latter had `earlier` is `resultEarlier`, credit
 * positive.
 */
export function trialBalanceReport(
  accounts: readonly LedgerAccount[],
  sums: { earlier: readonly SumRow[]; year: readonly SumRow[]; period: readonly SumRow[] },
  opts?: { includeZero?: boolean },
): TrialBalance & { resultEarlier: number } {
  const resultAccounts = new Set(
    accounts.filter((a) => reportLine(a.reportLine)?.statement === 'pl').map((a) => a.id),
  );
  // Rows on an account that is not given stay in, so that `trialBalance` refuses them.
  const carried = sums.earlier.filter((row) => !resultAccounts.has(row.accountId));
  const table = trialBalance(accounts, addSums(sums.year, carried), sums.period, opts);
  const { resultEarlier } = balanceSheet(accounts, [], [], sums.earlier);
  return { ...table, resultEarlier };
}

/** The balance sheet at a date with the pack's labels, beside a second date when `compare` is given. */
export function balanceSheetReport(
  accounts: readonly LedgerAccount[],
  sums: BalanceSheetSums,
  format: StatementFormat,
  compare?: BalanceSheetSums,
): BalanceSheetReport {
  layoutOf(format);
  const sheetOf = (s: BalanceSheetSums): BalanceSheet =>
    balanceSheet(accounts, addSums(s.earlier, s.year), s.year, s.earlier);
  const now = sheetOf(sums);
  if (compare === undefined) {
    return {
      ...now,
      assets: labelled(now.assets, format),
      equityAndLiabilities: labelled(now.equityAndLiabilities, format),
    };
  }
  const before = sheetOf(compare);
  return {
    ...now,
    assets: labelled(compared(accounts, now.assets, before.assets), format),
    equityAndLiabilities: labelled(
      compared(accounts, now.equityAndLiabilities, before.equityAndLiabilities),
      format,
    ),
    compare: {
      resultOfYear: before.resultOfYear,
      resultEarlier: before.resultEarlier,
      totals: before.totals,
    },
  };
}

/**
 * The income statement with the pack's labels and layout (`gross_profit` only by function), beside
 * a second range when `compare` is given.
 */
export function incomeStatementReport(
  accounts: readonly LedgerAccount[],
  sums: readonly SumRow[],
  format: StatementFormat,
  compare?: readonly SumRow[],
): IncomeStatementReport {
  const layout = layoutOf(format);
  const shown = (s: IncomeStatement): IncomeStatement['subtotals'] =>
    s.subtotals.filter((t) => layout === 'by_function' || t.key !== 'gross_profit');
  const now = incomeStatement(accounts, sums);
  if (compare === undefined) {
    return { layout, sections: labelled(now.sections, format), subtotals: shown(now) };
  }
  const before = incomeStatement(accounts, compare);
  const earlier = new Map(before.subtotals.map((t) => [t.key, t.amount]));
  return {
    layout,
    sections: labelled(compared(accounts, now.sections, before.sections), format),
    subtotals: shown(now).map((t) => ({ ...t, compare: earlier.get(t.key) as number })),
  };
}

/**
 * The range rule of the reports: `from` not after `to`, and `to` before the same month and day ten
 * years after `from`. A text that is not a day of the calendar throws a `RangeError`.
 */
export function reportRangeIssue(
  from: string,
  to: string,
): 'invalid_range' | 'range_too_long' | null {
  splitRange(from, from);
  splitRange(to, to);
  if (from > to) return 'invalid_range';
  const year = Number(from.slice(0, 4)) + 10;
  // No four-digit day reaches a year above 9999.
  if (year > 9999) return null;
  return to < `${String(year).padStart(4, '0')}${from.slice(4)}` ? null : 'range_too_long';
}
