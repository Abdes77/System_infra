// The United States pack: the tax section (T14US02): codes, regions, tax classes, defaults and the
// header, checked with `validatePack` and the lookups; the chart `us-gaap-starter` (T14US01); the
// economic-nexus rules (T14US03); the reports (T14US04); the invoice rules and the registry line
// (T14US05); the soundness of the whole pack (T14US06, Q14.86), checked against values written here;
// the hardening of the facts after the reviews (T14US07).
import { describe, expect, it } from 'vitest';
import schema from '../../schema/country-pack.schema.json' with { type: 'json' };
import {
  ACCOUNT_ROLE_KEYS,
  createRegistry,
  defaultsOf,
  evaluateCondition,
  findTaxCode,
  form1099Threshold,
  legalMentions,
  listPacks,
  nexusRule,
  PACKS,
  type PackFacts,
  PackRegistryError,
  packFor,
  REPORT_LINE_KEYS,
  REPORT_LINE_KINDS,
  reportOf,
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
    // T14US03 adds the nexus rules; the block `us pack: nexus` checks them.
    expect(tax.nexus?.length).toBeGreaterThan(0);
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

const NO_SALES_TAX = ['AK', 'DE', 'MT', 'NH', 'OR'];
const TAXED = (tax.regions ?? []).filter((r) => r.salesTax).map((r) => r.code);
const nexus = tax.nexus ?? [];

/** The rule in force on `day`, failing the test when there is none. */
function ruleOn(region: string, day: string) {
  const rule = nexusRule(US_PACK, region, day);
  if (rule === null) throw new Error(`no nexus rule for ${region} on ${day}`);
  return rule;
}

/** [sales threshold in dollars, transaction count, combine] of a rule. */
function terms(region: string, day: string): [number | null, number | null, string] {
  const r = ruleOn(region, day);
  return [
    r.salesThreshold === null ? null : r.salesThreshold / 100,
    r.transactionThreshold,
    r.combine,
  ];
}

describe('us pack: nexus', () => {
  it('keeps the pack valid for validatePack with the nexus rules', () => {
    expect(validatePack(US_PACK)).toEqual([]);
    expect(isDeepFrozen(tax.nexus)).toBe(true);
  });

  it('has rules for exactly the 47 regions with sales tax, sorted by region then validFrom', () => {
    expect(TAXED.length).toBe(47);
    expect([...new Set(nexus.map((r) => r.region))]).toEqual(TAXED);
    for (let i = 1; i < nexus.length; i++) {
      const a = nexus[i - 1];
      const b = nexus[i];
      if (a === undefined || b === undefined) throw new Error('hole in tax.nexus');
      if (a.region === b.region) expect(a.validFrom < b.validFrom).toBe(true);
      else expect(a.region < b.region).toBe(true);
    }
  });

  it('answers a rule for every region with sales tax and none for the five without', () => {
    for (const region of TAXED) {
      for (const day of ['2026-12-21', '2099-12-31']) {
        expect([region, day, nexusRule(US_PACK, region, day) !== null]).toEqual([
          region,
          day,
          true,
        ]);
      }
    }
    for (const region of NO_SALES_TAX) {
      expect(nexus.some((r) => r.region === region)).toBe(false);
      expect(nexusRule(US_PACK, region, '2026-12-21')).toBeNull();
      expect(nexusRule(US_PACK, region, '2099-12-31')).toBeNull();
    }
  });

  it('keeps every threshold whole, positive and coherent with combine', () => {
    for (const r of nexus) {
      const where = `${r.region} ${r.validFrom}`;
      expect([where, r.validFrom >= '2017-01-01']).toEqual([where, true]);
      expect([where, r.salesThreshold === null && r.transactionThreshold === null]).toEqual([
        where,
        false,
      ]);
      if (r.salesThreshold !== null) {
        expect(Number.isSafeInteger(r.salesThreshold)).toBe(true);
        expect([where, r.salesThreshold > 0, r.salesThreshold % 100]).toEqual([where, true, 0]);
      }
      if (r.transactionThreshold !== null) {
        expect(Number.isSafeInteger(r.transactionThreshold)).toBe(true);
        expect([where, r.transactionThreshold > 0]).toEqual([where, true]);
      } else {
        expect([where, r.combine]).toEqual([where, 'or']);
      }
    }
  });

  it('answers the CA, TX and NY rules of 2026-12-21', () => {
    expect(terms('CA', '2026-12-21')).toEqual([500_000, null, 'or']);
    expect(terms('TX', '2026-12-21')).toEqual([500_000, null, 'or']);
    expect(terms('NY', '2026-12-21')).toEqual([500_000, 100, 'and']);
    expect(ruleOn('CA', '2026-12-21').salesThreshold).toBe(50_000_000);
    expect(ruleOn('TX', '2026-12-21').period).toBe('rolling_12_months');
    expect(ruleOn('NY', '2026-12-21').period).toBe('previous_four_quarters');
  });

  it('answers the amounts and counts in force on 2026-12-21', () => {
    const withCount = ['AR', 'CT', 'DC', 'GA', 'HI', 'MD', 'MI', 'MN', 'NE', 'NJ', 'NV'];
    withCount.push('OH', 'PR', 'RI', 'VA', 'VT', 'WV');
    for (const region of TAXED) {
      const [amount, count, combine] = terms(region, '2026-12-21');
      let expected = 100_000;
      if (['CA', 'NY', 'TX'].includes(region)) expected = 500_000;
      if (['AL', 'MS'].includes(region)) expected = 250_000;
      expect([region, amount]).toEqual([region, expected]);
      if (region === 'NY') continue;
      expect([region, count, combine]).toEqual([
        region,
        withCount.includes(region) ? 200 : null,
        region === 'CT' ? 'and' : 'or',
      ]);
    }
  });

  it('answers the old row the day before a dated change and the new one from its day', () => {
    // [region, validFrom of the new row, old [amount, count, combine], new one]
    const changes: [string, string, ReturnType<typeof terms>, ReturnType<typeof terms>][] = [
      ['SD', '2023-07-01', [100_000, 200, 'or'], [100_000, null, 'or']],
      ['IN', '2024-01-01', [100_000, 200, 'or'], [100_000, null, 'or']],
      ['WY', '2024-07-01', [100_000, 200, 'or'], [100_000, null, 'or']],
      ['NC', '2024-07-01', [100_000, 200, 'or'], [100_000, null, 'or']],
      ['UT', '2025-07-01', [100_000, 200, 'or'], [100_000, null, 'or']],
      ['IL', '2026-01-01', [100_000, 200, 'or'], [100_000, null, 'or']],
      ['NY', '2019-06-24', [300_000, 100, 'and'], [500_000, 100, 'and']],
      ['AZ', '2020-01-01', [200_000, null, 'or'], [150_000, null, 'or']],
      ['AZ', '2021-01-01', [150_000, null, 'or'], [100_000, null, 'or']],
      ['MA', '2019-10-01', [500_000, 100, 'and'], [100_000, null, 'or']],
    ];
    for (const [region, from, before, after] of changes) {
      const day = new Date(`${from}T00:00:00Z`);
      const prev = new Date(day.getTime() - 86_400_000).toISOString().slice(0, 10);
      const next = new Date(day.getTime() + 86_400_000).toISOString().slice(0, 10);
      expect([region, prev, terms(region, prev)]).toEqual([region, prev, before]);
      expect([region, from, terms(region, from)]).toEqual([region, from, after]);
      expect([region, next, terms(region, next)]).toEqual([region, next, after]);
      expect(ruleOn(region, from).validFrom).toBe(from);
    }
  });

  it('answers null before the first row of a region', () => {
    for (const region of TAXED) {
      const first = nexus.find((r) => r.region === region);
      if (first === undefined) throw new Error(`no nexus rule for ${region}`);
      const day = new Date(`${first.validFrom}T00:00:00Z`);
      const prev = new Date(day.getTime() - 86_400_000).toISOString().slice(0, 10);
      expect([region, nexusRule(US_PACK, region, prev)]).toEqual([region, null]);
      expect(ruleOn(region, first.validFrom).validFrom).toBe(first.validFrom);
    }
    expect(nexusRule(US_PACK, 'CA', '2019-03-31')).toBeNull();
    expect(nexusRule(US_PACK, 'TX', '2019-09-30')).toBeNull();
  });

  it('answers a copy, so the frozen pack stays unchanged', () => {
    const rule = ruleOn('CA', '2026-12-21');
    expect(Object.isFrozen(rule)).toBe(false);
    expect(rule).toEqual(nexus.find((r) => r.region === 'CA'));
  });

  it('lists its sources under topics that start with "economic nexus"', () => {
    const topics = US_PACK.sources.map((s) => s.topic).filter((t) => /nexus/i.test(t));
    expect(topics.length).toBeGreaterThan(0);
    for (const t of topics) expect(t).toMatch(/^economic nexus/);
  });
});

describe('us pack: reports', () => {
  it('passes validatePack with no problem', () => {
    expect(validatePack(US_PACK)).toEqual([]);
  });

  it('names exactly the two reports, in order', () => {
    expect(US_PACK.reports?.map((r) => [r.id, r.kind])).toEqual([
      ['us-sales-tax-due', 'jurisdiction_summary'],
      ['us-1099-nec', 'vendor_1099'],
    ]);
  });

  it('answers the sales tax report by id and by kind', () => {
    const byId = reportOf(US_PACK, 'us-sales-tax-due');
    expect(byId).toEqual(reportOf(US_PACK, 'jurisdiction_summary'));
    expect(byId).toMatchObject({
      kind: 'jurisdiction_summary',
      name: { en: 'Sales tax due by jurisdiction' },
      periods: ['month', 'quarter', 'year'],
    });
  });

  it('answers the 1099 report by id and by kind', () => {
    const byId = reportOf(US_PACK, 'us-1099-nec');
    expect(byId).toEqual(reportOf(US_PACK, 'vendor_1099'));
    expect(byId).toMatchObject({ id: 'us-1099-nec', kind: 'vendor_1099', form: 'nec' });
    expect(reportOf(US_PACK, 'tax_return')).toBeNull();
  });

  it('leaves card payments out of the 1099 totals', () => {
    const report = reportOf(US_PACK, 'us-1099-nec');
    if (report === null || report.kind !== 'vendor_1099') throw new Error('no 1099 report');
    expect(report.excludeMethods).toEqual(['card']);
  });

  it('dates the 1099 threshold: none before 2020, 600 dollars to 2025, 2,000 from 2026', () => {
    expect(form1099Threshold(US_PACK, 2019)).toBeNull();
    expect(form1099Threshold(US_PACK, 2020)).toBe(60000);
    expect(form1099Threshold(US_PACK, 2025)).toBe(60000);
    expect(form1099Threshold(US_PACK, 2026)).toBe(200000);
  });

  it('keeps its thresholds in date order, one per validFrom day', () => {
    const report = reportOf(US_PACK, 'vendor_1099');
    if (report === null || report.kind !== 'vendor_1099') throw new Error('no 1099 report');
    expect(report.thresholds).toEqual([
      { validFrom: '2020-01-01', amount: 60000 },
      { validFrom: '2026-01-01', amount: 200000 },
    ]);
  });

  it('answers a copy, so the frozen pack stays unchanged', () => {
    const report = reportOf(US_PACK, 'us-1099-nec');
    expect(Object.isFrozen(report)).toBe(false);
    expect(isDeepFrozen(US_PACK.reports)).toBe(true);
  });

  it('lists a source for the 1099 threshold', () => {
    const entry = US_PACK.sources.find((s) => s.topic === 'Form 1099-NEC threshold');
    expect(entry).toBeDefined();
    expect(entry?.readOn).toBe(US_PACK.checkedOn);
  });
});

describe('us pack: invoice and registry', () => {
  const facts = (categories: string[]): PackFacts => ({
    categories,
    reasons: [],
    kind: 'invoice',
    sellerCountry: 'US',
    buyerBusiness: false,
    buyerEu: false,
    foreignCurrency: false,
    sellerFTax: false,
  });
  const invoice = US_PACK.invoice;
  if (invoice === undefined) throw new Error('US_PACK has no invoice section');

  it('is answered by packFor and is valid', () => {
    const answer = packFor('US');
    expect(answer.ok).toBe(true);
    if (answer.ok) {
      expect(answer.pack.id).toBe('us');
      expect(validatePack(answer.pack)).toEqual([]);
    }
    expect(validatePack(US_PACK)).toEqual([]);
  });

  it('is in the shipped registry; other codes have no pack', () => {
    expect(Object.isFrozen(PACKS)).toBe(true);
    expect(PACKS).toContain(US_PACK);
    const ids = listPacks().map((p) => p.id);
    expect(ids).toContain('us');
    expect(ids).toEqual([...ids].sort());
    expect(packFor('XX')).toEqual({ ok: false, reason: 'no_pack' });
    expect(packFor('us')).toEqual({ ok: false, reason: 'no_country' });
    expect(packFor(null)).toEqual({ ok: false, reason: 'no_country' });
    expect(() => createRegistry([{}])).toThrow(PackRegistryError);
  });

  it('has the locale of a US entity (week from Sunday)', () => {
    expect(US_PACK.locale).toEqual({
      language: 'en',
      numberLocale: 'en-US',
      dateFormat: 'MM/DD/YYYY',
      currency: 'USD',
      timeZone: 'America/New_York',
      weekStart: 7,
    });
  });

  it('allows all twelve fiscal-year start months, January by default', () => {
    expect(US_PACK.fiscalYear).toEqual({
      defaultStartMonth: 1,
      allowedStartMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
  });

  it('answers the defaults of an entity', () => {
    const d = defaultsOf(US_PACK);
    expect(d.currency).toBe('USD');
    expect(d.timeZone).toBe('America/New_York');
    expect(d.fiscalYearStartMonth).toBe(1);
    expect(d.locale).toEqual(US_PACK.locale);
  });

  it('numbers gap-free per entity and fiscal year, credit notes in the same series', () => {
    expect(invoice.numbering).toEqual({
      gapFree: true,
      perEntity: true,
      perFiscalYear: true,
      suggestedPattern: 'INV-{ENTITY}-{FY}-{seq:6}',
      creditNotes: 'same_series',
    });
  });

  it('has the two mentions in order', () => {
    expect(invoice.legalMentions.map((m) => [m.id, m.text])).toEqual([
      ['us-sales-tax', { en: 'Sales tax' }],
      ['us-exempt-sale', { en: 'Exempt from sales tax' }],
    ]);
  });

  it('picks the mentions by category', () => {
    const ids = (c: string[]) => legalMentions(US_PACK, facts(c)).map((m) => m.id);
    expect(ids(['S'])).toEqual(['us-sales-tax']);
    expect(ids(['E'])).toEqual(['us-exempt-sale']);
    expect(ids(['O'])).toEqual([]);
    expect(ids(['S', 'E'])).toEqual(['us-sales-tax', 'us-exempt-sale']);
    expect(ids([])).toEqual([]);
  });

  it('requires no seller field', () => {
    expect(invoice.requiredSellerFields).toEqual([]);
  });

  it('requires the ship-to address of every provider-rated sale', () => {
    expect(invoice.requiredBuyerFields).toHaveLength(1);
    const rule = invoice.requiredBuyerFields[0];
    if (rule === undefined) throw new Error('no buyer rule');
    expect(rule.fields).toEqual(['region', 'postalCode', 'address']);
    expect(evaluateCondition(rule.when, facts(['S']))).toBe(true);
    expect(evaluateCondition(rule.when, facts(['E']))).toBe(true);
    expect(evaluateCondition(rule.when, facts(['O']))).toBe(false);
  });

  it('has no e-invoice format and no export, and no layer', () => {
    expect(US_PACK.einvoice).toEqual({ formats: [], default: null });
    expect(US_PACK.exports).toEqual([]);
    expect(US_PACK.extends).toBeUndefined();
  });

  it('stays deeply frozen', () => {
    expect(isDeepFrozen(US_PACK)).toBe(true);
  });
});

type Verdict = (data: unknown) => boolean;
type AjvClass = new (options: {
  strict: boolean;
  allErrors: boolean;
}) => {
  compile: (schema: object) => Verdict;
};

/** The 2020-12 class of ajv, which a CommonJS default export wraps once more. */
async function compileSchema(): Promise<Verdict> {
  const loaded = (await import('ajv/dist/2020.js')) as unknown as {
    default: { default?: AjvClass } | AjvClass;
  };
  const wrapped = loaded.default as { default?: AjvClass };
  const Ajv2020 = wrapped.default ?? (loaded.default as AjvClass);
  return new Ajv2020({ strict: true, allErrors: true }).compile(schema);
}

/** The day before `day` (both `YYYY-MM-DD`). */
function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/** The facts of an invoice of a US seller with these tax categories. */
function saleFacts(categories: string[]): PackFacts {
  return {
    categories,
    reasons: [],
    kind: 'invoice',
    sellerCountry: 'US',
    buyerBusiness: false,
    buyerEu: false,
    foreignCurrency: false,
    sellerFTax: false,
  };
}

/**
 * The `validFrom` days of every region with more than one nexus row, written here (T14US03's
 * table), so that a row dropped or redated fails the test.
 */
const MULTI_ROW_NEXUS: Readonly<Record<string, readonly string[]>> = {
  AZ: ['2019-10-01', '2020-01-01', '2021-01-01'],
  CO: ['2018-12-01', '2019-04-01'],
  CT: ['2018-12-01', '2019-07-01'],
  GA: ['2019-01-01', '2020-01-01'],
  IA: ['2019-01-01', '2019-07-01'],
  IL: ['2018-10-01', '2026-01-01'],
  IN: ['2018-10-01', '2024-01-01'],
  KY: ['2018-10-01', '2026-08-01'],
  LA: ['2020-07-01', '2023-08-01'],
  MA: ['2017-10-01', '2019-10-01'],
  ME: ['2018-07-01', '2022-01-01'],
  MN: ['2018-10-01', '2019-10-01'],
  NC: ['2018-11-01', '2024-07-01'],
  ND: ['2018-10-01', '2019-01-01'],
  NY: ['2018-06-21', '2019-06-24'],
  SD: ['2018-11-01', '2023-07-01'],
  TN: ['2019-10-01', '2020-10-01'],
  UT: ['2019-01-01', '2025-07-01'],
  WA: ['2018-10-01', '2019-03-14', '2020-01-01'],
  WI: ['2018-10-01', '2021-02-20'],
  WY: ['2019-02-01', '2024-07-01'],
};

/** The kind of ledger account each role of `ACCOUNT_ROLE_KEYS` must point at, written here. */
const ROLE_KINDS: Readonly<Record<string, string>> = {
  receivables: 'asset',
  bank: 'asset',
  card: 'asset',
  cash: 'asset',
  other_payment: 'asset',
  sales_goods: 'income',
  sales_services: 'income',
  sales_goods_eu: 'income',
  sales_services_eu: 'income',
  sales_export: 'income',
  sales_exempt: 'income',
  output_vat: 'liability',
  input_vat: 'asset',
  vat_settlement: 'liability',
  fx_gain: 'income',
  fx_loss: 'expense',
  rounding: 'expense',
  retained_earnings: 'equity',
  year_result: 'equity',
  opening_balance: 'equity',
  inventory: 'asset',
  cogs: 'expense',
  stock_adjustment: 'expense',
  payables: 'liability',
  purchases_goods: 'expense',
  purchases_services: 'expense',
  grni: 'liability',
  purchase_variance: 'expense',
};

describe('us pack: soundness', () => {
  const without = ['AK', 'DE', 'MT', 'NH', 'OR'];
  const withTax = US_REGIONS.filter((r) => !without.includes(r.code)).map((r) => r.code);

  it('is sound for validatePack, a registry of its own and the shipped registry', () => {
    expect(validatePack(US_PACK)).toEqual([]);
    const own = createRegistry([US_PACK]);
    const answer = own.packFor('US');
    expect(answer.ok).toBe(true);
    if (answer.ok) expect(answer.pack).toEqual(US_PACK);
    expect(own.listPacks().map((p) => p.id)).toEqual(['us']);
    expect(own.packFor('SE')).toEqual({ ok: false, reason: 'no_pack' });
    const shipped = packFor('US');
    expect(shipped.ok).toBe(true);
    if (shipped.ok) expect(shipped.pack).toEqual(US_PACK);
  });

  it('is accepted by the JSON schema of a country pack', async () => {
    const valid = await compileSchema();
    expect(valid(US_PACK)).toBe(true);
    expect(valid(structuredClone(US_PACK))).toBe(true);
  });

  it('gives no code a rate: provider-rated sales tax on every day', () => {
    expect([tax.regime, tax.engine, tax.provider]).toEqual([
      'us_sales_tax',
      'provider',
      'stripe_tax',
    ]);
    expect(tax.codes.map((c) => c.code)).toEqual(['US_ST', 'US_EX', 'US_NT']);
    for (const c of tax.codes) expect([c.code, 'rates' in c]).toEqual([c.code, false]);
    for (const day of ['2020-01-01', '2022-06-15', '2024-02-29', '2026-12-21', '2030-12-31']) {
      const answered = taxCodesOn(US_PACK, day);
      expect([day, answered.map((c) => c.code)]).toEqual([day, ['US_ST', 'US_EX', 'US_NT']]);
      for (const c of answered) {
        expect([day, c.code, c.rate, c.providerRated]).toEqual([day, c.code, '0', true]);
      }
    }
  });

  it('has a nexus rule for every region with sales tax and none for the five without', () => {
    // US_REGIONS (the vocabulary) holds codes and names; the pack's regions say which have sales tax.
    expect(US_REGIONS.length).toBe(52);
    expect(withTax.length).toBe(47);
    const regions = tax.regions ?? [];
    expect(regions.map((r) => r.code)).toEqual(US_REGIONS.map((r) => r.code));
    expect(
      regions
        .filter((r) => !r.salesTax)
        .map((r) => r.code)
        .sort(),
    ).toEqual(without);
    for (const code of withTax) {
      const taxed = regions.find((r) => r.code === code)?.salesTax;
      expect([code, taxed, nexusRule(US_PACK, code, '2026-12-21') !== null]).toEqual([
        code,
        true,
        true,
      ]);
    }
    for (const code of without) {
      for (const day of ['2017-01-01', '2020-06-30', '2026-12-21', '2040-01-01']) {
        expect([code, day, nexusRule(US_PACK, code, day)]).toEqual([code, day, null]);
      }
      expect((tax.nexus ?? []).filter((r) => r.region === code)).toEqual([]);
    }
  });

  it('answers every dated nexus change on its day and the earlier row the day before', () => {
    const rows = tax.nexus ?? [];
    const multi = withTax.filter((c) => rows.filter((r) => r.region === c).length > 1);
    expect(multi).toEqual(Object.keys(MULTI_ROW_NEXUS).sort());
    for (const [region, days] of Object.entries(MULTI_ROW_NEXUS)) {
      const own = rows.filter((r) => r.region === region);
      expect([region, own.map((r) => r.validFrom)]).toEqual([region, days]);
      const first = days[0] as string;
      expect([region, nexusRule(US_PACK, region, dayBefore(first))]).toEqual([region, null]);
      expect([region, nexusRule(US_PACK, region, first)?.validFrom]).toEqual([region, first]);
      for (let i = 1; i < days.length; i++) {
        const from = days[i] as string;
        const earlier = days[i - 1] as string;
        const prev = dayBefore(from);
        expect([region, prev, nexusRule(US_PACK, region, prev)?.validFrom]).toEqual([
          region,
          prev,
          earlier,
        ]);
        expect([region, prev, nexusRule(US_PACK, region, prev)]).toEqual([
          region,
          prev,
          own[i - 1],
        ]);
        expect([region, from, nexusRule(US_PACK, region, from)]).toEqual([region, from, own[i]]);
        expect(nexusRule(US_PACK, region, from)).not.toEqual(nexusRule(US_PACK, region, prev));
      }
    }
  });

  it('answers the 1099-NEC threshold of each year', () => {
    expect(form1099Threshold(US_PACK, 2019)).toBeNull();
    expect(form1099Threshold(US_PACK, 2020)).toBe(60_000);
    expect(form1099Threshold(US_PACK, 2025)).toBe(60_000);
    expect(form1099Threshold(US_PACK, 2026)).toBe(200_000);
    // Nothing from 2027: its inflation-adjusted row comes later; until then 2026's amount holds.
    const report = reportOf(US_PACK, 'vendor_1099');
    if (report === null || report.kind !== 'vendor_1099') throw new Error('no 1099 report');
    expect(report.thresholds.filter((t) => t.validFrom > '2026-12-31')).toEqual([]);
  });

  it('maps every role to an account of the chart whose kind fits the role', () => {
    expect(Object.keys(ROLE_KINDS).sort()).toEqual([...ACCOUNT_ROLE_KEYS].sort());
    for (const role of ACCOUNT_ROLE_KEYS) {
      const number = chart.roles[role];
      const found = chart.accounts.find((a) => a.number === number);
      expect([role, found?.kind]).toEqual([role, ROLE_KINDS[role]]);
    }
    const out = chart.accounts.find((a) => a.number === chart.roles.output_vat);
    expect(out?.name).toEqual({ en: 'Sales tax payable' });
  });

  it('picks the legal mentions and buyer fields of an exempt, a taxed and an untaxed sale', () => {
    const texts = (c: string[]) => legalMentions(US_PACK, saleFacts(c)).map((m) => m.text.en);
    const buyerFields = (c: string[]) =>
      (US_PACK.invoice?.requiredBuyerFields ?? [])
        .filter((r) => evaluateCondition(r.when, saleFacts(c)))
        .flatMap((r) => r.fields)
        .sort();
    const shipTo = ['address', 'postalCode', 'region'];
    expect(texts(['E'])).toEqual(['Exempt from sales tax']);
    expect(texts(['E'])).not.toContain('Sales tax');
    expect(texts(['S'])).toContain('Sales tax');
    expect(texts(['S'])).not.toContain('Exempt from sales tax');
    expect(buyerFields(['E'])).toEqual(shipTo);
    expect(buyerFields(['S'])).toEqual(shipTo);
    expect(buyerFields(['O'])).toEqual([]);
    expect(texts(['O'])).toEqual([]);
  });

  it('cites a url or "from memory" for every source and dates its version from checkedOn on', () => {
    expect(US_PACK.sources.length).toBeGreaterThan(0);
    for (const s of US_PACK.sources) {
      expect([s.topic, typeof s.url === 'string' || s.note === 'from memory']).toEqual([
        s.topic,
        true,
      ]);
      if (typeof s.url === 'string') expect(s.url).toMatch(/^https:\/\//);
    }
    expect(US_PACK.version.slice(0, 10) >= US_PACK.checkedOn).toBe(true);
  });
});

// T14US07: the points the reviews of T14US01 to T14US06 left open, and the facts read once more
// against what each step recorded. Every expected value is written here.
describe('us pack: hardening', () => {
  const usChart = US_PACK.chart;
  if (usChart === undefined) throw new Error('the US pack has no chart');
  const byNumber = (n: string) => {
    const a = usChart.accounts.find((x) => x.number === n);
    if (a === undefined) throw new Error(`no account ${n}`);
    return a;
  };
  const usNexus = US_PACK.tax?.nexus ?? [];

  it('shows other income and other expense below operating income, beside interest', () => {
    expect([byNumber('8300').name.en, byNumber('8300').reportLine]).toEqual([
      'Other income',
      'pl.financial_income',
    ]);
    expect([byNumber('8800').name.en, byNumber('8800').reportLine]).toEqual([
      'Other expense',
      'pl.financial_expense',
    ]);
    // Class 8 is "other income and expense": every account of it sits below operating income,
    // except the rounding difference, which is part of running the books.
    const class8 = usChart.accounts
      .filter((a) => a.number[0] === '8')
      .map((a) => [a.number, a.reportLine]);
    expect(class8).toEqual([
      ['8000', 'pl.financial_income'],
      ['8100', 'pl.financial_income'],
      ['8300', 'pl.financial_income'],
      ['8500', 'pl.financial_expense'],
      ['8600', 'pl.financial_expense'],
      ['8800', 'pl.financial_expense'],
      ['8900', 'pl.other_operating'],
    ]);
    expect(usChart.accounts.filter((a) => a.reportLine === 'pl.other_income')).toEqual([]);
  });

  it('labels the statement lines the way a US bookkeeper reads them', () => {
    expect(usChart.reportLabels).toEqual({
      'bs.vat.output': { en: 'Sales tax payable' },
      'bs.vat.input': { en: 'Input tax (not used in the US)' },
      'bs.vat.settlement': { en: 'Sales tax clearing' },
      'bs.liabilities.tax': { en: 'Income and payroll taxes payable' },
      'bs.equity.result': { en: 'Net income for the year' },
      'pl.revenue': { en: 'Revenue' },
      'pl.goods': { en: 'Cost of goods sold' },
      'pl.external': { en: 'Selling, general and administrative expenses' },
      'pl.personnel': { en: 'Payroll expenses' },
      'pl.depreciation': { en: 'Depreciation and amortization' },
      'pl.other_operating': { en: 'Other operating expenses' },
      'pl.financial_income': { en: 'Interest and other income' },
      'pl.financial_expense': { en: 'Interest and other expense' },
      'pl.tax': { en: 'Income tax expense' },
    });
  });

  it('drops the count test exactly where the cross-check source says, keeping 100,000 dollars', () => {
    // The `economic nexus ... (cross-check)` source names the states whose count test was dropped.
    const crossCheck = US_PACK.sources.find((s) => /\(cross-check\)$/.test(s.topic));
    const named = ['SD', 'LA', 'IN', 'NC', 'WY', 'UT', 'IL', 'KY'];
    for (const r of named) expect(crossCheck?.note).toContain(r);
    for (const r of named) {
      const rows = usNexus.filter((x) => x.region === r);
      const first = rows[0];
      const last = rows[rows.length - 1];
      expect([r, rows.length, first?.transactionThreshold, last?.transactionThreshold]).toEqual([
        r,
        2,
        200,
        null,
      ]);
      expect([r, first?.salesThreshold, last?.salesThreshold]).toEqual([r, 10000000, 10000000]);
    }
  });

  it('covers Puerto Rico only by the "from memory" source, as the cross-check says', () => {
    const crossCheck = US_PACK.sources.find((s) => /\(cross-check\)$/.test(s.topic));
    expect(crossCheck?.note).toMatch(/Puerto Rico is not in it/);
    const memory = US_PACK.sources.find((s) =>
      /^economic nexus: all states, DC and PR/.test(s.topic),
    );
    expect(memory?.note).toBe('from memory');
    expect(
      usNexus.filter((x) => x.region === 'PR').map((x) => [x.validFrom, x.salesThreshold]),
    ).toEqual([['2020-01-01', 10000000]]);
  });

  it('keeps no rate and no amount of tax in the tax section', () => {
    const text = JSON.stringify(US_PACK.tax);
    expect(text).not.toMatch(/"rates?"\s*:/);
    expect(text).not.toMatch(/"percent"|"%"/);
  });
});
