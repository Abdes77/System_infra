// The United States pack: the tax section (T14US02): codes, regions, tax classes, defaults and the
// header, checked with `validatePack` and the lookups; the chart `us-gaap-starter` (T14US01).
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_ROLE_KEYS,
  findTaxCode,
  REPORT_LINE_KEYS,
  REPORT_LINE_KINDS,
  taxCodesOn,
  US_REGIONS,
  validatePack,
} from '../../src/index.ts';
import { US_PACK } from '../../src/packs/us.ts';

function isDeepFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(isDeepFrozen);
}

// The names of `US_DIGITAL_TAX_CLASSES` in packages/tax/src/sale.ts (T15J), pinned here because
// the list is not exported from the entry of `@erp/tax`.
const US_DIGITAL_TAX_CLASSES = [
  'electronically_supplied_services',
  'software_as_a_service',
  'digital_goods',
];

const tax = US_PACK.tax;
if (tax === undefined) throw new Error('US_PACK has no tax section');

describe('us pack: tax section', () => {
  it('is valid for validatePack', () => {
    expect(validatePack(US_PACK)).toEqual([]);
  });

  it('has the header of a country pack without layers', () => {
    expect(US_PACK.format).toBe(1);
    expect(US_PACK.id).toBe('us');
    expect(US_PACK.kind).toBe('country');
    expect(US_PACK.countries).toEqual(['US']);
    expect(US_PACK.extends).toBeUndefined();
    expect(US_PACK.name).toEqual({ en: 'United States' });
    expect(US_PACK.version).toMatch(/^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$/);
    expect(US_PACK.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps a version day that is not earlier than checkedOn', () => {
    expect(US_PACK.version.slice(0, 10) >= US_PACK.checkedOn).toBe(true);
  });

  it('has sources with a url or a "from memory" note', () => {
    expect(US_PACK.sources.length).toBeGreaterThan(0);
    for (const s of US_PACK.sources) {
      expect(s.topic).not.toBe('');
      expect(s.source).not.toBe('');
      expect(s.readOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.url !== undefined ? s.url.startsWith('https://') : s.note === 'from memory').toBe(
        true,
      );
    }
    expect(US_PACK.sources.some((s) => s.topic === 'Stripe product tax codes')).toBe(true);
  });

  it('is rated by the provider', () => {
    expect(tax.regime).toBe('us_sales_tax');
    expect(tax.engine).toBe('provider');
    expect(tax.provider).toBe('stripe_tax');
    expect(tax.registrationSchemes).toEqual(['us_sales_tax']);
    expect(tax.nexus).toBeUndefined();
  });

  it('has the three codes and none has rates', () => {
    expect(tax.codes.map((c) => c.code)).toEqual(['US_ST', 'US_EX', 'US_NT']);
    expect(tax.codes.map((c) => [c.category, c.rateClass, c.appliesTo])).toEqual([
      ['S', 'standard', 'sales'],
      ['E', 'none', 'sales'],
      ['O', 'none', 'both'],
    ]);
    for (const c of tax.codes) {
      expect(c.rates).toBeUndefined();
      expect(c.name.en).toBeTruthy();
    }
    const ex = tax.codes[1];
    expect(ex?.exemptionCode).toBe('US-EXEMPT');
    expect(ex?.exemptionText).toEqual({ en: 'Exempt from sales tax' });
  });

  it('answers each code with rate 0 and providerRated', () => {
    const codes = taxCodesOn(US_PACK, '2026-12-21');
    expect(codes.map((c) => c.code)).toEqual(['US_ST', 'US_EX', 'US_NT']);
    for (const c of codes) {
      expect(c.rate).toBe('0');
      expect(c.providerRated).toBe(true);
    }
  });

  it('finds US_ST by category S', () => {
    const found = findTaxCode(US_PACK, '2026-12-21')('US', { category: 'S' });
    expect(found?.code).toBe('US_ST');
  });

  it('has the one exemption', () => {
    expect(tax.exemptions).toEqual([
      {
        id: 'us-exempt-sale',
        exemptionCode: 'US-EXEMPT',
        text: { en: 'Exempt from sales tax' },
        categories: ['E'],
      },
    ]);
  });

  it('is deeply frozen', () => {
    expect(isDeepFrozen(US_PACK)).toBe(true);
  });

  it('has the 52 regions of US_REGIONS, five without state sales tax', () => {
    expect(tax.regions).toEqual(
      US_REGIONS.map((r) => ({
        code: r.code,
        name: r.name,
        salesTax: !['AK', 'DE', 'MT', 'NH', 'OR'].includes(r.code),
      })),
    );
    expect(tax.regions?.length).toBe(52);
    expect(tax.regions?.filter((r) => !r.salesTax).map((r) => r.code)).toEqual([
      'AK',
      'DE',
      'MT',
      'NH',
      'OR',
    ]);
  });

  it('has the five tax classes with Stripe product tax codes', () => {
    expect(
      tax.taxClasses?.map((t) => [t.id, t.supply, t.providerTaxCode, t.label.en !== undefined]),
    ).toEqual([
      ['general-goods', 'goods', 'txcd_99999999', true],
      ['general-services', 'services', 'txcd_20030000', true],
      ['electronically-supplied-services', 'services', 'txcd_10000000', true],
      ['software-as-a-service', 'services', 'txcd_10103000', true],
      ['digital-goods', 'goods', 'txcd_10201000', true],
    ]);
    for (const t of tax.taxClasses ?? []) expect(t.providerTaxCode).toMatch(/^txcd_\d{8}$/);
  });

  it('has the defaults', () => {
    expect(tax.defaults).toEqual({
      sales: 'US_ST',
      purchases: 'US_NT',
      taxClassGoods: 'general-goods',
      taxClassServices: 'general-services',
    });
  });

  it('has a tax class for each digital class of @erp/tax, written with hyphens', () => {
    const ids = (tax.taxClasses ?? []).map((t) => t.id);
    for (const name of US_DIGITAL_TAX_CLASSES) expect(ids).toContain(name.replaceAll('_', '-'));
  });
});

const chart = US_PACK.chart;
if (chart === undefined) throw new Error('US_PACK has no chart');

/** The kinds each class (first digit of the account number) allows. */
const CLASS_KINDS: Record<string, readonly string[]> = {
  '1': ['asset'],
  '2': ['liability'],
  '3': ['equity'],
  '4': ['income'],
  '5': ['expense'],
  '6': ['expense'],
  '7': ['expense'],
  '8': ['income', 'expense'],
  '9': ['expense'],
};

function account(number: string | undefined) {
  const found = chart?.accounts.find((a) => a.number === number);
  if (found === undefined) throw new Error(`no account ${number}`);
  return found;
}

function roleClass(role: string): string | undefined {
  return chart?.roles[role]?.[0];
}

describe('us pack: chart', () => {
  it('keeps the pack valid for validatePack with the chart', () => {
    expect(validatePack(US_PACK)).toEqual([]);
    expect(isDeepFrozen(US_PACK.chart)).toBe(true);
  });

  it('is the US GAAP starter chart shown by function', () => {
    expect(chart.id).toBe('us-gaap-starter');
    expect(chart.name).toEqual({ en: 'US GAAP starter chart' });
    expect(chart.statementLayout).toBe('by_function');
    expect(chart.classReportLines).toBeUndefined();
  });

  it('has 60 to 80 accounts of four digits in increasing order, without duplicates', () => {
    const numbers = chart.accounts.map((a) => a.number);
    expect(numbers.length).toBeGreaterThanOrEqual(60);
    expect(numbers.length).toBeLessThanOrEqual(80);
    for (const n of numbers) expect(n).toMatch(/^[1-9]\d{3}$/);
    expect(numbers).toEqual([...numbers].sort());
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('gives each class its kind and has accounts in classes 1 to 6, 8 and 9', () => {
    for (const a of chart.accounts) {
      expect(CLASS_KINDS[a.number[0] ?? '']).toContain(a.kind);
    }
    const classes = new Set(chart.accounts.map((a) => a.number[0]));
    for (const c of ['1', '2', '3', '4', '5', '6', '8', '9']) expect(classes.has(c)).toBe(true);
    const eight = chart.accounts.filter((a) => a.number.startsWith('8')).map((a) => a.kind);
    expect(eight).toContain('income');
    expect(eight).toContain('expense');
  });

  it('names each account in English and puts it on a report line that accepts its kind', () => {
    const names = new Set<string>();
    for (const a of chart.accounts) {
      expect(a.name.en?.trim()).toBeTruthy();
      expect(Object.keys(a.name)).toEqual(['en']);
      names.add(a.name.en ?? '');
      expect(REPORT_LINE_KEYS).toContain(a.reportLine);
      expect(REPORT_LINE_KINDS[a.reportLine as (typeof REPORT_LINE_KEYS)[number]]).toContain(
        a.kind,
      );
      expect(a.sruCode).toBeUndefined();
    }
    expect(names.size).toBe(chart.accounts.length);
  });

  it('puts income tax on pl.tax and cost of goods sold on pl.goods, for gross profit', () => {
    for (const a of chart.accounts) {
      if (a.number.startsWith('9')) expect(a.reportLine).toBe('pl.tax');
      if (a.number.startsWith('5')) expect(a.reportLine).toBe('pl.goods');
      if (a.number.startsWith('4')) expect(a.reportLine).toBe('pl.revenue');
    }
    expect(chart.accounts.some((a) => a.reportLine === 'pl.tax')).toBe(true);
    for (const a of chart.accounts.filter((x) => x.reportLine === 'pl.goods')) {
      expect(a.number[0]).toBe('5');
    }
  });

  it('maps every role of the platform to an existing account', () => {
    expect(Object.keys(chart.roles).sort()).toEqual([...ACCOUNT_ROLE_KEYS].sort());
    const numbers = new Set(chart.accounts.map((a) => a.number));
    for (const n of Object.values(chart.roles)) expect(numbers.has(n)).toBe(true);
  });

  it('maps the roles to the classes a US bookkeeper expects', () => {
    const expected: [string, string][] = [
      ['receivables', '1'],
      ['bank', '1'],
      ['card', '1'],
      ['cash', '1'],
      ['other_payment', '1'],
      ['inventory', '1'],
      ['input_vat', '1'],
      ['payables', '2'],
      ['grni', '2'],
      ['output_vat', '2'],
      ['vat_settlement', '2'],
      ['retained_earnings', '3'],
      ['year_result', '3'],
      ['opening_balance', '3'],
      ['sales_goods', '4'],
      ['sales_services', '4'],
      ['sales_goods_eu', '4'],
      ['sales_services_eu', '4'],
      ['sales_export', '4'],
      ['sales_exempt', '4'],
      ['cogs', '5'],
      ['stock_adjustment', '5'],
      ['purchases_goods', '5'],
      ['purchase_variance', '5'],
      ['fx_gain', '8'],
      ['fx_loss', '8'],
    ];
    for (const [role, c] of expected) expect([role, roleClass(role)]).toEqual([role, c]);
    expect(account(chart.roles.fx_gain).kind).toBe('income');
    expect(account(chart.roles.fx_loss).kind).toBe('expense');
    expect(account(chart.roles.year_result).reportLine).toBe('bs.equity.result');
    expect(account(chart.roles.retained_earnings).reportLine).toBe('bs.equity.retained');
    expect(account(chart.roles.receivables).reportLine).toBe('bs.assets.receivables');
    expect(account(chart.roles.inventory).reportLine).toBe('bs.assets.inventory');
    expect(account(chart.roles.payables).reportLine).toBe('bs.liabilities.payables');
    expect(account(chart.roles.purchases_services).kind).toBe('expense');
    expect(account(chart.roles.rounding).kind).toBe('expense');
  });

  it('books sales tax to "Sales tax payable" and labels its line in US words', () => {
    const out = account(chart.roles.output_vat);
    expect([out.name.en, out.kind, out.reportLine]).toEqual([
      'Sales tax payable',
      'liability',
      'bs.vat.output',
    ]);
    expect(chart.taxAccounts).toEqual({ US_ST: { output: chart.roles.output_vat } });
    const settle = account(chart.roles.vat_settlement);
    expect([settle.kind, settle.reportLine]).toEqual(['liability', 'bs.vat.settlement']);
    expect(settle.name.en).toMatch(/sales tax/i);
    expect(chart.reportLabels?.['bs.vat.output']).toEqual({ en: 'Sales tax payable' });
    expect(chart.reportLabels?.['bs.vat.input']?.en).toBeTruthy();
    expect(chart.reportLabels?.['bs.vat.settlement']?.en).toMatch(/sales tax/i);
    for (const [key, label] of Object.entries(chart.reportLabels ?? {})) {
      expect(REPORT_LINE_KEYS).toContain(key);
      expect(label.en).toBeTruthy();
      expect(label.en).not.toMatch(/\bVAT\b/);
    }
  });

  it('keeps the input-VAT account unused: class 1, used by no other role, no tax account or code', () => {
    const input = chart.roles.input_vat;
    const acc = account(input);
    expect([acc.number[0], acc.kind, acc.reportLine]).toEqual(['1', 'asset', 'bs.vat.input']);
    expect(acc.name.en).toMatch(/not used/i);
    expect(acc.taxCode).toBeUndefined();
    expect(input).not.toBe(chart.roles.output_vat);
    const others = Object.entries(chart.roles).filter(([k, v]) => k !== 'input_vat' && v === input);
    expect(others).toEqual([]);
    for (const entry of Object.values(chart.taxAccounts)) {
      expect(Object.values(entry)).not.toContain(input);
    }
    expect(chart.accounts.filter((a) => a.reportLine === 'bs.vat.input')).toEqual([acc]);
  });

  it('carries US_ST on the taxable revenue accounts and pack codes only on class 4', () => {
    const codes = new Set(tax.codes.map((c) => c.code));
    const taxed = chart.accounts.filter((a) => a.taxCode !== undefined);
    for (const a of taxed) {
      expect(a.number[0]).toBe('4');
      expect(codes.has(a.taxCode ?? '')).toBe(true);
    }
    expect(account(chart.roles.sales_goods).taxCode).toBe('US_ST');
    expect(account(chart.roles.sales_services).taxCode).toBe('US_ST');
    expect(account(chart.roles.sales_exempt).taxCode).toBe('US_EX');
    expect(account(chart.roles.sales_export).taxCode).toBe('US_NT');
    expect(account(chart.roles.sales_goods_eu).taxCode).toBe('US_NT');
    expect(account(chart.roles.sales_services_eu).taxCode).toBe('US_NT');
    expect(taxed.filter((a) => a.taxCode === 'US_ST').length).toBeGreaterThanOrEqual(2);
  });

  it('lists the chart of accounts in the sources', () => {
    expect(US_PACK.sources.some((s) => s.topic === 'chart of accounts')).toBe(true);
  });
});
