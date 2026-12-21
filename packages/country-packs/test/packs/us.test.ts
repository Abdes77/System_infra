// The United States pack, tax section (T14US02): codes, regions, tax classes, defaults and the
// header, checked with `validatePack` and the lookups.
import { describe, expect, it } from 'vitest';
import { findTaxCode, taxCodesOn, US_REGIONS, validatePack } from '../../src/index.ts';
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
