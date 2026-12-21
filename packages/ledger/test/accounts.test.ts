// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_KINDS,
  ACCOUNT_ROLES,
  accountNumberOk,
  type ChartInput,
  checkChart,
  kindFitsReportLine,
  normalSide,
  REPORT_LINES,
  reportLine,
} from '../src/index.ts';

const LINE_ROWS: [string, string, string[], number, string][] = [
  ['bs.assets.intangible', 'fixed_assets', ['asset'], 10, 'Intangible assets'],
  ['bs.assets.tangible', 'fixed_assets', ['asset'], 20, 'Tangible assets'],
  ['bs.assets.financial', 'fixed_assets', ['asset'], 30, 'Financial assets'],
  ['bs.assets.inventory', 'current_assets', ['asset'], 40, 'Inventory'],
  ['bs.assets.receivables', 'current_assets', ['asset'], 50, 'Trade receivables'],
  ['bs.assets.other_current', 'current_assets', ['asset'], 60, 'Other current assets'],
  ['bs.assets.cash', 'current_assets', ['asset'], 70, 'Cash and bank'],
  ['bs.equity.capital', 'equity', ['equity'], 80, 'Share capital'],
  ['bs.equity.retained', 'equity', ['equity'], 90, 'Retained earnings'],
  ['bs.equity.result', 'equity', ['equity'], 100, 'Result of the year'],
  ['bs.untaxed', 'untaxed_reserves', ['liability', 'equity'], 110, 'Untaxed reserves'],
  ['bs.provisions', 'provisions', ['liability'], 120, 'Provisions'],
  ['bs.liabilities.long', 'long_term_liabilities', ['liability'], 130, 'Long-term liabilities'],
  ['bs.liabilities.payables', 'current_liabilities', ['liability'], 140, 'Trade payables'],
  ['bs.vat.output', 'current_liabilities', ['liability'], 150, 'Output VAT'],
  ['bs.vat.input', 'current_liabilities', ['asset', 'liability'], 160, 'Input VAT'],
  ['bs.vat.settlement', 'current_liabilities', ['liability', 'asset'], 170, 'VAT settlement'],
  ['bs.liabilities.tax', 'current_liabilities', ['liability'], 180, 'Tax liabilities'],
  [
    'bs.liabilities.other_current',
    'current_liabilities',
    ['liability'],
    190,
    'Other current liabilities',
  ],
  ['pl.revenue', 'operating_income', ['income'], 10, 'Net sales'],
  ['pl.other_income', 'operating_income', ['income'], 20, 'Other operating income'],
  ['pl.goods', 'operating_expenses', ['expense'], 30, 'Goods for resale'],
  ['pl.external', 'operating_expenses', ['expense'], 40, 'Other external expenses'],
  ['pl.personnel', 'operating_expenses', ['expense'], 50, 'Personnel expenses'],
  ['pl.depreciation', 'operating_expenses', ['expense'], 60, 'Depreciation'],
  ['pl.other_operating', 'operating_expenses', ['expense'], 70, 'Other operating expenses'],
  ['pl.financial_income', 'financial', ['income'], 80, 'Financial income'],
  ['pl.financial_expense', 'financial', ['expense'], 90, 'Financial expenses'],
  ['pl.appropriations', 'appropriations', ['expense', 'income'], 100, 'Appropriations'],
  ['pl.tax', 'tax', ['expense'], 110, 'Tax on the result'],
];

const ROLE_ROWS: [string, string[], string][] = [
  ['receivables', ['asset'], 'invoicing'],
  ['bank', ['asset'], 'invoicing'],
  ['card', ['asset'], 'invoicing'],
  ['cash', ['asset'], 'invoicing'],
  ['other_payment', ['asset'], 'invoicing'],
  ['sales_goods', ['income'], 'invoicing'],
  ['sales_services', ['income'], 'invoicing'],
  ['sales_goods_eu', ['income'], 'invoicing'],
  ['sales_services_eu', ['income'], 'invoicing'],
  ['sales_export', ['income'], 'invoicing'],
  ['sales_exempt', ['income'], 'invoicing'],
  ['output_vat', ['liability'], 'invoicing'],
  ['input_vat', ['asset', 'liability'], 'purchasing'],
  ['vat_settlement', ['liability', 'asset'], 'ledger'],
  ['fx_gain', ['income'], 'invoicing'],
  ['fx_loss', ['expense'], 'invoicing'],
  ['rounding', ['expense', 'income'], 'ledger'],
  ['retained_earnings', ['equity'], 'ledger'],
  ['year_result', ['equity'], 'ledger'],
  ['opening_balance', ['equity'], 'ledger'],
  ['inventory', ['asset'], 'inventory'],
  ['cogs', ['expense'], 'inventory'],
  ['stock_adjustment', ['expense'], 'inventory'],
  ['payables', ['liability'], 'purchasing'],
  ['purchases_goods', ['expense'], 'purchasing'],
  ['purchases_services', ['expense'], 'purchasing'],
  ['grni', ['liability'], 'purchasing'],
  ['purchase_variance', ['expense'], 'purchasing'],
];

describe('ACCOUNT_KINDS and normalSide', () => {
  it('lists the five kinds', () => {
    expect([...ACCOUNT_KINDS]).toEqual(['asset', 'liability', 'equity', 'income', 'expense']);
  });
  it('gives the normal side of every kind', () => {
    expect(normalSide('asset')).toBe('debit');
    expect(normalSide('expense')).toBe('debit');
    expect(normalSide('liability')).toBe('credit');
    expect(normalSide('equity')).toBe('credit');
    expect(normalSide('income')).toBe('credit');
  });
});

describe('REPORT_LINES', () => {
  it('has the exact keys, sections, kinds, orders and labels', () => {
    expect(REPORT_LINES.map((l) => [l.key, l.section, [...l.kinds], l.order, l.label.en])).toEqual(
      LINE_ROWS,
    );
  });
  it('takes the statement from the key prefix', () => {
    for (const l of REPORT_LINES) expect(l.statement).toBe(l.key.slice(0, 2));
    expect(REPORT_LINES.filter((l) => l.statement === 'bs')).toHaveLength(19);
    expect(REPORT_LINES.filter((l) => l.statement === 'pl')).toHaveLength(11);
  });
  it('has unique keys and unique orders per statement', () => {
    expect(new Set(REPORT_LINES.map((l) => l.key)).size).toBe(REPORT_LINES.length);
    for (const s of ['bs', 'pl']) {
      const orders = REPORT_LINES.filter((l) => l.statement === s).map((l) => l.order);
      expect(new Set(orders).size).toBe(orders.length);
      expect(orders).toEqual([...orders].sort((a, b) => a - b));
    }
  });
  it('finds a known key and returns null for an unknown one', () => {
    expect(reportLine('pl.tax')).toBe(REPORT_LINES[REPORT_LINES.length - 1]);
    expect(reportLine('bs.vat.input')?.kinds).toEqual(['asset', 'liability']);
    expect(reportLine('pl.nothing')).toBeNull();
    expect(reportLine('')).toBeNull();
    expect(reportLine('constructor')).toBeNull();
  });
});

describe('ACCOUNT_ROLES', () => {
  it('has the exact keys, kinds and users in order', () => {
    expect(ACCOUNT_ROLES.map((r) => [r.key, [...r.kinds], r.usedBy])).toEqual(ROLE_ROWS);
  });
  it('has a non-empty English label on every role', () => {
    for (const r of ACCOUNT_ROLES) expect(r.label.en?.length ?? 0).toBeGreaterThan(0);
  });
});

describe('accountNumberOk', () => {
  it.each(['1', '1930', 'A', 'a1', '1930.1', '12-3', '0', 'X'.repeat(20), '1.2.3-4'])(
    'accepts %s',
    (n) => {
      expect(accountNumberOk(n)).toBe(true);
    },
  );
  it.each(['', '.1', '-1', ' 1', '1 ', '19 30', 'X'.repeat(21), '1930\n', 'å1', '1_0', '1/2'])(
    'rejects %j',
    (n) => {
      expect(accountNumberOk(n)).toBe(false);
    },
  );
  it('rejects values that are not strings', () => {
    for (const v of [1930, null, undefined, {}, ['1'], true])
      expect(accountNumberOk(v)).toBe(false);
  });
});

describe('kindFitsReportLine', () => {
  it('accepts the kinds of a line with one kind only', () => {
    expect(kindFitsReportLine('asset', 'bs.assets.cash')).toBe(true);
    expect(kindFitsReportLine('liability', 'bs.assets.cash')).toBe(false);
    expect(kindFitsReportLine('income', 'pl.revenue')).toBe(true);
  });
  it('accepts both kinds of a line with two kinds', () => {
    expect(kindFitsReportLine('liability', 'bs.untaxed')).toBe(true);
    expect(kindFitsReportLine('equity', 'bs.untaxed')).toBe(true);
    expect(kindFitsReportLine('asset', 'bs.untaxed')).toBe(false);
    expect(kindFitsReportLine('asset', 'bs.vat.input')).toBe(true);
    expect(kindFitsReportLine('liability', 'bs.vat.input')).toBe(true);
    expect(kindFitsReportLine('asset', 'bs.vat.settlement')).toBe(true);
    expect(kindFitsReportLine('income', 'pl.appropriations')).toBe(true);
    expect(kindFitsReportLine('expense', 'pl.appropriations')).toBe(true);
    expect(kindFitsReportLine('equity', 'pl.appropriations')).toBe(false);
  });
  it('is false for an unknown line or kind', () => {
    expect(kindFitsReportLine('asset', 'bs.nothing')).toBe(false);
    expect(kindFitsReportLine('asset', '')).toBe(false);
    expect(kindFitsReportLine('thing', 'bs.assets.cash')).toBe(false);
  });
});

/** One account per role (number = 1000 + index) on a line that fits its first kind. */
function soundChart(): ChartInput {
  const lineFor: Record<string, string> = {
    asset: 'bs.assets.cash',
    liability: 'bs.liabilities.other_current',
    equity: 'bs.equity.retained',
    income: 'pl.revenue',
    expense: 'pl.external',
  };
  const accounts: { number: string; kind: string; reportLine: string }[] = [];
  const roles: Record<string, string> = {};
  ACCOUNT_ROLES.forEach((r, i) => {
    const kind = r.kinds[0] as string;
    const number = String(1000 + i);
    accounts.push({ number, kind, reportLine: lineFor[kind] as string });
    roles[r.key] = number;
  });
  return { accounts, roles, taxAccounts: { S25: { output: '1011', input: '1012' } } };
}

describe('checkChart', () => {
  it('answers [] for a sound chart', () => {
    expect(checkChart(soundChart())).toEqual([]);
  });

  it('reports bad_number', () => {
    const c = soundChart();
    c.accounts = [
      ...c.accounts,
      { number: '.9', kind: 'asset', reportLine: 'bs.assets.cash' },
      { number: '', kind: 'asset', reportLine: 'bs.assets.cash' },
    ];
    const n = ACCOUNT_ROLES.length;
    expect(checkChart(c)).toEqual([
      { path: `accounts.${n}.number`, code: 'bad_number' },
      { path: `accounts.${n + 1}.number`, code: 'bad_number' },
    ]);
  });

  it('reports duplicate_number against the earlier account', () => {
    const c = soundChart();
    c.accounts = [
      ...c.accounts,
      { number: '1000', kind: 'asset', reportLine: 'bs.assets.cash' },
      { number: '1000', kind: 'asset', reportLine: 'bs.assets.cash' },
    ];
    const n = ACCOUNT_ROLES.length;
    expect(checkChart(c)).toEqual([
      { path: `accounts.${n}.number`, code: 'duplicate_number' },
      { path: `accounts.${n + 1}.number`, code: 'duplicate_number' },
    ]);
  });

  it('reports unknown_report_line', () => {
    const c = soundChart();
    c.accounts = [
      { number: '1', kind: 'asset', reportLine: 'bs.nothing' },
      { number: '2', kind: 'asset', reportLine: '' },
    ];
    c.roles = {};
    c.taxAccounts = undefined;
    expect(checkChart(c, { roles: [] })).toEqual([
      { path: 'accounts.0.reportLine', code: 'unknown_report_line' },
      { path: 'accounts.1.reportLine', code: 'unknown_report_line' },
    ]);
  });

  it('reports kind_report_line, an unknown kind included', () => {
    const c: ChartInput = {
      accounts: [
        { number: '1', kind: 'liability', reportLine: 'bs.assets.cash' },
        { number: '2', kind: 'wizard', reportLine: 'bs.assets.cash' },
        { number: '3', kind: 'equity', reportLine: 'bs.untaxed' },
      ],
      roles: {},
    };
    expect(checkChart(c, { roles: [] })).toEqual([
      { path: 'accounts.0.kind', code: 'kind_report_line' },
      { path: 'accounts.1.kind', code: 'kind_report_line' },
    ]);
  });

  it('reports unknown_role in the key order of roles', () => {
    const c = soundChart();
    c.roles = { zeta: '1000', ...c.roles, alpha: '1000' };
    expect(checkChart(c)).toEqual([
      { path: 'roles.zeta', code: 'unknown_role' },
      { path: 'roles.alpha', code: 'unknown_role' },
    ]);
  });

  it('reports unknown_account for a role', () => {
    const c = soundChart();
    c.roles = { ...c.roles, bank: '9999', cash: '' };
    expect(checkChart(c)).toEqual([
      { path: 'roles.bank', code: 'unknown_account' },
      { path: 'roles.cash', code: 'unknown_account' },
    ]);
  });

  it('does not look up accounts with a bad or a duplicate number', () => {
    const c: ChartInput = {
      accounts: [
        { number: '1', kind: 'asset', reportLine: 'bs.assets.cash' },
        { number: '1', kind: 'income', reportLine: 'pl.revenue' },
        { number: '.2', kind: 'income', reportLine: 'pl.revenue' },
      ],
      roles: { bank: '1', sales_goods: '1' },
    };
    expect(checkChart(c, { roles: ['bank', 'sales_goods'] })).toEqual([
      { path: 'accounts.1.number', code: 'duplicate_number' },
      { path: 'accounts.2.number', code: 'bad_number' },
      { path: 'roles.sales_goods', code: 'role_kind' },
    ]);
  });

  it('reports role_kind', () => {
    const c = soundChart();
    c.roles = { ...c.roles, bank: '1005', rounding: '1000' };
    expect(checkChart(c)).toEqual([
      { path: 'roles.bank', code: 'role_kind' },
      { path: 'roles.rounding', code: 'role_kind' },
    ]);
  });

  it('accepts either kind of a role with two kinds', () => {
    const c = soundChart();
    c.accounts = [
      ...c.accounts,
      { number: 'L1', kind: 'liability', reportLine: 'bs.vat.input' },
      { number: 'I1', kind: 'income', reportLine: 'pl.appropriations' },
    ];
    c.roles = { ...c.roles, input_vat: 'L1', rounding: 'I1' };
    expect(checkChart(c)).toEqual([]);
  });

  it('reports role_unmapped for every missing role, in ACCOUNT_ROLES order', () => {
    const c = soundChart();
    delete c.roles.grni;
    delete c.roles.bank;
    expect(checkChart(c)).toEqual([
      { path: 'roles.bank', code: 'role_unmapped' },
      { path: 'roles.grni', code: 'role_unmapped' },
    ]);
  });

  it('asks only for opts.roles when given', () => {
    const c = soundChart();
    c.roles = { bank: '1001' };
    expect(checkChart(c, { roles: ['bank', 'cash', 'bank', 'not_a_role'] })).toEqual([
      { path: 'roles.cash', code: 'role_unmapped' },
    ]);
    expect(checkChart(c, { roles: ['bank'] })).toEqual([]);
    expect(checkChart(c, { roles: [] })).toEqual([]);
  });

  it('reports unknown_account for tax accounts, in key and side order, ignoring other keys', () => {
    const c = soundChart();
    c.taxAccounts = {
      S25: { reverseInput: '8', reverseOutput: '7', input: '6', output: '5' },
      S6: { output: '1011', input: undefined },
      X: { output: '4', other: '3' } as never,
    };
    expect(checkChart(c)).toEqual([
      { path: 'taxAccounts.S25.output', code: 'unknown_account' },
      { path: 'taxAccounts.S25.input', code: 'unknown_account' },
      { path: 'taxAccounts.S25.reverseOutput', code: 'unknown_account' },
      { path: 'taxAccounts.S25.reverseInput', code: 'unknown_account' },
      { path: 'taxAccounts.X.output', code: 'unknown_account' },
    ]);
  });

  it('answers with every role unmapped for an empty chart', () => {
    expect(checkChart({ accounts: [], roles: {} })).toEqual(
      ACCOUNT_ROLES.map((r) => ({ path: `roles.${r.key}`, code: 'role_unmapped' })),
    );
  });

  it('orders the issues: accounts, role entries, unmapped roles, tax accounts', () => {
    const c: ChartInput = {
      accounts: [{ number: '!', kind: 'asset', reportLine: 'x' }],
      roles: { nope: '1', bank: '2' },
      taxAccounts: { T: { output: '3' } },
    };
    const issues = checkChart(c, { roles: ['bank', 'cash'] });
    expect(issues).toEqual([
      { path: 'accounts.0.number', code: 'bad_number' },
      { path: 'accounts.0.reportLine', code: 'unknown_report_line' },
      { path: 'roles.nope', code: 'unknown_role' },
      { path: 'roles.bank', code: 'unknown_account' },
      { path: 'roles.cash', code: 'role_unmapped' },
      { path: 'taxAccounts.T.output', code: 'unknown_account' },
    ]);
  });
});
