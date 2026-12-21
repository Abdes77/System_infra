// The fixture packs of `@erp/country-packs/testing` (T14CS07): `xa` (EU VAT on the pack's own
// rates) and `xu` (US sales tax by a provider) are valid for `validatePack` and for the schema of
// T14CS04, `fixtureRegistry` serves both and nothing else, and the `xa` return gives the amounts
// worked out by hand below.
import { isEuCountry } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import schema from '../schema/country-pack.schema.json' with { type: 'json' };
import {
  type CountryPack,
  evaluateTaxReport,
  form1099Threshold,
  nexusRule,
  type PackTaxCode,
  rateOn,
  reportOf,
  type TaxFigure,
  validatePack,
} from '../src/index.ts';
import * as testing from '../src/testing.ts';
import { FIXTURE_PACKS, fixtureRegistry } from '../src/testing.ts';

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

function isDeepFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(isDeepFrozen);
}

function codeOf(pack: CountryPack, code: string): PackTaxCode {
  const found = pack.tax?.codes.find((c) => c.code === code);
  if (found === undefined) throw new Error(`no code ${code}`);
  return found;
}

const fig = (
  taxCode: string,
  role: TaxFigure['role'],
  amount: number,
  x: Partial<TaxFigure> = {},
): TaxFigure => ({
  taxCode,
  category: 'S',
  rateClass: 'standard',
  purchaseKind: null,
  role,
  amount,
  ...x,
});
const R10: Partial<TaxFigure> = { rateClass: 'reduced' };
const K: Partial<TaxFigure> = { category: 'K', rateClass: 'zero' };

describe('the fixture packs', () => {
  it('exports exactly FIXTURE_PACKS and fixtureRegistry', () => {
    expect(Object.keys(testing).sort()).toEqual(['FIXTURE_PACKS', 'fixtureRegistry']);
    expect(Object.keys(FIXTURE_PACKS).sort()).toEqual(['xa', 'xu']);
  });

  it('are valid packs with no issue', () => {
    expect(validatePack(FIXTURE_PACKS.xa)).toEqual([]);
    expect(validatePack(FIXTURE_PACKS.xu)).toEqual([]);
  });

  it('are accepted by the schema of T14CS04 compiled with ajv', async () => {
    const verdict = await compileSchema();
    expect(verdict(FIXTURE_PACKS.xa)).toBe(true);
    expect(verdict(FIXTURE_PACKS.xu)).toBe(true);
  });

  it('are deep-frozen', () => {
    expect(isDeepFrozen(FIXTURE_PACKS)).toBe(true);
  });

  it('xa: EU VAT on its own rates, EUR, Europe/Berlin', () => {
    const xa = FIXTURE_PACKS.xa;
    expect([xa.id, xa.kind, xa.countries]).toEqual(['xa', 'country', ['XA']]);
    expect([xa.locale?.currency, xa.locale?.timeZone]).toEqual(['EUR', 'Europe/Berlin']);
    expect([xa.tax?.regime, xa.tax?.engine, xa.tax?.registrationSchemes]).toEqual([
      'eu_vat',
      'pack',
      ['vat'],
    ]);
    expect(xa.tax?.codes.map((c) => c.code)).toEqual(['S20', 'R10', 'K']);
    expect(rateOn(codeOf(xa, 'S20'), '2026-12-31')).toBe('20');
    expect(rateOn(codeOf(xa, 'S20'), '2027-01-01')).toBe('21');
    expect(rateOn(codeOf(xa, 'R10'), '2027-01-01')).toBe('10');
    expect(codeOf(xa, 'K')).toMatchObject({ category: 'K', exemptionCode: 'VATEX-EU-IC' });
    expect(xa.chart?.accounts).toHaveLength(20);
    expect(Object.keys(xa.chart?.roles ?? {})).toHaveLength(28);
    expect(xa.invoice?.legalMentions).toHaveLength(2);
    expect(xa.einvoice?.formats).toEqual(['peppol-bis-billing-3']);
    expect(xa.exports).toEqual(['sie4']);
    expect(xa.sources).toContainEqual(
      expect.objectContaining({ topic: 'fixture', source: 'T14CS07' }),
    );
    const ret = reportOf(xa, 'tax_return');
    expect(ret?.id).toBe('xa-vat-return');
    if (ret?.kind !== 'tax_return') throw new Error('no tax return');
    expect(ret.boxes.filter((b) => 'sum' in b)).toHaveLength(3);
    expect(ret.boxes.filter((b) => 'formula' in b)).toHaveLength(2);
  });

  it('xu: US sales tax by stripe_tax, USD, America/New_York', () => {
    const xu = FIXTURE_PACKS.xu;
    expect([xu.id, xu.kind, xu.countries]).toEqual(['xu', 'country', ['XU']]);
    expect([xu.locale?.currency, xu.locale?.timeZone]).toEqual(['USD', 'America/New_York']);
    expect([xu.tax?.regime, xu.tax?.engine, xu.tax?.provider]).toEqual([
      'us_sales_tax',
      'provider',
      'stripe_tax',
    ]);
    expect(xu.tax?.codes.map((c) => c.code)).toEqual(['US_ST', 'US_EX', 'US_NT']);
    for (const c of xu.tax?.codes ?? []) expect(c.rates).toBeUndefined();
    expect(codeOf(xu, 'US_EX')).toMatchObject({ category: 'E' });
    expect(codeOf(xu, 'US_EX').exemptionCode).toBeUndefined();
    expect(xu.tax?.regions?.map((r) => r.code)).toEqual(['CA', 'NY', 'TX']);
    for (const region of ['CA', 'NY', 'TX']) {
      expect(nexusRule(xu, region, '2026-06-01')?.region).toBe(region);
    }
    expect(xu.chart?.accounts).toHaveLength(20);
    expect(xu.chart?.statementLayout).toBe('by_function');
    expect(Object.keys(xu.chart?.roles ?? {})).toHaveLength(28);
    expect(reportOf(xu, 'xu-sales-tax-due')?.kind).toBe('jurisdiction_summary');
    expect(reportOf(xu, 'xu-1099-nec')?.kind).toBe('vendor_1099');
    expect(form1099Threshold(xu, 2025)).toBe(60000);
    expect(form1099Threshold(xu, 2026)).toBe(200000);
    expect(xu.sources).toContainEqual(
      expect.objectContaining({ topic: 'fixture', source: 'T14CS07' }),
    );
  });

  it('XA and XU are not EU countries for isEuCountry', () => {
    expect(isEuCountry('XA')).toBe(false);
    expect(isEuCountry('XU')).toBe(false);
  });
});

describe('fixtureRegistry', () => {
  it('serves XA and XU and answers no_pack for SE', () => {
    const registry = fixtureRegistry();
    const xa = registry.packFor('XA');
    const xu = registry.packFor('XU');
    expect(xa.ok && xa.pack.id).toBe('xa');
    expect(xu.ok && xu.pack.id).toBe('xu');
    expect(registry.packFor('SE')).toEqual({ ok: false, reason: 'no_pack' });
    expect(registry.listPacks().map((p) => p.id)).toEqual(['xa', 'xu']);
  });

  it('is a new registry on every call', () => {
    expect(fixtureRegistry()).not.toBe(fixtureRegistry());
  });
});

describe('the xa return on figures worked out by hand (EUR, 2 digits, whole euros)', () => {
  const def = reportOf(FIXTURE_PACKS.xa, 'xa-vat-return');
  if (def === null) throw new Error('no xa-vat-return');

  it('a month of domestic, reduced and intra-EU sales with input VAT', () => {
    const figures = [
      fig('S20', 'sales_base', -1000099),
      fig('S20', 'sales_tax', -200019),
      fig('R10', 'sales_base', -50050, R10),
      fig('R10', 'sales_tax', -5005, R10),
      fig('K', 'sales_base', -300000, K),
      fig('S20', 'purchase_tax', 120099),
      fig('S20', 'purchase_base', 600495),
    ];
    // 01: 1000099 + 50050 + 300000 = 1350149 -> 1350100; 02: 200019 + 5005 = 205024 -> 205000;
    // 03: 120099 -> 120000; 04 = 1350100 + 205000 = 1555100; 05 = 205000 - 120000 = 85000
    expect(evaluateTaxReport(def, figures, 'EUR').map((l) => [l.box, l.amount])).toEqual([
      ['01', 1350100],
      ['02', 205000],
      ['03', 120000],
      ['04', 1555100],
      ['05', 85000],
    ]);
  });

  it('a month with a credit note and more input VAT than output VAT', () => {
    const figures = [
      fig('S20', 'sales_base', -20000),
      fig('S20', 'sales_tax', -4000),
      fig('S20', 'sales_base', 5050),
      fig('S20', 'sales_tax', 1010),
      fig('S20', 'purchase_tax', 30075),
    ];
    // 01: -20000 + 5050 = -14950, credit 14950 -> 14900; 02: -4000 + 1010 = -2990, credit 2990
    // -> 2900; 03: 30075 -> 30000; 04 = 14900 + 2900 = 17800; 05 = 2900 - 30000 = -27100
    expect(evaluateTaxReport(def, figures, 'EUR').map((l) => [l.box, l.amount])).toEqual([
      ['01', 14900],
      ['02', 2900],
      ['03', 30000],
      ['04', 17800],
      ['05', -27100],
    ]);
  });
});
