// The figures of an invoice through the caller's rights (step T15IS04, Q15.63; design part 15, D11,
// D13 and D16): `calculateInvoice` and `invoicing.documents.calculate` on real records of a CRM
// workspace, with the shipped Swedish pack applied. What VIES said is stored by `checkVatNumber`
// with an adapter of the test; the adapter a calculation is given counts its calls and must never
// get one. A posted invoice is planted with SQL, as the tests of the document guards do: the
// posting comes with T15IS06.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import {
  createRecordStore,
  GET_MANY_IDS_MAX,
  indexPlanCounts,
  type ValuesPatch,
} from '@erp/records';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must, OK, postOutcome } from '../../../db/test/documents/support.ts';
import type { ViesAdapter, ViesAnswer, ViesQuery } from '../../src/adapters/vies.ts';
import { createRegistration } from '../../src/finance/registrations.ts';
import { setSettings } from '../../src/finance/tax.ts';
import { checkVatNumber } from '../../src/finance/vat.ts';
import { type CalculatedInvoice, calculateInvoice } from '../../src/invoicing/calculate.ts';
import {
  columns,
  type InvoicingContext,
  invoicingTypes,
  requireInvoicingTypes,
} from '../../src/invoicing/context.ts';
import { loadInvoiceContext } from '../../src/invoicing/load.ts';
import { fillTenantIndexOnce } from '../../src/jobs/records-index-fill.ts';
import { type EntityInput, setEntityArchived } from '../../src/money/entities.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { useXa } from '../packs/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  adminWithout,
  documentMaker,
  errorOf,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  pastMidnight,
  post,
  refusal,
  sql,
  TYPES,
  type TypeName,
  templateRole,
  valuesOf,
} from './support.ts';

const DAY = '2026-06-15';
const SELLER = 'SE556677889901';
const SEK = (amount: number) => ({ amount, currency: 'SEK' });

/** A role of the tenant that may not see an invoice's total, for the calls through the API. */
const NO_TOTAL = adminWithout({ invoice: ['total'] });
const noTotalRole = {
  id: NO_TOTAL.id,
  kind: 'role',
  key: 'x_no_total',
  rev: 1,
  body: { name: { en: 'No total' }, grants: {}, rules: NO_TOTAL.rules },
} as ConfigObject;

let w: InvoicingWorkspace;
let admin: InvoicingContext;
/** The Swedish entity most invoices are of. */
let seller = '';

/** A Swedish entity with the pack applied; answers its id. */
async function sweden(over: Partial<EntityInput> = {}): Promise<string> {
  const { id } = await w.addEntity({ vatNumber: SELLER, ...over });
  await applyPack(w.ctx, { legalEntityId: id });
  return id;
}

beforeAll(async () => {
  w = await invoicingWorkspace([noTotalRole]);
  admin = await memberOf(w, templateRole('admin'));
  seller = await sweden();
}, 120_000);
afterEach(() => {
  usePackRegistryForTests(null);
});

const make = async (type: TypeName, values: ValuesPatch): Promise<string> =>
  (await admin.store.create(TYPES[type], { values: valuesOf(type, values) })).id;
const company = (values: ValuesPatch = {}) => make('company', { name: 'Buyer', ...values });
const product = (values: ValuesPatch = {}) => make('product', { name: 'Thing', ...values });

/**
 * A draft of `seller` with these lines, in this order, to a person by name unless the header names
 * a customer; answers the ids.
 */
async function draft(
  header: ValuesPatch = {},
  lines: ValuesPatch[] = [{}],
): Promise<{ id: string; lines: string[] }> {
  const buyer = 'customer' in header ? {} : { buyer_name: 'Kim Berg' };
  const id = await make('invoice', { legal_entity: seller, issue_date: DAY, ...buyer, ...header });
  const made: string[] = [];
  for (const [i, values] of lines.entries()) {
    made.push(
      await make('line', {
        invoice: id,
        position: i + 1,
        description: `Line ${i + 1}`,
        quantity: 1,
        unit_price: SEK(10_000),
        ...values,
      }),
    );
  }
  return { id, lines: made };
}

/** An adapter that answers `status` and records what it was asked. */
function vies(status: ViesAnswer['status'] = 'valid'): ViesAdapter & { calls: ViesQuery[] } {
  const calls: ViesQuery[] = [];
  return {
    source: 'vies',
    calls,
    check: async (query) => {
      calls.push(query);
      return { status, checkedAt: new Date().toISOString() };
    },
  };
}
/** Stores what VIES says of `vatNumber` to `seller` now. */
const stored = (vatNumber: string, status: 'valid' | 'invalid') =>
  checkVatNumber(
    w.ctx,
    { vatNumber, requester: { legalEntityId: seller }, maxAgeDays: 0 },
    { adapter: vies(status) },
  );

/** The figures for `ctx`; VIES must not have been asked. */
async function calculated(id: string, ctx: InvoicingContext = admin): Promise<CalculatedInvoice> {
  const adapter = vies();
  const answer = await calculateInvoice(ctx, id, { adapter });
  expect(adapter.calls).toEqual([]);
  return answer;
}
const refused = async (id: string, ctx: InvoicingContext = admin): Promise<unknown> =>
  refusal(await errorOf(() => calculateInvoice(ctx, id, { adapter: null })));
/** `<code> <category> <rate> <reason>` of each line, and the issues. */
const shown = ({ lines, issues }: CalculatedInvoice) => ({
  lines: lines.map((l) => l.issue ?? `${l.taxCode} ${l.category} ${l.rate} ${l.reason}`),
  issues: issues.map((issue) => `${issue.path.replace(/^lines\..*/, 'line')} ${issue.code}`),
});
const decided = async (id: string, ctx: InvoicingContext = admin) =>
  shown(await calculated(id, ctx));
const ok = (...lines: string[]) => ({ lines, issues: [] });
const lineIssue = (code: string) => ({ lines: [code], issues: [`line ${code}`] });

// ---------- the types ----------

describe('the invoice types of a schema', () => {
  it('are found by their tables and columns, whatever the keys are, and the two beside them by what the fields point at', () => {
    const schema = structuredClone(admin.schema);
    for (const type of schema.types) {
      if (type.storage !== 'table') continue;
      type.key = `x_${type.key}`;
      for (const field of type.fields) field.key = `x_${field.key}`;
    }
    const types = requireInvoicingTypes(schema);
    expect(
      Object.fromEntries(Object.entries(types).map(([name, type]) => [name, type.id])),
    ).toEqual({
      invoice: TYPES.invoice,
      line: TYPES.line,
      tax: TYPES.tax,
      product: TYPES.product,
      customer: TYPES.company,
    });
    expect(columns(types.invoice)).toMatchObject({
      legal_entity_id: fieldId('invoice', 'legal_entity'),
      net_total: fieldId('invoice', 'net_total'),
    });
    expect(columns(types.invoice)).toBe(columns(types.invoice));
  });

  it('are missing as a whole when one is: invoicing_not_installed', async () => {
    const { id } = await draft();
    for (const gone of [TYPES.invoice, TYPES.line, TYPES.tax]) {
      const schema = { types: admin.schema.types.filter((type) => type.id !== gone) };
      expect(invoicingTypes(schema), gone).toBeNull();
      expect(await refused(id, { ...admin, schema }), gone).toEqual({
        notFound: 'invoicing_not_installed',
      });
    }
  });
});

// ---------- the rules of D11 ----------

describe('a draft of a Swedish company', () => {
  it('at home: the lines, a row per category and rate, and the totals', async () => {
    const { id, lines } = await draft({ customer: await company({ country: 'SE' }) }, [
      { quantity: 3, unit_price: SEK(333) },
      { quantity: 2, tax_code: 'S12', discount_percent: 10 },
      { tax_code: 'E' },
    ]);
    const [a, b, c] = lines;
    expect(await calculated(id)).toEqual({
      currency: 'SEK',
      taxPoint: DAY,
      lines: [
        { id: a, net: 999, category: 'S', rate: '25', taxCode: 'S25', reason: 'domestic' },
        { id: b, net: 18_000, category: 'S', rate: '12', taxCode: 'S12', reason: 'domestic' },
        { id: c, net: 10_000, category: 'E', rate: '0', taxCode: 'E', reason: 'chosen' },
      ],
      breakdown: expect.arrayContaining([
        expect.objectContaining({ category: 'S', rate: '25', taxable: 999, tax: 250 }),
        expect.objectContaining({ category: 'S', rate: '12', taxable: 18_000, tax: 2_160 }),
        expect.objectContaining({
          category: 'E',
          taxable: 10_000,
          tax: 0,
          exemptionCode: 'VATEX-EU-132',
          exemptionText: 'Undantagen från skatteplikt enligt mervärdesskattelagen (2023:200)',
        }),
      ]),
      netTotal: 28_999,
      taxTotal: 2_410,
      total: 31_409,
      issues: [],
    });
  });

  it('a person, invoiced by name without a customer, is a consumer', async () => {
    const at = async (header: ValuesPatch) =>
      decided((await draft({ buyer_name: 'Kim Berg', ...header })).id);
    expect(await at({})).toEqual(ok('S25 S 25 domestic'));
    expect(await at({ buyer_country: 'DE' })).toEqual(ok('S25 S 25 domestic'));
  });

  it('a customer without a country is taken as one at home', async () => {
    const { id } = await draft({ customer: await company() });
    expect(await decided(id)).toEqual(ok('S25 S 25 domestic'));
  });

  it('a business in the EU: goods K, services AE, by a stored valid check', async () => {
    await stored('DE111111118', 'valid');
    const customer = await company({ country: 'DE', vat_number: 'de 111.111-118' });
    const { id } = await draft({ customer }, [{ supply: 'goods' }, { supply: 'services' }]);
    expect(await decided(id)).toEqual(ok('K K 0 intra_eu_goods', 'AE AE 0 reverse_charge'));
    // Abroad the exemption is said in English.
    const texts = (await calculated(id)).breakdown.map((row) => row.exemptionText);
    expect(texts.sort()).toEqual([
      'Intra-Community supply of goods, Article 138 of the VAT Directive',
      'Reverse charge',
    ]);
  });

  it('says that a number was not checked, or is invalid', async () => {
    await stored('DE222222228', 'invalid');
    const of = async (vat_number: string) =>
      decided((await draft({ customer: await company({ country: 'DE', vat_number }) })).id);
    expect(await of('DE333333338')).toEqual(lineIssue('vat_number_unchecked'));
    expect(await of('DE222222228')).toEqual(lineIssue('vat_number_invalid'));
    expect(await of('none yet')).toEqual(lineIssue('vat_number_invalid'));
  });

  it('a consumer in the EU: the own code, and goods with OSS that of the buyer`s country', async () => {
    const customer = await company({ country: 'DE' });
    expect(await decided((await draft({ customer })).id)).toEqual(ok('S25 S 25 domestic'));
    const oss = await sweden();
    await createRegistration(w.ctx, {
      legalEntityId: oss,
      country: 'SE',
      scheme: 'oss',
      validFrom: '2020-01-01',
    });
    const goods = [{ supply: 'goods' }];
    const abroad = await draft({ customer, legal_entity: oss }, goods);
    expect((await decided(abroad.id)).lines).toEqual([expect.stringMatching(/ S 19 oss$/)]);
    // The delivery date decides the rate, else the issue date does: Finland's rose on 1 September.
    const finn = { customer: await company({ country: 'FI' }), legal_entity: oss };
    const rate = async (header: ValuesPatch) => {
      const { taxPoint, lines } = await calculated((await draft({ ...finn, ...header }, goods)).id);
      return [taxPoint, lines[0]?.rate];
    };
    expect(await rate({ issue_date: '2024-09-01', delivery_date: '2024-08-31' })).toEqual([
      '2024-08-31',
      '24',
    ]);
    expect(await rate({ issue_date: '2024-08-31', delivery_date: '2024-09-01' })).toEqual([
      '2024-09-01',
      '25.5',
    ]);
    expect(await rate({ issue_date: '2024-08-31' })).toEqual(['2024-08-31', '24']);
  });

  it('a buyer outside the EU: goods G, services O to a business and Swedish VAT to a person', async () => {
    const lines = [{ supply: 'goods' }, { supply: 'services' }];
    const business = await company({ country: 'NO', vat_number: 'NO123456785MVA' });
    expect(await decided((await draft({ customer: business }, lines)).id)).toEqual(
      ok('G G 0 export', 'O O 0 outside_scope'),
    );
    const person = await company({ country: 'NO' });
    expect(await decided((await draft({ customer: person }, lines)).id)).toEqual(
      ok('G G 0 export', 'S25 S 25 domestic'),
    );
  });

  it('refuses a country that is no country code, never reading it as home', async () => {
    const at = async (header: ValuesPatch) => decided((await draft(header)).id);
    const invalid = expect.objectContaining({ issues: ['buyer_country invalid_country'] });
    expect(await at({ buyer_country: 'se' })).toEqual(invalid);
    expect(await at({ buyer_country: 'Sweden' })).toEqual(invalid);
    expect(await at({ customer: await company({ country: 'ÅÄ' }) })).toEqual(invalid);
  });

  it('the invoice`s own buyer fields go before the customer`s', async () => {
    await stored('FR83404833048', 'valid');
    const customer = await company({ country: 'DE', vat_number: 'DE444444448' });
    const { id } = await draft({
      customer,
      buyer_country: 'FR',
      buyer_vat_number: 'FR 83 404833048',
    });
    expect(await decided(id)).toEqual(ok('AE AE 0 reverse_charge'));
  });
});

// ---------- the VAT number ----------

describe('a VAT number without its prefix', () => {
  const AT = 'ATU12345675';
  it('of the customer is completed with the buyer`s country', async () => {
    await stored(AT, 'valid');
    const customer = await company({ country: 'AT', vat_number: 'U12345675' });
    const { id } = await draft({ customer });
    // `U1` is no country's prefix, so the number is Austrian by the buyer's country.
    expect(await decided(id)).toEqual(ok('AE AE 0 reverse_charge'));
    const german = await company({ country: 'DE', vat_number: '555 555 558' });
    await stored('DE555555558', 'valid');
    const other = await draft({ customer: german });
    expect(await decided(other.id)).toEqual(ok('AE AE 0 reverse_charge'));

    const types = requireInvoicingTypes(admin.schema);
    const header = await admin.store.get(TYPES.invoice, other.id);
    if (!header) throw new Error('the draft is gone');
    const { input } = await loadInvoiceContext(
      admin,
      {
        header,
        lines: [],
        schema: admin.schema,
        types,
        reader: admin,
        placeReader: admin,
        vat: 'draft',
      },
      { adapter: null },
    );
    expect(input.buyer).toEqual({
      country: 'DE',
      vatNumber: 'DE555555558',
      hidden: { country: false, vatNumber: false },
    });
  });

  it('with the prefix of another member state it keeps that one', async () => {
    await stored('NL123456782B12', 'valid');
    const customer = await company({ country: 'DE', vat_number: 'nl 123456782 b12' });
    expect(await decided((await draft({ customer })).id)).toEqual(ok('AE AE 0 reverse_charge'));
  });

  it('typed on the invoice counts as it stands: not valid', async () => {
    await stored('DE666666668', 'valid');
    const at = async (buyer_vat_number: string) =>
      decided((await draft({ buyer_country: 'DE', buyer_vat_number })).id);
    expect(await at('666666668')).toEqual(lineIssue('vat_number_invalid'));
    expect(await at('DE666666668')).toEqual(ok('AE AE 0 reverse_charge'));
  });

  it('for a posting VIES is asked for the full form, and an unavailable one is handed on', async () => {
    const customer = await company({ country: 'DE', vat_number: '777777778' });
    const { id } = await draft({ customer });
    const header = await admin.store.get(TYPES.invoice, id);
    if (!header) throw new Error('the draft is gone');
    const { rows: lines } = await admin.store.list({ typeId: TYPES.line, limit: 1 });
    const types = requireInvoicingTypes(admin.schema);
    const load = (adapter: ViesAdapter) =>
      loadInvoiceContext(
        admin,
        {
          header,
          lines,
          schema: admin.schema,
          types,
          reader: admin,
          placeReader: admin,
          vat: 'posting',
        },
        { adapter },
      );
    const down = await load(vies('unavailable'));
    expect([down.input.vatValid, down.vatIssue]).toEqual([null, 'vat_check_unavailable']);
    const up = vies('valid');
    const loaded = await load(up);
    expect([loaded.input.vatValid, 'vatIssue' in loaded]).toEqual([true, false]);
    expect(up.calls).toEqual([expect.objectContaining({ country: 'DE', number: 'DE777777778' })]);
  });
});

// ---------- lines, codes, products ----------

describe('the lines of a draft', () => {
  it('in two currencies are refused, against the document`s or the company`s', async () => {
    const mixed = await draft({}, [{}, { unit_price: { amount: 100, currency: 'EUR' } }]);
    const answer = await calculated(mixed.id);
    expect(answer.issues).toEqual([{ path: `lines.${mixed.lines[1]}`, code: 'currency_mix' }]);
    expect([answer.netTotal, answer.taxTotal, answer.total]).toEqual([null, null, null]);
    expect(answer.lines[0]).toMatchObject({ net: 10_000, taxCode: 'S25' });
    const euro = await draft({ currency: 'EUR' }, [
      { unit_price: { amount: 100, currency: 'EUR' } },
    ]);
    expect(await calculated(euro.id)).toMatchObject({ currency: 'EUR', total: 125, issues: [] });
  });

  it('of a currency without decimals are rounded to whole units, half away from zero', async () => {
    const yen = (amount: number) => ({ amount, currency: 'JPY' });
    const { id } = await draft({ currency: 'JPY' }, [
      { quantity: 1.5, unit_price: yen(333) },
      { quantity: -0.5, unit_price: yen(1) },
      { quantity: 3, unit_price: yen(101), discount_percent: 50 },
    ]);
    const answer = await calculated(id);
    // 499.5, -0.5 and 151.5; the tax once, on the row: a quarter of 651 is 162.75.
    expect(answer.lines.map((line) => line.net)).toEqual([500, -1, 152]);
    expect(answer).toMatchObject({
      currency: 'JPY',
      breakdown: [{ taxable: 651, tax: 163 }],
      netTotal: 651,
      taxTotal: 163,
      total: 814,
      issues: [],
    });
  });

  it('without a code take the default of the company; one no longer offered still counts', async () => {
    const own = await sweden();
    await setSettings(w.ctx, {
      legalEntityId: own,
      expectedVersion: 1,
      offeredCodes: ['S25', 'S6'],
      defaultSalesCode: 'S6',
    });
    const { id } = await draft({ legal_entity: own }, [{}, { tax_code: 'S12' }]);
    expect(await decided(id)).toEqual(ok('S6 S 6 domestic', 'S12 S 12 domestic'));
    const unknown = await draft({}, [{ tax_code: 'S99' }]);
    expect(await decided(unknown.id)).toEqual(lineIssue('unknown_tax_code'));
  });

  it('take the code of their product, their own before it', async () => {
    const twelve = await product({ tax_code: 'S12', kind: 'service' });
    const { id } = await draft({}, [{ product: twelve }, { product: twelve, tax_code: 'S6' }]);
    expect(await decided(id)).toEqual(ok('S12 S 12 domestic', 'S6 S 6 domestic'));
  });

  it('take `services` for a product of the kind `service`, and an empty supply from it', async () => {
    const [goods, service] = [await product({ kind: 'goods' }), await product({ kind: 'service' })];
    const norway = { customer: await company({ country: 'NO', vat_number: 'NO1' }) };
    const { id } = await draft(norway, [
      { product: service, supply: 'services' },
      { product: goods, supply: null },
      { product: service, supply: null },
      { supply: null },
    ]);
    // The field starts as `services`, so an empty one is emptied by hand.
    for (const row of (await admin.store.list({ typeId: TYPES.line, filter: ofInvoice(id) }))
      .rows) {
      if (row.values[fieldId('line', 'position')] === 1) continue;
      await admin.store.update(TYPES.line, row.id, {
        expectedVersion: row.version,
        values: valuesOf('line', { supply: null }),
      });
    }
    expect((await decided(id)).lines).toEqual([
      'O O 0 outside_scope',
      'G G 0 export',
      'O O 0 outside_scope',
      'O O 0 outside_scope',
    ]);
    const wrong = await draft({}, [{ product: goods, supply: 'services' }]);
    expect(await decided(wrong.id)).toEqual(lineIssue('supply_mismatch'));
  });

  it('are missing, or more than 1,000', async () => {
    const { id } = await draft({}, []);
    expect(await calculated(id)).toMatchObject({
      lines: [],
      issues: [{ path: 'lines', code: 'no_lines' }],
    });
    const fill = (count: number) =>
      sql(
        w.ws.tenantId,
        `insert into tenant.rt_invoice_line
           (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
            unit_price_currency)
         select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line', 1, 100, 'SEK'
           from generate_series(1, $4::int) n`,
        [w.ws.tenantId, TYPES.line, id, count],
        true,
      );
    await fill(1000);
    expect(await calculated(id)).toMatchObject({ netTotal: 100_000, total: 125_000, issues: [] });
    await fill(1);
    expect(await calculated(id)).toMatchObject({
      lines: [],
      total: null,
      issues: [{ path: 'lines', code: 'too_many_lines' }],
    });
  });

  it('are read with their products in a fixed number of statements', async () => {
    const products: string[] = [];
    for (let i = 0; i < 50; i += 1) products.push(await product({ tax_code: 'S12' }));
    const customer = await company({ country: 'SE' });
    const few = await draft({ customer }, [{ product: products[0] as string }]);
    const many = await draft(
      { customer },
      products.map((id) => ({ product: id })),
    );
    const count = async (id: string): Promise<number> => {
      let statements = 0;
      const db: TenantDb = {
        tenantId: w.ws.tenantId,
        read: (fn) =>
          w.ws.db.read((tx) =>
            fn({
              tenantId: tx.tenantId,
              query: (text, params) => {
                statements += 1;
                return tx.query(text, params);
              },
            } as typeof tx),
          ),
      };
      const { issues, lines } = await calculated(id, await memberOf(w, templateRole('admin'), db));
      expect(issues).toEqual([]);
      expect(lines.every((l) => l.taxCode === 'S12')).toBe(true);
      return statements;
    };
    const one = await count(few.id);
    expect(one).toBeGreaterThan(5);
    expect(await count(many.id)).toBe(one);
  });
});

describe('more products than one read of the store takes', () => {
  it('are all read, each once', async () => {
    const { id, lines } = await draft({}, [{ product: await product({ tax_code: 'S12' }) }]);
    const header = await admin.store.get(TYPES.invoice, id);
    const line = await admin.store.get(TYPES.line, lines[0] as string);
    const thing = await admin.store.get(
      TYPES.product,
      line?.values[fieldId('line', 'product')] as string,
    );
    if (!header || !line || !thing) throw new Error('the draft is gone');
    const ids = Array.from({ length: GET_MANY_IDS_MAX + 1 }, () => newId());
    // Two lines of each product.
    const many = [...ids, ...ids].map((product) => ({
      ...line,
      id: newId(),
      values: { ...line.values, [fieldId('line', 'product')]: product },
    }));
    const reader = (asked: string[][]) => {
      const getMany: InvoicingContext['store']['getMany'] = async (_type, some) => {
        asked.push(some);
        return some.map((one) => ({ ...thing, id: one }));
      };
      return { store: { getMany }, policy: admin.policy };
    };
    // Once by the caller, and once by the system for the place of a service.
    const asked: string[][] = [];
    const places: string[][] = [];
    const { input } = await loadInvoiceContext(admin, {
      header,
      lines: many,
      schema: admin.schema,
      types: requireInvoicingTypes(admin.schema),
      reader: reader(asked),
      placeReader: reader(places),
      vat: 'draft',
    });
    expect(asked.map((some) => some.length)).toEqual([GET_MANY_IDS_MAX, 1]);
    expect(asked.flat()).toEqual(ids);
    expect(places).toEqual(asked);
    expect(input.lines).toHaveLength(many.length);
    expect(input.lines.every((one) => one.product?.taxCode === 'S12')).toBe(true);
  });
});

/** The lines of an invoice, for `store.list`. */
const ofInvoice = (id: string) => ({
  v: 1 as const,
  root: {
    op: 'eq' as const,
    left: { field: fieldId('line', 'invoice') },
    right: { value: id },
  },
});

// ---------- the company it is of ----------

describe('the legal entity', () => {
  it('without a country, a pack or an engine is refused', async () => {
    const at = (code: string) => [{ path: 'legalEntityId', code }];
    const of = async (id: string) => refused((await draft({ legal_entity: id })).id);
    expect(await of((await w.addEntity({ country: null })).id)).toEqual(
      at('entity_country_missing'),
    );
    expect(await of((await w.addEntity({ country: 'FR' })).id)).toEqual(at('no_country_pack'));
    expect(await of((await w.addEntity()).id)).toEqual(at('pack_not_applied'));

    useXa(() => {});
    const provider = (await w.addEntity({ country: 'XU' })).id;
    await applyPack(w.ctx, { legalEntityId: provider });
    expect(await of(provider)).toEqual(at('tax_engine_missing'));
  });

  it('gives its own day when the invoice has no date', async () => {
    // Fourteen hours before and eleven hours behind: their days differ for most of the day.
    const now = new Date('2026-06-15T11:00:00Z');
    const day = async (timeZone: string) => {
      const { id } = await draft({ legal_entity: await sweden({ timeZone }), issue_date: null });
      const [row] = await sql<{ version: number }>(
        w.ws.tenantId,
        'select version from tenant.rt_invoice where id = $1::uuid',
        [id],
      );
      await admin.store.update(TYPES.invoice, id, {
        expectedVersion: Number(row?.version),
        values: valuesOf('invoice', { issue_date: null }),
      });
      return (await calculateInvoice(admin, id, { adapter: null, now: () => now })).taxPoint;
    };
    expect(await day('Pacific/Kiritimati')).toBe('2026-06-16');
    expect(await day('Pacific/Pago_Pago')).toBe('2026-06-15');
  });

  it('reads its own day once: midnight between two readings changes nothing', async () => {
    const { id } = await draft();
    const [row] = await sql<{ version: number }>(
      w.ws.tenantId,
      'select version from tenant.rt_invoice where id = $1::uuid',
      [id],
    );
    await admin.store.update(TYPES.invoice, id, {
      expectedVersion: Number(row?.version),
      values: valuesOf('invoice', { issue_date: null }),
    });
    const now = pastMidnight();
    const answer = await calculateInvoice(admin, id, { adapter: null, now });
    expect(answer).toMatchObject({
      taxPoint: '2026-06-15',
      netTotal: 10_000,
      issues: [{ path: 'issue_date', code: 'required' }],
    });
    expect(now().toISOString()).toBe('2026-06-15T22:00:01.000Z');
  });
});

// ---------- what else a posting would refuse ----------

describe('what a posting would refuse and nobody needs to be asked about', () => {
  const FIGURES = { netTotal: 10_000, taxTotal: 2_500, total: 12_500 };
  const issue = (path: string, code: string) => ({ path, code });
  const now = () => new Date('2026-06-15T12:00:00Z');
  const said = (id: string, ctx = admin) => calculateInvoice(ctx, id, { adapter: null, now });
  const refusedPosting = async (id: string) => (await post(admin, { id })).refused;

  it('is said beside the figures, which stay: no day, no name, an archived company', async () => {
    const to = documentMaker(w, admin);
    const { id } = await draft({ buyer_name: null });
    // The table gives today when none is sent: a person emptied it.
    await to.change('invoice', id, { issue_date: null });
    const [day, name] = [issue('issue_date', 'required'), issue('buyer_name', 'required')];
    expect(await said(id)).toMatchObject({ ...FIGURES, issues: [day, name] });
    expect(await refusedPosting(id)).toEqual([day]);
    await to.change('invoice', id, { issue_date: DAY });
    expect(await said(id)).toMatchObject({ ...FIGURES, issues: [name] });
    expect(await refusedPosting(id)).toEqual([name]);
    await to.change('invoice', id, { buyer_name: 'Kim Berg' });
    expect(await said(id)).toMatchObject({ ...FIGURES, issues: [] });

    const gone = await sweden();
    const last = await draft({ legal_entity: gone });
    await setEntityArchived(w.ctx, { id: gone, archived: true });
    const archived = [issue('legalEntityId', 'archived_entity')];
    expect(await said(last.id)).toMatchObject({ ...FIGURES, issues: archived });
    expect(await refusedPosting(last.id)).toEqual(archived);
  });

  it('is said with the issues of the lines: a currency nobody knows', async () => {
    const { id, lines } = await draft({ currency: 'XQQ' });
    const unknown = issue('currency', 'unknown_currency');
    expect((await said(id)).issues).toEqual([unknown, issue(`lines.${lines[0]}`, 'currency_mix')]);
    expect(await refusedPosting(id)).toEqual([unknown]);
  });

  it('is said of a configuration that gives no number at posting', async () => {
    const field = objectOf('field', 'number', TYPES.invoice);
    const { autoNumber: _taken, ...body } = field.body as JsonObject;
    const plain = { ...field, base: { layer: w.ws.pin.templateId, rev: field.rev }, body };
    const own = await invoicingWorkspace([plain as unknown as ConfigObject]);
    const client = await memberOf(own, templateRole('admin'));
    const to = documentMaker(own, client);
    const { id } = await to.draft({ legal_entity: await to.sweden(), buyer_name: 'Kim Berg' });
    const none = [issue(fieldId('invoice', 'number'), 'no_number_at_posting')];
    expect(await said(id, client)).toMatchObject({ ...FIGURES, issues: none });
    expect((await post(client, { id })).refused).toEqual(none);
  }, 60_000);

  it('never of a buyer`s name the caller may not see, whether there is one or not', async () => {
    const [nameless, named] = [await draft({ buyer_name: null }), await draft()];
    const ofInvoice = await memberOf(w, adminWithout({ invoice: ['buyer_name'] }));
    for (const { id } of [nameless, named]) {
      expect(await said(id, ofInvoice)).toMatchObject({ ...FIGURES, issues: [] });
    }
    const customer = await company({ country: 'SE' });
    const taken = await draft({ customer, buyer_country: 'SE' });
    for (const role of [adminWithout({ company: ['name'] }), adminWithout({}, { company: null })]) {
      const ctx = await memberOf(w, role);
      expect(await said(taken.id, ctx)).toMatchObject({ ...FIGURES, issues: [] });
      // Where nothing is hidden, because the invoice names no customer, the name is asked for.
      expect((await said(nameless.id, ctx)).issues).toEqual([issue('buyer_name', 'required')]);
    }
  });
});

// ---------- the pages ----------

describe('an invoice of more lines than one page', () => {
  /** `count` lines in one statement, so all of one `created_at`; their positions are not in id order. */
  const plant = (id: string, count: number) =>
    sql(
      w.ws.tenantId,
      `insert into tenant.rt_invoice_line
         (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
          unit_price_currency)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line', 1, 100, 'SEK'
         from generate_series(1, $4::int) n`,
      [w.ws.tenantId, TYPES.line, id, count],
      true,
    );
  const byPosition = async (id: string) =>
    (
      await sql<{ id: string }>(
        w.ws.tenantId,
        'select id::text as id from tenant.rt_invoice_line where invoice_id = $1::uuid order by position',
        [id],
      )
    ).map((line) => line.id);

  it.each([199, 200, 201, 400, 401, 1000])(
    '%i lines made at one moment: each once, by position',
    async (count) => {
      const { id } = await draft({}, []);
      await plant(id, count);
      const answer = await calculated(id);
      expect(answer.lines.map((line) => line.id)).toEqual(await byPosition(id));
      expect(answer.lines).toHaveLength(count);
      expect(answer).toMatchObject({ netTotal: count * 100, total: count * 125, issues: [] });
    },
  );

  it('is read the same through the record index once that is filled', async () => {
    const { id } = await draft({}, []);
    await plant(id, 401);
    const before = await calculated(id);
    try {
      // Past the minute a new field waits.
      const now = () => new Date(Date.now() + 120_000);
      const { fill } = await fillTenantIndexOnce(w.ws.db, { now, runMs: 60_000 });
      expect(fill.done).toBe(true);
      const lookups = indexPlanCounts().lookup;
      const answer = await calculated(id);
      expect(indexPlanCounts().lookup - lookups).toBe(3);
      expect(answer).toEqual(before);
      expect(answer.lines.map((line) => line.id)).toEqual(await byPosition(id));
    } finally {
      // The index does not know the lines other tests plant with SQL: without its state it is not used.
      const forget = 'delete from tenant.record_index_fields where tenant_id = $1::uuid';
      await inTenant(
        'client',
        'tenant',
        w.ws.tenantId,
        (c) => c.query(forget, [w.ws.tenantId]),
        true,
      );
    }
  });

  it('is read whole when its times change between two pages', async () => {
    const { id } = await draft({}, []);
    await plant(id, 401);
    let pages = 0;
    const list: typeof admin.store.list = async (query) => {
      const page = await admin.store.list(query);
      if (query.typeId === TYPES.line) {
        pages += 1;
        await sql(
          w.ws.tenantId,
          `update tenant.rt_invoice_line
              set created_at = clock_timestamp(), updated_at = clock_timestamp()
            where invoice_id = $1::uuid`,
          [id],
          true,
        );
      }
      return page;
    };
    const answer = await calculated(id, { ...admin, store: { ...admin.store, list } });
    expect(pages).toBe(3);
    expect(answer.lines.map((line) => line.id)).toEqual(await byPosition(id));
    expect(answer.netTotal).toBe(40_100);
  });

  it('reads the lines of a small invoice once, in a workspace the statistics do not know yet', async () => {
    const { id } = await draft();
    // The statement of the page as the store sends it.
    const sent: { text: string; params: unknown[] }[] = [];
    const read: TenantDb['read'] = (fn) =>
      admin.db.read((tx) => {
        const query: typeof tx.query = (text, params) => {
          // The ids of the page first, then a row for each (`list` in packages/records).
          if (text.includes('"rt_invoice_line"') && text.includes(' as p(id, plan_pos) ')) {
            sent.push({ text, params: params ?? [] });
          }
          return tx.query(text, params);
        };
        return fn(Object.assign(Object.create(tx), { query }));
      });
    const { schema, policy, actor } = admin;
    const store = createRecordStore({
      schema,
      policy,
      actor,
      db: { tenantId: w.ws.tenantId, read },
    });
    await calculated(id, { ...admin, store });
    const page = sent.find(({ params }) => params.includes(id));
    expect(page).toBeDefined();

    // The same statement on a copy of the table with 3,000 lines more, which came after the last
    // `analyze`: nothing analyzes a temporary table by itself.
    const LINES = 3_000;
    const plan = await withConn('migrator', 'tenant', async (c) => {
      await c.query(
        'create temporary table probe (like tenant.rt_invoice_line including defaults including generated including indexes)',
      );
      const add = (tenant: string, first: string, count: number) =>
        c.query(
          `insert into probe (tenant_id, id, type_id, invoice_id, position, description, quantity)
           select $1::uuid, gen_random_uuid(), $2::uuid,
                  case when n = 0 then $3::uuid else $1::uuid end, n, 'Line', 1
             from generate_series(0, $4::int) n`,
          [tenant, TYPES.line, first, count],
        );
      await add(newId(), newId(), 200);
      await c.query('analyze probe');
      await add(w.ws.tenantId, id, LINES);
      await c.query("select set_config('app.tenant_id', $1, false)", [w.ws.tenantId]);
      // The row security of the table, as a condition.
      const own = `(select * from probe
        where tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) r`;
      const text = (page?.text ?? '').replaceAll('tenant."rt_invoice_line" r', own);
      expect(text).not.toContain('rt_invoice_line');
      const [row] = await c.query<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>(
        `explain (analyze, format json) ${text}`,
        page?.params,
      );
      return row?.['QUERY PLAN'][0].Plan as PlanNode;
    });
    expect(plan['Actual Rows']).toBe(1);
    // Twice through the table at most, and not 3,000 times.
    expect(rowsRead(plan)).toBeLessThanOrEqual(3 * LINES);
  });
});

/** What `explain (analyze, format json)` says of one node. */
interface PlanNode {
  'Relation Name'?: string;
  'Actual Rows': number;
  'Actual Loops': number;
  'Rows Removed by Filter'?: number;
  Plans?: PlanNode[];
}
/** How many rows the scans of the plan read, repetitions included. */
const rowsRead = (node: PlanNode): number =>
  (node['Relation Name'] === undefined
    ? 0
    : (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops']) +
  (node.Plans ?? []).reduce((sum, child) => sum + rowsRead(child), 0);

// ---------- rights ----------

describe('what the caller may not see', () => {
  const as = (role: RoleDef) => memberOf(w, role);

  it('an invoice a rule hides, of an unreadable type or unknown is not found', async () => {
    const { id } = await draft({ note: 'kept' });
    const hidden = await as(
      adminWithout(
        {},
        {
          invoice: {
            read: {
              allow: true,
              when: {
                v: 1,
                root: {
                  op: 'eq',
                  left: { field: fieldId('invoice', 'buyer_name') },
                  right: { value: 'Mine' },
                },
              },
            },
          },
        },
      ),
    );
    expect(await refused(id, hidden)).toBe('NOT_FOUND');
    const mine = await draft({ buyer_name: 'Mine' });
    expect((await calculated(mine.id, hidden)).total).toBe(12_500);
    expect(await refused(id, await as(adminWithout({}, { invoice: null })))).toBe('NOT_FOUND');
    for (const unknown of [newId(), 'no id', '']) expect(await refused(unknown)).toBe('NOT_FOUND');
  });

  it('a hidden figure, or a hidden value of the invoice behind one, forbids the answer', async () => {
    const plain = await draft({ buyer_country: 'NO' }, [{ quantity: 3 }]);
    const empty = await draft();
    // Every field the answer reads or shows.
    const invoice =
      'kind status legal_entity customer issue_date delivery_date currency buyer_vat_number ' +
      'buyer_country net_total tax_total total';
    const line =
      'invoice position product quantity unit_price discount_percent tax_code supply net_amount ' +
      'tax_category tax_rate posted_tax_code';
    const tax = 'invoice tax_code category rate taxable tax exemption_code exemption_text';
    const cases = Object.entries({ invoice, line, tax }).flatMap(([type, keys]) =>
      keys.split(' ').map((key) => [type as TypeName, key] as const),
    );
    for (const [type, key] of cases) {
      const ctx = await as(adminWithout({ [type]: [key] }));
      expect(await refused(plain.id, ctx), `${type}.${key}`).toBe('FORBIDDEN');
      expect(await refused(empty.id, ctx), `${type}.${key} empty`).toBe('FORBIDDEN');
    }
    for (const type of ['line', 'tax'] as const) {
      expect(await refused(plain.id, await as(adminWithout({}, { [type]: null }))), type).toBe(
        'FORBIDDEN',
      );
    }
    expect(await refused(plain.id, await as(templateRole('viewer')))).toBe('FORBIDDEN');
    // What the answer is not made of may stay hidden.
    const note = await as(adminWithout({ invoice: ['note', 'buyer_name', 'net_total_base'] }));
    expect((await calculated(plain.id, note)).netTotal).toBe(30_000);
    expect((await calculated(plain.id, await as(templateRole('sales')))).netTotal).toBe(30_000);
  });

  it('sales and finance get the figures an admin gets, with a customer and a product of their own', async () => {
    await stored('DE999999999', 'valid');
    const customer = await company({ country: 'DE', vat_number: '999999999' });
    const { id } = await draft({ customer }, [
      { product: await product({ tax_code: 'S12', kind: 'goods' }), supply: 'goods' },
      { product: await product({ kind: 'service' }), supply: 'services' },
    ]);
    const answer = await calculated(id);
    expect(shown(answer)).toEqual(ok('K K 0 intra_eu_goods', 'AE AE 0 reverse_charge'));
    for (const role of ['sales', 'finance'] as const) {
      expect(await calculated(id, await as(templateRole(role))), role).toEqual(answer);
    }
  });

  it('a hidden field of the customer gives one answer, whether it holds a value or not', async () => {
    await stored('DE888888888', 'valid');
    const abroad = { country: 'DE', vat_number: 'DE888888888' };
    const of = async (values: ValuesPatch) => (await draft({ customer: await company(values) })).id;
    const full = await of(abroad);
    const noNumber = await of({ country: 'DE' });
    expect((await calculated(full)).lines[0]?.taxCode).toBe('AE');

    const noVat = await as(adminWithout({ company: ['vat_number'] }));
    const required = {
      lines: ['null null null null'],
      issues: ['buyer_vat_number buyer_vat_required'],
    };
    expect(await decided(full, noVat)).toEqual(required);
    expect(await decided(noNumber, noVat)).toEqual(required);
  });

  it.each<[string, () => ReturnType<typeof adminWithout>]>([
    ['country', () => adminWithout({ company: ['country'] })],
    ['country and VAT number', () => adminWithout({ company: ['country', 'vat_number'] })],
    ['customer', () => adminWithout({}, { company: null })],
  ])('a hidden %s gives one answer, whether it holds a value or not', async (_name, role) => {
    const ctx = await as(role());
    const country = { lines: ['null null null null'], issues: ['buyer_country required'] };
    for (const values of [{ country: 'DE', vat_number: 'DE888888888' }, { country: 'SE' }, {}]) {
      const { id } = await draft({ customer: await company(values) });
      const answer = await calculated(id, ctx);
      expect(shown(answer)).toEqual(country);
      expect([answer.netTotal, answer.taxTotal, answer.total, answer.breakdown]).toEqual([
        null,
        null,
        null,
        [],
      ]);
    }
  });

  it('a deleted customer or product is asked for like a hidden one, until the invoice says it itself', async () => {
    const buyer = await company({ country: 'DE', vat_number: 'DE888888888' });
    const thing = await product({ tax_code: 'S12' });
    const of = async (header: ValuesPatch, line: ValuesPatch) =>
      (await draft({ customer: buyer, ...header }, [{ product: thing, ...line }])).id;
    const bare = await of({}, {});
    const own = await of({ buyer_country: 'SE' }, { tax_code: 'S6' });
    await admin.store.remove(TYPES.company, buyer, { expectedVersion: 1 });
    await admin.store.remove(TYPES.product, thing, { expectedVersion: 1 });
    expect(await decided(bare)).toEqual({
      lines: ['tax_code_required'],
      issues: ['buyer_country required', 'line tax_code_required'],
    });
    expect(await decided(own)).toEqual(ok('S6 S 6 domestic'));
  });

  it('without a customer nothing is hidden', async () => {
    const person = await draft({ buyer_name: 'Kim Berg' });
    const blind = await as(adminWithout({}, { company: null }));
    expect(await decided(person.id, blind)).toEqual(ok('S25 S 25 domestic'));
  });

  it('a hidden tax code or product gives one answer, whether it holds a value or not', async () => {
    const [with12, without] = [
      await draft({}, [{ product: await product({ tax_code: 'S12' }) }]),
      await draft({}, [{ product: await product() }]),
    ];
    const chosen = await draft({}, [{ product: await product({ kind: 'goods' }), tax_code: 'S6' }]);
    for (const [name, ctx] of [
      ['tax code', await as(adminWithout({ product: ['tax_code'] }))],
      ['product', await as(adminWithout({}, { product: null }))],
    ] as const) {
      expect(await decided(with12.id, ctx), name).toEqual(lineIssue('tax_code_required'));
      expect(await decided(without.id, ctx), name).toEqual(lineIssue('tax_code_required'));
    }
    // A code of its own needs none of the product, and a hidden kind is no mismatch.
    expect(await decided(chosen.id)).toEqual(lineIssue('supply_mismatch'));
    const noKind = await as(adminWithout({ product: ['kind'] }));
    expect(await decided(chosen.id, noKind)).toEqual(ok('S6 S 6 domestic'));
  });

  it('a value computed from a hidden field is hidden too', async () => {
    const { id } = await draft({}, [{ product: await product({ name: 'S12' }) }]);
    // As a tenant may have it: a field of the template is a stored formula over another.
    const under = async (role: RoleDef, type: TypeName, key: string, formula: string) => {
      const member = await as(role);
      const schema = structuredClone(member.schema);
      const field = schema.types
        .flatMap((type) => type.fields)
        .find((f) => f.id === fieldId(type, key));
      if (!field) throw new Error('no such field');
      field.computed = { formula, stored: true };
      const { db, policy, actor } = member;
      const store = createRecordStore({ db, schema, policy, actor });
      return { ...member, schema, store };
    };
    const code = ['product', 'tax_code', 'name'] as const;
    // Nothing has computed the code yet, so it is empty for who may read the name.
    expect(await decided(id, await under(templateRole('admin'), ...code))).toEqual(
      ok('S25 S 25 domestic'),
    );
    expect(await decided(id, await under(adminWithout({ product: ['name'] }), ...code))).toEqual(
      lineIssue('tax_code_required'),
    );
    const country = ['invoice', 'buyer_country', 'buyer_name'] as const;
    expect(await decided(id, await under(templateRole('admin'), ...country))).toEqual(
      ok('S25 S 25 domestic'),
    );
    const noName = adminWithout({ invoice: ['buyer_name'] });
    expect(await refused(id, await under(noName, ...country))).toBe('FORBIDDEN');
  });

  it('a hidden kind is not read as services where the line leaves its supply to the product', async () => {
    const noKind = await as(adminWithout({ product: ['kind'] }));
    for (const kind of ['goods', 'service', null]) {
      const { id, lines } = await draft({ buyer_country: 'NO' }, [
        { product: await product(kind === null ? {} : { kind }) },
      ]);
      // The field starts as `services`, so it is emptied by hand.
      await admin.store.update(TYPES.line, lines[0] as string, {
        expectedVersion: 1,
        values: valuesOf('line', { supply: null }),
      });
      expect((await decided(id)).issues, String(kind)).toEqual([]);
      expect(await decided(id, noKind), String(kind)).toEqual(lineIssue('supply_required'));
    }
  });
});

// ---------- a tenant's own targets ----------

describe('a product and a customer of the tenant`s own types', () => {
  const THING = newId();
  const nameId = newId();
  const thing = [
    {
      id: THING,
      kind: 'record_type',
      key: 'x_thing',
      rev: 1,
      body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
    },
    {
      id: nameId,
      kind: 'field',
      key: 'x_name',
      rev: 1,
      body: { typeId: THING, type: 'text', name: { en: 'Name' }, order: 10 },
    },
  ] as ConfigObject[];
  /** The template's field with its target changed, as a tenant may change it. */
  const pointed = (type: 'invoice' | 'line', key: string): ConfigObject => {
    const field = objectOf('field', key, TYPES[type]);
    const base = { layer: w.ws.pin.templateId, rev: field.rev };
    return { ...field, base, body: { ...field.body, targetTypeId: THING } } as ConfigObject;
  };
  let own: InvoicingWorkspace;
  let entity = '';

  beforeAll(async () => {
    own = await invoicingWorkspace([
      ...thing,
      pointed('line', 'product'),
      pointed('invoice', 'customer'),
    ]);
    entity = (await own.addEntity({ vatNumber: SELLER })).id;
    await applyPack(own.ctx, { legalEntityId: entity });
  }, 120_000);

  it('count as ones without a code, a kind, a country and a VAT number', async () => {
    const role = adminWithout({});
    role.rules[THING] = { read: { allow: true }, create: { allow: true } };
    const all = await memberOf(own, role);
    const types = requireInvoicingTypes(all.schema);
    expect([types.product?.id, types.customer?.id]).toEqual([THING, THING]);
    const add = async (typeId: string, values: ValuesPatch) =>
      (await all.store.create(typeId, { values })).id;
    const one = await add(THING, { [nameId]: 'It' });
    const id = await add(
      TYPES.invoice,
      // Such a customer has no name to take over: it is typed.
      valuesOf('invoice', {
        legal_entity: entity,
        issue_date: DAY,
        customer: one,
        buyer_name: 'It AB',
      }),
    );
    await add(
      TYPES.line,
      valuesOf('line', {
        invoice: id,
        position: 1,
        description: 'It',
        quantity: 1,
        unit_price: SEK(10_000),
        product: one,
      }),
    );
    // Nothing of the two is hidden from anybody, so who may not read them gets the same answer.
    const blind = await memberOf(own, templateRole('admin'));
    const without = structuredClone(role);
    without.rules[THING] = { read: { allow: true }, fields: { [nameId]: 'hidden' } };
    const noField = await memberOf(own, without);
    expect(await decided(id, noField)).toEqual(ok('S25 S 25 domestic'));
    expect(await decided(id, all)).toEqual(ok('S25 S 25 domestic'));
    expect(await decided(id, blind)).toEqual(ok('S25 S 25 domestic'));
    // The same document under other schemas: `change` alters a copy of the published one.
    const under = async (change: (schema: InvoicingContext['schema']) => void, reader = all) => {
      const schema = structuredClone(all.schema);
      change(schema);
      return decided(id, { ...reader, schema });
    };
    /** The same for who may read the target, who may not, and who may but for its field. */
    const alike = async (change: (schema: InvoicingContext['schema']) => void) => {
      const answer = await under(change);
      for (const reader of [blind, noField]) expect(await under(change, reader)).toEqual(answer);
      return answer;
    };
    const fieldIn = (schema: InvoicingContext['schema'], field: string) => {
      const found = schema.types.flatMap((type) => type.fields).find((f) => f.id === field);
      if (!found) throw new Error('no such field');
      return found;
    };
    const references = [fieldId('line', 'product'), fieldId('invoice', 'customer')];
    // The target is not there, there is none, or the field is no reference: no id is looked up.
    // An empty code leaves the default; a hidden one would be `tax_code_required`.
    const empty = ok('S25 S 25 domestic');
    expect(
      await alike((schema) => {
        schema.types = schema.types.filter((type) => type.id !== THING);
      }),
    ).toEqual(empty);
    expect(
      await alike((schema) => {
        for (const field of references) delete fieldIn(schema, field).targetTypeId;
      }),
    ).toEqual(empty);
    expect(
      await alike((schema) => {
        for (const field of references) fieldIn(schema, field).type = 'user';
        // It would be found, were the value taken for a record id.
        fieldIn(schema, nameId).key = 'tax_code';
      }),
    ).toEqual(empty);
    // A field with the template's key counts only with the template's field type.
    expect(
      await under((schema) => {
        fieldIn(schema, nameId).key = 'tax_code';
      }),
    ).toEqual(lineIssue('unknown_tax_code'));
    for (const [key, type] of [
      ['tax_code', 'longText'],
      ['kind', 'choice'],
      ['kind', 'text'],
      ['country', 'longText'],
    ] as const) {
      const seen = await alike((schema) => {
        Object.assign(fieldIn(schema, nameId), { key, type });
      });
      expect(seen, `${key} ${type}`).toEqual(empty);
    }
  });
});

// ---------- documents that are no draft invoice ----------

describe('a credit note and a posted invoice', () => {
  /** Runs statements as the system on the row of an invoice. */
  const asSystem = (id: string, run: (c: Parameters<typeof must>[0]) => Promise<void>) =>
    inTenant(
      'admin',
      'tenant',
      w.ws.tenantId,
      async (c) => {
        await documentWrite(c, true);
        await must(c, 'update tenant.rt_invoice set version = version where id = $1::uuid', [id]);
        await run(c);
      },
      true,
    );

  it('a draft credit note asks for the invoice it credits, which T15IS09 reads', async () => {
    const { id } = await draft({ buyer_country: 'DE' });
    await asSystem(id, (c) =>
      must(c, `update tenant.rt_invoice set kind = 'credit_note' where id = $1::uuid`, [id]),
    );
    const answer = await calculated(id);
    expect(answer.issues).toEqual([{ path: 'credits', code: 'required' }]);
    expect(answer).not.toHaveProperty('complete');
  });

  it('a posted one answers what is stored, not what the rules would say today', async () => {
    const { id, lines } = await draft({ delivery_date: '2026-06-10' }, [{}, {}]);
    const [a, b] = lines;
    await asSystem(id, async (c) => {
      for (const [line, net] of [
        [a, 7_001],
        [b, 3],
      ]) {
        await must(
          c,
          `update tenant.rt_invoice_line
              set net_amount = $2, net_amount_currency = 'SEK', tax_category = 'S',
                  tax_rate = 17.5, posted_tax_code = 'OLD'
            where id = $1::uuid`,
          [line, net],
        );
      }
      await must(
        c,
        `insert into tenant.rt_invoice_tax
           (tenant_id, id, type_id, invoice_id, tax_code, category, rate, taxable,
            taxable_currency, tax, tax_currency, exemption_text)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, null, 'S', 17.5, 7004, 'SEK', 1226, 'SEK',
                 'as printed'),
                ($1::uuid, $5::uuid, $3::uuid, $4::uuid, 'NONE', 'E', 0, 0, 'SEK', 0, 'SEK', null)`,
        [w.ws.tenantId, newId(), TYPES.tax, id, newId()],
      );
      await must(
        c,
        `update tenant.rt_invoice
            set currency = 'SEK', net_total = 7004, net_total_currency = 'SEK', tax_total = 1226,
                tax_total_currency = 'SEK', total = 8230, total_currency = 'SEK'
          where id = $1::uuid`,
        [id],
      );
      expect(await postOutcome(c, id)).toBe(OK);
    });
    const line = { category: 'S', rate: '17.5', taxCode: 'OLD', reason: null };
    expect(await calculated(id)).toEqual({
      currency: 'SEK',
      taxPoint: '2026-06-10',
      lines: [
        { id: a, net: 7_001, ...line },
        { id: b, net: 3, ...line },
      ],
      breakdown: [
        {
          category: 'S',
          rate: '17.5',
          taxCode: null,
          taxable: 7_004,
          tax: 1_226,
          exemptionCode: null,
          exemptionText: 'as printed',
        },
        // In the order in which the posting wrote them.
        {
          category: 'E',
          rate: '0',
          taxCode: 'NONE',
          taxable: 0,
          tax: 0,
          exemptionCode: null,
          exemptionText: null,
        },
      ],
      netTotal: 7_004,
      taxTotal: 1_226,
      total: 8_230,
      issues: [],
    });
    const { data, status } = await call('admin', id);
    expect([status, data]).toEqual([200, await calculated(id)]);
    const noTotal = await memberOf(w, adminWithout({ invoice: ['total'] }));
    expect(await refused(id, noTotal)).toBe('FORBIDDEN');
  });
});

// ---------- the procedure ----------

/** `invoicing.documents.calculate` as a member of the workspace. */
const call = async (who: 'admin' | 'sales' | 'viewer' | 'mover', id: unknown) => {
  const member = who === 'mover' ? w.ws.mover : w.ws.members[who];
  return (await testApp()
    .as(member.session, w.ws.host)
    .call('invoicing.documents.calculate', { id })) as {
    status: number;
    data: { code?: string; data?: unknown };
  };
};

describe('invoicing.documents.calculate', () => {
  it('answers a draft made through the API: the product`s S12, a stored check, nothing written', async () => {
    const as = testApp().as(w.ws.members.admin.session, w.ws.host);
    const create = async (type: TypeName, values: ValuesPatch) => {
      const res = await as.call('records.create', {
        typeId: TYPES[type],
        values: valuesOf(type, values),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as { id: string }).id;
    };
    const id = await create('invoice', {
      legal_entity: seller,
      issue_date: DAY,
      buyer_name: 'Kim Berg',
    });
    const line = await create('line', {
      invoice: id,
      description: 'Bread',
      quantity: 4,
      unit_price: SEK(2_500),
      product: await create('product', { name: 'Bread', tax_code: 'S12' }),
    });
    const left = () =>
      sql(
        w.ws.tenantId,
        `select (select count(*) from tenant.audit_log)::int as audit,
                (select count(*) from tenant.outbox)::int as outbox,
                (select count(*) from tenant.change_log)::int as feed,
                (select count(*) from tenant.tax_vat_checks)::int as checks,
                (select count(*) from tenant.rt_invoice_tax)::int as taxes,
                (select to_jsonb(i)::text from tenant.rt_invoice i where i.id = $1::uuid) as invoice,
                (select to_jsonb(l)::text from tenant.rt_invoice_line l where l.id = $2::uuid) as line`,
        [id, line],
      );
    const before = await left();
    const res = await call('admin', id);
    expect(res).toMatchObject({
      status: 200,
      data: {
        currency: 'SEK',
        lines: [{ id: line, net: 10_000, category: 'S', rate: '12', taxCode: 'S12' }],
        netTotal: 10_000,
        taxTotal: 1_200,
        total: 11_200,
        issues: [],
      },
    });
    // A buyer abroad whose number nobody checked: the environment's adapter is not asked either.
    const abroad = await draft({ buyer_country: 'DE', buyer_vat_number: 'DE123456788' });
    const beforeAbroad = await left();
    expect((await call('admin', abroad.id)).data).toMatchObject({
      issues: [{ path: `lines.${abroad.lines[0]}`, code: 'vat_number_unchecked' }],
    });
    expect(await left()).toEqual(beforeAbroad);
    expect({ ...beforeAbroad[0], ...before[0] }).toMatchObject({
      invoice: beforeAbroad[0]?.invoice,
      line: beforeAbroad[0]?.line,
      checks: beforeAbroad[0]?.checks,
    });
  });

  it('answers the refusals with the contract`s codes', async () => {
    const { id } = await draft();
    for (const unknown of [newId(), 'no id']) {
      expect((await call('admin', unknown)).status).toBe(404);
    }
    expect((await call('admin', 7)).status).toBe(400);
    expect((await call('viewer', id)).status).toBe(403);
    expect(await call('sales', id)).toMatchObject({ status: 200, data: { total: 12_500 } });
    await setUserRoles(w.ws.db, w.ctx.actor, w.ws.mover.userId, [NO_TOTAL.id]);
    expect((await call('mover', id)).status).toBe(403);
    const bare = await draft({ legal_entity: (await w.addEntity()).id });
    expect(await call('admin', bare.id)).toMatchObject({
      status: 422,
      data: {
        code: 'VALIDATION',
        data: { issues: [{ path: 'legalEntityId', code: 'pack_not_applied' }] },
      },
    });
  });

  it('answers values at the edges of their columns, or says what is wrong with them', async () => {
    const most = Number.MAX_SAFE_INTEGER;
    const issuesOf = async (header: ValuesPatch, lines: ValuesPatch[]) => {
      const made = await draft(header, lines);
      const res = await call('admin', made.id);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as unknown as CalculatedInvoice).issues.map(({ path, code }) => [
        path.split('.')[0],
        code,
      ]);
    };
    expect(await issuesOf({}, [{ quantity: 2, unit_price: SEK(most) }])).toEqual([
      ['lines', 'out_of_range'],
    ]);
    expect(await issuesOf({}, [{ unit_price: SEK(most) }])).toEqual([['total', 'out_of_range']]);
    expect(await issuesOf({}, [{ quantity: 1e-7 }])).toEqual([['lines', 'too_precise']]);
    expect(await issuesOf({}, [{ quantity: 1e15 }])).toEqual([['lines', 'out_of_range']]);
    expect(await issuesOf({}, [{ discount_percent: 101 }])).toEqual([['lines', 'out_of_range']]);
    // A day before the pack has rates, and the last there is.
    expect(await issuesOf({ delivery_date: '0001-01-01' }, [{}])).toEqual([
      ['lines', 'unknown_tax_code'],
    ]);
    expect(await issuesOf({ delivery_date: '9999-12-31' }, [{}])).toEqual([]);
    for (const id of ['\u0000', 'x'.repeat(100)])
      expect((await call('admin', id)).status).toBe(404);
  });

  it('is not there without the feature, and says when the types are not', async () => {
    const email = `${unique('plain')}@example.test`;
    const tenant = await seedTenant({
      subdomain: unique('plain'),
      plan: 'standard',
      users: [email],
    });
    const role = newId();
    const actor = { userId: null, staffId: null, requestId: 'test.invoicing' };
    const db = getTenantDb(tenant.tenantId);
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: {
        schemaVersion: 1,
        objects: [
          {
            id: role,
            kind: 'role',
            key: 'x_all',
            rev: 1,
            body: { name: { en: 'All' }, grants: { customize: true }, rules: {} },
          } as ConfigObject,
        ],
      },
    });
    await setUserRoles(db, actor, tenant.users[email] as string, [role]);
    const session = await signInAs(email, tenant.host);
    const ask = () =>
      testApp().as(session, tenant.host).call('invoicing.documents.calculate', { id: newId() });
    await overrideFeatures(tenant.tenantId, { 'invoicing.core': false });
    const off = await ask();
    expect([off.status, (off.data as { data?: unknown }).data]).toEqual([404, undefined]);
    await overrideFeatures(tenant.tenantId, { 'invoicing.core': true });
    expect(await ask()).toMatchObject({
      status: 404,
      data: { code: 'NOT_FOUND', data: { reason: 'invoicing_not_installed' } },
    });
  });
});
