// The tax-engine seam (step T15IS05a, Q15.74). EU rules run on the shipped `se` pack: the fixture
// country `XA` is not an EU country for `@erp/tax`.
import { type CountryPack, packFor, taxCodesOn } from '@erp/country-packs';
import { fixtureRegistry } from '@erp/country-packs/testing';
import { ValidationError } from '@erp/db';
import { calculateDocument, type SaleTaxInput } from '@erp/tax';
import { afterEach, describe, expect, it } from 'vitest';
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
  servicePlace: 'supplier',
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
    expect(ctx.day).toBe(DAY);
    expect(ctx.codes).toEqual(taxCodesOn(SE, DAY, 'sales'));
    expect(ctx.codes.map((c) => c.code)).not.toContain('PEG25');
    expect(ctx.defaultCode).toBe('S25');
    expect(ctx.find('SE', { category: 'K' })?.code).toBe('K');
  });

  it('tax engine packContext takes the default of sales, not the one of purchases', async () => {
    const pack: CountryPack = structuredClone(SE);
    if (pack.tax) pack.tax.defaults = { ...pack.tax.defaults, sales: 'S12', purchases: 'S6' };
    const own = packContext(pack, DAY);
    expect(own.defaultCode).toBe('S12');
    expect(await good(doc([line('a')]), own)).toMatchObject({ taxTotal: 2_400, total: 22_400 });
  });

  it('tax engine throws for a context of another day than the tax point', async () => {
    const finn = { seller: oss, buyer: buyer({ country: 'FI' }) };
    const before = doc([line('a')], { ...finn, taxPoint: '2024-08-31' });
    const after = doc([line('a')], { ...finn, taxPoint: '2024-09-01' });
    const [august, september] = [packContext(SE, '2024-08-31'), packContext(SE, '2024-09-01')];
    await expect(compute(before, september)).rejects.toThrow(
      'tax context of 2024-09-01 for a document with tax point 2024-08-31',
    );
    await expect(compute(after, august)).rejects.toThrow(/tax point 2024-09-01/);
    expect(() => needsVatCheck(september, before)).toThrow(/tax point 2024-08-31/);
    expect((await good(before, august)).lines[0]?.rate).toBe('24');
    // One day apart in one month, and also with no line to rate.
    const next = packContext(SE, '2026-06-16');
    await expect(compute(doc([line('a')]), next)).rejects.toThrow(/tax point 2026-06-15/);
    await expect(compute(doc([]), next)).rejects.toThrow(/tax point 2026-06-15/);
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
      const want = { lineId: 'a', taxCode, category, rate, net: 20_000, reason };
      // Another country may put the thing in another class of rates: a person confirms it.
      const warned = reason === 'oss' ? { warnings: ['rate_class_from_other_country'] } : {};
      expect(result.lines).toEqual([{ ...want, ...warned }]);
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

describe('tax engine provider rates', () => {
  // The `0` of a provider's code is no rate: as one it would be a sale without tax.
  const rated: CountryPack = structuredClone(XU);
  if (rated.tax) rated.tax.regime = 'eu_vat';
  const context = packContext(rated, DAY);
  const sale = (country: string, over: Partial<Buyer>, lineOver: Partial<TaxDocLine>) =>
    doc([line('a', lineOver)], {
      seller: { country: 'XU', registrations: [] },
      buyer: buyer({ country, ...over }),
    });
  const refused = [{ lineId: 'a', code: 'regime_not_supported' }];

  it('tax engine refuses a chosen code that a provider rates', async () => {
    expect(context.codes.every((c) => c.providerRated && c.rate === '0')).toBe(true);
    expect(await issues(sale('XU', {}, {}), context)).toEqual(refused);
  });

  it('tax engine refuses a code that a provider rates when the rules find it', async () => {
    const abroad = sale('US', { vatNumber: 'US12345' }, { supply: 'services' });
    expect(context.find('XU', { category: 'O' })?.code).toBe('US_NT');
    expect(await issues(abroad, context)).toEqual(refused);
    // The code the line asks for is rated here; only the found one is not.
    const mixed = { ...ctx, find: context.find };
    expect(await issues(abroad, mixed)).toEqual(refused);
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
    expect(result.lines.map((l) => l.rate)).toEqual(['25', '12', '25']);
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

  it('tax engine gives a row no exemption that only some of its lines have', async () => {
    const e = ctx.codes.find((c) => c.code === 'E');
    if (!e?.exemptionText) throw new Error('no text of E');
    const { exemptionCode: _code, ...uncoded } = e;
    const reworded = { ...e.exemptionText, en: 'Another reason' };
    const turned = Object.fromEntries(Object.entries(e.exemptionText).reverse());
    expect(Object.keys(turned)).not.toEqual(Object.keys(e.exemptionText));
    const others = [
      { ...uncoded, id: 'se:E2', code: 'E2', exemptionText: reworded },
      { ...e, id: 'se:E3', code: 'E3', exemptionText: turned },
    ];
    const more = { ...ctx, codes: [...ctx.codes, ...others] };
    const rowOf = async (...codes: string[]) =>
      (await good(doc(codes.map((taxCode) => line(taxCode, { taxCode }))), more)).rows;
    expect(await rowOf('E', 'E2')).toMatchObject([{ exemptionCode: null, exemptionText: null }]);
    expect(await rowOf('E2', 'E')).toMatchObject([{ exemptionCode: null, exemptionText: null }]);
    // The same text with its languages in another order is the same text.
    const [same] = await rowOf('E', 'E3');
    expect(same).toMatchObject({ taxCode: null, exemptionCode: e.exemptionCode });
    expect(same?.exemptionText).toEqual(e.exemptionText);
    // A copy: the caller may change it without changing the code.
    expect(same?.exemptionText).not.toBe(e.exemptionText);
  });

  it('tax engine puts one rate written in two ways in one row', async () => {
    const s25 = ctx.codes.find((c) => c.code === 'S25');
    if (!s25) throw new Error('no S25');
    const codes = [...ctx.codes, { ...s25, id: 'se:T25', code: 'T25', rate: '25.00' }];
    const lines = [line('a', { taxCode: 'T25' }), line('b')];
    const result = await good(doc(lines), { ...ctx, codes });
    expect(result.lines.map((l) => [l.taxCode, l.rate])).toEqual([
      ['T25', '25'],
      ['S25', '25'],
    ]);
    expect(result.rows).toMatchObject([
      { rate: '25', taxCode: null, taxable: 40_000, tax: 10_000 },
    ]);
  });

  it('tax engine keeps the sign of totals below 0', async () => {
    const result = await good(doc([line('a', { quantity: -1, unitPrice: 1_002 })]));
    // -1002 at 25 % is -250.5: half goes away from zero.
    expect(result).toMatchObject({ netTotal: -1_002, taxTotal: -251, total: -1_253 });
  });

  it('tax engine keeps rows of one rate and two categories apart', async () => {
    const result = await good(doc([line('a', { taxCode: 'Z' }), line('b', { taxCode: 'E' })]));
    expect(result.rows.map((r) => [r.category, r.rate, r.taxCode, r.exemptionCode])).toEqual([
      ['E', '0', 'E', 'VATEX-EU-132'],
      ['Z', '0', 'Z', null],
    ]);
  });

  it('tax engine keeps the decimals of a rate', async () => {
    const lines = [
      line('a', { quantity: 3, unitPrice: 3_333 }),
      line('b', { taxCode: 'S12', quantity: 1, unitPrice: 1_000 }),
    ];
    const result = await good(doc(lines, { seller: oss, buyer: buyer({ country: 'FI' }) }));
    expect(result.lines.map((l) => [l.taxCode, l.rate, l.net])).toEqual([
      ['OSS_FI_STD', '25.5', 9_999],
      ['OSS_FI_RED', '13.5', 1_000],
    ]);
    // 9999 at 25.5 % is 2549.745.
    expect(result.rows.map((r) => [r.rate, r.taxable, r.tax])).toEqual([
      ['13.5', 1_000, 135],
      ['25.5', 9_999, 2_550],
    ]);
    expect(result).toMatchObject({ netTotal: 10_999, taxTotal: 2_685, total: 13_684 });
  });

  it('tax engine keeps the sign of a negative line and a negative row', async () => {
    const lines = [
      line('a', { quantity: 2, unitPrice: 10_001 }),
      line('b', { quantity: -1, unitPrice: 3_335 }),
      line('c', { taxCode: 'S12', quantity: -1, unitPrice: 1_004 }),
    ];
    const result = await good(doc(lines));
    expect(result.lines.map((l) => l.net)).toEqual([20_002, -3_335, -1_004]);
    // -1004 at 12 % is -120.48; 16667 at 25 % is 4166.75.
    expect(result.rows.map((r) => [r.rate, r.taxable, r.tax])).toEqual([
      ['12', -1_004, -120],
      ['25', 16_667, 4_167],
    ]);
    expect(result).toMatchObject({ netTotal: 15_663, taxTotal: 4_047, total: 19_710 });
    expect(result.rows.reduce((sum, r) => sum + r.tax, 0)).toBe(result.taxTotal);
  });

  it('tax engine lets a VAT registration in the state of the buyer change nothing', async () => {
    // Only a one-stop-shop registration does (docs/DECISIONS.md, T15TS06).
    const seller = {
      country: 'SE',
      registrations: [
        { country: 'SE', scheme: 'vat' as const },
        { country: 'DE', scheme: 'vat' as const },
      ],
    };
    const result = await good(doc([line('a')], { seller, buyer: buyer({ country: 'DE' }) }));
    expect(result.lines[0]).toMatchObject({ taxCode: 'S25', rate: '25', reason: 'domestic' });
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

  it('tax engine takes a rate change of another member state on its day', async () => {
    const finn = (day: string) =>
      good(
        doc([line('a')], { taxPoint: day, seller: oss, buyer: buyer({ country: 'FI' }) }),
        packContext(SE, day),
      );
    const [august, september] = [await finn('2024-08-31'), await finn('2024-09-01')];
    expect([august.lines[0]?.rate, august.taxTotal]).toEqual(['24', 4_800]);
    expect([september.lines[0]?.rate, september.taxTotal]).toEqual(['25.5', 5_100]);
  });
});

describe('tax engine vat check', () => {
  it('tax engine asks for a check when an unchecked number stops a line', () => {
    expect(needsVatCheck(ctx, doc([line('a')], { buyer: german({ vatValid: null }) }))).toBe(true);
  });

  it('tax engine asks for a check also when other lines need none or are refused', () => {
    const lines = [line('a', { taxCode: 'NOPE' }), line('b', { taxCode: 'E' }), line('c')];
    const d = doc(lines, { buyer: german({ vatValid: null }) });
    expect(needsVatCheck(ctx, d)).toBe(true);
    expect(needsVatCheck(ctx, { ...d, lines: lines.slice(0, 2) })).toBe(false);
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
