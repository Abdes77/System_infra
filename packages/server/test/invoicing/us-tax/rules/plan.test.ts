// Every rule and table row of `planUsTax` and `taxRequestOf` (T15US02), with the shipped pack.
import { describe, expect, it } from 'vitest';
import { TAX_MAX_LINES, taxRequestProblem } from '../../../../src/adapters/tax-provider.ts';
import { taxRequestOf } from '../../../../src/invoicing/us-tax/request.ts';
import { buyer, line, okPlan, plan, TAX_DATE, usPack } from './support.ts';

const issue = (field: string, code: string, lineId: string | null = null) => ({
  lineId,
  field,
  code,
});

function issuesOf(input: Parameters<typeof plan>[0]) {
  const result = plan(input);
  return result.ok ? [] : result.issues;
}

const software = line({ supply: 'services', taxClass: 'software-as-a-service' });

describe('lines and tax classes', () => {
  it('sends a registered destination to the provider with the pack code of the default class', () => {
    const lines = [line({ id: 'g' }), line({ id: 's', supply: 'services', taxClass: '' })];
    expect(okPlan({ lines })).toEqual({
      ok: true,
      provider: [
        { lineId: 'g', amount: 10_000, quantity: '1', taxCode: 'txcd_99999999' },
        { lineId: 's', amount: 10_000, quantity: '1', taxCode: 'txcd_20030000' },
      ],
      none: [],
    });
  });

  it('looks up the provider code by the id of the pack', () => {
    expect(okPlan({ lines: [software] }).provider[0]?.taxCode).toBe('txcd_10103000');
  });

  it('refuses software to an EU consumer: regime_not_supported at the line', () => {
    const to = buyer({ country: 'DE', region: null });
    expect(issuesOf({ buyer: to, lines: [software] })).toEqual([
      issue('tax_class', 'regime_not_supported', 'line-1'),
    ]);
    const invalid = buyer({ country: 'DE', vatNumber: 'DE123456789', vatValid: false });
    expect(issuesOf({ buyer: invalid, lines: [software] })).toEqual([
      issue('tax_class', 'regime_not_supported', 'line-1'),
    ]);
  });

  it('exports software to an EU business: no tax, no ship-to asked', () => {
    const to = buyer({
      country: 'DE',
      region: null,
      postalCode: null,
      line1: null,
      city: null,
      vatNumber: 'DE123456789',
      vatValid: true,
    });
    expect(okPlan({ buyer: to, lines: [software] })).toEqual({
      ok: true,
      provider: [],
      none: [{ lineId: 'line-1', reason: 'us_export' }],
    });
  });

  it('gives a state without sales tax and a state without registration no tax', () => {
    const none = (region: string) =>
      okPlan({ buyer: buyer({ region, postalCode: null, line1: null, city: null }) }).none;
    expect(none('OR')).toEqual([{ lineId: 'line-1', reason: 'us_no_sales_tax' }]);
    expect(none('WA')).toEqual([{ lineId: 'line-1', reason: 'us_not_registered' }]);
  });

  it('ignores registrations that are not US sales tax ones', () => {
    const registrations = [
      { country: 'DE', scheme: 'vat' as const },
      { country: 'US', region: '', scheme: 'us_sales_tax' as const },
    ];
    expect(okPlan({ registrations }).none[0]?.reason).toBe('us_not_registered');
  });

  it('takes an empty buyer country as the US', () => {
    expect(okPlan({ buyer: buyer({ country: '' }) }).provider).toHaveLength(1);
    expect(okPlan({ buyer: buyer({ country: null }) }).provider).toHaveLength(1);
  });

  it('keeps a line of net 0', () => {
    expect(okPlan({ lines: [line({ net: 0 })] }).provider[0]?.amount).toBe(0);
  });

  it('writes a stored quantity as the provider takes it', () => {
    const quantity = (q: string) =>
      okPlan({ lines: [line({ quantity: q })] }).provider[0]?.quantity;
    expect(quantity('2.000000')).toBe('2');
    expect(quantity('007.5000000000')).toBe('7.5');
    expect(quantity('.25')).toBe('0.25');
    expect(quantity('999999999999.999999')).toBe('999999999999.999999');
  });
});

describe('table rows', () => {
  it('buyer_country invalid_country', () => {
    for (const country of ['usa', 'us', 'U', 'Ü1', 'United States']) {
      expect(issuesOf({ buyer: buyer({ country }) })).toEqual([
        issue('buyer_country', 'invalid_country'),
      ]);
    }
  });

  it('buyer_country puerto_rico_is_state: a state with sales tax, never an export without tax', () => {
    const registrations = [{ country: 'US', region: 'PR', scheme: 'us_sales_tax' as const }];
    const lines = [line(), software];
    for (const region of ['PR', null]) {
      const to = buyer({ country: 'PR', region, vatNumber: 'DE123456789', vatValid: true });
      for (const given of [registrations, []]) {
        expect(issuesOf({ registrations: given, buyer: to, lines })).toEqual([
          issue('buyer_country', 'puerto_rico_is_state'),
        ]);
      }
    }
    expect(okPlan({ registrations, buyer: buyer({ region: 'PR' }) }).provider).toHaveLength(1);
  });

  it('a country whose code is also a state, and the territories the pack has no state for, are abroad', () => {
    const regions = new Set(usPack().tax?.regions?.map(({ code }) => code));
    expect([regions.has('CA'), regions.has('DE'), regions.has('PR')]).toEqual([true, true, true]);
    // The day the pack has one of these as a state, the plan must refuse it as a country too.
    const territories = ['GU', 'VI', 'AS', 'MP', 'UM'];
    expect(territories.filter((code) => regions.has(code))).toEqual([]);
    for (const country of ['CA', 'DE', ...territories]) {
      const to = buyer({ country, region: null, postalCode: null, line1: null, city: null });
      expect(okPlan({ buyer: to }).none).toEqual([{ lineId: 'line-1', reason: 'us_export' }]);
    }
  });

  it('buyer_region buyer_region_required, and no ship-to is asked then', () => {
    const to = buyer({ region: '  ', postalCode: null, line1: null, city: null });
    expect(issuesOf({ buyer: to })).toEqual([issue('buyer_region', 'buyer_region_required')]);
  });

  it('buyer_region invalid_region and unknown_region', () => {
    for (const region of ['ca', 'C', 'CAL', 'C1']) {
      expect(issuesOf({ buyer: buyer({ region }) })).toEqual([
        issue('buyer_region', 'invalid_region'),
      ]);
    }
    expect(issuesOf({ buyer: buyer({ region: 'ZZ' }) })).toEqual([
      issue('buyer_region', 'unknown_region'),
    ]);
  });

  it('buyer_postal_code invalid_postal_code', () => {
    for (const postalCode of ['94103-12345', '94103_', '941\n03', '９４１０３']) {
      expect(issuesOf({ buyer: buyer({ postalCode }) })).toEqual([
        issue('buyer_postal_code', 'invalid_postal_code'),
      ]);
    }
    expect(okPlan({ buyer: buyer({ postalCode: '94103-1234' }) }).provider).toHaveLength(1);
  });

  it('tax_class unknown_tax_class, also for the underscore spelling', () => {
    for (const taxClass of ['nothing', 'software_as_a_service']) {
      expect(issuesOf({ lines: [line({ taxClass })] })).toEqual([
        issue('tax_class', 'unknown_tax_class', 'line-1'),
      ]);
    }
  });

  it('lines too_many_taxed_lines counts provider lines only', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => line({ id: `l${i}` }));
    expect(okPlan({ lines: many(TAX_MAX_LINES) }).provider).toHaveLength(TAX_MAX_LINES);
    expect(issuesOf({ lines: many(TAX_MAX_LINES + 1) })).toEqual([
      issue('lines', 'too_many_taxed_lines'),
    ]);
    const abroad = buyer({ country: 'CA' });
    expect(okPlan({ buyer: abroad, lines: many(TAX_MAX_LINES + 1) }).none).toHaveLength(101);
  });

  it('unit_price negative_line and amount_not_supported', () => {
    expect(issuesOf({ lines: [line({ net: -1 })] })).toEqual([
      issue('unit_price', 'negative_line', 'line-1'),
    ]);
    expect(issuesOf({ lines: [line({ net: 2 ** 53 })] })).toEqual([
      issue('unit_price', 'amount_not_supported', 'line-1'),
    ]);
  });

  it('quantity quantity_not_supported', () => {
    for (const quantity of ['0', '0.000', '-1', '', '1e3', '1000000000000', '1.0000001', 'two']) {
      expect(issuesOf({ lines: [line({ quantity })] })).toEqual([
        issue('quantity', 'quantity_not_supported', 'line-1'),
      ]);
    }
  });

  it('does not check the amount or quantity of a line that carries no tax', () => {
    const lines = [line({ net: -5, quantity: '0' })];
    expect(okPlan({ buyer: buyer({ country: 'CA' }), lines }).none).toHaveLength(1);
  });

  it('buyer_line1 and buyer_city too_long', () => {
    const long = 'x'.repeat(201);
    expect(issuesOf({ buyer: buyer({ line1: long, city: long }) })).toEqual([
      issue('buyer_line1', 'too_long'),
      issue('buyer_city', 'too_long'),
    ]);
    const full = 'x'.repeat(200);
    expect(okPlan({ buyer: buyer({ line1: full, city: full }) }).provider).toHaveLength(1);
  });
});

describe('required ship-to', () => {
  it('asks postal code and address once per document', () => {
    const to = buyer({ postalCode: '', line1: ' ', city: null });
    expect(issuesOf({ buyer: to, lines: [line({ id: 'a' }), line({ id: 'b' })] })).toEqual([
      issue('buyer_postal_code', 'required'),
      issue('buyer_line1', 'required'),
      issue('buyer_city', 'required'),
    ]);
  });

  it('follows the required buyer fields of the pack', () => {
    const shipped = usPack();
    const invoice = { ...shipped.invoice, requiredBuyerFields: [] } as typeof shipped.invoice;
    const pack = { ...shipped, invoice };
    expect(okPlan({ pack, buyer: buyer({ line1: null, city: null }) }).provider).toHaveLength(1);
  });

  it('reports every issue at once', () => {
    const result = issuesOf({
      buyer: buyer({ postalCode: '!', line1: null, city: 'x'.repeat(201) }),
      lines: [line({ id: 'a', net: -1, quantity: '0' }), line({ id: 'b', taxClass: 'no' })],
    });
    expect(result).toEqual([
      issue('buyer_postal_code', 'invalid_postal_code'),
      issue('buyer_city', 'too_long'),
      issue('unit_price', 'negative_line', 'a'),
      issue('quantity', 'quantity_not_supported', 'a'),
      issue('tax_class', 'unknown_tax_class', 'b'),
      issue('buyer_line1', 'required'),
    ]);
  });
});

describe('request', () => {
  it('builds the request the adapter accepts', () => {
    const to = buyer({ taxExempt: true });
    const request = taxRequestOf(okPlan({ buyer: to }), {
      currency: 'USD',
      taxDate: TAX_DATE,
      buyer: to,
    });
    expect(request).toEqual({
      currency: 'USD',
      taxDate: TAX_DATE,
      customer: {
        line1: '1 Test Street',
        city: 'Testville',
        region: 'CA',
        postalCode: '94103',
        country: 'US',
        exempt: true,
      },
      lines: [{ reference: 'line-1', amount: 10_000, quantity: '1', taxCode: 'txcd_99999999' }],
    });
    expect(taxRequestProblem(request)).toBeNull();
  });
});
