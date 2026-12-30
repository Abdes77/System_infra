// The pure document computation (step T15IS04a, Q15.63 and Q15.66) over the shipped `se` pack and
// plain rows: no database.
import { type CountryPack, packFor } from '@erp/country-packs';
import { fixtureRegistry } from '@erp/country-packs/testing';
import { describe, expect, it } from 'vitest';
import {
  type CreditedInvoice,
  computeInvoice,
  documentLanguage,
  exemptionTextOf,
  type InvoiceInput,
  type InvoiceLine,
  taxPointOf,
  vatQuestion,
} from '../../src/invoicing/compute.ts';
import { packContext, packEngine } from '../../src/invoicing/tax-engine.ts';

const answer = packFor('SE');
if (!answer.ok) throw new Error(`no pack: ${answer.reason}`);
const SE: CountryPack = answer.pack;
const DAY = '2026-06-15';

type Buyer = InvoiceInput['buyer'];
type Product = NonNullable<InvoiceLine['product']>;

const buyer = (over: Partial<Buyer> = {}): Buyer => ({
  country: 'SE',
  vatNumber: null,
  hidden: { country: false, vatNumber: false },
  ...over,
});
const german = (over: Partial<Buyer> = {}) =>
  buyer({ country: 'DE', vatNumber: 'DE123456789', ...over });

const line = (id: string, over: Partial<InvoiceLine> = {}): InvoiceLine => ({
  id,
  position: null,
  quantity: 2,
  unitPrice: 10_000,
  currency: 'SEK',
  discountPercent: null,
  supply: 'goods',
  place: 'supplier',
  taxCode: null,
  product: null,
  ...over,
});

const product = (over: Partial<Product> = {}): Product => ({
  taxCode: null,
  kind: null,
  hidden: { taxCode: false, kind: false },
  ...over,
});

const vat = { country: 'SE', scheme: 'vat' as const };
const oss = { country: 'SE', scheme: 'oss' as const };

function input(lines: InvoiceLine[], over: Partial<InvoiceInput> = {}): InvoiceInput {
  const header = over.header ?? { currency: null, issueDate: null, deliveryDate: null };
  return {
    kind: 'invoice',
    engine: packEngine,
    taxContext: packContext(SE, taxPointOf(header, DAY)),
    entity: { country: 'SE', baseCurrency: 'SEK', registrations: [vat], today: DAY },
    header,
    buyer: buyer(),
    vatValid: null,
    lines,
    ...over,
  };
}

const run = (lines: InvoiceLine[], over: Partial<InvoiceInput> = {}) =>
  computeInvoice(input(lines, over));

const noTotals = { netTotal: null, taxTotal: null, total: null, breakdown: [] };

/** What a posting of `over` would leave for a credit note to credit. */
async function posted(
  lines: InvoiceLine[],
  over: Partial<InvoiceInput> = {},
): Promise<CreditedInvoice> {
  const result = await run(lines, over);
  expect(result.issues).toEqual([]);
  // Stored rates may carry trailing zeros.
  return {
    lines: result.lines.map((l) => ({
      taxCode: l.taxCode as string,
      category: l.category as NonNullable<typeof l.category>,
      rate: Number(l.rate).toFixed(4),
    })),
    rows: result.breakdown.map((row) => ({
      ...row,
      rate: Number(row.rate).toFixed(4),
      taxableBase: row.taxable,
      taxBase: row.tax,
    })),
    earlier: [],
  };
}

const credit = (lines: InvoiceLine[], credited: CreditedInvoice, over = {}) =>
  run(lines, { kind: 'credit_note', credited, ...over });

describe('computeInvoice', () => {
  it('computes lines, rows and totals in line order', async () => {
    const result = await run([
      line('c', { quantity: 1, unitPrice: 2 }),
      line('b', { position: 2, taxCode: 'S12', discountPercent: 10 }),
      line('a', { position: 1, quantity: 3, unitPrice: 333 }),
    ]);
    expect(result).toEqual({
      currency: 'SEK',
      taxPoint: DAY,
      lines: [
        { id: 'a', net: 999, category: 'S', rate: '25', taxCode: 'S25', reason: 'domestic' },
        { id: 'b', net: 18_000, category: 'S', rate: '12', taxCode: 'S12', reason: 'domestic' },
        { id: 'c', net: 2, category: 'S', rate: '25', taxCode: 'S25', reason: 'domestic' },
      ],
      breakdown: [
        expect.objectContaining({ rate: '12', taxable: 18_000, tax: 2_160 }),
        expect.objectContaining({ rate: '25', taxable: 1_001, tax: 250 }),
      ],
      netTotal: 19_001,
      taxTotal: 2_410,
      total: 21_411,
      issues: [],
    });
  });

  it('takes the delivery date, else the issue date, else today as the tax point', async () => {
    const header = { currency: null, issueDate: '2026-06-02', deliveryDate: '2026-06-01' };
    expect(taxPointOf(header, DAY)).toBe('2026-06-01');
    expect(taxPointOf({ ...header, deliveryDate: null }, DAY)).toBe('2026-06-02');
    expect((await run([line('a')], { header })).taxPoint).toBe('2026-06-01');
  });

  it('throws for a tax context of another day than the tax point', async () => {
    const header = { currency: null, issueDate: '2026-06-02', deliveryDate: '2026-06-01' };
    const given = input([line('a')], { header, taxContext: packContext(SE, '2026-06-02') });
    await expect(computeInvoice(given)).rejects.toThrow(/tax point 2026-06-01/);
    const unchecked = { ...given, buyer: german() };
    expect(() => vatQuestion(unchecked)).toThrow(/tax point 2026-06-01/);
  });

  it('takes the header currency, else the base currency', async () => {
    const header = { currency: 'EUR', issueDate: null, deliveryDate: null };
    const result = await run([line('a', { currency: 'EUR' })], { header });
    expect(result).toMatchObject({ currency: 'EUR', total: 25_000, issues: [] });
  });

  const own: [string, Partial<InvoiceLine>][] = [
    ['required', { quantity: null }],
    ['required', { unitPrice: null, currency: null }],
    ['quantity_zero', { quantity: 0 }],
    ['currency_mix', { currency: 'EUR' }],
    ['unknown_tax_code', { taxCode: 'NOPE' }],
    ['buyer_vat_required', { taxCode: 'AE' }],
    ['too_precise', { quantity: 1.0000001 }],
    ['out_of_range', { discountPercent: 101 }],
  ];
  it.each(own)('says %s at the line and keeps the other net', async (code, over) => {
    const result = await run([line('a', over), line('b')]);
    expect(result).toMatchObject({ ...noTotals, issues: [{ path: 'lines.a', code }] });
    expect(result.lines).toEqual([
      { id: 'a', net: null, category: null, rate: null, taxCode: null, reason: null, issue: code },
      { id: 'b', net: 20_000, category: 'S', rate: '25', taxCode: 'S25', reason: 'domestic' },
    ]);
  });

  it('brings all issues back together in line order', async () => {
    const result = await run(
      [line('c', { taxCode: 'NOPE' }), line('b'), line('a', { quantity: null })],
      { buyer: buyer({ country: 'se' }) },
    );
    expect(result.issues).toEqual([
      { path: 'buyer_country', code: 'invalid_country' },
      { path: 'lines.a', code: 'required' },
      { path: 'lines.c', code: 'unknown_tax_code' },
    ]);
    expect(result).toMatchObject(noTotals);
    expect(result.lines[1]).toMatchObject({ id: 'b', net: 20_000, category: null });
  });

  it('keeps the arithmetic issue of a line when the buyer cannot be used', async () => {
    const result = await run([line('a', { taxCode: 'AE', quantity: 1.0000001 })], {
      buyer: buyer({ hidden: { country: true, vatNumber: false } }),
    });
    expect(result.issues).toEqual([
      { path: 'buyer_country', code: 'required' },
      { path: 'lines.a', code: 'too_precise' },
    ]);
  });

  it('takes no code that is no country for one outside the EU, whose buyer pays no VAT', async () => {
    // `EL` is the prefix of Greek VAT numbers; the others are old, no codes of a country, or nothing.
    for (const country of ['EL', 'UK', 'EU', 'SU', 'YU', 'AN', 'XX', 'ZZ', 'QQ', 'S', 'SWE']) {
      for (const vatNumber of [null, 'EL123456783']) {
        const result = await run([line('a')], { buyer: buyer({ country, vatNumber }) });
        expect(result, country).toMatchObject({
          ...noTotals,
          issues: [{ path: 'buyer_country', code: 'invalid_country' }],
        });
      }
    }
    // The controls: Greece is in the EU, and these are outside it.
    const greek = await run([line('a')], {
      buyer: buyer({ country: 'GR', vatNumber: 'EL123456783' }),
      vatValid: true,
    });
    expect(greek).toMatchObject({ issues: [], lines: [{ category: 'K' }] });
    for (const country of ['US', 'GB', 'NO', 'CH', 'AX', 'XK', 'TW', 'HK']) {
      const result = await run([line('a')], { buyer: buyer({ country }) });
      expect(result, country).toMatchObject({ issues: [], lines: [{ category: 'G', rate: '0' }] });
    }
    const irish = await run([line('a')], { buyer: buyer({ country: 'XI' }) });
    expect(irish.issues).toEqual([]);
  });

  it('takes the codes ISO 3166-1 only reserves: each is a place outside the VAT area of the EU', async () => {
    // Ascension, Clipperton, Sark, Diego Garcia, Ceuta and Melilla, the Canary Islands, Tristan da Cunha.
    for (const country of ['AC', 'CP', 'CQ', 'DG', 'EA', 'IC', 'TA']) {
      const result = await run([line('a')], { buyer: buyer({ country }) });
      expect(result, country).toMatchObject({ issues: [], lines: [{ category: 'G', rate: '0' }] });
    }
  });

  it('counts an empty buyer country as the seller country', async () => {
    for (const country of [null, '']) {
      const result = await run([line('a')], { buyer: buyer({ country }) });
      expect(result).toMatchObject({ total: 25_000, issues: [] });
    }
  });

  it('computes at home with a hidden VAT number and no country', async () => {
    const hidden = { country: false, vatNumber: true };
    const result = await run([line('a')], { buyer: buyer({ country: null, hidden }) });
    expect(result).toMatchObject({ total: 25_000, issues: [] });
  });

  it('goes by the country of the entity', async () => {
    const found = fixtureRegistry().packFor('XA');
    if (!found.ok) throw new Error(found.reason);
    const result = await run([line('a')], {
      taxContext: packContext(found.pack, DAY),
      entity: { country: 'XA', baseCurrency: 'SEK', registrations: [], today: DAY },
      buyer: buyer({ country: 'XA' }),
    });
    expect(result).toMatchObject({
      lines: [{ taxCode: 'S20', rate: '20', reason: 'domestic' }],
      taxTotal: 4_000,
      total: 24_000,
      issues: [],
    });
  });

  it('says no_lines for a document without lines', async () => {
    expect(await run([])).toMatchObject({
      ...noTotals,
      lines: [],
      issues: [{ path: 'lines', code: 'no_lines' }],
    });
  });

  it('takes a line code before the product code and that before the default', async () => {
    const s12 = product({ taxCode: 'S12' });
    const result = await run([
      line('a', { product: s12 }),
      line('b', { taxCode: 'S6', product: s12 }),
    ]);
    expect(result.lines.map((l) => [l.taxCode, l.rate])).toEqual([
      ['S12', '12'],
      ['S6', '6'],
    ]);
    expect(result.taxTotal).toBe(2_400 + 1_200);
  });

  it('refuses a hidden product code, whatever the product holds', async () => {
    const hidden = { taxCode: true, kind: false };
    const withValue = await run([line('a', { product: product({ taxCode: 'S12', hidden }) })]);
    const without = await run([line('a', { product: product({ hidden }) })]);
    expect(withValue).toEqual(without);
    expect(withValue.issues).toEqual([{ path: 'lines.a', code: 'tax_code_required' }]);
    const own = await run([line('a', { taxCode: 'S6', product: product({ hidden }) })]);
    expect(own).toMatchObject({ issues: [], lines: [{ taxCode: 'S6' }] });
  });

  const places = [
    ['the seller country', 'SE'],
    ['another member state', 'DE'],
    ['outside the EU', 'US'],
  ] as const;

  it.each(places)('answers a hidden VAT number the same way in %s', async (_name, country) => {
    const hidden = { country: false, vatNumber: true };
    const lines = [line('a'), line('b', { taxCode: 'AE' })];
    const withValue = input(lines, {
      buyer: buyer({ country, vatNumber: 'DE123456789', hidden }),
      vatValid: true,
    });
    const without = input(lines, { buyer: buyer({ country, hidden }) });
    const result = await computeInvoice(withValue);
    expect(result).toEqual(await computeInvoice(without));
    // Also while the number is unchecked: asking about it would tell that there is one.
    for (const given of [withValue, { ...withValue, vatValid: null }, without]) {
      expect(vatQuestion(given)).toBe(false);
    }
    expect(result).toMatchObject(noTotals);
    expect(result.issues).toEqual(
      country === 'SE'
        ? [{ path: 'lines.b', code: 'buyer_vat_required' }]
        : [{ path: 'buyer_vat_number', code: 'buyer_vat_required' }],
    );
  });

  it('computes at home with a hidden VAT number that no line needs', async () => {
    const hidden = { country: false, vatNumber: true };
    const result = await run([line('a')], { buyer: buyer({ vatNumber: 'SE1', hidden }) });
    expect(result).toMatchObject({ total: 25_000, issues: [] });
  });

  it.each(places)('answers a hidden country the same way for %s', async (_name, country) => {
    const hidden = { country: true, vatNumber: false };
    const vatNumber = 'DE123456789';
    const withValue = input([line('a')], {
      buyer: buyer({ country, vatNumber, hidden }),
      vatValid: true,
    });
    const without = input([line('a')], { buyer: buyer({ country: null, vatNumber, hidden }) });
    const result = await computeInvoice(withValue);
    expect(result).toEqual(await computeInvoice(without));
    for (const given of [withValue, { ...withValue, vatValid: null }, without]) {
      expect(vatQuestion(given)).toBe(false);
    }
    expect(result).toMatchObject({
      ...noTotals,
      lines: [{ id: 'a', net: 20_000, category: null, rate: null, taxCode: null }],
      issues: [{ path: 'buyer_country', code: 'required' }],
    });
  });

  it.each([
    ['goods', 'service'],
    ['services', 'goods'],
  ] as const)('refuses a line of %s for a product of kind %s', async (supply, kind) => {
    const result = await run([line('a', { supply, product: product({ kind }) })]);
    expect(result.issues).toEqual([{ path: 'lines.a', code: 'supply_mismatch' }]);
    const unread = product({ kind, hidden: { taxCode: false, kind: true } });
    for (const other of [unread, product()]) {
      expect((await run([line('a', { supply, product: other })])).issues).toEqual([]);
    }
  });

  it('refuses an invoice total below 0 and takes a discount line in a positive one', async () => {
    const discount = line('b', { quantity: 1, unitPrice: -5_000 });
    expect(await run([line('a'), discount])).toMatchObject({ total: 18_750, issues: [] });
    const nothing = line('b', { quantity: -2 });
    expect(await run([line('a'), nothing])).toMatchObject({ total: 0, issues: [] });
    const below = await run([line('a', { quantity: -2 }), discount]);
    expect(below).toMatchObject({
      total: -31_250,
      issues: [{ path: 'total', code: 'total_negative' }],
    });
  });

  it('says at total what stands against the amounts as a whole', async () => {
    const huge = { quantity: 1, unitPrice: Number.MAX_SAFE_INTEGER };
    expect(await run([line('a', huge), line('b', huge)])).toMatchObject({
      ...noTotals,
      issues: [{ path: 'total', code: 'out_of_range' }],
    });
    const later = {
      name: 'provider' as const,
      compute: async () => ({ ok: false as const, waiting: true as const, detail: 'later' }),
    };
    expect(await run([line('a')], { engine: later })).toMatchObject({
      ...noTotals,
      lines: [{ id: 'a', net: 20_000, category: null }],
      issues: [{ path: 'total', code: 'tax_waiting' }],
    });
    const unfit = await run([line('a', { quantity: 1.0000001 })], { engine: later });
    expect(unfit.issues).toEqual([{ path: 'lines.a', code: 'too_precise' }]);
  });

  it('refuses the line whose rate the tables cannot hold, and no other', async () => {
    const answers = (rate: string) => ({
      ...packEngine,
      compute: async (...given: Parameters<typeof packEngine.compute>) => {
        const answer = await packEngine.compute(...given);
        if (!answer.ok) return answer;
        const lines = answer.lines.map((l) => (l.lineId === 'b' ? { ...l, rate } : l));
        return { ...answer, lines };
      },
    });
    for (const rate of ['1000', '12.34567', '-5', '1e3', '']) {
      const answer = await run([line('a'), line('b')], { engine: answers(rate) });
      expect(answer, rate).toMatchObject({
        ...noTotals,
        breakdown: [],
        issues: [{ path: 'lines.b', code: 'out_of_range' }],
      });
      expect(
        answer.lines.map((l) => l.rate),
        rate,
      ).toEqual(['25', null]);
    }
    expect((await run([line('b')], { engine: answers('999.9999') })).issues).toEqual([]);
  });

  it('takes 1,000 lines and refuses 1,001', async () => {
    const lines = Array.from({ length: 1001 }, (_, i) => line(String(i).padStart(4, '0')));
    const most = await run(lines.slice(0, 1000));
    expect(most).toMatchObject({ netTotal: 20_000_000, issues: [] });
    expect(await run(lines)).toMatchObject({
      ...noTotals,
      lines: [],
      issues: [{ path: 'lines', code: 'too_many_lines' }],
    });
    expect(vatQuestion(input(lines, { buyer: german() }))).toBe(false);
  });

  it('does not change its input and answers the same input the same way', async () => {
    const lines = [line('b', { position: 2 }), line('a', { position: 1 })];
    const given = input(lines, { buyer: german(), vatValid: true });
    const snapshot = () => structuredClone({ ...given, engine: null, taxContext: null });
    const before = snapshot();
    const codes = structuredClone(given.taxContext.codes);
    const first = await computeInvoice(given);
    expect(await computeInvoice(given)).toEqual(first);
    expect(snapshot()).toEqual(before);
    expect(given.taxContext.codes).toEqual(codes);
  });
});

describe('vatQuestion', () => {
  it('asks only when an unchecked number decides a line', async () => {
    const unchecked = input([line('a')], { buyer: german() });
    expect(vatQuestion(unchecked)).toBe(true);
    expect((await computeInvoice(unchecked)).issues).toEqual([
      { path: 'lines.a', code: 'vat_number_unchecked' },
    ]);
    const later = [line('a', { taxCode: 'E' }), line('b')];
    expect(vatQuestion(input(later, { buyer: german() }))).toBe(true);
    expect(vatQuestion({ ...unchecked, vatValid: true })).toBe(false);
    expect(vatQuestion(input([line('a')]))).toBe(false);
    expect(vatQuestion({ ...unchecked, kind: 'credit_note' })).toBe(false);
  });
});

describe('computeInvoice of a credit note', () => {
  it('repeats an OSS sale although its code is not among the day codes', async () => {
    const entity = {
      country: 'SE',
      baseCurrency: 'SEK',
      registrations: [vat, oss],
      today: DAY,
    };
    const credited = await posted([line('a')], { entity, buyer: buyer({ country: 'DE' }) });
    expect(packContext(SE, DAY).codes.map((c) => c.code)).not.toContain('OSS_DE_STD');
    // Today's entity has no OSS registration and the buyer is not used.
    const result = await credit([line('c', { taxCode: 'OSS_DE_STD' })], credited);
    expect(result).toMatchObject({
      lines: [{ id: 'c', category: 'S', rate: '19', taxCode: 'OSS_DE_STD', reason: null }],
      netTotal: 20_000,
      taxTotal: 3_800,
      total: 23_800,
      complete: true,
      issues: [],
    });
  });

  it('repeats a reverse charge with no VAT check, exemption text and all', async () => {
    const over = { buyer: german(), vatValid: true };
    const credited = await posted([line('a', { supply: 'services' })], over);
    const result = await credit([line('c', { supply: 'services', taxCode: 'AE' })], credited, {
      buyer: german(),
      vatValid: null,
    });
    expect(result).toMatchObject({ taxTotal: 0, total: 20_000, complete: true, issues: [] });
    const [row] = result.breakdown;
    expect(row).toMatchObject({
      category: 'AE',
      exemptionCode: credited.rows[0]?.exemptionCode,
      exemptionText: credited.rows[0]?.exemptionText,
    });
    expect(row?.exemptionText).not.toBeNull();
    // As a tax row stores it: one text, repeated word for word.
    const text = 'Omvänd betalningsskyldighet';
    const read = { ...credited, rows: credited.rows.map((r) => ({ ...r, exemptionText: text })) };
    const again = await credit([line('c', { supply: 'services', taxCode: 'AE' })], read);
    expect(again.breakdown.map((r) => r.exemptionText)).toEqual([text]);
  });

  it('keeps the rate of the invoice after a rate change', async () => {
    const credited = await posted([line('a')]);
    const later = structuredClone(SE);
    const s25 = later.tax?.codes.find((c) => c.code === 'S25');
    s25?.rates?.push({ validFrom: '2026-07-01', rate: '30' });
    const header = { currency: null, issueDate: '2026-08-01', deliveryDate: null };
    const taxContext = packContext(later, '2026-08-01');
    expect((await run([line('a')], { header, taxContext })).taxTotal).toBe(6_000);
    // No code of its own: the default, which is on the invoice. The product's kind says nothing.
    const result = await credit([line('c', { product: product({ kind: 'service' }) })], credited, {
      header,
      taxContext,
    });
    expect(result).toMatchObject({ taxTotal: 5_000, total: 25_000, issues: [] });
  });

  it('keeps the decimals of a stored rate', async () => {
    const entity = { country: 'SE', baseCurrency: 'SEK', registrations: [vat, oss], today: DAY };
    const sold = line('a', { quantity: 3, unitPrice: 3_333 });
    const credited = await posted([sold], { entity, buyer: buyer({ country: 'FI' }) });
    expect(credited.rows).toMatchObject([{ rate: '25.5000', tax: 2_550 }]);
    // 3333 at 25.5 % is 849.915.
    const part = line('c', { taxCode: 'OSS_FI_STD', quantity: 1, unitPrice: 3_333 });
    expect(await credit([part], credited)).toMatchObject({
      lines: [{ rate: '25.5' }],
      taxTotal: 850,
      total: 4_183,
      complete: false,
      issues: [],
    });
  });

  it('gives each line and row the tax of its own code, after its discount', async () => {
    const credited = await posted([line('a'), line('b', { taxCode: 'S12' })]);
    const result = await credit(
      [line('c', { discountPercent: 10 }), line('d', { taxCode: 'S12' })],
      credited,
    );
    expect(result.lines.map((l) => [l.net, l.taxCode, l.rate])).toEqual([
      [18_000, 'S25', '25'],
      [20_000, 'S12', '12'],
    ]);
    expect(result.breakdown.map((r) => [r.taxCode, r.rate, r.taxable, r.tax])).toEqual([
      ['S12', '12', 20_000, 2_400],
      ['S25', '25', 18_000, 4_500],
    ]);
    expect(result).toMatchObject({ taxTotal: 6_900, total: 44_900, issues: [] });
    // A code that is not on the invoice is refused, also when the invoice has only one.
    const other = await credit([line('c', { taxCode: 'S12' })], await posted([line('a')]));
    expect(other.issues).toEqual([{ path: 'lines.c', code: 'unknown_tax_code' }]);
  });

  it('credits in parts to the last cent', async () => {
    // 3 × 0.99 at 25 %: tax 74.25 → 74; each third alone rounds to 25.
    const credited = await posted([line('a', { quantity: 3, unitPrice: 99 })]);
    expect(credited.rows[0]).toMatchObject({ taxable: 297, tax: 74 });
    const earlier: CreditedInvoice['earlier'][number][] = [];
    const taxes: number[] = [];
    for (let i = 0; i < 3; i++) {
      const part = await credit([line('c', { quantity: 1, unitPrice: 99 })], {
        ...credited,
        earlier,
      });
      expect(part.issues).toEqual([]);
      expect(part.complete).toBe(i === 2);
      const [row] = part.breakdown;
      taxes.push(part.taxTotal as number);
      earlier.push({
        category: 'S',
        // As stored: read as another rate, the invoice could be credited twice.
        rate: '25.0000',
        taxable: row?.taxable as number,
        tax: row?.tax as number,
        taxableBase: row?.taxableBase ?? (row?.taxable as number),
        taxBase: row?.taxBase ?? (row?.tax as number),
      });
    }
    expect(taxes).toEqual([25, 25, 24]);
    const more = await credit([line('c', { quantity: 1, unitPrice: 99 })], {
      ...credited,
      earlier,
    });
    expect(more).toMatchObject({
      ...noTotals,
      issues: [{ path: 'lines.c', code: 'credit_exceeds' }],
    });
    expect(more.complete).toBeUndefined();
  });

  it('puts the issue of a row at each of its lines', async () => {
    const credited = await posted([line('a'), line('b', { taxCode: 'S12' })]);
    const result = await credit(
      [line('c'), line('d', { taxCode: 'S12' }), line('e'), line('f', { taxCode: 'S6' })],
      credited,
    );
    expect(result.issues).toEqual([
      { path: 'lines.c', code: 'credit_exceeds' },
      { path: 'lines.e', code: 'credit_exceeds' },
      { path: 'lines.f', code: 'unknown_tax_code' },
    ]);
    expect(result.lines[1]).toMatchObject({ net: 20_000, rate: '12' });
  });

  it('adds amounts at the edge of the safe range to the cent, or says that it cannot', async () => {
    // Two rows of 65 trillion beside a discount: on the way to the sum they pass 2^53, where a number
    // holds no odd one.
    const at = (id: string, unitPrice: number, taxCode: string) =>
      line(id, { quantity: 1, unitPrice, taxCode });
    const big = 6_500_000_000_000_001;
    const sold = [at('a', big, 'S6'), at('b', big - 1, 'S12'), at('c', -big + 2, 'S25')];
    const invoice = await run(sold);
    expect(invoice).toMatchObject({ issues: [], netTotal: big + 1, total: 6_045_000_000_000_002 });
    const { netTotal, taxTotal, total } = invoice;
    expect(await credit(sold, await posted(sold))).toMatchObject({
      ...{ netTotal, taxTotal, total, issues: [] },
    });
    // A part whose net is past the range, though with its tax it is less than the invoice.
    const part = [
      at('a', 9_000_000_000_000_000, 'S6'),
      at('b', 4_000_000_000_000_000, 'Z'),
      at('c', -3_900_000_000_000_000, 'S25'),
    ];
    const rest = [at('d', 2_000_000_000_000_000, 'S12'), at('e', -2_200_000_000_000_000, 'E')];
    expect(await credit(part, await posted([...part, ...rest]))).toMatchObject({
      ...noTotals,
      issues: [{ path: 'total', code: 'out_of_range' }],
    });
  });

  it('refuses a credit that is not positive', async () => {
    const credited = await posted([line('a')]);
    const result = await credit([line('c', { quantity: -1 })], credited);
    expect(result.issues).toEqual([{ path: 'lines.c', code: 'credit_exceeds' }]);
    const zero = await credit([line('c'), line('d', { quantity: -2 })], credited);
    expect(zero.issues).toEqual([{ path: 'total', code: 'credit_not_positive' }]);
  });

  it('says at the header that a credit is above the invoice as a whole', async () => {
    const discount = line('b', { taxCode: 'S12', quantity: 1, unitPrice: -5_000 });
    // 10,000 at 25 % less 5,000 at 12 % is 6,900; the positive row alone is 12,500.
    const credited = await posted([line('a', { quantity: 1 }), discount]);
    const part = line('c', { quantity: 1 });
    const result = await credit([part], credited);
    expect(result).toMatchObject({
      ...noTotals,
      lines: [{ id: 'c', net: 10_000, category: 'S', rate: '25' }],
      issues: [{ path: 'total', code: 'credit_exceeds' }],
    });
    expect(result.lines[0]?.issue).toBeUndefined();
    // It stays beside the issue of another line.
    const more = await credit([part, line('d', { quantity: null })], credited);
    expect(more.issues).toEqual([
      { path: 'total', code: 'credit_exceeds' },
      { path: 'lines.d', code: 'required' },
    ]);
    // 2,500 less 600 of tax: the negative row keeps its sign.
    expect(await credit([part, line('d', discount)], credited)).toMatchObject({
      netTotal: 5_000,
      taxTotal: 1_900,
      total: 6_900,
      complete: true,
      issues: [],
    });
  });

  it('needs what it credits', async () => {
    const result = await run([line('a')], { kind: 'credit_note' });
    expect(result).toMatchObject({
      ...noTotals,
      lines: [{ id: 'a', net: 20_000, category: null }],
      issues: [{ path: 'credits', code: 'required' }],
    });
    const unfit = await run([line('a', { quantity: 1.0000001 })], { kind: 'credit_note' });
    expect(unfit.issues).toEqual([
      { path: 'credits', code: 'required' },
      { path: 'lines.a', code: 'too_precise' },
    ]);
  });
});

describe('the text of an exemption', () => {
  const text = { fi: 'Suomeksi', sv: 'På svenska', en: 'In English' };

  it('is in the language of the pack at home and for a buyer without a country, else English', () => {
    expect(documentLanguage(SE, 'SE', 'SE')).toBe('sv');
    expect(documentLanguage(SE, 'SE', null)).toBe('sv');
    expect(documentLanguage(SE, 'SE', '')).toBe('sv');
    expect(documentLanguage(SE, 'SE', 'FI')).toBe('en');
    expect(documentLanguage({}, 'SE', 'SE')).toBe('en');
  });

  it('is that language of the map, else English, else the first there is', () => {
    expect(exemptionTextOf(text, 'sv')).toBe('På svenska');
    expect(exemptionTextOf(text, 'en')).toBe('In English');
    expect(exemptionTextOf(text, 'de')).toBe('In English');
    expect(exemptionTextOf({ fi: 'Suomeksi', sv: 'x' }, 'de')).toBe('Suomeksi');
    expect(exemptionTextOf({}, 'sv')).toBeNull();
  });

  it('is repeated word for word when it is stored', () => {
    expect(exemptionTextOf('as printed', 'sv')).toBe('as printed');
    expect(exemptionTextOf(null, 'sv')).toBeNull();
  });
});

describe('a line whose supply hangs on a hidden kind', () => {
  const hidden = (over: Partial<Product>) =>
    line('a', {
      supply: null,
      product: product({ ...over, hidden: { taxCode: false, kind: true } }),
    });

  it('is neither goods nor services: supply_required, whatever the kind is', async () => {
    const answers = await Promise.all(
      ['goods', 'service', null].map((kind) =>
        run([hidden({ kind })], { buyer: german(), vatValid: true }),
      ),
    );
    expect(answers[0]?.issues).toEqual([{ path: 'lines.a', code: 'supply_required' }]);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it('is credited with the tax of the invoice all the same', async () => {
    const credited = await posted([line('a')]);
    const result = await credit([{ ...hidden({}), taxCode: 'S25' }], credited);
    expect(result).toMatchObject({ issues: [], total: 25_000 });
  });
});
