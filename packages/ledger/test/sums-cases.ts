// The report arithmetic's case tables. Every expected value is worked out by hand from design part
// 18, D8 and section 4.1 "Report arithmetic": full calendar months inside a range and the edge days
// around them; trial balance per account by number (opening debit minus credit, closing = opening
// + debit − credit); balance sheet assets debit positive, the other `bs.*` lines credit positive,
// plus the two computed results; income statement income lines credit positive, expense lines
// debit positive, and the five subtotals.
import type {
  BalanceSheet,
  IncomeStatement,
  LedgerAccount,
  RangeSplit,
  SumRow,
  TrialBalance,
} from '../src/index.ts';

export type SplitCase =
  | { name: string; from: string; to: string; expected: RangeSplit }
  | { name: string; from: string; to: string; throws: true };

export type TrialCase = {
  name: string;
  accounts: LedgerAccount[];
  opening: SumRow[];
  period: SumRow[];
  opts?: { includeZero?: boolean };
  expected: TrialBalance;
};

export type SheetCase = {
  name: string;
  accounts: LedgerAccount[];
  upTo: SumRow[];
  resultOfYear: SumRow[];
  resultEarlier: SumRow[];
  expected: BalanceSheet;
};

export type IncomeCase = {
  name: string;
  accounts: LedgerAccount[];
  sums: SumRow[];
  expected: IncomeStatement;
};

export type RunningCase = {
  name: string;
  opening: number;
  lines: { debit: number; credit: number }[];
  expected: { running: number[]; closing: number };
};

const row = (accountId: string, debit: number, credit: number): SumRow => ({
  accountId,
  debit,
  credit,
});

// --- splitRange --------------------------------------------------------------------------------

const whole = (from: string, to: string): RangeSplit => ({ months: null, edges: [{ from, to }] });

export const SPLIT_CASES: SplitCase[] = [
  {
    name: 'a whole calendar year',
    from: '2025-01-01',
    to: '2025-12-31',
    expected: { months: { first: '2025-01-01', last: '2025-12-01' }, edges: [] },
  },
  {
    name: 'a whole month of 31 days',
    from: '2025-03-01',
    to: '2025-03-31',
    expected: { months: { first: '2025-03-01', last: '2025-03-01' }, edges: [] },
  },
  {
    name: 'a whole month of 30 days',
    from: '2025-04-01',
    to: '2025-04-30',
    expected: { months: { first: '2025-04-01', last: '2025-04-01' }, edges: [] },
  },
  {
    name: 'one day in the middle of a month',
    from: '2025-03-15',
    to: '2025-03-15',
    expected: whole('2025-03-15', '2025-03-15'),
  },
  {
    name: 'one day, the first of a month',
    from: '2025-03-01',
    to: '2025-03-01',
    expected: whole('2025-03-01', '2025-03-01'),
  },
  {
    name: 'one day, the last of a month',
    from: '2025-03-31',
    to: '2025-03-31',
    expected: whole('2025-03-31', '2025-03-31'),
  },
  {
    name: 'leap February is a whole month up to the 29th',
    from: '2024-02-01',
    to: '2024-02-29',
    expected: { months: { first: '2024-02-01', last: '2024-02-01' }, edges: [] },
  },
  {
    name: 'leap February up to the 28th is no whole month',
    from: '2024-02-01',
    to: '2024-02-28',
    expected: whole('2024-02-01', '2024-02-28'),
  },
  {
    name: 'plain February is a whole month up to the 28th',
    from: '2025-02-01',
    to: '2025-02-28',
    expected: { months: { first: '2025-02-01', last: '2025-02-01' }, edges: [] },
  },
  {
    name: 'plain February up to the 27th is no whole month',
    from: '2025-02-01',
    to: '2025-02-27',
    expected: whole('2025-02-01', '2025-02-27'),
  },
  {
    name: 'February 2000 is a leap month (divisible by 400)',
    from: '2000-02-01',
    to: '2000-02-29',
    expected: { months: { first: '2000-02-01', last: '2000-02-01' }, edges: [] },
  },
  {
    name: 'an edge ending on leap February 29th',
    from: '2024-02-10',
    to: '2024-03-31',
    expected: {
      months: { first: '2024-03-01', last: '2024-03-01' },
      edges: [{ from: '2024-02-10', to: '2024-02-29' }],
    },
  },
  {
    name: 'an edge ending on plain February 28th',
    from: '2023-02-10',
    to: '2023-03-31',
    expected: {
      months: { first: '2023-03-01', last: '2023-03-01' },
      edges: [{ from: '2023-02-10', to: '2023-02-28' }],
    },
  },
  {
    name: 'across a year end with no whole month',
    from: '2024-12-15',
    to: '2025-01-20',
    expected: whole('2024-12-15', '2025-01-20'),
  },
  {
    name: 'across a year end with two whole months and two edges',
    from: '2024-11-10',
    to: '2025-02-14',
    expected: {
      months: { first: '2024-12-01', last: '2025-01-01' },
      edges: [
        { from: '2024-11-10', to: '2024-11-30' },
        { from: '2025-02-01', to: '2025-02-14' },
      ],
    },
  },
  {
    name: 'starting on the 1st: only an edge at the end',
    from: '2025-04-01',
    to: '2025-06-10',
    expected: {
      months: { first: '2025-04-01', last: '2025-05-01' },
      edges: [{ from: '2025-06-01', to: '2025-06-10' }],
    },
  },
  {
    name: 'ending on the last day: only an edge at the start',
    from: '2025-04-20',
    to: '2025-06-30',
    expected: {
      months: { first: '2025-05-01', last: '2025-06-01' },
      edges: [{ from: '2025-04-20', to: '2025-04-30' }],
    },
  },
  {
    name: 'one whole month between two edges',
    from: '2025-04-20',
    to: '2025-06-10',
    expected: {
      months: { first: '2025-05-01', last: '2025-05-01' },
      edges: [
        { from: '2025-04-20', to: '2025-04-30' },
        { from: '2025-06-01', to: '2025-06-10' },
      ],
    },
  },
  {
    name: 'two neighbouring part months',
    from: '2025-04-02',
    to: '2025-05-30',
    expected: whole('2025-04-02', '2025-05-30'),
  },
  {
    name: 'ending on the 1st: a one-day edge',
    from: '2025-01-01',
    to: '2025-03-01',
    expected: {
      months: { first: '2025-01-01', last: '2025-02-01' },
      edges: [{ from: '2025-03-01', to: '2025-03-01' }],
    },
  },
  {
    name: 'starting on the last day of a month: a one-day edge',
    from: '2025-01-31',
    to: '2025-03-31',
    expected: {
      months: { first: '2025-02-01', last: '2025-03-01' },
      edges: [{ from: '2025-01-31', to: '2025-01-31' }],
    },
  },
  {
    name: 'a fiscal year from May to April',
    from: '2024-05-01',
    to: '2025-04-30',
    expected: { months: { first: '2024-05-01', last: '2025-04-01' }, edges: [] },
  },
  {
    name: 'two years from July',
    from: '2023-07-01',
    to: '2025-06-30',
    expected: { months: { first: '2023-07-01', last: '2025-06-01' }, edges: [] },
  },
  { name: 'from after to', from: '2025-03-02', to: '2025-03-01', throws: true },
  { name: 'February 29th of a plain year', from: '2025-02-29', to: '2025-03-31', throws: true },
  {
    name: 'February 29th of 1900 (not a leap year)',
    from: '1900-02-29',
    to: '1900-03-31',
    throws: true,
  },
  { name: 'April 31st', from: '2025-04-01', to: '2025-04-31', throws: true },
  { name: 'a month without its leading zero', from: '2025-3-01', to: '2025-03-31', throws: true },
  { name: 'month 13', from: '2025-13-01', to: '2025-13-31', throws: true },
  { name: 'day 0', from: '2025-01-00', to: '2025-01-31', throws: true },
  { name: 'a time after the day', from: '2025-01-01', to: '2025-01-31T00:00', throws: true },
];

// --- accounts ----------------------------------------------------------------------------------

const account = (
  number: string,
  kind: LedgerAccount['kind'],
  reportLine: string,
  name: LedgerAccount['name'],
): LedgerAccount => ({ id: `acc-${number}`, number, name, kind, reportLine });

const EQUIP = account('1220', 'asset', 'bs.assets.tangible', 'Equipment');
const RECEIVABLES = account('1510', 'asset', 'bs.assets.receivables', 'Trade receivables');
const PETTY = account('1910', 'asset', 'bs.assets.cash', 'Cash');
const GIRO = account('1920', 'asset', 'bs.assets.cash', 'Giro account');
const BANK = account('1930', 'asset', 'bs.assets.cash', { en: 'Bank', sv: 'Företagskonto' });
const CAPITAL = account('2081', 'equity', 'bs.equity.capital', 'Share capital');
const RETAINED = account('2091', 'equity', 'bs.equity.retained', 'Retained earnings');
const YEAR_RESULT = account('2099', 'equity', 'bs.equity.result', 'Result of the year');
const PAYABLES = account('2440', 'liability', 'bs.liabilities.payables', 'Trade payables');
const VAT_OUT = account('2611', 'liability', 'bs.vat.output', 'Output VAT 25%');
const VAT_IN = account('2641', 'asset', 'bs.vat.input', 'Input VAT');
const SALES = account('3001', 'income', 'pl.revenue', { en: 'Sales of goods', sv: 'Försäljning' });
const SERVICES = account('3041', 'income', 'pl.revenue', 'Sales of services');
const OTHER_INCOME = account('3990', 'income', 'pl.other_income', 'Other operating income');
const GOODS = account('4010', 'expense', 'pl.goods', 'Purchases of goods');
const RENT = account('5010', 'expense', 'pl.external', 'Rent');
const OTHER_OPERATING = account('6990', 'expense', 'pl.other_operating', 'Other expenses');
const WAGES = account('7010', 'expense', 'pl.personnel', 'Wages');
const DEPRECIATION = account('7830', 'expense', 'pl.depreciation', 'Depreciation of equipment');
const INTEREST_IN = account('8310', 'income', 'pl.financial_income', 'Interest income');
const INTEREST_OUT = account('8410', 'expense', 'pl.financial_expense', 'Interest expenses');
const APPROPRIATIONS = account('8810', 'expense', 'pl.appropriations', 'Tax allocation reserve');
const TAX = account('8910', 'expense', 'pl.tax', 'Tax on the result');

/** A trial balance row of `a` with the given figures. */
const tb = (a: LedgerAccount, opening: number, debit: number, credit: number, closing: number) => ({
  accountId: a.id,
  number: a.number,
  name: a.name,
  kind: a.kind,
  reportLine: a.reportLine,
  opening,
  debit,
  credit,
  closing,
});

/** A section account entry of `a`. */
const sa = (a: LedgerAccount, amount: number) => ({
  accountId: a.id,
  number: a.number,
  name: a.name,
  amount,
});

// --- trialBalance ------------------------------------------------------------------------------

export const TRIAL_CASES: TrialCase[] = [
  {
    name: 'an opening and a period, accounts given out of order',
    accounts: [SALES, RENT, BANK, CAPITAL],
    opening: [row(BANK.id, 100_000, 0), row(CAPITAL.id, 0, 100_000)],
    period: [
      row(BANK.id, 50_000, 0),
      row(SALES.id, 0, 50_000),
      row(BANK.id, 0, 12_000),
      row(RENT.id, 12_000, 0),
    ],
    expected: {
      rows: [
        tb(BANK, 100_000, 50_000, 12_000, 138_000),
        tb(CAPITAL, -100_000, 0, 0, -100_000),
        tb(SALES, 0, 0, 50_000, -50_000),
        tb(RENT, 0, 12_000, 0, 12_000),
      ],
      totals: { opening: 0, debit: 62_000, credit: 62_000, closing: 0 },
    },
  },
  {
    name: 'accounts with nothing are left out',
    accounts: [BANK, CAPITAL, PAYABLES, SALES],
    opening: [],
    period: [row(BANK.id, 1_000, 0), row(SALES.id, 0, 1_000)],
    expected: {
      rows: [tb(BANK, 0, 1_000, 0, 1_000), tb(SALES, 0, 0, 1_000, -1_000)],
      totals: { opening: 0, debit: 1_000, credit: 1_000, closing: 0 },
    },
  },
  {
    name: 'includeZero keeps accounts with nothing',
    accounts: [BANK, CAPITAL, PAYABLES, SALES],
    opening: [],
    period: [row(BANK.id, 1_000, 0), row(SALES.id, 0, 1_000)],
    opts: { includeZero: true },
    expected: {
      rows: [
        tb(BANK, 0, 1_000, 0, 1_000),
        tb(CAPITAL, 0, 0, 0, 0),
        tb(PAYABLES, 0, 0, 0, 0),
        tb(SALES, 0, 0, 1_000, -1_000),
      ],
      totals: { opening: 0, debit: 1_000, credit: 1_000, closing: 0 },
    },
  },
  {
    name: 'rows of one account are added; a closing of 0 with movements stays',
    accounts: [BANK, RECEIVABLES, SALES],
    opening: [],
    period: [
      row(BANK.id, 500, 0),
      row(BANK.id, 0, 500),
      row(RECEIVABLES.id, 300, 0),
      row(RECEIVABLES.id, 200, 0),
      row(SALES.id, 0, 500),
    ],
    expected: {
      rows: [tb(RECEIVABLES, 0, 500, 0, 500), tb(BANK, 0, 500, 500, 0), tb(SALES, 0, 0, 500, -500)],
      totals: { opening: 0, debit: 1_000, credit: 1_000, closing: 0 },
    },
  },
  {
    name: 'an opening only, from rows with both sides',
    accounts: [BANK, PAYABLES],
    opening: [row(BANK.id, 7_000, 2_000), row(PAYABLES.id, 1_000, 6_000)],
    period: [],
    expected: {
      rows: [tb(BANK, 5_000, 0, 0, 5_000), tb(PAYABLES, -5_000, 0, 0, -5_000)],
      totals: { opening: 0, debit: 0, credit: 0, closing: 0 },
    },
  },
  {
    name: 'by number is plain string order',
    accounts: [
      account('2', 'asset', 'bs.assets.cash', 'Two'),
      account('10', 'liability', 'bs.liabilities.payables', { en: 'Ten', de: 'Zehn' }),
      account('100', 'income', 'pl.revenue', 'Hundred'),
    ],
    opening: [],
    period: [row('acc-2', 300, 0), row('acc-10', 0, 100), row('acc-100', 0, 200)],
    expected: {
      rows: [
        tb(
          account('10', 'liability', 'bs.liabilities.payables', { en: 'Ten', de: 'Zehn' }),
          0,
          0,
          100,
          -100,
        ),
        tb(account('100', 'income', 'pl.revenue', 'Hundred'), 0, 0, 200, -200),
        tb(account('2', 'asset', 'bs.assets.cash', 'Two'), 0, 300, 0, 300),
      ],
      totals: { opening: 0, debit: 300, credit: 300, closing: 0 },
    },
  },
];

// --- balanceSheet ------------------------------------------------------------------------------

const CASH_LABEL = { en: 'Cash and bank' };

export const SHEET_CASES: SheetCase[] = [
  {
    name: 'a sound ledger with a result of the year only',
    accounts: [BANK, CAPITAL, SALES, RENT],
    upTo: [
      row(BANK.id, 150_000, 20_000),
      row(CAPITAL.id, 0, 100_000),
      row(SALES.id, 0, 50_000),
      row(RENT.id, 20_000, 0),
    ],
    resultOfYear: [row(SALES.id, 0, 50_000), row(RENT.id, 20_000, 0)],
    resultEarlier: [],
    expected: {
      assets: [
        {
          line: 'bs.assets.cash',
          label: CASH_LABEL,
          amount: 130_000,
          accounts: [sa(BANK, 130_000)],
        },
      ],
      equityAndLiabilities: [
        {
          line: 'bs.equity.capital',
          label: { en: 'Share capital' },
          amount: 100_000,
          accounts: [sa(CAPITAL, 100_000)],
        },
      ],
      resultOfYear: 30_000,
      resultEarlier: 0,
      totals: { assets: 130_000, equityAndLiabilities: 130_000, difference: 0 },
    },
  },
  {
    name: 'a result of earlier years not booked',
    accounts: [BANK, RECEIVABLES, CAPITAL, PAYABLES, SALES, WAGES],
    upTo: [
      row(BANK.id, 200_000, 50_000),
      row(RECEIVABLES.id, 30_000, 0),
      row(CAPITAL.id, 0, 100_000),
      row(PAYABLES.id, 0, 20_000),
      row(SALES.id, 0, 120_000),
      row(WAGES.id, 60_000, 0),
    ],
    resultOfYear: [row(SALES.id, 0, 40_000), row(WAGES.id, 10_000, 0)],
    resultEarlier: [row(SALES.id, 0, 80_000), row(WAGES.id, 50_000, 0)],
    expected: {
      assets: [
        {
          line: 'bs.assets.receivables',
          label: { en: 'Trade receivables' },
          amount: 30_000,
          accounts: [sa(RECEIVABLES, 30_000)],
        },
        {
          line: 'bs.assets.cash',
          label: CASH_LABEL,
          amount: 150_000,
          accounts: [sa(BANK, 150_000)],
        },
      ],
      equityAndLiabilities: [
        {
          line: 'bs.equity.capital',
          label: { en: 'Share capital' },
          amount: 100_000,
          accounts: [sa(CAPITAL, 100_000)],
        },
        {
          line: 'bs.liabilities.payables',
          label: { en: 'Trade payables' },
          amount: 20_000,
          accounts: [sa(PAYABLES, 20_000)],
        },
      ],
      resultOfYear: 30_000,
      resultEarlier: 30_000,
      totals: { assets: 180_000, equityAndLiabilities: 180_000, difference: 0 },
    },
  },
  {
    name: 'an unsound ledger shows its difference',
    accounts: [BANK, CAPITAL],
    upTo: [row(BANK.id, 1_000, 0), row(CAPITAL.id, 0, 900)],
    resultOfYear: [],
    resultEarlier: [],
    expected: {
      assets: [
        { line: 'bs.assets.cash', label: CASH_LABEL, amount: 1_000, accounts: [sa(BANK, 1_000)] },
      ],
      equityAndLiabilities: [
        {
          line: 'bs.equity.capital',
          label: { en: 'Share capital' },
          amount: 900,
          accounts: [sa(CAPITAL, 900)],
        },
      ],
      resultOfYear: 0,
      resultEarlier: 0,
      totals: { assets: 1_000, equityAndLiabilities: 900, difference: 100 },
    },
  },
  {
    name: 'income rows in upTo and balance rows in the results are ignored',
    accounts: [BANK, CAPITAL, SALES],
    upTo: [row(BANK.id, 5_000, 0), row(SALES.id, 0, 5_000)],
    resultOfYear: [row(SALES.id, 0, 5_000), row(BANK.id, 5_000, 0)],
    resultEarlier: [row(CAPITAL.id, 0, 999)],
    expected: {
      assets: [
        { line: 'bs.assets.cash', label: CASH_LABEL, amount: 5_000, accounts: [sa(BANK, 5_000)] },
      ],
      equityAndLiabilities: [],
      resultOfYear: 5_000,
      resultEarlier: 0,
      totals: { assets: 5_000, equityAndLiabilities: 5_000, difference: 0 },
    },
  },
  {
    name: 'accounts by number, accounts and lines of 0 left out, input VAT credit positive',
    accounts: [BANK, GIRO, PETTY, VAT_OUT, VAT_IN, CAPITAL, PAYABLES, EQUIP],
    upTo: [
      row(BANK.id, 10_000, 0),
      row(GIRO.id, 4_000, 1_000),
      row(PETTY.id, 500, 500),
      row(VAT_OUT.id, 0, 2_500),
      row(VAT_IN.id, 1_500, 0),
      row(CAPITAL.id, 0, 12_000),
    ],
    resultOfYear: [],
    resultEarlier: [],
    expected: {
      assets: [
        {
          line: 'bs.assets.cash',
          label: CASH_LABEL,
          amount: 13_000,
          accounts: [sa(GIRO, 3_000), sa(BANK, 10_000)],
        },
      ],
      equityAndLiabilities: [
        {
          line: 'bs.equity.capital',
          label: { en: 'Share capital' },
          amount: 12_000,
          accounts: [sa(CAPITAL, 12_000)],
        },
        {
          line: 'bs.vat.output',
          label: { en: 'Output VAT' },
          amount: 2_500,
          accounts: [sa(VAT_OUT, 2_500)],
        },
        {
          line: 'bs.vat.input',
          label: { en: 'Input VAT' },
          amount: -1_500,
          accounts: [sa(VAT_IN, -1_500)],
        },
      ],
      resultOfYear: 0,
      resultEarlier: 0,
      totals: { assets: 13_000, equityAndLiabilities: 13_000, difference: 0 },
    },
  },
  {
    name: 'a loss of earlier years and a booked allocation on the result line',
    accounts: [BANK, RETAINED, YEAR_RESULT, SALES, RENT],
    upTo: [
      row(BANK.id, 100_000, 60_000),
      row(RETAINED.id, 0, 50_000),
      row(YEAR_RESULT.id, 5_000, 0),
      row(SALES.id, 0, 20_000),
      row(RENT.id, 25_000, 0),
    ],
    resultOfYear: [row(SALES.id, 0, 20_000), row(RENT.id, 15_000, 0)],
    resultEarlier: [row(RENT.id, 10_000, 0)],
    expected: {
      assets: [
        { line: 'bs.assets.cash', label: CASH_LABEL, amount: 40_000, accounts: [sa(BANK, 40_000)] },
      ],
      equityAndLiabilities: [
        {
          line: 'bs.equity.retained',
          label: { en: 'Retained earnings' },
          amount: 50_000,
          accounts: [sa(RETAINED, 50_000)],
        },
        {
          line: 'bs.equity.result',
          label: { en: 'Result of the year' },
          amount: -5_000,
          accounts: [sa(YEAR_RESULT, -5_000)],
        },
      ],
      resultOfYear: 5_000,
      resultEarlier: -10_000,
      totals: { assets: 40_000, equityAndLiabilities: 40_000, difference: 0 },
    },
  },
];

// --- incomeStatement ---------------------------------------------------------------------------

const subtotals = (
  grossProfit: number,
  operating: number,
  afterFinancial: number,
  beforeTax: number,
  result: number,
) => [
  { key: 'gross_profit', amount: grossProfit },
  { key: 'operating_result', amount: operating },
  { key: 'result_after_financial', amount: afterFinancial },
  { key: 'result_before_tax', amount: beforeTax },
  { key: 'result', amount: result },
];

const ALL_PL = [
  SALES,
  OTHER_INCOME,
  GOODS,
  RENT,
  WAGES,
  DEPRECIATION,
  OTHER_OPERATING,
  INTEREST_IN,
  INTEREST_OUT,
  APPROPRIATIONS,
  TAX,
];

export const INCOME_CASES: IncomeCase[] = [
  {
    name: 'every line, gross profit apart from the operating result',
    accounts: [BANK, ...ALL_PL],
    sums: [
      row(SALES.id, 0, 100_000),
      row(OTHER_INCOME.id, 0, 5_000),
      row(GOODS.id, 40_000, 0),
      row(RENT.id, 10_000, 0),
      row(WAGES.id, 20_000, 0),
      row(DEPRECIATION.id, 5_000, 0),
      row(OTHER_OPERATING.id, 2_000, 0),
      row(INTEREST_IN.id, 0, 1_000),
      row(INTEREST_OUT.id, 3_000, 0),
      row(APPROPRIATIONS.id, 4_000, 0),
      row(TAX.id, 4_500, 0),
      row(BANK.id, 9_999, 0),
    ],
    expected: {
      sections: [
        {
          line: 'pl.revenue',
          label: { en: 'Net sales' },
          amount: 100_000,
          accounts: [sa(SALES, 100_000)],
        },
        {
          line: 'pl.other_income',
          label: { en: 'Other operating income' },
          amount: 5_000,
          accounts: [sa(OTHER_INCOME, 5_000)],
        },
        {
          line: 'pl.goods',
          label: { en: 'Goods for resale' },
          amount: 40_000,
          accounts: [sa(GOODS, 40_000)],
        },
        {
          line: 'pl.external',
          label: { en: 'Other external expenses' },
          amount: 10_000,
          accounts: [sa(RENT, 10_000)],
        },
        {
          line: 'pl.personnel',
          label: { en: 'Personnel expenses' },
          amount: 20_000,
          accounts: [sa(WAGES, 20_000)],
        },
        {
          line: 'pl.depreciation',
          label: { en: 'Depreciation' },
          amount: 5_000,
          accounts: [sa(DEPRECIATION, 5_000)],
        },
        {
          line: 'pl.other_operating',
          label: { en: 'Other operating expenses' },
          amount: 2_000,
          accounts: [sa(OTHER_OPERATING, 2_000)],
        },
        {
          line: 'pl.financial_income',
          label: { en: 'Financial income' },
          amount: 1_000,
          accounts: [sa(INTEREST_IN, 1_000)],
        },
        {
          line: 'pl.financial_expense',
          label: { en: 'Financial expenses' },
          amount: 3_000,
          accounts: [sa(INTEREST_OUT, 3_000)],
        },
        {
          line: 'pl.appropriations',
          label: { en: 'Appropriations' },
          amount: 4_000,
          accounts: [sa(APPROPRIATIONS, 4_000)],
        },
        {
          line: 'pl.tax',
          label: { en: 'Tax on the result' },
          amount: 4_500,
          accounts: [sa(TAX, 4_500)],
        },
      ],
      subtotals: subtotals(60_000, 28_000, 26_000, 22_000, 17_500),
    },
  },
  {
    name: 'no income rows: no sections and every subtotal 0',
    accounts: [BANK, CAPITAL, ...ALL_PL],
    sums: [row(BANK.id, 100, 0), row(CAPITAL.id, 0, 100)],
    expected: { sections: [], subtotals: subtotals(0, 0, 0, 0, 0) },
  },
  {
    name: 'a loss',
    accounts: ALL_PL,
    sums: [row(SALES.id, 0, 10_000), row(RENT.id, 25_000, 0)],
    expected: {
      sections: [
        {
          line: 'pl.revenue',
          label: { en: 'Net sales' },
          amount: 10_000,
          accounts: [sa(SALES, 10_000)],
        },
        {
          line: 'pl.external',
          label: { en: 'Other external expenses' },
          amount: 25_000,
          accounts: [sa(RENT, 25_000)],
        },
      ],
      subtotals: subtotals(10_000, -15_000, -15_000, -15_000, -15_000),
    },
  },
  {
    name: 'returns net each side; an account of 0 is left out',
    accounts: ALL_PL,
    sums: [
      row(SALES.id, 3_000, 50_000),
      row(GOODS.id, 20_000, 2_000),
      row(OTHER_INCOME.id, 500, 500),
    ],
    expected: {
      sections: [
        {
          line: 'pl.revenue',
          label: { en: 'Net sales' },
          amount: 47_000,
          accounts: [sa(SALES, 47_000)],
        },
        {
          line: 'pl.goods',
          label: { en: 'Goods for resale' },
          amount: 18_000,
          accounts: [sa(GOODS, 18_000)],
        },
      ],
      subtotals: subtotals(29_000, 29_000, 29_000, 29_000, 29_000),
    },
  },
  {
    name: 'two accounts on one line and a reserve dissolved (appropriations below 0)',
    accounts: [SERVICES, ...ALL_PL],
    sums: [
      row(SERVICES.id, 0, 20_000),
      row(SALES.id, 0, 30_000),
      row(APPROPRIATIONS.id, 0, 6_000),
      row(TAX.id, 3_000, 0),
    ],
    expected: {
      sections: [
        {
          line: 'pl.revenue',
          label: { en: 'Net sales' },
          amount: 50_000,
          accounts: [sa(SALES, 30_000), sa(SERVICES, 20_000)],
        },
        {
          line: 'pl.appropriations',
          label: { en: 'Appropriations' },
          amount: -6_000,
          accounts: [sa(APPROPRIATIONS, -6_000)],
        },
        {
          line: 'pl.tax',
          label: { en: 'Tax on the result' },
          amount: 3_000,
          accounts: [sa(TAX, 3_000)],
        },
      ],
      subtotals: subtotals(50_000, 50_000, 50_000, 56_000, 53_000),
    },
  },
  {
    name: 'financial items only',
    accounts: [BANK, ...ALL_PL],
    sums: [
      row(INTEREST_IN.id, 0, 2_500),
      row(INTEREST_OUT.id, 4_000, 0),
      row(BANK.id, 4_000, 2_500),
    ],
    expected: {
      sections: [
        {
          line: 'pl.financial_income',
          label: { en: 'Financial income' },
          amount: 2_500,
          accounts: [sa(INTEREST_IN, 2_500)],
        },
        {
          line: 'pl.financial_expense',
          label: { en: 'Financial expenses' },
          amount: 4_000,
          accounts: [sa(INTEREST_OUT, 4_000)],
        },
      ],
      subtotals: subtotals(0, 0, -1_500, -1_500, -1_500),
    },
  },
];

// --- runningBalance ----------------------------------------------------------------------------

export const RUNNING_CASES: RunningCase[] = [
  {
    name: 'no lines: the opening is the closing',
    opening: 1_500,
    lines: [],
    expected: { running: [], closing: 1_500 },
  },
  {
    name: 'debits up, credits down, below 0',
    opening: 0,
    lines: [
      { debit: 100, credit: 0 },
      { debit: 0, credit: 30 },
      { debit: 0, credit: 200 },
    ],
    expected: { running: [100, 70, -130], closing: -130 },
  },
  {
    name: 'a credit opening',
    opening: -5_000,
    lines: [
      { debit: 5_000, credit: 0 },
      { debit: 2_500, credit: 0 },
    ],
    expected: { running: [0, 2_500], closing: 2_500 },
  },
  {
    name: 'a line with both sides and an empty line',
    opening: 100,
    lines: [
      { debit: 40, credit: 10 },
      { debit: 0, credit: 0 },
    ],
    expected: { running: [130, 130], closing: 130 },
  },
];
