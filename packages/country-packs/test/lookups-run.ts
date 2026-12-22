// Registers the tests of the pack lookups (`rateOn`, `taxCodesOn`, `findTaxCode`, `nexusRule`,
// `reportOf`, `form1099Threshold`, `defaultsOf`) on the resolved packs of `lookup-packs.ts`.
// `lookups.test.ts` (happy-dom) and `lookups.node.test.ts` (node) both call it, so the two
// environments run the same tests; each test first asserts its environment. Day boundaries are the
// heart of it: for every rate change the day before, the day itself and the day after.
import { describe, expect, it } from 'vitest';
import {
  type CountryPack,
  defaultsOf,
  findTaxCode,
  form1099Threshold,
  nexusRule,
  type PackTaxCode,
  RATE_CLASSES,
  rateOn,
  reportOf,
  taxCodesOn,
  validatePack,
} from '../src/index.ts';
import { copyOf, deepFreeze, LOOKUP_SE, LOOKUP_US } from './lookup-packs.ts';

function codeOf(pack: CountryPack, code: string): PackTaxCode {
  const found = pack.tax?.codes.find((c) => c.code === code);
  if (found === undefined) throw new Error(`no code ${code}`);
  return found;
}

const MALFORMED_DAYS: [string, unknown][] = [
  ['2026-1-1', '2026-1-1'],
  ['2025-02-29 (not a leap year)', '2025-02-29'],
  ['2026-13-01', '2026-13-01'],
  ['2026-00-10', '2026-00-10'],
  ['2026-04-31', '2026-04-31'],
  ['2026-01-00', '2026-01-00'],
  ['2100-02-29 (not a leap year)', '2100-02-29'],
  ['a padded day', ' 2026-01-01'],
  ['a day with a time', '2026-01-01T00:00:00Z'],
  ['an empty string', ''],
  ['a number', 20260101],
  ['null', null],
  ['undefined', undefined],
  ['a Date', new Date(Date.UTC(2026, 0, 1))],
];

/** Every lookup that takes a day, called with `day`. */
const DAY_FUNCTIONS: [string, (day: unknown) => unknown][] = [
  ['rateOn', (day) => rateOn(codeOf(LOOKUP_SE, 'S25'), day as string)],
  ['taxCodesOn', (day) => taxCodesOn(LOOKUP_SE, day as string)],
  ['taxCodesOn with appliesTo', (day) => taxCodesOn(LOOKUP_SE, day as string, 'sales')],
  ['findTaxCode', (day) => findTaxCode(LOOKUP_SE, day as string)],
  ['nexusRule', (day) => nexusRule(LOOKUP_US, 'CA', day as string)],
];

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerLookupTests(windowType: 'object' | 'undefined'): void {
  describe('the lookup packs', () => {
    it('are valid packs', () => {
      expect(typeof window).toBe(windowType);
      expect(validatePack(LOOKUP_SE)).toEqual([]);
      expect(validatePack(LOOKUP_US)).toEqual([]);
    });
  });

  describe('rateOn', () => {
    it.each([
      ['S25', '2026-12-31', '25'],
      ['S25', '2027-01-01', '24'],
      ['S25', '2027-01-02', '24'],
      ['S12', '2026-06-30', '12'],
      ['S12', '2026-07-01', '6.5'],
      ['S12', '2026-07-02', '6.5'],
      ['RCP25', '2027-06-30', null],
      ['RCP25', '2027-07-01', '0'],
      ['RCP25', '2027-07-02', '0'],
      ['S25', '1990-06-30', null],
      ['S25', '1990-07-01', '25'],
      ['E0', '2027-12-31', null],
      ['E0', '2028-01-01', '0'],
    ])('%s on %s is %s', (code, day, rate) => {
      expect(typeof window).toBe(windowType);
      expect(rateOn(codeOf(LOOKUP_SE, code), day)).toBe(rate);
    });

    it('answers null for a code without rates and keeps the rate text unchanged', () => {
      expect(typeof window).toBe(windowType);
      expect(rateOn(codeOf(LOOKUP_US, 'US_ST'), '2026-06-01')).toBeNull();
      const code: PackTaxCode = {
        ...codeOf(LOOKUP_SE, 'S25'),
        rates: [{ validFrom: '2020-01-01', rate: '25.0000' }],
      };
      expect(rateOn(code, '2024-02-29')).toBe('25.0000');
      expect(rateOn({ ...code, rates: [] }, '2024-02-29')).toBeNull();
    });
  });

  describe('taxCodesOn', () => {
    it('keeps every code valid on the day, in pack order, with their fields', () => {
      expect(typeof window).toBe(windowType);
      const codes = taxCodesOn(LOOKUP_SE, '2026-06-30');
      expect(codes.map((c) => [c.code, c.rate])).toEqual([
        ['PS25', '25'],
        ['S25', '25'],
        ['S12', '12'],
        ['S6', '6'],
        ['K0', '0'],
        ['AE0', '0'],
        ['G0', '0'],
        ['O0', '0'],
      ]);
      expect(codes[0]).toEqual({
        id: 'se:PS25',
        code: 'PS25',
        category: 'S',
        rateClass: 'standard',
        country: 'SE',
        rate: '25',
        packId: 'se',
        packVersion: '2026-11-02.1',
        purchaseKind: 'import',
        providerRated: false,
      });
      expect(codes[4]).toEqual({
        id: 'se:K0',
        code: 'K0',
        category: 'K',
        rateClass: 'zero',
        country: 'SE',
        rate: '0',
        packId: 'se',
        packVersion: '2026-11-02.1',
        exemptionCode: 'VATEX-EU-IC',
        exemptionText: { en: 'Intra-Community supply' },
        providerRated: false,
      });
      // no optional member that the code lacks
      expect(Object.keys(codes[1] as object).sort()).toEqual(
        [
          'category',
          'code',
          'country',
          'id',
          'packId',
          'packVersion',
          'providerRated',
          'rate',
          'rateClass',
        ].sort(),
      );
    });

    it('takes each rate change on its day: 30 June, 1 July, 2 July 2026', () => {
      expect(typeof window).toBe(windowType);
      const s12 = (day: string) => taxCodesOn(LOOKUP_SE, day).find((c) => c.code === 'S12')?.rate;
      expect(s12('2026-06-30')).toBe('12');
      expect(s12('2026-07-01')).toBe('6.5');
      expect(s12('2026-07-02')).toBe('6.5');
      const s25 = (day: string) => taxCodesOn(LOOKUP_SE, day).find((c) => c.code === 'S25')?.rate;
      expect(s25('2026-12-31')).toBe('25');
      expect(s25('2027-01-01')).toBe('24');
      expect(s25('2027-01-02')).toBe('24');
    });

    it('leaves out a code not valid yet, and takes it from its first day', () => {
      expect(typeof window).toBe(windowType);
      const has = (day: string, code: string) =>
        taxCodesOn(LOOKUP_SE, day).some((c) => c.code === code);
      expect(has('2027-06-30', 'RCP25')).toBe(false);
      expect(has('2027-07-01', 'RCP25')).toBe(true);
      expect(has('2027-12-31', 'E0')).toBe(false);
      expect(has('2028-01-01', 'E0')).toBe(true);
      expect(taxCodesOn(LOOKUP_SE, '1990-06-30')).toEqual([]);
    });

    it.each([
      ['sales', ['S25', 'S12', 'S6', 'K0', 'AE0', 'G0', 'O0', 'E0']],
      ['purchases', ['PS25', 'S25', 'S12', 'O0', 'RCP25']],
      [undefined, ['PS25', 'S25', 'S12', 'S6', 'K0', 'AE0', 'G0', 'O0', 'RCP25', 'E0']],
    ] as const)('appliesTo %s keeps its codes', (appliesTo, expected) => {
      expect(typeof window).toBe(windowType);
      expect(taxCodesOn(LOOKUP_SE, '2028-01-01', appliesTo).map((c) => c.code)).toEqual(expected);
    });

    it('rates every code of a provider engine 0, flagged providerRated', () => {
      expect(typeof window).toBe(windowType);
      const codes = taxCodesOn(LOOKUP_US, '1900-01-01');
      expect(codes.map((c) => [c.id, c.rate, c.providerRated, c.country])).toEqual([
        ['us:US_ST', '0', true, 'US'],
        ['us:US_EX', '0', true, 'US'],
        ['us:US_UT', '0', true, 'US'],
      ]);
      expect(codes[1]?.exemptionCode).toBe('RESALE');
      expect(taxCodesOn(LOOKUP_US, '2026-06-01', 'sales').map((c) => c.code)).toEqual([
        'US_ST',
        'US_EX',
      ]);
      expect(taxCodesOn(LOOKUP_US, '2026-06-01', 'purchases').map((c) => c.code)).toEqual([
        'US_UT',
      ]);
    });

    it('answers [] without a tax section and fresh objects on every call', () => {
      expect(typeof window).toBe(windowType);
      const bare = copyOf(LOOKUP_SE);
      delete bare.tax;
      expect(taxCodesOn(bare, '2026-06-01')).toEqual([]);
      const a = taxCodesOn(LOOKUP_SE, '2026-06-01');
      const b = taxCodesOn(LOOKUP_SE, '2026-06-01');
      expect(a).toEqual(b);
      expect(a[4]).not.toBe(b[4]);
      expect(a[4]?.exemptionText).not.toBe(b[4]?.exemptionText);
      (a[4]?.exemptionText as Record<string, string>).en = 'changed';
      expect(taxCodesOn(LOOKUP_SE, '2026-06-01')[4]?.exemptionText).toEqual({
        en: 'Intra-Community supply',
      });
    });
  });

  describe('findTaxCode', () => {
    it.each([
      ['K', 'se:K0'],
      ['AE', 'se:AE0'],
      ['G', 'se:G0'],
      ['O', 'se:O0'],
      ['S', 'se:S25'],
    ] as const)('finds the own sales code of category %s', (category, id) => {
      expect(typeof window).toBe(windowType);
      const code = findTaxCode(LOOKUP_SE, '2026-06-01')('SE', { category });
      expect(code?.id).toBe(id);
      expect(code?.country).toBe('SE');
    });

    it('answers null for an own category without a valid sales code, and finds it once valid', () => {
      expect(typeof window).toBe(windowType);
      expect(findTaxCode(LOOKUP_SE, '2027-12-31')('SE', { category: 'E' })).toBeNull();
      expect(findTaxCode(LOOKUP_SE, '2028-01-01')('SE', { category: 'E' })?.id).toBe('se:E0');
      expect(findTaxCode(LOOKUP_SE, '2026-06-01')('SE', { category: 'Z' })).toBeNull();
      // RCP25 (category AE, valid from 2027-07-01) applies to purchases only, so AE0 stays first
      expect(findTaxCode(LOOKUP_SE, '2027-07-01')('SE', { category: 'AE' })?.code).toBe('AE0');
    });

    it.each([
      ['standard', '2026-12-31', 'S25', '25'],
      ['standard', '2027-01-01', 'S25', '24'],
      ['standard', '2027-01-02', 'S25', '24'],
      ['reduced', '2026-06-30', 'S12', '12'],
      ['reduced', '2026-07-01', 'S12', '6.5'],
      ['reduced', '2026-07-02', 'S12', '6.5'],
      ['reduced2', '2026-07-01', 'S6', '6'],
    ] as const)(
      'finds the own category S code of rate class %s on %s',
      (rateClass, day, code, rate) => {
        expect(typeof window).toBe(windowType);
        const found = findTaxCode(LOOKUP_SE, day)('SE', { rateClass });
        expect(found && [found.code, found.category, found.rate]).toEqual([code, 'S', rate]);
      },
    );

    it('answers null for an own rate class only codes of other categories or purchases have', () => {
      expect(typeof window).toBe(windowType);
      const find = findTaxCode(LOOKUP_SE, '2026-06-01');
      expect(find('SE', { rateClass: 'zero' })).toBeNull();
      expect(find('SE', { rateClass: 'none' })).toBeNull();
      expect(find('SE', { rateClass: 'super_reduced' })).toBeNull();
    });

    it.each([
      ['DE', 'standard', '2026-12-31', 'OSS_DE_STD', '19'],
      ['DE', 'standard', '2027-01-01', 'OSS_DE_STD', '20'],
      ['DE', 'standard', '2027-01-02', 'OSS_DE_STD', '20'],
      ['DE', 'reduced', '2026-07-01', 'OSS_DE_RED', '7'],
      ['FR', 'reduced', '2026-06-30', 'OSS_FR_RED', '5.5'],
      ['FR', 'reduced', '2026-07-01', 'OSS_FR_RED', '5'],
      ['FR', 'reduced', '2026-07-02', 'OSS_FR_RED', '5'],
      ['FR', 'super_reduced', '2026-01-01', 'OSS_FR_SRED', '2.1'],
      ['FR', 'standard', '2026-01-01', 'OSS_FR_STD', '20'],
    ] as const)(
      'synthesizes the OSS code of %s %s on %s',
      (country, rateClass, day, code, rate) => {
        expect(typeof window).toBe(windowType);
        expect(findTaxCode(LOOKUP_SE, day)(country, { rateClass })).toEqual({
          id: `se:${code}`,
          code,
          category: 'S',
          rateClass,
          country,
          rate,
          packId: 'se',
          packVersion: '2026-11-02.1',
          providerRated: false,
        });
      },
    );

    it.each([
      ['FR', 'super_reduced', '2025-12-31', 'before the first foreign rate'],
      ['DE', 'standard', '2006-12-31', 'before the first foreign rate'],
      ['DE', 'super_reduced', '2026-07-01', 'a rate class the state lacks'],
      ['FR', 'parking', '2026-07-01', 'a rate class the state lacks'],
      ['IT', 'standard', '2026-07-01', 'a country without foreign rates'],
      ['US', 'standard', '2026-07-01', 'a country outside the layer'],
      ['se', 'standard', '2026-07-01', 'the own country in lower case'],
      ['', 'standard', '2026-07-01', 'an empty country'],
    ] as const)('answers null for %s %s on %s (%s)', (country, rateClass, day) => {
      expect(typeof window).toBe(windowType);
      expect(findTaxCode(LOOKUP_SE, day)(country, { rateClass })).toBeNull();
    });

    it('answers null by category for another country and for a malformed query', () => {
      expect(typeof window).toBe(windowType);
      const find = findTaxCode(LOOKUP_SE, '2026-07-01');
      expect(find('DE', { category: 'S' })).toBeNull();
      expect(find('DE', { category: 'K' })).toBeNull();
      const loose = find as (country: unknown, by: unknown) => unknown;
      expect(loose('SE', {})).toBeNull();
      expect(loose('SE', null)).toBeNull();
      expect(loose('DE', { rateClass: 'toString' })).toBeNull();
      expect(loose(null, { rateClass: 'standard' })).toBeNull();
      expect(loose('SE', { category: 'X' })).toBeNull();
    });

    it('synthesizes all seven rate classes, every code matching the tax-code shape', () => {
      expect(typeof window).toBe(windowType);
      const pack = copyOf(LOOKUP_SE);
      const tax = pack.tax as NonNullable<CountryPack['tax']>;
      tax.foreign = RATE_CLASSES.map((rateClass) => ({
        country: 'IT',
        rateClass,
        rates: [{ validFrom: '2020-01-01', rate: rateClass === 'zero' ? '0' : '10' }],
      }));
      const find = findTaxCode(pack, '2026-07-01');
      const codes = RATE_CLASSES.map((rateClass) => find('IT', { rateClass })?.code);
      expect(codes).toEqual([
        'OSS_IT_STD',
        'OSS_IT_RED',
        'OSS_IT_RED2',
        'OSS_IT_SRED',
        'OSS_IT_PARK',
        'OSS_IT_ZERO',
        'OSS_IT_NONE',
      ]);
      for (const code of codes) expect(code).toMatch(/^[A-Z0-9_]{1,12}$/);
    });

    it('a provider pack finds its own codes rated 0 and no foreign code', () => {
      expect(typeof window).toBe(windowType);
      const find = findTaxCode(LOOKUP_US, '2026-07-01');
      const st = find('US', { category: 'S' });
      expect(st && [st.id, st.rate, (st as { providerRated?: boolean }).providerRated]).toEqual([
        'us:US_ST',
        '0',
        true,
      ]);
      expect(find('US', { rateClass: 'standard' })?.code).toBe('US_ST');
      expect(find('US', { category: 'E' })?.code).toBe('US_EX');
      expect(find('CA', { rateClass: 'standard' })).toBeNull();
    });

    it('answers null without a tax section, and fresh objects on every call', () => {
      expect(typeof window).toBe(windowType);
      const bare = copyOf(LOOKUP_SE);
      delete bare.tax;
      expect(findTaxCode(bare, '2026-07-01')('SE', { category: 'S' })).toBeNull();
      expect(findTaxCode(bare, '2026-07-01')('DE', { rateClass: 'standard' })).toBeNull();
      const find = findTaxCode(LOOKUP_SE, '2026-07-01');
      expect(find('SE', { category: 'K' })).not.toBe(find('SE', { category: 'K' }));
      expect(find('DE', { rateClass: 'standard' })).not.toBe(find('DE', { rateClass: 'standard' }));
    });
  });

  describe('a malformed day', () => {
    for (const [fnName, fn] of DAY_FUNCTIONS) {
      it.each(MALFORMED_DAYS)(`${fnName} throws RangeError for %s`, (_name, day) => {
        expect(typeof window).toBe(windowType);
        expect(() => fn(day)).toThrow(RangeError);
      });
    }

    it('every function takes a leap day and the first and last day of a year', () => {
      expect(typeof window).toBe(windowType);
      for (const [, fn] of DAY_FUNCTIONS) {
        for (const day of ['2024-02-29', '2000-02-29', '2026-01-01', '2026-12-31']) {
          expect(() => fn(day)).not.toThrow();
        }
      }
    });
  });

  describe('nexusRule', () => {
    it.each([
      ['CA', '2019-03-31', null],
      ['CA', '2019-04-01', '2019-04-01'],
      ['CA', '2026-12-31', '2019-04-01'],
      ['CA', '2027-01-01', '2027-01-01'],
      ['CA', '2027-01-02', '2027-01-01'],
      ['NY', '2019-06-20', null],
      ['NY', '2019-06-21', '2019-06-21'],
      ['NY', '2026-06-30', '2019-06-21'],
      ['NY', '2026-07-01', '2026-07-01'],
      ['NY', '2026-07-02', '2026-07-01'],
      ['TX', '2019-10-01', '2019-10-01'],
      ['FL', '2026-07-01', null],
    ] as const)('the rule of %s on %s starts on %s', (region, day, validFrom) => {
      expect(typeof window).toBe(windowType);
      const rule = nexusRule(LOOKUP_US, region, day);
      expect(rule === null ? null : rule.validFrom).toBe(validFrom);
      if (rule !== null) expect(rule.region).toBe(region);
    });

    it('answers the whole rule as a fresh object, and null without nexus rules', () => {
      expect(typeof window).toBe(windowType);
      const rule = nexusRule(LOOKUP_US, 'NY', '2020-01-01');
      expect(rule).toEqual({
        region: 'NY',
        validFrom: '2019-06-21',
        salesThreshold: 50000000,
        transactionThreshold: 100,
        combine: 'and',
        period: 'previous_four_quarters',
        measure: 'gross',
      });
      expect(rule).not.toBe(LOOKUP_US.tax?.nexus?.[1]);
      expect(nexusRule(LOOKUP_SE, 'CA', '2026-07-01')).toBeNull();
      const bare = copyOf(LOOKUP_US);
      delete bare.tax;
      expect(nexusRule(bare, 'CA', '2026-07-01')).toBeNull();
    });
  });

  describe('reportOf', () => {
    it('finds a report by id and by kind, and answers null for neither', () => {
      expect(typeof window).toBe(windowType);
      expect(reportOf(LOOKUP_SE, 'se-vat')?.kind).toBe('tax_return');
      expect(reportOf(LOOKUP_SE, 'se-ecsl')?.kind).toBe('ec_sales_list');
      expect(reportOf(LOOKUP_SE, 'tax_return')?.id).toBe('se-vat');
      expect(reportOf(LOOKUP_SE, 'ec_sales_list')?.id).toBe('se-ecsl');
      expect(reportOf(LOOKUP_US, 'vendor_1099')?.id).toBe('us-1099-nec');
      expect(reportOf(LOOKUP_US, 'jurisdiction_summary')?.id).toBe('us-sales');
      expect(reportOf(LOOKUP_SE, 'vendor_1099')).toBeNull();
      expect(reportOf(LOOKUP_SE, 'nope')).toBeNull();
      expect(reportOf(LOOKUP_SE, '')).toBeNull();
    });

    it('an id wins over a kind, the first report of a kind wins, and the answer is a copy', () => {
      expect(typeof window).toBe(windowType);
      const pack = copyOf(LOOKUP_SE);
      pack.reports = [
        { id: 'first', kind: 'ec_sales_list', name: { en: 'First' } },
        { id: 'second', kind: 'ec_sales_list', name: { en: 'Second' } },
        {
          id: 'ec_sales_list',
          kind: 'jurisdiction_summary',
          name: { en: 'Odd' },
          periods: ['year'],
        },
      ];
      expect(reportOf(pack, 'ec_sales_list')?.kind).toBe('jurisdiction_summary');
      expect(reportOf(pack, 'jurisdiction_summary')?.id).toBe('ec_sales_list');
      pack.reports = pack.reports.slice(0, 2);
      expect(reportOf(pack, 'ec_sales_list')?.id).toBe('first');
      const report = reportOf(LOOKUP_SE, 'se-vat');
      expect(report).toEqual(LOOKUP_SE.reports?.[0]);
      expect(report).not.toBe(LOOKUP_SE.reports?.[0]);
      delete pack.reports;
      expect(reportOf(pack, 'first')).toBeNull();
    });
  });

  describe('form1099Threshold', () => {
    it.each([
      [2019, null],
      [2020, 60000],
      [2025, 60000],
      [2026, 200000],
      [2027, 200000],
      [9999, 200000],
    ])('the threshold of %s is %s', (year, amount) => {
      expect(typeof window).toBe(windowType);
      expect(form1099Threshold(LOOKUP_US, year)).toBe(amount);
    });

    it('takes the threshold valid on 31 December of the year', () => {
      expect(typeof window).toBe(windowType);
      const pack = copyOf(LOOKUP_US);
      const report = pack.reports?.[1];
      if (report?.kind !== 'vendor_1099') throw new Error('no 1099 report');
      report.thresholds = [
        { validFrom: '2020-01-01', amount: 60000 },
        { validFrom: '2026-12-31', amount: 200000 },
        { validFrom: '2027-01-01', amount: 300000 },
      ];
      expect(form1099Threshold(pack, 2025)).toBe(60000);
      expect(form1099Threshold(pack, 2026)).toBe(200000);
      expect(form1099Threshold(pack, 2027)).toBe(300000);
    });

    it.each([
      ['1899', 1899],
      ['10000', 10000],
      ['2026.5', 2026.5],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['a string', '2026'],
    ])('answers null for the year %s', (_name, year) => {
      expect(typeof window).toBe(windowType);
      expect(form1099Threshold(LOOKUP_US, year as number)).toBeNull();
    });

    it('answers null without a vendor_1099 report or without thresholds, and reads the first such report', () => {
      expect(typeof window).toBe(windowType);
      expect(form1099Threshold(LOOKUP_SE, 2026)).toBeNull();
      const pack = copyOf(LOOKUP_US);
      const report = pack.reports?.[1];
      if (report?.kind !== 'vendor_1099') throw new Error('no 1099 report');
      pack.reports?.push({
        ...report,
        id: 'later',
        thresholds: [{ validFrom: '2000-01-01', amount: 1 }],
      });
      expect(form1099Threshold(pack, 2019)).toBeNull();
      report.thresholds = [];
      expect(form1099Threshold(pack, 2026)).toBeNull();
      delete pack.reports;
      expect(form1099Threshold(pack, 2026)).toBeNull();
    });
  });

  describe('defaultsOf', () => {
    it('reads locale and fiscal year', () => {
      expect(typeof window).toBe(windowType);
      expect(defaultsOf(LOOKUP_SE)).toEqual({
        currency: 'SEK',
        timeZone: 'Europe/Stockholm',
        fiscalYearStartMonth: 7,
        locale: LOOKUP_SE.locale,
      });
      expect(defaultsOf(LOOKUP_SE).locale).not.toBe(LOOKUP_SE.locale);
      expect(defaultsOf(LOOKUP_US)).toEqual({
        currency: 'USD',
        timeZone: 'America/New_York',
        fiscalYearStartMonth: 1,
        locale: LOOKUP_US.locale,
      });
    });

    it('answers null and month 1 without the sections', () => {
      expect(typeof window).toBe(windowType);
      const pack = copyOf(LOOKUP_SE);
      delete pack.locale;
      delete pack.fiscalYear;
      expect(defaultsOf(pack)).toEqual({
        currency: null,
        timeZone: null,
        fiscalYearStartMonth: 1,
        locale: null,
      });
    });
  });

  describe('purity', () => {
    it('no lookup changes a frozen pack, and the answers do not change with repeated calls', () => {
      expect(typeof window).toBe(windowType);
      const se = deepFreeze(copyOf(LOOKUP_SE));
      const us = deepFreeze(copyOf(LOOKUP_US));
      const before = JSON.stringify([se, us]);
      const run = () => [
        rateOn(codeOf(se, 'S25'), '2027-01-01'),
        taxCodesOn(se, '2027-01-01'),
        taxCodesOn(us, '2027-01-01', 'sales'),
        findTaxCode(se, '2027-01-01')('SE', { category: 'K' }),
        findTaxCode(se, '2027-01-01')('FR', { rateClass: 'reduced' }),
        nexusRule(us, 'CA', '2027-01-01'),
        reportOf(us, 'vendor_1099'),
        form1099Threshold(us, 2026),
        defaultsOf(se),
      ];
      const first = run();
      expect(run()).toEqual(first);
      expect(JSON.stringify([se, us])).toBe(before);
    });
  });
}
