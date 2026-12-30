// One walk over what the invoicing foundation offers before any invoice exists (step T15IS16a):
// the CRM template, a legal entity, its settings, companies and products, all written and read
// through the API, then the pure computation over the shipped `se` pack with what the API
// answered. What an invoice, its registrations and its number will bring is given as plain values;
// nothing is planted in the database.
import { type CountryPack, packFor } from '@erp/country-packs';
import { purgeTenant } from '@erp/db/testing';
import { ocrOk } from '@erp/einvoice';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { baseAmounts } from '../../src/invoicing/amounts.ts';
import {
  type ComputedInvoice,
  type CreditedInvoice,
  computeInvoice,
  type InvoiceInput,
  type InvoiceLine,
  taxPointOf,
  vatQuestion,
} from '../../src/invoicing/compute.ts';
import type { InvoicingSettings } from '../../src/invoicing/settings.ts';
import { packContext, taxEngineFor } from '../../src/invoicing/tax-engine.ts';
import { dueDate, paymentReference, supplyOf } from '../../src/invoicing/terms.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from '../procedures/support.ts';

const PRODUCT = objectOf('record_type', 'product').id;
const P = {
  name: objectOf('field', 'name', PRODUCT).id,
  code: objectOf('field', 'code', PRODUCT).id,
  price: objectOf('field', 'unit_price', PRODUCT).id,
  unit: objectOf('field', 'unit', PRODUCT).id,
  taxCode: objectOf('field', 'tax_code', PRODUCT).id,
  kind: objectOf('field', 'kind', PRODUCT).id,
  active: objectOf('field', 'active', PRODUCT).id,
} as const;
const C = {
  name: objectOf('field', 'name', COMPANY).id,
  vatNumber: objectOf('field', 'vat_number', COMPANY).id,
  registrationNumber: objectOf('field', 'registration_number', COMPANY).id,
  country: objectOf('field', 'country', COMPANY).id,
  address: objectOf('field', 'billing_address', COMPANY).id,
  email: objectOf('field', 'billing_email', COMPANY).id,
  peppolId: objectOf('field', 'peppol_id', COMPANY).id,
  terms: objectOf('field', 'payment_terms_days', COMPANY).id,
} as const;

const DAY = '2026-06-15';
/** SEK for one EUR. At this rate the parts of every tax row, each converted for itself, miss the whole. */
const RATE = '11.2485';

interface Row {
  id: string;
  values: Record<string, unknown>;
}
interface Entity {
  id: string;
  country: string;
  baseCurrency: string;
}

const COMPANIES = {
  german: {
    [C.name]: 'Hafen Handel GmbH',
    [C.country]: 'DE',
    [C.vatNumber]: 'DE123456789',
    [C.registrationNumber]: 'HRB 12345',
    [C.address]: 'Hafenstrasse 1\n20457 Hamburg',
    [C.email]: 'rechnung@example.test',
    [C.peppolId]: '9930:de123456789',
    [C.terms]: 30,
  },
  swedish: {
    [C.name]: 'Hamnhandel AB',
    [C.country]: 'SE',
    [C.vatNumber]: 'SE556000475401',
  },
};
/** Prices whose tax in parts, each part rounded for itself, misses the tax of the whole. */
const PRODUCTS = {
  bolt: { price: 99, unit: 'C62', taxCode: 'S25', kind: 'goods' },
  bread: { price: 1023, unit: 'KGM', taxCode: 'S12', kind: 'goods' },
  advice: { price: 125_000, unit: 'HUR', taxCode: 'S25', kind: 'service' },
} as const;
type ProductKey = keyof typeof PRODUCTS;

let ws: Workspace;
let entity: Entity;
let settings: InvoicingSettings;
const companies = {} as Record<keyof typeof COMPANIES, Row>;
const products = {} as Record<ProductKey, Row>;
let pack: CountryPack;

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'invoicing.core': true, 'money.entities': true });
  const app = testApp();
  const ok = async <T>(m: Member, procedure: string, input: unknown): Promise<T> => {
    const res = await answer<T>(app.as(m.session, ws.host).call(procedure, input));
    expect(res.status, `${m.role} ${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  };
  const { admin, sales } = ws.members;

  const made = await ok<Entity>(admin, 'money.entities.create', {
    code: 'SE1',
    name: 'Nordic AB',
    baseCurrency: 'SEK',
    country: 'SE',
    vatNumber: 'SE556000475401',
  });
  const list = await ok<{ entities: Entity[] }>(admin, 'money.entities.list', undefined);
  entity = list.entities.find((e) => e.id === made.id) as Entity;
  await ok(admin, 'invoicing.settings.set', {
    legalEntityId: entity.id,
    patch: {
      paymentTermsDays: 14,
      ocr: true,
      accounts: [{ kind: 'bankgiro', account: '5050-1055' }],
    },
  });
  // Read back as the member who sells: what they are answered is what a draft is made from.
  settings = await ok(sales, 'invoicing.settings.get', { legalEntityId: entity.id });

  for (const key of Object.keys(COMPANIES) as (keyof typeof COMPANIES)[]) {
    const { id } = await ok<Row>(sales, 'records.create', {
      typeId: COMPANY,
      values: COMPANIES[key],
    });
    companies[key] = await ok<Row>(sales, 'records.get', { typeId: COMPANY, id });
  }
  for (const key of Object.keys(PRODUCTS) as ProductKey[]) {
    const { price, unit, taxCode, kind } = PRODUCTS[key];
    const { id } = await ok<Row>(admin, 'records.create', {
      typeId: PRODUCT,
      values: {
        [P.name]: `The ${key}`,
        [P.code]: key,
        [P.price]: { amount: price, currency: 'EUR' },
        [P.unit]: unit,
        [P.taxCode]: taxCode,
        [P.kind]: kind,
        [P.active]: true,
      },
    });
    products[key] = await ok<Row>(sales, 'records.get', { typeId: PRODUCT, id });
  }

  const found = packFor(entity.country);
  if (!found.ok) throw new Error(`no pack: ${found.reason}`);
  pack = found.pack;
}, 120_000);
afterAll(async () => {
  if (ws) await purgeTenant(ws.tenantId);
});

const textOf = (row: Row, field: string) => (row.values[field] as string | undefined) ?? null;

/** A line of a product, every value but the quantity, the discount and the code from the API. */
function lineOf(
  key: ProductKey,
  position: number,
  over: { quantity: number; discountPercent?: number; taxCode?: string | null },
): InvoiceLine {
  const row = products[key];
  const price = row.values[P.price] as { amount: number; currency: string };
  const kind = textOf(row, P.kind);
  return {
    id: key,
    position,
    quantity: over.quantity,
    unitPrice: price.amount,
    currency: price.currency,
    discountPercent: over.discountPercent ?? null,
    supply: supplyOf(kind) as 'goods' | 'services',
    place: 'supplier',
    taxCode: over.taxCode === undefined ? textOf(row, P.taxCode) : over.taxCode,
    product: {
      taxCode: textOf(row, P.taxCode),
      kind,
      hidden: { taxCode: false, kind: false },
    },
  };
}

/** The line of the bread has no code of its own, so its product decides. */
const wholeLines = () => [
  lineOf('bolt', 1, { quantity: 3 }),
  lineOf('bread', 2, { quantity: 3, taxCode: null }),
  lineOf('advice', 3, { quantity: 2, discountPercent: 10 }),
];

function inputFor(
  company: Row,
  lines: InvoiceLine[],
  over: Partial<InvoiceInput> = {},
): InvoiceInput {
  const header = { currency: 'EUR', issueDate: DAY, deliveryDate: null };
  return {
    kind: 'invoice',
    engine: taxEngineFor(pack),
    taxContext: packContext(pack, taxPointOf(header, DAY)),
    entity: {
      country: entity.country,
      baseCurrency: entity.baseCurrency,
      registrations: [{ country: 'SE', scheme: 'vat' }],
      today: DAY,
    },
    header,
    buyer: {
      country: textOf(company, C.country),
      vatNumber: textOf(company, C.vatNumber),
      hidden: { country: false, vatNumber: false },
    },
    vatValid: null,
    lines,
    ...over,
  };
}

/** The base amounts of an answer as its posting takes them. */
const inBase = (result: ComputedInvoice) =>
  baseAmounts({
    lines: result.lines.map(({ id, net, category, rate }) => ({
      lineId: id,
      net: net as number,
      category: category as string,
      rate: rate as string,
    })),
    rows: result.breakdown,
    from: result.currency,
    to: entity.baseCurrency,
    exchangeRate: RATE,
  });
type Base = ReturnType<typeof inBase>;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function expectBalanced(base: Base) {
  expect(sum(base.lines.map((l) => l.netBase))).toBe(base.netTotalBase);
  expect(sum(base.rows.map((r) => r.taxBase))).toBe(base.taxTotalBase);
  expect(base.netTotalBase + base.taxTotalBase).toBe(base.totalBase);
}

/** The rows a posting keeps: those of the answer, each with its base amounts. */
const postedRows = (result: ComputedInvoice, base: Base): CreditedInvoice['rows'] =>
  result.breakdown.map((row) => {
    const own = base.rows.find((r) => r.category === row.category && r.rate === row.rate);
    if (own === undefined) throw new Error(`no base row ${row.category} ${row.rate}`);
    return { ...row, taxableBase: own.taxableBase, taxBase: own.taxBase };
  });

describe('the invoicing foundation, from the template to the amounts', () => {
  it('answers the settings, the companies and the products as they were set', () => {
    expect(entity).toMatchObject({ country: 'SE', baseCurrency: 'SEK' });
    expect(settings).toMatchObject({
      legalEntityId: entity.id,
      paymentTermsDays: 14,
      ocr: true,
      accounts: [{ kind: 'bankgiro', account: '50501055' }],
      version: 1,
    });
    expect(companies.german.values).toMatchObject(COMPANIES.german);
    expect(companies.swedish.values).toMatchObject(COMPANIES.swedish);
    expect(products.bread.values).toMatchObject({
      [P.price]: { amount: 1023, currency: 'EUR' },
      [P.taxCode]: 'S12',
      [P.kind]: 'goods',
    });
  });

  it("taxes a sale at home with the lines' codes, and a line without one with its product's", async () => {
    const input = inputFor(companies.swedish, wholeLines());
    expect(input.lines[1]?.taxCode).toBeNull();
    expect(vatQuestion(input)).toBe(false);
    const result = await computeInvoice(input);
    expect(result).toMatchObject({ currency: 'EUR', taxPoint: DAY, issues: [] });
    expect(result.lines.map((l) => [l.id, l.net, l.taxCode, l.rate, l.reason])).toEqual([
      ['bolt', 297, 'S25', '25', 'domestic'],
      ['bread', 3069, 'S12', '12', 'domestic'],
      ['advice', 225_000, 'S25', '25', 'domestic'],
    ]);
    expect(result.breakdown.map((r) => [r.category, r.rate, r.taxable, r.tax])).toEqual([
      ['S', '12', 3069, 368],
      ['S', '25', 225_297, 56_324],
    ]);
    expect(result).toMatchObject({ netTotal: 228_366, taxTotal: 56_692, total: 285_058 });
  });

  it('asks for the VAT number of a German buyer, then sells to them without Swedish tax', async () => {
    const unchecked = inputFor(companies.german, wholeLines());
    expect(vatQuestion(unchecked)).toBe(true);
    const before = await computeInvoice(unchecked);
    expect(before.total).toBeNull();
    expect(before.issues).toEqual(
      ['bolt', 'bread', 'advice'].map((id) => ({
        path: `lines.${id}`,
        code: 'vat_number_unchecked',
      })),
    );

    const checked = { ...unchecked, vatValid: true };
    expect(vatQuestion(checked)).toBe(false);
    const result = await computeInvoice(checked);
    expect(result).toMatchObject({ issues: [], netTotal: 228_366, taxTotal: 0, total: 228_366 });
    expect(result.lines.map((l) => [l.id, l.category, l.rate, l.reason])).toEqual([
      ['bolt', 'K', '0', 'intra_eu_goods'],
      ['bread', 'K', '0', 'intra_eu_goods'],
      ['advice', 'AE', '0', 'reverse_charge'],
    ]);
    for (const row of result.breakdown) expect(row.exemptionText).not.toBeNull();
  });

  it.each([
    ['swedish', null],
    ['german', true],
  ] as const)(
    'credits a part and then the rest of the %s invoice to the last cent, in EUR and in SEK',
    async (who, vatValid) => {
      const invoice = await computeInvoice(inputFor(companies[who], wholeLines(), { vatValid }));
      expect(invoice.issues).toEqual([]);
      const base = inBase(invoice);
      expectBalanced(base);
      const rows = postedRows(invoice, base);

      const decided = (id: string) => {
        const line = invoice.lines.find((l) => l.id === id);
        return line?.taxCode as string;
      };
      const posted: CreditedInvoice['lines'] = invoice.lines.map((l) => ({
        taxCode: l.taxCode as string,
        category: l.category as CreditedInvoice['lines'][number]['category'],
        rate: l.rate as string,
      }));
      // A credit note carries the code that was decided, and nobody asks about the number again.
      const credit = (lines: InvoiceLine[], earlier: CreditedInvoice['earlier']) => {
        const input = inputFor(companies[who], lines, {
          kind: 'credit_note',
          credited: { lines: posted, rows, earlier },
        });
        expect(vatQuestion(input)).toBe(false);
        return computeInvoice(input);
      };
      const part = await credit(
        [
          lineOf('bolt', 1, { quantity: 1, taxCode: decided('bolt') }),
          lineOf('bread', 2, { quantity: 1, taxCode: decided('bread') }),
        ],
        [],
      );
      expect(part).toMatchObject({ issues: [], complete: false, netTotal: 99 + 1023 });
      const partBase = inBase(part);
      expectBalanced(partBase);

      const restLines = [
        lineOf('bolt', 1, { quantity: 2, taxCode: decided('bolt') }),
        lineOf('bread', 2, { quantity: 2, taxCode: decided('bread') }),
        lineOf('advice', 3, { quantity: 2, discountPercent: 10, taxCode: decided('advice') }),
      ];
      const earlier = postedRows(part, partBase);
      const rest = await credit(restLines, earlier);
      expect(rest).toMatchObject({ issues: [], complete: true });
      const restBase = inBase(rest);
      expectBalanced(restBase);

      for (const key of ['netTotal', 'taxTotal', 'total'] as const) {
        expect((part[key] as number) + (rest[key] as number), key).toBe(invoice[key]);
      }
      for (const key of ['netTotalBase', 'taxTotalBase', 'totalBase'] as const) {
        expect(partBase[key] + restBase[key], key).toBe(base[key]);
      }
      // Row by row too: in the totals a unit too much in one row hides one too few in another.
      for (const { category, rate, taxableBase, taxBase } of base.rows) {
        const credited = [...partBase.rows, ...restBase.rows].filter(
          (row) => row.category === category && row.rate === rate,
        );
        expect({
          taxableBase: sum(credited.map((row) => row.taxableBase)),
          taxBase: sum(credited.map((row) => row.taxBase)),
        }).toEqual({ taxableBase, taxBase });
      }
      // Rounded for itself the second credit would take a cent too much of each Swedish rate.
      const taxes = (result: ComputedInvoice) => result.breakdown.map((r) => r.tax);
      expect([taxes(part), taxes(rest)]).toEqual(
        who === 'swedish'
          ? [
              [123, 25],
              [245, 56_299],
            ]
          : [[0], [0, 0]],
      );

      const more = await credit(
        [lineOf('bolt', 1, { quantity: 1, taxCode: decided('bolt') })],
        [...earlier, ...postedRows(rest, restBase)],
      );
      expect(more.issues).toEqual([{ path: 'lines.bolt', code: 'credit_exceeds' }]);
      expect(more.total).toBeNull();
    },
  );

  it('puts the amounts in the base currency of the entity, balanced', async () => {
    const result = await computeInvoice(inputFor(companies.swedish, wholeLines()));
    const base = inBase(result);
    expectBalanced(base);
    // 3069, 368, 225,297 and 56,324 cents at 11.2485, each rounded for itself.
    expect(base.rows).toEqual([
      { category: 'S', rate: '12', taxableBase: 34_522, taxBase: 4139 },
      { category: 'S', rate: '25', taxableBase: 2_534_253, taxBase: 633_561 },
    ]);
    expect(base.totalBase).toBe(34_522 + 4139 + 2_534_253 + 633_561);
  });

  it("takes the due date and the payment reference from the entity's settings", () => {
    expect(dueDate(DAY, settings.paymentTermsDays)).toBe('2026-06-29');
    const reference = paymentReference('INV-2026-000123', { ocr: settings.ocr });
    expect(reference).toMatch(/^2026000123[0-9]$/);
    expect(ocrOk(reference)).toBe(true);
  });
});
