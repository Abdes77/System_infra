// The tax-engine seam (step T15IS05a, Q15.74). EU rules run on the shipped `se` pack: the fixture
// country `XA` is not an EU country for `@erp/tax`.
import { type CountryPack, packFor, taxCodesOn } from '@erp/country-packs';
import { fixtureRegistry } from '@erp/country-packs/testing';
import { ValidationError } from '@erp/db';
import { calculateDocument, type SaleTaxInput } from '@erp/tax';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  defineTaxEngine,
  needsVatCheck,
  packContext,
  packEngine,
  type TaxContext,
  type TaxDoc,
  type TaxDocLine,
  type TaxEngine,
  taxEngineFor,
  useTaxEnginesForTests,
} from '../../src/invoicing/tax-engine.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

function packOf(answer: ReturnType<typeof packFor>): CountryPack {
  if (!answer.ok) throw new Error(`no pack: ${answer.reason}`);
  return answer.pack;
}

const SE = packOf(packFor('SE'));
const XA = packOf(fixtureRegistry().packFor('XA'));
const XU = packOf(fixtureRegistry().packFor('XU'));
const DAY = '2026-06-15';

type Buyer = SaleTaxInput['buyer'];

const buyer = (over: Partial<Buyer> = {}): Buyer => ({
  country: 'SE',
  region: null,
  postalCode: null,
  vatNumber: null,
  vatValid: null,
  ...over,
});
const german = (over: Partial<Buyer> = {}) =>
  buyer({ country: 'DE', vatNumber: 'DE123456789', vatValid: true, ...over });

const line = (lineId: string, over: Partial<TaxDocLine> = {}): TaxDocLine => ({
  lineId,
  taxCode: null,
  quantity: 2,
  unitPrice: 10_000,
  discountPercent: null,
  supply: 'goods',
  taxClass: null,
  ...over,
});

const doc = (lines: TaxDocLine[], over: Partial<TaxDoc> = {}): TaxDoc => ({
  taxPoint: DAY,
  seller: { country: 'SE', registrations: [{ country: 'SE', scheme: 'vat' }] },
  buyer: buyer(),
  lines,
  ...over,
});

const ctx = packContext(SE, DAY);
const compute = (d: TaxDoc, c: TaxContext = ctx) => packEngine.compute(c, d, { quote: false });

async function good(d: TaxDoc, c: TaxContext = ctx) {
  const result = await compute(d, c);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result;
}

async function issues(d: TaxDoc, c: TaxContext = ctx) {
  const result = await compute(d, c);
  if (result.ok || !('issues' in result)) throw new Error(JSON.stringify(result));
  return result.issues;
}

const oss = {
  country: 'SE',
  registrations: [
    { country: 'SE', scheme: 'vat' as const },
    { country: 'SE', scheme: 'oss' as const },
  ],
};

describe('tax engine context', () => {
  it('tax engine packContext holds the sales codes of the day and the default', () => {
    expect(ctx.codes).toEqual(taxCodesOn(SE, DAY, 'sales'));
    expect(ctx.codes.map((c) => c.code)).not.toContain('PEG25');
    expect(ctx.defaultCode).toBe('S25');
    expect(ctx.find('SE', { category: 'K' })?.code).toBe('K');
  });
});

describe('tax engine reasons', () => {
  const cases: [string, Partial<TaxDoc>, Partial<TaxDocLine>, string, string, string][] = [
    ['chosen', {}, { taxCode: 'E' }, 'E', '0', 'E'],
    ['domestic', {}, {}, 'S25', '25', 'S'],
    ['intra_eu_goods', { buyer: german() }, {}, 'K', '0', 'K'],
    ['reverse_charge', { buyer: german() }, { supply: 'services' }, 'AE', '0', 'AE'],
    ['oss', { seller: oss, buyer: buyer({ country: 'DE' }) }, {}, 'OSS_DE_STD', '19', 'S'],
    ['export', { buyer: buyer({ country: 'US' }) }, {}, 'G', '0', 'G'],
    [
      'outside_scope',
      { buyer: buyer({ country: 'US', vatNumber: 'US12345' }) },
      { supply: 'services' },
      'O',
      '0',
      'O',
    ],
  ];
  it.each(cases)(
    'tax engine reason %s',
    async (reason, over, lineOver, taxCode, rate, category) => {
      const result = await good(doc([line('a', lineOver)], over));
      expect(result.lines).toEqual([{ lineId: 'a', taxCode, category, rate, net: 20_000, reason }]);
      const direct = calculateDocument([
        { quantity: 2, unitPrice: 10_000, category: result.lines[0]?.category ?? 'S', rate },
      ]);
      expect(result.rows).toMatchObject(direct.breakdown);
      expect(result.rows[0]?.taxCode).toBe(taxCode);
      expect(result).toMatchObject({
        netTotal: direct.netTotal,
        taxTotal: direct.taxTotal,
        total: direct.total,
      });
    },
  );
});

describe('tax engine issues', () => {
  const noExport: CountryPack = structuredClone(SE);
  if (noExport.tax) noExport.tax.codes = noExport.tax.codes.filter((c) => c.code !== 'G');

  const cases: [string, Partial<TaxDoc>, Partial<TaxDocLine>, TaxContext][] = [
    ['buyer_vat_required', {}, { taxCode: 'AE' }, ctx],
    ['vat_number_unchecked', { buyer: german({ vatValid: null }) }, {}, ctx],
    ['vat_number_invalid', { buyer: german({ vatValid: false }) }, {}, ctx],
    // Germany has no second reduced rate in the one-stop-shop table.
    [
      'no_code_for_country',
      { seller: oss, buyer: buyer({ country: 'DE' }) },
      { taxCode: 'S6' },
      ctx,
    ],
    ['no_code_for_category', { buyer: buyer({ country: 'US' }) }, {}, packContext(noExport, DAY)],
    ['unknown_tax_code', {}, { taxCode: 'PEG25' }, ctx],
    ['too_precise', {}, { quantity: 1.0000001 }, ctx],
    ['out_of_range', {}, { discountPercent: 101 }, ctx],
  ];
  it.each(cases)('tax engine issue %s', async (code, over, lineOver, context) => {
    expect(await issues(doc([line('a', lineOver)], over), context)).toEqual([
      { lineId: 'a', code },
    ]);
  });

  it('tax engine refuses every bad line together and totals none of them', async () => {
    const result = await compute(
      doc([line('a', { taxCode: 'NOPE' }), line('b'), line('c', { quantity: Number.NaN })]),
    );
    expect(result).toEqual({
      ok: false,
      issues: [
        { lineId: 'a', code: 'unknown_tax_code' },
        { lineId: 'c', code: 'out_of_range' },
      ],
    });
  });

  it('tax engine has no default code to fall back on', async () => {
    expect(await issues(doc([line('a')]), { ...ctx, defaultCode: null })).toEqual([
      { lineId: 'a', code: 'unknown_tax_code' },
    ]);
  });

  it('tax engine reports a total that is too large at no line', async () => {
    const big = { quantity: 1, unitPrice: Number.MAX_SAFE_INTEGER };
    expect(await issues(doc([line('a', big), line('b', big)]))).toEqual([
      { lineId: null, code: 'out_of_range' },
    ]);
  });

  it('tax engine refuses a document with no lines', async () => {
    expect(await issues(doc([]))).toEqual([{ lineId: null, code: 'empty' }]);
  });

  it('tax engine refuses a seller of the US regime: only the provider can tax it', async () => {
    const us: CountryPack = structuredClone(SE);
    if (us.tax) us.tax.regime = 'us_sales_tax';
    const d = doc([line('a')], {
      seller: { country: 'US', registrations: [] },
      buyer: buyer({ country: 'CA' }),
    });
    expect(await issues(d, packContext(us, DAY))).toEqual([
      { lineId: 'a', code: 'regime_not_supported' },
    ]);
  });
});

describe('tax engine rows', () => {
  it('tax engine adds up two rates as calculateDocument does', async () => {
    const lines = [
      line('a', { quantity: 3, unitPrice: 333 }),
      line('b', { taxCode: 'S12', discountPercent: 10 }),
      line('c', { quantity: 1, unitPrice: 2 }),
    ];
    const result = await good(doc(lines));
    const direct = calculateDocument([
      { quantity: 3, unitPrice: 333, category: 'S', rate: '25' },
      { quantity: 2, unitPrice: 10_000, discountPercent: 10, category: 'S', rate: '12' },
      { quantity: 1, unitPrice: 2, category: 'S', rate: '25' },
    ]);
    expect(result.rows).toEqual(
      direct.breakdown.map((row) => ({
        ...row,
        taxCode: row.rate === '25' ? 'S25' : 'S12',
        exemptionCode: null,
        exemptionText: null,
      })),
    );
    expect(result.lines.map((l) => l.net)).toEqual(direct.lines.map((l) => l.net));
    expect(result).toMatchObject({ netTotal: 19_001, taxTotal: 2_410, total: 21_411 });
  });

  it('tax engine gives a row of two codes no code and keeps each line its own', async () => {
    // `Z` and a second zero code of category `Z`: one row for both.
    const two = { ...ctx, codes: [...ctx.codes] };
    const z = two.codes.find((c) => c.code === 'Z');
    if (!z) throw new Error('no Z');
    two.codes.push({ ...z, id: 'se:Z2', code: 'Z2' });
    const result = await good(
      doc([line('a', { taxCode: 'Z' }), line('b', { taxCode: 'Z2' })]),
      two,
    );
    expect(result.rows).toEqual([
      {
        category: 'Z',
        rate: '0',
        taxCode: null,
        taxable: 40_000,
        tax: 0,
        exemptionCode: null,
        exemptionText: null,
      },
    ]);
    expect(result.lines.map((l) => l.taxCode)).toEqual(['Z', 'Z2']);
  });

  it('tax engine carries the exemption of a row only when its lines agree', async () => {
    const e = ctx.codes.find((c) => c.code === 'E');
    if (!e) throw new Error('no E');
    const one = await good(doc([line('a', { taxCode: 'E' })]));
    expect(one.rows[0]).toMatchObject({
      exemptionCode: 'VATEX-EU-132',
      exemptionText: e.exemptionText,
    });
    const other = { ...e, id: 'se:E2', code: 'E2', exemptionCode: 'VATEX-EU-79-C' };
    const two = { ...ctx, codes: [...ctx.codes, other] };
    const mixed = await good(doc([line('a', { taxCode: 'E' }), line('b', { taxCode: 'E2' })]), two);
    expect(mixed.rows[0]).toMatchObject({
      taxCode: null,
      exemptionCode: null,
      exemptionText: e.exemptionText,
    });
  });

  it('tax engine takes the default code for a line without one', async () => {
    const result = await good(doc([line('a', { taxCode: null })]));
    expect(result.lines[0]?.taxCode).toBe('S25');
  });

  it('tax engine does not change its input', async () => {
    const d = doc([line('a'), line('b', { taxCode: 'E' })], { seller: oss, buyer: german() });
    const c = packContext(SE, DAY);
    const before = structuredClone({ d, codes: c.codes });
    await good(d, c);
    needsVatCheck(c, d);
    expect({ d, codes: c.codes }).toEqual(before);
  });

  it('tax engine takes a rate change on the day of the tax point', async () => {
    const xa = (day: string) =>
      good(
        doc([line('a', { taxCode: 'S20' })], {
          taxPoint: day,
          seller: { country: 'XA', registrations: [] },
          buyer: buyer({ country: 'XA' }),
        }),
        packContext(XA, day),
      );
    expect((await xa('2026-12-31')).lines[0]?.rate).toBe('20');
    expect((await xa('2026-12-31')).taxTotal).toBe(4_000);
    expect((await xa('2027-01-01')).lines[0]?.rate).toBe('21');
    expect((await xa('2027-01-01')).taxTotal).toBe(4_200);
  });
});

describe('tax engine vat check', () => {
  it('tax engine asks for a check when an unchecked number stops a line', () => {
    expect(needsVatCheck(ctx, doc([line('a')], { buyer: german({ vatValid: null }) }))).toBe(true);
  });

  it('tax engine asks for no check when none would help', () => {
    expect(needsVatCheck(ctx, doc([line('a')], { buyer: german() }))).toBe(false);
    expect(needsVatCheck(ctx, doc([line('a')], { buyer: german({ vatValid: false }) }))).toBe(
      false,
    );
    expect(needsVatCheck(ctx, doc([line('a')]))).toBe(false);
  });
});

describe('tax engine registry', () => {
  let undo: (() => void) | undefined;
  afterEach(() => {
    undo?.();
    undo = undefined;
  });

  const refusal = (pack: CountryPack) => {
    try {
      taxEngineFor(pack);
    } catch (error) {
      if (error instanceof ValidationError) return error.issues;
      throw error;
    }
    return null;
  };
  const missing = [{ path: 'legalEntityId', code: 'tax_engine_missing' }];

  it('tax engine answers the pack engine for a pack that names it', () => {
    expect(taxEngineFor(SE)).toBe(packEngine);
    expect(taxEngineFor(XA)).toBe(packEngine);
  });

  it('tax engine is missing for a provider pack and for a pack without tax', () => {
    expect(refusal(XU)).toEqual(missing);
    const { tax: _tax, ...bare } = SE;
    expect(refusal(bare)).toEqual(missing);
  });

  it('tax engine cannot be defined twice', () => {
    expect(() => defineTaxEngine('pack', packEngine)).toThrow(/already defined/);
  });

  it('tax engine list is replaced for a test and put back', () => {
    const provider: TaxEngine = {
      name: 'provider',
      compute: async () => ({ ok: false, waiting: true, detail: 'later' }),
    };
    undo = useTaxEnginesForTests([provider]);
    expect(taxEngineFor(XU)).toBe(provider);
    expect(refusal(SE)).toEqual(missing);
    undo();
    expect(taxEngineFor(SE)).toBe(packEngine);
    expect(refusal(XU)).toEqual(missing);
  });
});
