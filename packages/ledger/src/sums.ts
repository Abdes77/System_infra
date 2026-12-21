// The arithmetic behind every ledger report (design part 18, D8, D10, section 4.1 "Report
// arithmetic", L2). Both report engines hand these functions sums per account and get the same
// figures. Amounts are signed safe integers of minor units; days are `YYYY-MM-DD` strings in UTC,
// handled with plain calendar arithmetic.
import { REPORT_LINES, type ReportLine, reportLine } from './accounts.ts';
import type { AccountKind, LanguageMap } from './types.ts';

/** The debit and credit sums of one account (signed safe integers). */
export type SumRow = { accountId: string; debit: number; credit: number };

/** An account as the reports need it. */
export type LedgerAccount = {
  id: string;
  number: string;
  name: string | LanguageMap;
  kind: AccountKind;
  reportLine: string;
};

/** One account of the trial balance; `opening` and `closing` are debit positive. */
export type TrialBalanceRow = {
  accountId: string;
  number: string;
  name: string | LanguageMap;
  kind: AccountKind;
  reportLine: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
};

export type TrialBalance = {
  rows: TrialBalanceRow[];
  totals: { opening: number; debit: number; credit: number; closing: number };
};

/** One report line of a statement with its accounts (accounts by number, none of amount 0). */
export type Section = {
  line: string;
  label: LanguageMap;
  amount: number;
  accounts: { accountId: string; number: string; name: string | LanguageMap; amount: number }[];
};

export type BalanceSheet = {
  assets: Section[];
  equityAndLiabilities: Section[];
  resultOfYear: number;
  resultEarlier: number;
  totals: { assets: number; equityAndLiabilities: number; difference: number };
};

export type IncomeStatement = {
  sections: Section[];
  subtotals: { key: string; amount: number }[];
};

/** Days from `from` to `to`, both included. */
export type DayRange = { from: string; to: string };

/** The full months a range holds (first days, `YYYY-MM-01`) and the edge days around them. */
export type RangeSplit = { months: { first: string; last: string } | null; edges: DayRange[] };

// --- days --------------------------------------------------------------------------------------

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

type Day = { year: number; month: number; day: number };

function parseDay(text: unknown, what: string): Day {
  const m = typeof text === 'string' ? DAY_RE.exec(text) : null;
  if (m === null) throw new RangeError(`${what} is not a YYYY-MM-DD day`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`${what} is not a day of the calendar`);
  }
  return { year, month, day };
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** The day `day` of calendar month number `index` (year × 12 + month − 1); `0` is its last day. */
function dayOfMonth(index: number, day: number): string {
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const d = day === 0 ? daysInMonth(year, month) : day;
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(d, 2)}`;
}

/**
 * Cuts the inclusive range `from` to `to` into the calendar months lying wholly inside it (the
 * monthly balances answer those) and the edge days around them (the lines answer those).
 */
export function splitRange(from: string, to: string): RangeSplit {
  const a = parseDay(from, 'from');
  const b = parseDay(to, 'to');
  if (from > to) throw new RangeError('from is after to');
  const fromIndex = a.year * 12 + a.month - 1;
  const toIndex = b.year * 12 + b.month - 1;
  const first = a.day === 1 ? fromIndex : fromIndex + 1;
  const last = b.day === daysInMonth(b.year, b.month) ? toIndex : toIndex - 1;
  if (first > last) return { months: null, edges: [{ from, to }] };
  const edges: DayRange[] = [];
  if (first !== fromIndex) edges.push({ from, to: dayOfMonth(first - 1, 0) });
  if (last !== toIndex) edges.push({ from: dayOfMonth(last + 1, 1), to });
  return { months: { first: dayOfMonth(first, 1), last: dayOfMonth(last, 1) }, edges };
}

// --- amounts -----------------------------------------------------------------------------------

function amount(value: unknown, what: string): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} is not a safe integer`);
  return value === 0 ? 0 : (value as number);
}

function add(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('a sum is outside the safe integers');
  return sum === 0 ? 0 : sum;
}

const sub = (a: number, b: number): number => add(a, -b);

type Totals = { debit: number; credit: number };

/** Adds two lists of sums: one row per account, in order of first appearance in `a` then `b`. */
export function addSums(a: readonly SumRow[], b: readonly SumRow[]): SumRow[] {
  const byAccount = new Map<string, SumRow>();
  for (const row of [...a, ...b]) {
    const debit = amount(row.debit, 'debit');
    const credit = amount(row.credit, 'credit');
    const found = byAccount.get(row.accountId);
    if (found === undefined)
      byAccount.set(row.accountId, { accountId: row.accountId, debit, credit });
    else {
      found.debit = add(found.debit, debit);
      found.credit = add(found.credit, credit);
    }
  }
  return [...byAccount.values()];
}

// --- accounts ----------------------------------------------------------------------------------

type Indexed = { account: LedgerAccount; line: ReportLine };

const byNumber = (x: LedgerAccount, y: LedgerAccount): number =>
  x.number < y.number ? -1 : x.number > y.number ? 1 : 0;

/** The accounts by id, each with its report line; an unknown line or a repeated id throws. */
function indexAccounts(accounts: readonly LedgerAccount[]): Map<string, Indexed> {
  const index = new Map<string, Indexed>();
  for (const account of accounts) {
    const line = reportLine(account.reportLine);
    if (line === null) {
      throw new RangeError(`account ${account.number} has an unknown report line`);
    }
    if (index.has(account.id)) throw new RangeError(`account ${account.id} is given twice`);
    index.set(account.id, { account, line });
  }
  return index;
}

/** Debit and credit per account id; a row on an account not in `index` throws. */
function totalsOf(
  index: ReadonlyMap<string, Indexed>,
  rows: readonly SumRow[],
): Map<string, Totals> {
  const out = new Map<string, Totals>();
  for (const row of rows) {
    if (!index.has(row.accountId)) {
      throw new RangeError(`a row is on account ${row.accountId}, which is not among the accounts`);
    }
    const debit = amount(row.debit, 'debit');
    const credit = amount(row.credit, 'credit');
    const found = out.get(row.accountId);
    if (found === undefined) out.set(row.accountId, { debit, credit });
    else {
      found.debit = add(found.debit, debit);
      found.credit = add(found.credit, credit);
    }
  }
  return out;
}

/** Credit minus debit over the accounts of `pl.*` lines; rows of other accounts are ignored. */
function resultOf(
  index: ReadonlyMap<string, Indexed>,
  totals: ReadonlyMap<string, Totals>,
): number {
  let result = 0;
  for (const [id, t] of totals) {
    if ((index.get(id) as Indexed).line.statement === 'pl') {
      result = add(result, sub(t.credit, t.debit));
    }
  }
  return result;
}

/**
 * One section per report line of `statement` with an account of amount other than 0, in
 * `REPORT_LINES` order. `debitPositive(line)` gives the sign of each line.
 */
function sectionsOf(
  accounts: readonly LedgerAccount[],
  totals: ReadonlyMap<string, Totals>,
  statement: 'bs' | 'pl',
  debitPositive: (line: string) => boolean,
): Section[] {
  const sorted = [...accounts].sort(byNumber);
  const sections: Section[] = [];
  for (const line of REPORT_LINES) {
    if (line.statement !== statement) continue;
    const plus = debitPositive(line.key);
    const section: Section = { line: line.key, label: { ...line.label }, amount: 0, accounts: [] };
    for (const account of sorted) {
      if (account.reportLine !== line.key) continue;
      const t = totals.get(account.id);
      if (t === undefined) continue;
      const value = plus ? sub(t.debit, t.credit) : sub(t.credit, t.debit);
      if (value === 0) continue;
      section.accounts.push({
        accountId: account.id,
        number: account.number,
        name: account.name,
        amount: value,
      });
      section.amount = add(section.amount, value);
    }
    if (section.accounts.length > 0) sections.push(section);
  }
  return sections;
}

// --- reports -----------------------------------------------------------------------------------

/**
 * Per account by number: `opening` (debit minus credit of `opening`), the period's debit and
 * credit, and `closing`. Accounts with nothing are left out unless `includeZero`.
 */
export function trialBalance(
  accounts: readonly LedgerAccount[],
  opening: readonly SumRow[],
  period: readonly SumRow[],
  opts?: { includeZero?: boolean },
): TrialBalance {
  const index = indexAccounts(accounts);
  const before = totalsOf(index, opening);
  const during = totalsOf(index, period);
  const rows: TrialBalanceRow[] = [];
  const totals = { opening: 0, debit: 0, credit: 0, closing: 0 };
  for (const account of [...accounts].sort(byNumber)) {
    const b = before.get(account.id);
    const d = during.get(account.id);
    const open = b === undefined ? 0 : sub(b.debit, b.credit);
    const debit = d?.debit ?? 0;
    const credit = d?.credit ?? 0;
    if (open === 0 && debit === 0 && credit === 0 && opts?.includeZero !== true) continue;
    const closing = sub(add(open, debit), credit);
    rows.push({
      accountId: account.id,
      number: account.number,
      name: account.name,
      kind: account.kind,
      reportLine: account.reportLine,
      opening: open,
      debit,
      credit,
      closing,
    });
    totals.opening = add(totals.opening, open);
    totals.debit = add(totals.debit, debit);
    totals.credit = add(totals.credit, credit);
    totals.closing = add(totals.closing, closing);
  }
  return { rows, totals };
}

/**
 * The balance sheet at a date (design D8): `upTo` holds the sums of all lines up to the date,
 * `resultOfYear` those from the fiscal year's first day to the date, `resultEarlier` those before
 * it. The two results are computed from `pl.*` accounts and count as equity; they are fields of
 * their own, not sections.
 */
export function balanceSheet(
  accounts: readonly LedgerAccount[],
  upTo: readonly SumRow[],
  resultOfYear: readonly SumRow[],
  resultEarlier: readonly SumRow[],
): BalanceSheet {
  const index = indexAccounts(accounts);
  const totals = totalsOf(index, upTo);
  const year = resultOf(index, totalsOf(index, resultOfYear));
  const earlier = resultOf(index, totalsOf(index, resultEarlier));
  const isAsset = (line: string): boolean => line.startsWith('bs.assets.');
  const sections = sectionsOf(accounts, totals, 'bs', isAsset);
  const assets = sections.filter((s) => isAsset(s.line));
  const equityAndLiabilities = sections.filter((s) => !isAsset(s.line));
  const assetTotal = assets.reduce((sum, s) => add(sum, s.amount), 0);
  const otherTotal = add(
    equityAndLiabilities.reduce((sum, s) => add(sum, s.amount), 0),
    add(year, earlier),
  );
  return {
    assets,
    equityAndLiabilities,
    resultOfYear: year,
    resultEarlier: earlier,
    totals: {
      assets: assetTotal,
      equityAndLiabilities: otherTotal,
      difference: sub(assetTotal, otherTotal),
    },
  };
}

const INCOME_LINES: ReadonlySet<string> = new Set([
  'pl.revenue',
  'pl.other_income',
  'pl.financial_income',
]);

/**
 * The income statement of `sums`: one section per `pl.*` line, income lines credit positive and
 * the others debit positive, and the five subtotals in a fixed order.
 */
export function incomeStatement(
  accounts: readonly LedgerAccount[],
  sums: readonly SumRow[],
): IncomeStatement {
  const index = indexAccounts(accounts);
  const totals = totalsOf(index, sums);
  const sections = sectionsOf(accounts, totals, 'pl', (line) => !INCOME_LINES.has(line));
  const byLine = new Map(sections.map((s) => [s.line, s.amount]));
  const at = (key: string): number => byLine.get(`pl.${key}`) ?? 0;
  const grossProfit = sub(at('revenue'), at('goods'));
  let operating = add(at('revenue'), at('other_income'));
  for (const key of ['goods', 'external', 'personnel', 'depreciation', 'other_operating']) {
    operating = sub(operating, at(key));
  }
  const afterFinancial = sub(add(operating, at('financial_income')), at('financial_expense'));
  const beforeTax = sub(afterFinancial, at('appropriations'));
  const result = sub(beforeTax, at('tax'));
  return {
    sections,
    subtotals: [
      { key: 'gross_profit', amount: grossProfit },
      { key: 'operating_result', amount: operating },
      { key: 'result_after_financial', amount: afterFinancial },
      { key: 'result_before_tax', amount: beforeTax },
      { key: 'result', amount: result },
    ],
  };
}

/** The balance after each line, debit positive, starting from `opening`. */
export function runningBalance(
  opening: number,
  lines: readonly { debit: number; credit: number }[],
): { running: number[]; closing: number } {
  let balance = amount(opening, 'opening');
  const running: number[] = [];
  for (const line of lines) {
    balance = sub(add(balance, amount(line.debit, 'debit')), amount(line.credit, 'credit'));
    running.push(balance);
  }
  return { running, closing: balance };
}
