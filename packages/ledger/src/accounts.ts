// The account vocabulary: kinds, report lines, roles and `checkChart` (design D11, L1).
import type { AccountKind, LanguageMap, Side } from './types.ts';

/** A line of the balance sheet or the income statement that accounts are placed on. */
export type ReportLine = {
  key: string;
  statement: 'bs' | 'pl';
  section: string;
  kinds: readonly AccountKind[];
  order: number;
  label: LanguageMap;
};

/** A job an account does in posting; posting rules ask for a role, never for a number. */
export type AccountRole = {
  key: string;
  kinds: readonly AccountKind[];
  usedBy: 'ledger' | 'invoicing' | 'inventory' | 'purchasing';
  label: LanguageMap;
};

/** A chart given as data (a country pack's `ChartSection` fits it). */
export type ChartInput = {
  accounts: readonly { number: string; kind: string; reportLine: string }[];
  roles: Readonly<Record<string, string>>;
  taxAccounts?: Readonly<
    Record<
      string,
      { output?: string; input?: string; reverseOutput?: string; reverseInput?: string }
    >
  >;
};

/** One problem found in a chart: where (`accounts.0.number`) and what (`bad_number`). */
export type ChartIssue = { path: string; code: string };

export const ACCOUNT_KINDS: readonly AccountKind[] = Object.freeze([
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
] as const);

/** Assets and expenses grow on the debit side, the rest on the credit side. */
export function normalSide(kind: AccountKind): Side {
  return kind === 'asset' || kind === 'expense' ? 'debit' : 'credit';
}

function line(
  key: string,
  section: string,
  kinds: readonly AccountKind[],
  order: number,
  en: string,
): ReportLine {
  const statement = key.startsWith('bs.') ? 'bs' : 'pl';
  return Object.freeze({
    key,
    statement,
    section,
    kinds: Object.freeze([...kinds]),
    order,
    label: Object.freeze({ en }),
  });
}

export const REPORT_LINES: readonly ReportLine[] = Object.freeze([
  line('bs.assets.intangible', 'fixed_assets', ['asset'], 10, 'Intangible assets'),
  line('bs.assets.tangible', 'fixed_assets', ['asset'], 20, 'Tangible assets'),
  line('bs.assets.financial', 'fixed_assets', ['asset'], 30, 'Financial assets'),
  line('bs.assets.inventory', 'current_assets', ['asset'], 40, 'Inventory'),
  line('bs.assets.receivables', 'current_assets', ['asset'], 50, 'Trade receivables'),
  line('bs.assets.other_current', 'current_assets', ['asset'], 60, 'Other current assets'),
  line('bs.assets.cash', 'current_assets', ['asset'], 70, 'Cash and bank'),
  line('bs.equity.capital', 'equity', ['equity'], 80, 'Share capital'),
  line('bs.equity.retained', 'equity', ['equity'], 90, 'Retained earnings'),
  line('bs.equity.result', 'equity', ['equity'], 100, 'Result of the year'),
  line('bs.untaxed', 'untaxed_reserves', ['liability', 'equity'], 110, 'Untaxed reserves'),
  line('bs.provisions', 'provisions', ['liability'], 120, 'Provisions'),
  line('bs.liabilities.long', 'long_term_liabilities', ['liability'], 130, 'Long-term liabilities'),
  line('bs.liabilities.payables', 'current_liabilities', ['liability'], 140, 'Trade payables'),
  line('bs.vat.output', 'current_liabilities', ['liability'], 150, 'Output VAT'),
  line('bs.vat.input', 'current_liabilities', ['asset', 'liability'], 160, 'Input VAT'),
  line('bs.vat.settlement', 'current_liabilities', ['liability', 'asset'], 170, 'VAT settlement'),
  line('bs.liabilities.tax', 'current_liabilities', ['liability'], 180, 'Tax liabilities'),
  line(
    'bs.liabilities.other_current',
    'current_liabilities',
    ['liability'],
    190,
    'Other current liabilities',
  ),
  line('pl.revenue', 'operating_income', ['income'], 10, 'Net sales'),
  line('pl.other_income', 'operating_income', ['income'], 20, 'Other operating income'),
  line('pl.goods', 'operating_expenses', ['expense'], 30, 'Goods for resale'),
  line('pl.external', 'operating_expenses', ['expense'], 40, 'Other external expenses'),
  line('pl.personnel', 'operating_expenses', ['expense'], 50, 'Personnel expenses'),
  line('pl.depreciation', 'operating_expenses', ['expense'], 60, 'Depreciation'),
  line('pl.other_operating', 'operating_expenses', ['expense'], 70, 'Other operating expenses'),
  line('pl.financial_income', 'financial', ['income'], 80, 'Financial income'),
  line('pl.financial_expense', 'financial', ['expense'], 90, 'Financial expenses'),
  line('pl.appropriations', 'appropriations', ['expense', 'income'], 100, 'Appropriations'),
  line('pl.tax', 'tax', ['expense'], 110, 'Tax on the result'),
]);

const LINES_BY_KEY: ReadonlyMap<string, ReportLine> = new Map(REPORT_LINES.map((l) => [l.key, l]));

/** The report line with this key, or null. */
export function reportLine(key: string): ReportLine | null {
  return LINES_BY_KEY.get(key) ?? null;
}

function role(
  key: string,
  kinds: readonly AccountKind[],
  usedBy: AccountRole['usedBy'],
  en: string,
): AccountRole {
  return Object.freeze({
    key,
    kinds: Object.freeze([...kinds]),
    usedBy,
    label: Object.freeze({ en }),
  });
}

export const ACCOUNT_ROLES: readonly AccountRole[] = Object.freeze([
  role('receivables', ['asset'], 'invoicing', 'Trade receivables'),
  role('bank', ['asset'], 'invoicing', 'Bank account'),
  role('card', ['asset'], 'invoicing', 'Card payments in transit'),
  role('cash', ['asset'], 'invoicing', 'Cash'),
  role('other_payment', ['asset'], 'invoicing', 'Other payment methods'),
  role('sales_goods', ['income'], 'invoicing', 'Sales of goods'),
  role('sales_services', ['income'], 'invoicing', 'Sales of services'),
  role('sales_goods_eu', ['income'], 'invoicing', 'Sales of goods to other EU countries'),
  role('sales_services_eu', ['income'], 'invoicing', 'Sales of services to other EU countries'),
  role('sales_export', ['income'], 'invoicing', 'Sales outside the EU (export)'),
  role('sales_exempt', ['income'], 'invoicing', 'Sales exempt from VAT'),
  role('output_vat', ['liability'], 'invoicing', 'Output VAT'),
  role('input_vat', ['asset', 'liability'], 'purchasing', 'Input VAT'),
  role('vat_settlement', ['liability', 'asset'], 'ledger', 'VAT settlement'),
  role('fx_gain', ['income'], 'invoicing', 'Exchange rate gains'),
  role('fx_loss', ['expense'], 'invoicing', 'Exchange rate losses'),
  role('rounding', ['expense', 'income'], 'ledger', 'Rounding differences'),
  role('retained_earnings', ['equity'], 'ledger', 'Retained earnings'),
  role('year_result', ['equity'], 'ledger', 'Result of the year'),
  role('opening_balance', ['equity'], 'ledger', 'Opening balance'),
  role('inventory', ['asset'], 'inventory', 'Inventory'),
  role('cogs', ['expense'], 'inventory', 'Cost of goods sold'),
  role('stock_adjustment', ['expense'], 'inventory', 'Stock adjustments'),
  role('payables', ['liability'], 'purchasing', 'Trade payables'),
  role('purchases_goods', ['expense'], 'purchasing', 'Purchases of goods'),
  role('purchases_services', ['expense'], 'purchasing', 'Purchases of services'),
  role('grni', ['liability'], 'purchasing', 'Goods received, not invoiced'),
  role('purchase_variance', ['expense'], 'purchasing', 'Purchase price variance'),
]);

const ROLES_BY_KEY: ReadonlyMap<string, AccountRole> = new Map(
  ACCOUNT_ROLES.map((r) => [r.key, r]),
);

const NUMBER_RE = /^[0-9A-Za-z][0-9A-Za-z.-]{0,19}$/;

/** True for a string of 1 to 20 characters: letters, digits, dot and hyphen, not starting with a dot or hyphen. */
export function accountNumberOk(text: unknown): boolean {
  return typeof text === 'string' && NUMBER_RE.test(text);
}

/** True when an account of this kind may sit on this report line; false for an unknown line. */
export function kindFitsReportLine(kind: string, lineKey: string): boolean {
  const found = LINES_BY_KEY.get(lineKey);
  return found !== undefined && (found.kinds as readonly string[]).includes(kind);
}

const TAX_SIDES = ['output', 'input', 'reverseOutput', 'reverseInput'] as const;

/** The issues of a chart, in the order of the design: accounts, role entries, unmapped roles, tax accounts. */
export function checkChart(chart: ChartInput, opts?: { roles?: readonly string[] }): ChartIssue[] {
  const issues: ChartIssue[] = [];
  const kindByNumber = new Map<string, string>();
  const seen = new Set<string>();

  chart.accounts.forEach((account, i) => {
    const base = `accounts.${i}`;
    let looked = false;
    if (!accountNumberOk(account.number))
      issues.push({ path: `${base}.number`, code: 'bad_number' });
    else if (seen.has(account.number))
      issues.push({ path: `${base}.number`, code: 'duplicate_number' });
    else {
      looked = true;
      seen.add(account.number);
    }
    if (looked) kindByNumber.set(account.number, account.kind);
    const found = LINES_BY_KEY.get(account.reportLine);
    if (found === undefined)
      issues.push({ path: `${base}.reportLine`, code: 'unknown_report_line' });
    else if (!(found.kinds as readonly string[]).includes(account.kind)) {
      issues.push({ path: `${base}.kind`, code: 'kind_report_line' });
    }
  });

  const roles = chart.roles;
  for (const key of Object.keys(roles)) {
    const path = `roles.${key}`;
    const def = ROLES_BY_KEY.get(key);
    if (def === undefined) {
      issues.push({ path, code: 'unknown_role' });
      continue;
    }
    const kind = kindByNumber.get(roles[key] as string);
    if (kind === undefined) issues.push({ path, code: 'unknown_account' });
    else if (!(def.kinds as readonly string[]).includes(kind))
      issues.push({ path, code: 'role_kind' });
  }

  const required = opts?.roles === undefined ? null : new Set(opts.roles);
  for (const def of ACCOUNT_ROLES) {
    if (required !== null && !required.has(def.key)) continue;
    if (!Object.hasOwn(roles, def.key))
      issues.push({ path: `roles.${def.key}`, code: 'role_unmapped' });
  }

  const tax = chart.taxAccounts;
  if (tax !== undefined) {
    for (const code of Object.keys(tax)) {
      const sides = tax[code];
      if (sides === undefined || sides === null) continue;
      for (const side of TAX_SIDES) {
        const number = sides[side];
        if (number === undefined) continue;
        if (!kindByNumber.has(number))
          issues.push({ path: `taxAccounts.${code}.${side}`, code: 'unknown_account' });
      }
    }
  }
  return issues;
}
