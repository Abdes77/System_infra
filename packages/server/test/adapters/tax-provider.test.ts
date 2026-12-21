// Contract of the tax-provider adapter (design part 15, R4): input checks, partial-reversal tax,
// rate text and the provider choice rule. Later steps add `describe('fake')` and `describe('stripe_tax')`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  normalizeTaxRate,
  reversedLineTax,
  TAX_MAX_LINES,
  type TaxCalcRequest,
  taxAccountProblem,
  taxProviderChoice,
  taxRecordProblem,
  taxRequestProblem,
  taxReverseProblem,
} from '../../src/adapters/index.ts';

const here = dirname(fileURLToPath(import.meta.url));

function request(): TaxCalcRequest {
  return {
    currency: 'USD',
    taxDate: '2026-12-20',
    customer: {
      line1: '1 Market St',
      city: 'San Francisco',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      exempt: false,
    },
    lines: [{ reference: 'line-1', amount: 10000, quantity: '1', taxCode: 'txcd_99999999' }],
  };
}

function withCustomer(patch: Record<string, unknown>) {
  return { ...request(), customer: { ...request().customer, ...patch } };
}

function withLine(patch: Record<string, unknown>) {
  return { ...request(), lines: [{ ...request().lines[0], ...patch }] };
}

function expectRejected(problem: ReturnType<typeof taxRequestProblem>, planted?: string) {
  expect(problem).not.toBeNull();
  expect(problem?.ok).toBe(false);
  expect(problem?.kind).toBe('rejected');
  expect(problem?.detail.length).toBeGreaterThan(0);
  expect(problem?.detail.startsWith('bad_input')).toBe(true);
  if (planted !== undefined) expect(problem?.detail).not.toContain(planted);
}

describe('contract', () => {
  describe('taxAccountProblem', () => {
    it('accepts a connected account id', () => {
      expect(taxAccountProblem('acct_1A2b3C4d5E')).toBeNull();
      expect(taxAccountProblem(`acct_${'a'.repeat(64)}`)).toBeNull();
    });

    it('refuses other shapes without echoing them', () => {
      for (const bad of [
        'acct_short',
        `acct_${'a'.repeat(65)}`,
        'sk_live_abcdefghijkl',
        'acct_abc-defghij',
        '',
        42,
        null,
        undefined,
      ]) {
        expectRejected(taxAccountProblem(bad));
      }
      expectRejected(taxAccountProblem('acct_SECRETid!!'), 'SECRETid');
    });
  });

  describe('taxRequestProblem', () => {
    it('accepts a good request, empty street and city included', () => {
      expect(taxRequestProblem(request())).toBeNull();
      expect(taxRequestProblem(withCustomer({ line1: '', city: '' }))).toBeNull();
      expect(taxRequestProblem(withCustomer({ postalCode: '94105-1234' }))).toBeNull();
      expect(taxRequestProblem(withLine({ amount: 0, quantity: '0.000001' }))).toBeNull();
      expect(taxRequestProblem(withLine({ quantity: '123456789012.123456' }))).toBeNull();
    });

    it('refuses what is not an object', () => {
      for (const bad of [null, undefined, 'x', 3, []]) expectRejected(taxRequestProblem(bad));
      expectRejected(taxRequestProblem({ ...request(), customer: null }));
    });

    it('refuses a bad currency and a bad or unreal date', () => {
      for (const currency of ['usd', 'US', 'USDD', 1, undefined]) {
        expectRejected(taxRequestProblem({ ...request(), currency }));
      }
      for (const taxDate of ['2026-02-30', '2026-13-01', '20261220', '2026-12-20T00:00:00Z', 5]) {
        expectRejected(taxRequestProblem({ ...request(), taxDate }));
      }
      expect(taxRequestProblem({ ...request(), taxDate: '2028-02-29' })).toBeNull();
      expectRejected(taxRequestProblem({ ...request(), taxDate: '2027-02-29' }));
    });

    it('refuses a bad country, region and postal code, never echoing the value', () => {
      for (const country of ['us', 'USA', 'U', 1])
        expectRejected(taxRequestProblem(withCustomer({ country })));
      for (const region of ['ca', '', 'CALI', 'C-'])
        expectRejected(taxRequestProblem(withCustomer({ region })));
      for (const postalCode of ['', 'x'.repeat(21), '94105;DROP', 94105]) {
        expectRejected(taxRequestProblem(withCustomer({ postalCode })));
      }
      expectRejected(taxRequestProblem(withCustomer({ postalCode: '94105#PLANTED' })), 'PLANTED');
      expectRejected(taxRequestProblem(withCustomer({ postalCode: '94105#PLANTED' })), '94105');
    });

    it('refuses a street or city over 200 characters or not text, and a non-boolean exempt', () => {
      expect(taxRequestProblem(withCustomer({ line1: 'x'.repeat(200) }))).toBeNull();
      expectRejected(taxRequestProblem(withCustomer({ line1: 'x'.repeat(201) })), 'xxxxx');
      expectRejected(taxRequestProblem(withCustomer({ city: 'y'.repeat(201) })), 'yyyyy');
      expectRejected(taxRequestProblem(withCustomer({ line1: null })));
      expectRejected(taxRequestProblem(withCustomer({ city: 5 })));
      expectRejected(taxRequestProblem(withCustomer({ exempt: 'no' })));
      expectRejected(taxRequestProblem(withCustomer({ exempt: undefined })));
    });

    it('refuses no lines and too many lines', () => {
      expectRejected(taxRequestProblem({ ...request(), lines: [] }));
      expectRejected(taxRequestProblem({ ...request(), lines: undefined }));
      const many = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ ...request().lines[0], reference: `l${i}` }));
      expect(taxRequestProblem({ ...request(), lines: many(TAX_MAX_LINES) })).toBeNull();
      expectRejected(taxRequestProblem({ ...request(), lines: many(TAX_MAX_LINES + 1) }));
      expect(TAX_MAX_LINES).toBe(100);
    });

    it('refuses a bad or repeated line reference', () => {
      for (const reference of ['', 'a b', 'x'.repeat(201), 'a/b', 3]) {
        expectRejected(taxRequestProblem(withLine({ reference })));
      }
      expect(taxRequestProblem(withLine({ reference: 'inv.1:line_2-a' }))).toBeNull();
      const first = request().lines[0];
      expectRejected(taxRequestProblem({ ...request(), lines: [first, { ...first }] }));
      expectRejected(taxRequestProblem({ ...request(), lines: [first, null] }));
    });

    it('refuses a bad amount', () => {
      for (const amount of [-1, 1.5, '100', Number.NaN, 2 ** 53, undefined]) {
        expectRejected(taxRequestProblem(withLine({ amount })));
      }
    });

    it('refuses a bad quantity, zero in any spelling included', () => {
      for (const quantity of [
        '0',
        '0.0',
        '0.000000',
        '',
        '-1',
        '01',
        '1.',
        '1.1234567',
        '1234567890123',
        1,
      ]) {
        expectRejected(taxRequestProblem(withLine({ quantity })));
      }
    });

    it('refuses a bad product tax code', () => {
      for (const taxCode of [
        'txcd_1234567',
        'txcd_123456789',
        'TXCD_12345678',
        '12345678',
        undefined,
      ]) {
        expectRejected(taxRequestProblem(withLine({ taxCode })));
      }
    });
  });

  describe('taxRecordProblem', () => {
    it('accepts a good request', () => {
      expect(taxRecordProblem({ calculationId: 'taxcalc_1Abc', reference: 'inv:1' })).toBeNull();
      expect(
        taxRecordProblem({ calculationId: 'a'.repeat(255), reference: 'x'.repeat(200) }),
      ).toBeNull();
    });

    it('refuses bad ids and references without echoing them', () => {
      for (const calculationId of ['', 'a'.repeat(256), 'taxcalc-1', 'a b', 1]) {
        expectRejected(taxRecordProblem({ calculationId, reference: 'r' }));
      }
      for (const reference of ['', 'a b', 'x'.repeat(201), undefined]) {
        expectRejected(taxRecordProblem({ calculationId: 'taxcalc_1', reference }));
      }
      expectRejected(taxRecordProblem(null));
      expectRejected(
        taxRecordProblem({ calculationId: 'taxcalc_SECRET!', reference: 'r' }),
        'SECRET',
      );
    });
  });

  describe('taxReverseProblem', () => {
    const good = { transactionId: 'tax_1Abc', reference: 'cn:1' };

    it('accepts a whole reversal and a partial one', () => {
      expect(taxReverseProblem(good)).toBeNull();
      expect(taxReverseProblem({ ...good, lines: [{ reference: 'l1', amount: 500 }] })).toBeNull();
    });

    it('refuses bad ids and references', () => {
      for (const transactionId of ['', 'a'.repeat(256), 'tax-1', 3]) {
        expectRejected(taxReverseProblem({ ...good, transactionId }));
      }
      for (const reference of ['', 'a b', undefined])
        expectRejected(taxReverseProblem({ ...good, reference }));
      expectRejected(taxReverseProblem(undefined));
      expectRejected(taxReverseProblem({ ...good, transactionId: 'tax_SECRET!' }), 'SECRET');
    });

    it('refuses bad lines', () => {
      expectRejected(taxReverseProblem({ ...good, lines: [] }));
      expectRejected(taxReverseProblem({ ...good, lines: 'x' }));
      const many = Array.from({ length: TAX_MAX_LINES + 1 }, (_, i) => ({
        reference: `l${i}`,
        amount: 1,
      }));
      expectRejected(taxReverseProblem({ ...good, lines: many }));
      for (const amount of [0, -5, 1.5, '5', undefined]) {
        expectRejected(taxReverseProblem({ ...good, lines: [{ reference: 'l1', amount }] }));
      }
      expectRejected(taxReverseProblem({ ...good, lines: [{ reference: 'a b', amount: 5 }] }));
      expectRejected(
        taxReverseProblem({
          ...good,
          lines: [
            { reference: 'l1', amount: 5 },
            { reference: 'l1', amount: 6 },
          ],
        }),
      );
    });
  });

  describe('reversedLineTax', () => {
    it('rounds an exact half away from zero', () => {
      expect(reversedLineTax(5, 1, 2)).toBe(3);
      expect(reversedLineTax(-5, 1, 2)).toBe(-3);
      expect(reversedLineTax(7, 1, 4)).toBe(2);
      expect(reversedLineTax(10, 1, 3)).toBe(3);
    });

    it('gives the whole tax for a whole refund and none for no tax', () => {
      expect(reversedLineTax(725, 10000, 10000)).toBe(725);
      expect(reversedLineTax(0, 3, 10)).toBe(0);
    });

    it('does not lose precision beyond 2^53', () => {
      const big = 9_007_199_254_740_991;
      expect(reversedLineTax(big, big, big)).toBe(big);
      expect(reversedLineTax(big, 1, big)).toBe(1);
    });

    it('throws a RangeError on figures out of range', () => {
      for (const args of [
        [1, 0, 10],
        [1, -1, 10],
        [1, 11, 10],
        [1, 1, 0],
        [1, 1, -5],
        [1.5, 1, 10],
        [1, 1.5, 10],
        [1, 1, 10.5],
        [Number.NaN, 1, 10],
        [2 ** 53, 1, 10],
        [1, 1, 2 ** 53],
      ] as [number, number, number][]) {
        expect(() => reversedLineTax(...args)).toThrow(RangeError);
      }
    });
  });

  describe('normalizeTaxRate', () => {
    it('writes a rate without leading or trailing zeros', () => {
      const cases: [string, string][] = [
        ['06.50', '6.5'],
        ['7.250', '7.25'],
        ['0.0', '0'],
        ['8', '8'],
        ['000', '0'],
        ['00.000001', '0.000001'],
        ['100', '100'],
        ['100.000', '100'],
        ['10.123456', '10.123456'],
      ];
      for (const [input, output] of cases) expect(normalizeTaxRate(input)).toBe(output);
    });

    it('returns null for anything else', () => {
      for (const bad of [
        '',
        '.5',
        '5.',
        '-1',
        '1,5',
        '1.1234567',
        '1000',
        '100.5',
        '101',
        '7%',
        ' 7',
        'abc',
      ]) {
        expect(normalizeTaxRate(bad)).toBeNull();
      }
    });
  });

  describe('taxProviderChoice', () => {
    it('is fail-safe when TAX_PROVIDER is empty: fake only in a local environment', () => {
      for (const APP_ENV of ['development', 'test', ' Test ', 'DEVELOPMENT']) {
        expect(taxProviderChoice({ APP_ENV })).toBe('fake');
        expect(taxProviderChoice({ APP_ENV, TAX_PROVIDER: '  ' })).toBe('fake');
      }
      for (const APP_ENV of ['production', 'staging', 'preview', '', undefined]) {
        expect(taxProviderChoice({ APP_ENV })).toBe('stripe');
      }
      expect(taxProviderChoice({})).toBe('stripe');
    });

    it('gives a Vercel preview with TAX_PROVIDER unset the stripe driver', () => {
      expect(taxProviderChoice({ VERCEL_ENV: 'preview', APP_ENV: 'staging' })).toBe('stripe');
      expect(taxProviderChoice({ VERCEL_ENV: 'preview', APP_ENV: 'production' })).toBe('stripe');
    });

    it('takes stripe or fake as written, trimmed, whatever APP_ENV is', () => {
      for (const APP_ENV of ['development', 'test', 'production', undefined]) {
        expect(taxProviderChoice({ APP_ENV, TAX_PROVIDER: 'stripe' })).toBe('stripe');
        expect(taxProviderChoice({ APP_ENV, TAX_PROVIDER: ' fake ' })).toBe('fake');
      }
    });

    it('throws on any other value', () => {
      for (const TAX_PROVIDER of ['avalara', 'Stripe', 'stripe_tax', 'off', '1']) {
        expect(() => taxProviderChoice({ APP_ENV: 'test', TAX_PROVIDER })).toThrow(
          'tax: TAX_PROVIDER must be stripe or fake',
        );
      }
    });

    it('reads process.env by default', () => {
      // Restore the two keys in place: replacing `process.env` with a plain object would change how
      // the rest of this file (the later `fake` and `stripe_tax` blocks) sees the environment.
      const saved = { TAX_PROVIDER: process.env.TAX_PROVIDER, APP_ENV: process.env.APP_ENV };
      try {
        process.env.TAX_PROVIDER = 'fake';
        expect(taxProviderChoice()).toBe('fake');
        process.env.TAX_PROVIDER = '';
        process.env.APP_ENV = 'production';
        expect(taxProviderChoice()).toBe('stripe');
      } finally {
        for (const [key, value] of Object.entries(saved)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });
  });

  describe('type cases and isolation', () => {
    it('keeps at least six @ts-expect-error lines in the type-cases file', () => {
      const text = readFileSync(
        join(here, '../../src/adapters/tax-provider.type-cases.ts'),
        'utf8',
      );
      expect((text.match(/@ts-expect-error/g) ?? []).length).toBeGreaterThanOrEqual(6);
    });

    it('never imports tenant data or names a tenant in the contract file', () => {
      const text = readFileSync(join(here, '../../src/adapters/tax-provider.ts'), 'utf8');
      expect(text).not.toMatch(/@erp\/(db|records)/);
      expect(text).not.toMatch(/getTenantDb|tenantId/);
    });
  });
});
