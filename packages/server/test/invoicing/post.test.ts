// Posting an invoice (step T15IS06; design part 15, D12 to D16; Q15.65, Q15.70): every refusal
// leaves nothing behind, what a posted document holds, what a poster may learn, and postings at the
// same time as other work. Every posting goes through `post` of `support.ts`, which checks that the
// base amounts balance (KI2). VIES is an adapter of the test, or not there at all.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { invoiceEntry } from '@erp/ledger';
import { convertAmount } from '@erp/money';
import type { RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { ConflictError, type SchemaView, type ValuesPatch } from '@erp/records';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must, OK, postOutcome } from '../../../db/test/documents/support.ts';
import type { ViesAnswer } from '../../src/adapters/vies.ts';
import { lockPeriod } from '../../src/finance/periods.ts';
import { createRegistration } from '../../src/finance/registrations.ts';
import { checkVatNumber } from '../../src/finance/vat.ts';
import { calculateInvoice } from '../../src/invoicing/calculate.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { usePostingFaultForTests } from '../../src/invoicing/post.ts';
import { recalcInvoices } from '../../src/invoicing/recalc.ts';
import { invoicingSettingsOf, setInvoicingSettings } from '../../src/invoicing/settings.ts';
import {
  packEngine,
  type TaxEngine,
  useTaxEnginesForTests,
} from '../../src/invoicing/tax-engine.ts';
import { type EntityInput, setEntityArchived, updateEntity } from '../../src/money/entities.ts';
import { setRate } from '../../src/money/manual-rates.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { useXa } from '../packs/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  checked,
  type DocumentMaker,
  documentMaker,
  errorOf,
  expectEventPerVersion,
  fieldId,
  type InvoicingWorkspace,
  ISSUED,
  invoicingWorkspace,
  memberOf,
  pastMidnight,
  post,
  postByCall,
  refusal,
  SEK,
  type Stored,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
  textWithoutIds,
  untilWaiting,
  valuesOf,
  vies,
  whileHeld,
} from './support.ts';

/** The template's pattern: per company, by the fiscal year of the issue date. */
const FIRST = /^INV-\d{4}-000001$/;
/** Roles that are published, for calls through the API. */
const onlyDrafts: RoleDef = (() => {
  const role = adminWithout({});
  const rule = role.rules[TYPES.invoice];
  if (!rule) throw new Error('no rule');
  const status = fieldId('invoice', 'status');
  const when = { op: 'eq', left: { field: status }, right: { value: 'draft' } };
  rule.actions = { ...rule.actions, post: { allow: true, when: { v: 1, root: when } } };
  return role as RoleDef;
})();

/** The template's admin without the total, as a published role. */
const NO_TOTAL = adminWithout({ invoice: ['total'] });
const noTotalRole = {
  id: NO_TOTAL.id,
  kind: 'role',
  key: 'x_no_total',
  rev: 1,
  body: { name: { en: 'No total' }, grants: NO_TOTAL.grants, rules: NO_TOTAL.rules },
} as ConfigObject;

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let tenantId = '';
/** The Swedish company of tests that do not look at its numbers. */
let seller = '';

beforeAll(async () => {
  w = await invoicingWorkspace([noTotalRole]);
  await overrideFeatures(w.ws.tenantId, { 'audit.log': true });
  tenantId = w.ws.tenantId;
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
}, 120_000);
afterEach(() => {
  usePackRegistryForTests(null);
  usePostingFaultForTests(null);
});

const draft = (header: ValuesPatch = {}, lines?: ValuesPatch[]) =>
  to.draft({ legal_entity: seller, buyer_name: 'Kim Berg', ...header }, lines);
const invoice = (id: string) => storedInvoice(tenantId, id);
const linesOf = (id: string) => storedRows(tenantId, 'rt_invoice_line', id);
const taxesOf = (id: string) => storedRows(tenantId, 'rt_invoice_tax', id);
/** A posting that must succeed; answers the stored header. */
async function posted(
  id: string,
  over: Partial<Parameters<typeof post>[1]> = {},
  deps?: Parameters<typeof post>[2],
  client: InvoicingContext = admin,
): Promise<Stored> {
  const outcome = await post(client, { id, ...over }, deps);
  expect(outcome.refused).toBeNull();
  return invoice(id);
}

/** A question to VIES is kept by itself, before the posting's change: it counts for the day's cap. */
const VAT_CHECK = ['finance.vat.asked', 'finance.vat.checked'];
/** Everything a posting could leave of the invoice `id`, and of its workspace `tenant`. */
async function traces(id: string, tenant = tenantId): Promise<unknown> {
  const [left] = await sql(
    tenant,
    `select (select count(*) from tenant.command_log)::int as commands,
            (select count(*) from tenant.audit_log where action <> all ($1))::int
              + (select count(*) from tenant.audit_log_v2 where action <> all ($1))::int as audit,
            (select count(*) from tenant.outbox where topic <> all ($1))::int
              + (select count(*) from tenant.outbox_v2 where topic <> all ($1))::int as events,
            (select count(*) from tenant.record_versions)::int as versions,
            (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes)::text as numbers,
            (select count(*) from tenant.legal_entities
              where currency_locked_at is not null)::int as locked`,
    [VAT_CHECK],
  );
  return {
    left,
    header: await storedInvoice(tenant, id),
    lines: await storedRows(tenant, 'rt_invoice_line', id),
    taxes: await storedRows(tenant, 'rt_invoice_tax', id),
  };
}
/** Refuses a posting, and proves that nothing of it stayed. */
async function refusedPost(
  id: string,
  over: Partial<Parameters<typeof post>[1]> = {},
  deps?: Parameters<typeof post>[2],
  client: InvoicingContext = admin,
): Promise<unknown> {
  const { tenantId: tenant } = client.db;
  const before = await traces(id, tenant);
  const { refused, row } = await post(client, { id, ...over }, deps);
  expect(row).toBeNull();
  expect(await traces(id, tenant)).toEqual(before);
  return refused;
}
const issue = (path: string, code: string) => [{ path, code }];
/** Gives the draft `id` lines of 1.00 from position 100 on, `count` of them. */
const fill = (id: string, count: number) =>
  sql(
    tenantId,
    `insert into tenant.rt_invoice_line
       (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
        unit_price_currency)
     select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line', 1, 100, 'SEK'
       from generate_series(100, 99 + $4::int) n`,
    [tenantId, TYPES.line, id, count],
    true,
  );
/** Our engine, but the line that costs `price` minor units gets a rate no table holds. */
const tooHighAt = (price: number): TaxEngine => {
  return {
    name: 'pack',
    compute: async (context, doc, options) => {
      const answer = await packEngine.compute(context, doc, options);
      if (!answer.ok) return answer;
      const at = new Set(doc.lines.filter((l) => l.unitPrice === price).map((l) => l.lineId));
      const lines = answer.lines.map((l) => (at.has(l.lineId) ? { ...l, rate: '1000' } : l));
      return { ...answer, lines };
    },
  };
};
const archive = (id: string, archived = true) => setEntityArchived(w.ctx, { id, archived });
const lockSales = (legalEntityId: string, through = '2026-11-30') =>
  lockPeriod({ db: w.ws.db, actor: w.ctx.actor }, { legalEntityId, area: 'sales', through });
/** The rate of `ISSUED`: kronor for one euro. */
const euroRate = (rate: string) =>
  setRate(w.ctx, { rateType: 'spot', base: 'EUR', quote: 'SEK', day: ISSUED, rate });
const EUR = (amount: number) => ({ amount, currency: 'EUR' });

// ---------- a posted invoice ----------

describe('a posted invoice', () => {
  it('has its number, its seller, its buyer, its amounts and its terms', async () => {
    const own = await to.sweden({
      name: 'Short',
      legalName: 'Säljare AB',
      registrationNumber: '556677-8899',
      address: { line1: 'Storgatan 1', postalCode: '111 22', city: 'Stockholm' },
    });
    await setInvoicingSettings(w.ctx, {
      legalEntityId: own,
      patch: {
        accounts: [{ kind: 'bankgiro', account: '5050-1055' }],
        peppolId: '0007:5566778899',
        paymentTermsDays: 20,
      },
    });
    const customer = await to.company({
      name: 'Köpare AB',
      country: 'SE',
      registration_number: '556000-0001',
      peppol_id: '0007:5560000001',
      billing_address: 'Lillgatan 2\n222 33 Lund',
      billing_email: 'faktura@example.test',
      payment_terms_days: 10,
    });
    const { id } = await to.draft({ legal_entity: own, customer }, [
      { quantity: 3, unit_price: SEK(333) },
      { quantity: 2, tax_code: 'S12' },
    ]);
    const before = Date.now();
    const outcome = await post(admin, { id });
    expect(outcome.refused).toBeNull();
    const header = await invoice(id);
    expect(header).toMatchObject({
      status: 'posted',
      number: expect.stringMatching(FIRST),
      posted_by: w.ws.members.admin.userId,
      seller_name: 'Säljare AB',
      seller_vat_number: 'SE556677889901',
      seller_registration_number: '556677-8899',
      seller_country: 'SE',
      seller_address: 'Storgatan 1\n111 22 Stockholm',
      seller_peppol_id: '0007:5566778899',
      payment_account: 'bankgiro:50501055',
      payment_reference: header.number,
      currency: 'SEK',
      exchange_rate: 1,
      net_total: 20_999,
      tax_total: 2_650,
      total: 23_649,
      net_total_base: 20_999,
      tax_total_base: 2_650,
      total_base: 23_649,
      paid_amount: 0,
      credited_amount: 0,
      open_amount: 23_649,
      open_amount_currency: 'SEK',
      payment_state: 'open',
      due_date: '2026-06-25',
      buyer_name: 'Köpare AB',
      buyer_country: 'SE',
      buyer_vat_number: null,
      buyer_registration_number: '556000-0001',
      buyer_peppol_id: '0007:5560000001',
      buyer_address: 'Lillgatan 2\n222 33 Lund',
      buyer_email: 'faktura@example.test',
      render_state: null,
      delivery_state: null,
    });
    expect(Date.parse(String(header.posted_at))).toBeGreaterThanOrEqual(before - 1_000);
    // The answer is the record as the poster reads it.
    expect(outcome.row).toMatchObject({ id, version: header.version, typeId: TYPES.invoice });
    expect(outcome.row?.values[fieldId('invoice', 'number')]).toBe(header.number);
    expect(
      (await linesOf(id)).map((l) => [l.net_amount, l.net_base, l.tax_code, l.tax_rate]),
    ).toEqual([
      [999, 999, 'S25', 25],
      [20_000, 20_000, 'S12', 12],
    ]);
    expect(await taxesOf(id)).toMatchObject([
      {
        category: 'S',
        rate: 12,
        taxable: 20_000,
        tax: 2_400,
        taxable_base: 20_000,
        tax_base: 2_400,
      },
      { category: 'S', rate: 25, taxable: 999, tax: 250, taxable_base: 999, tax_base: 250 },
    ]);
    // The next of the same company and year, and the first of another company.
    const next = await posted((await to.draft({ legal_entity: own, customer })).id);
    expect(next.number).toBe(String(header.number).replace(/1$/, '2'));
    const other = await to.sweden();
    expect((await posted((await to.draft({ legal_entity: other, customer })).id)).number).toMatch(
      FIRST,
    );
  });

  it('takes one number, written with `posted` in one version', async () => {
    const own = await to.sweden();
    const drafts = [
      await draft({ legal_entity: own }, [{}, {}]),
      await draft({ legal_entity: own }),
    ] as const;
    let taken = 0;
    usePostingFaultForTests(() => {
      taken += 1;
    });
    for (const { id } of drafts) await posted(id);
    expect(taken).toBe(2);
    expect(await numbersOf(drafts.map(({ id }) => id))).toEqual([1, 2]);
    const [number, status] = [fieldId('invoice', 'number'), fieldId('invoice', 'status')];
    for (const { id } of drafts) {
      const versions = await sql<{ version: number; both: boolean }>(
        tenantId,
        `select version, changes ?& array[$2, $3] as both from tenant.record_versions
          where record_id = $1::uuid and version > 1 and changes ?| array[$2, $3]`,
        [id, number, status],
      );
      expect(versions).toEqual([{ version: (await invoice(id)).version, both: true }]);
    }
  });

  it('keeps what a person set, and fills what is empty', async () => {
    const customer = await to.company({
      name: 'The customer',
      country: 'SE',
      billing_email: 'customer@example.test',
      payment_terms_days: 10,
    });
    const { id } = await draft({
      customer,
      buyer_name: 'As typed',
      due_date: '2026-07-31',
      currency: 'SEK',
    });
    expect(await posted(id)).toMatchObject({
      buyer_name: 'As typed',
      due_date: '2026-07-31',
      buyer_email: 'customer@example.test',
    });
  });

  it('keeps the code a person chose beside the one the rules decided', async () => {
    await checked(w, seller, 'DE111111118');
    const customer = await to.company({ country: 'DE', vat_number: 'de 111.111-118' });
    const { id } = await draft({ customer }, [
      { supply: 'goods', tax_code: 'S25' },
      { supply: 'goods' },
      { supply: 'services' },
    ]);
    const header = await posted(id);
    expect(header).toMatchObject({ buyer_vat_number: 'DE111111118', buyer_country: 'DE' });
    expect(header).toMatchObject({ tax_total: 0, total: 30_000 });
    expect((await linesOf(id)).map((l) => [l.tax_code, l.posted_tax_code, l.tax_category])).toEqual(
      [
        ['S25', 'K', 'K'],
        ['K', 'K', 'K'],
        ['AE', 'AE', 'AE'],
      ],
    );
  });

  it('is taxed by the rules: export, a business outside the EU, and OSS for goods', async () => {
    const taxed = async (header: ValuesPatch, line: ValuesPatch = {}) => {
      const { id } = await draft(header, [line]);
      await posted(id);
      return (await taxesOf(id)).map((t) => `${t.category} ${t.rate} ${t.taxable} ${t.tax}`);
    };
    const norway = await to.company({ country: 'NO', vat_number: 'NO123456785MVA' });
    expect(await taxed({ customer: norway }, { supply: 'goods' })).toEqual(['G 0 10000 0']);
    expect(await taxed({ customer: norway })).toEqual(['O 0 10000 0']);
    const oss = await to.sweden();
    await createRegistration(w.ctx, {
      legalEntityId: oss,
      country: 'SE',
      scheme: 'oss',
      validFrom: '2020-01-01',
    });
    const german = await to.company({ country: 'DE' });
    const toConsumer = await taxed({ legal_entity: oss, customer: german }, { supply: 'goods' });
    expect(toConsumer).toEqual(['S 19 10000 1900']);
  });

  it('to a private person: consumer VAT, the terms of the settings, and VIES is not asked', async () => {
    const adapter = vies();
    const typed = {
      buyer_address: 'Hemvägen 3',
      buyer_email: 'kim@example.test',
      buyer_country: 'DE',
    };
    const { id } = await draft(typed);
    expect(await posted(id, {}, { adapter })).toMatchObject({
      ...typed,
      buyer_name: 'Kim Berg',
      buyer_vat_number: null,
      customer_id: null,
      total: 12_500,
      due_date: '2026-07-15',
    });
    const nameless = await draft({ ...typed, buyer_name: null });
    expect(await refusedPost(nameless.id, {}, { adapter })).toEqual(
      issue('buyer_name', 'required'),
    );
    expect(adapter.calls).toEqual([]);
  });

  it('says its exemption in Swedish at home and in English abroad', async () => {
    const said = async (header: ValuesPatch, line: ValuesPatch) => {
      const { id } = await draft(header, [line]);
      await posted(id);
      return (await taxesOf(id)).map((t) => t.exemption_text);
    };
    const swedish = [expect.stringMatching(/^Undantagen från skatteplikt/)];
    expect(await said({}, { tax_code: 'E' })).toEqual(swedish);
    expect(await said({ buyer_country: 'SE' }, { tax_code: 'E' })).toEqual(swedish);
    await checked(w, seller, 'DE121212127');
    const abroad = { buyer_country: 'DE', buyer_vat_number: 'DE121212127' };
    expect(await said(abroad, {})).toEqual(['Reverse charge']);
  });

  it('is computed from its lines, whatever stood in the draft', async () => {
    const { id } = await draft();
    // As only the system can write them.
    await inTenant(
      'admin',
      'tenant',
      tenantId,
      async (c) => {
        await documentWrite(c, true);
        await must(c, 'update tenant.rt_invoice set total = 1, total_currency = $2 where id = $1', [
          id,
          'SEK',
        ]);
        await must(
          c,
          `insert into tenant.rt_invoice_tax (tenant_id, id, type_id, invoice_id, category, rate,
             taxable, taxable_currency, tax, tax_currency)
           select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, k.category, k.rate, 1, 'SEK', 999, 'SEK'
             from (values ('S', 25), ('S', 7), ('E', 0)) k (category, rate)`,
          [tenantId, TYPES.tax, id],
        );
      },
      true,
    );
    expect(await taxesOf(id)).toHaveLength(3);
    expect(await posted(id)).toMatchObject({ total: 12_500, tax_total: 2_500 });
    expect(await taxesOf(id)).toMatchObject([
      { category: 'S', rate: 25, taxable: 10_000, tax: 2_500, tax_code: 'S25' },
    ]);
  });
});

// ---------- refusals ----------

describe('a refused posting leaves nothing', () => {
  it('for what the document lacks, every issue at its place', async () => {
    const bare = await to.draft({ legal_entity: seller }, []);
    expect(await refusedPost(bare.id)).toEqual([
      { path: 'buyer_name', code: 'required' },
      { path: 'lines', code: 'no_lines' },
    ]);
    // The table gives today when none is sent: a person emptied it.
    await to.change('invoice', bare.id, { issue_date: null });
    expect(await refusedPost(bare.id)).toEqual(issue('issue_date', 'required'));
    expect(await refusedPost((await draft({}, [])).id)).toEqual(issue('lines', 'no_lines'));
    expect(await refusedPost((await draft({ currency: 'XQQ' })).id)).toEqual(
      issue('currency', 'unknown_currency'),
    );
    const mixed = await draft({}, [{}, { unit_price: EUR(100) }, { tax_code: 'S99' }]);
    const [, euro, unknown] = mixed.lines;
    expect(await refusedPost(mixed.id)).toEqual([
      { path: `lines.${euro}`, code: 'currency_mix' },
      { path: `lines.${unknown}`, code: 'unknown_tax_code' },
    ]);
    expect(await refusedPost((await draft({}, [{ quantity: -1 }])).id)).toEqual(
      issue('total', 'total_negative'),
    );
  });

  it('for its company: archived, without a pack, or taxed by another engine', async () => {
    const gone = await to.sweden();
    const abroadBuyer = { buyer_country: 'DE', buyer_vat_number: 'DE200000006' };
    const { id } = await draft({ legal_entity: gone, ...abroadBuyer });
    await archive(gone);
    // Nobody is asked about its buyer: a question counts for the day's cap.
    const adapter = vies();
    expect(await refusedPost(id, {}, { adapter })).toEqual(
      issue('legalEntityId', 'archived_entity'),
    );
    expect(adapter.calls).toEqual([]);
    const bare = await draft({ legal_entity: (await w.addEntity()).id });
    expect(await refusedPost(bare.id)).toEqual(issue('legalEntityId', 'pack_not_applied'));

    let asked = 0;
    const engine: TaxEngine = {
      name: 'provider',
      compute: async () => {
        asked += 1;
        return { ok: false, waiting: true, detail: 'a network' };
      },
    };
    const back = useTaxEnginesForTests([engine]);
    try {
      useXa(() => {});
      const american = (await w.addEntity({ country: 'XU', baseCurrency: 'USD' })).id;
      await applyPack(w.ctx, { legalEntityId: american });
      const abroad = await draft({ legal_entity: american }, [
        { unit_price: { amount: 100, currency: 'USD' } },
      ]);
      expect(await refusedPost(abroad.id)).toEqual(issue('legalEntityId', 'tax_engine_missing'));
      expect(asked).toBe(0);
    } finally {
      back();
    }
  });

  it('for want of a day is said in words when midnight falls between two readings', async () => {
    const { id } = await draft({ issue_date: null });
    await to.change('invoice', id, { issue_date: null });
    const deps = { adapter: null, now: pastMidnight() };
    expect(await refusedPost(id, {}, deps)).toEqual(issue('issue_date', 'required'));
    // With a day of its own the clock does not decide the tax, only when it was posted.
    const dated = await draft({ issue_date: '2026-06-15' });
    const { refused } = await post(admin, { id: dated.id }, { ...deps, now: pastMidnight() });
    expect(refused).toBeNull();
    expect(await invoice(dated.id)).toMatchObject({ issue_date: '2026-06-15', total: 12_500 });
  });

  it('for one line of 1,000 whose rate no table holds, named, with nothing written', async () => {
    const { id } = await draft({}, [{ unit_price: { amount: 4_321, currency: 'SEK' } }]);
    await fill(id, 999);
    const stored = () => storedRows(w.ws.tenantId, 'rt_invoice_line', id);
    const before = await stored();
    const wrong = before.find((line) => line.unit_price === 4_321)?.id;
    const back = useTaxEnginesForTests([tooHighAt(4_321)]);
    try {
      expect(await refusedPost(id)).toEqual(issue(`lines.${wrong}`, 'out_of_range'));
    } finally {
      back();
    }
    expect(await stored()).toEqual(before);
  }, 30_000);

  it('for one line more than a document may have; 1,000 are posted within the time of a change', async () => {
    const { id } = await draft();
    await fill(id, 999);
    const outcome = await post(admin, { id });
    expect(outcome.refused).toBeNull();
    // The API's own limit; the tests run with a longer one.
    expect(outcome.ms).toBeLessThan(5_000);
    expect(await invoice(id)).toMatchObject({ net_total: 109_900, total: 137_375 });
    const long = await draft();
    await fill(long.id, 1_000);
    expect(await refusedPost(long.id)).toEqual(issue('lines', 'too_many_lines'));
  }, 60_000);

  it('for who asks: no right to post, no such invoice, another version', async () => {
    const { id } = await draft();
    const sales = await memberOf(w, templateRole('sales'));
    expect(await refusedPost(id, {}, undefined, sales)).toBe('FORBIDDEN');
    const viewer = await memberOf(w, templateRole('viewer'));
    expect(await refusedPost(id, {}, undefined, viewer)).toBe('FORBIDDEN');
    const blind = await memberOf(w, adminWithout({}, { invoice: null }));
    expect(await refusedPost(id, {}, undefined, blind)).toBe('NOT_FOUND');
    for (const unknown of [newId(), 'no id']) {
      const { refused } = await post(admin, { id: unknown, expectedVersion: 1 });
      expect(refused).toBe('NOT_FOUND');
    }
    expect(await refusedPost(id, { expectedVersion: 7 })).toEqual({ conflict: 'stale_version' });
    // A finance member may.
    await posted(id, {}, undefined, await memberOf(w, templateRole('finance')));
  });

  it('for who asks: a draft that their rule on `post` leaves out', async () => {
    const role = adminWithout({});
    const rule = role.rules[TYPES.invoice];
    if (!rule) throw new Error('no rule');
    const known = {
      op: 'eq',
      left: { field: fieldId('invoice', 'buyer_name') },
      right: { value: 'Kim Berg' },
    };
    rule.actions = { ...rule.actions, post: { allow: true, when: { v: 1, root: known } } };
    const some = await memberOf(w, role);
    const { id } = await draft({ buyer_name: 'Somebody Else' });
    // They may read it and may post others: the refusal is that of the right on this one.
    expect(await some.store.allows(TYPES.invoice, 'post')).toBe(true);
    expect(await some.store.get(TYPES.invoice, id)).toMatchObject({ id });
    expect(await refusedPost(id, {}, undefined, some)).toBe('FORBIDDEN');
    await to.change('invoice', id, { buyer_name: 'Kim Berg' });
    expect((await posted(id, {}, undefined, some)).status).toBe('posted');
  });

  it('for a credit note, which no posting takes before it reads what it credits', async () => {
    // `kind` is the system's own column: nobody can make such a draft yet, the step of the credits will.
    const asCredit = (id: string) =>
      inTenant(
        'admin',
        'tenant',
        tenantId,
        async (c) => {
          await documentWrite(c, true);
          await must(c, `update tenant.rt_invoice set kind = 'credit_note' where id = $1::uuid`, [
            id,
          ]);
        },
        true,
      );
    const checkedNumber = 'DE181818188';
    const { id } = await draft({ buyer_country: 'DE', buyer_vat_number: checkedNumber });
    const bare = await draft({}, []);
    await asCredit(id);
    await asCredit(bare.id);
    const asked = vies();
    expect(await refusedPost(id, {}, { adapter: asked })).toEqual(issue('credits', 'required'));
    // Its tax is that of the invoice it credits, so nobody is asked about the buyer.
    expect(asked.calls).toEqual([]);
    expect(await refusedPost(bare.id)).toEqual([
      { path: 'credits', code: 'required' },
      { path: 'lines', code: 'no_lines' },
    ]);
    expect(await invoice(id)).toMatchObject({ kind: 'credit_note', status: 'draft', number: null });
    // Somebody from whom the kind is hidden is not told that it is one.
    const blind = await memberOf(w, adminWithout({ invoice: ['kind'] }));
    expect(await refusedPost(id, {}, undefined, blind)).toEqual(issue('id', 'hidden_field'));
  });

  it('for a buyer in a country that is none, typed or of the customer, and the draft says so too', async () => {
    const none = issue('buyer_country', 'invalid_country');
    // The prefix of Greek VAT numbers, and the letters people write for the United Kingdom.
    for (const country of ['EL', 'UK', 'EU', 'XX']) {
      const typed = await draft({ buyer_country: country }, [{ supply: 'goods' }]);
      const customer = await to.company({ country });
      const named = await draft({ customer }, [{ supply: 'goods' }]);
      for (const { id } of [typed, named]) {
        expect(await refusedPost(id), country).toEqual(none);
        const said = await calculateInvoice(admin, id, { adapter: null });
        expect(said, country).toMatchObject({ issues: none, total: null });
      }
    }
  }, 30_000);

  it('for its day: a closed period', async () => {
    const own = await to.sweden();
    await lockSales(own, '2026-06-30');
    const { id } = await draft({ legal_entity: own });
    expect(await refusedPost(id)).toEqual(issue('issue_date', 'period_locked'));
    const later = await draft({ legal_entity: own, issue_date: '2026-07-01' });
    expect((await posted(later.id)).number).toMatch(FIRST);
  });

  it('for a day whose terms lead out of the calendar', async () => {
    const { id } = await draft({ issue_date: '9999-12-20' });
    const refused = await refusedPost(id);
    expect(refused).toEqual([expect.objectContaining({ code: 'out_of_range' })]);
  });

  it('asks for the period before it takes a number', async () => {
    const own = await to.sweden();
    await lockSales(own, '2026-06-30');
    const { id } = await draft({ legal_entity: own });
    let taken = 0;
    usePostingFaultForTests(() => {
      taken += 1;
    });
    expect(await refusedPost(id)).toEqual(issue('issue_date', 'period_locked'));
    expect(taken).toBe(0);
  });

  it('when it was posted already', async () => {
    const { id } = await draft();
    await posted(id);
    expect(await refusedPost(id)).toEqual(issue('id', 'not_draft'));
    // And the store changes nothing of it any more.
    const { version } = await invoice(id);
    const values = valuesOf('invoice', { note: 'x' });
    const { store } = admin;
    const change = () => store.update(TYPES.invoice, id, { expectedVersion: version, values });
    expect(refusal(await errorOf(change))).toEqual([
      expect.objectContaining({ code: 'document_posted' }),
    ]);
    const remove = () => store.remove(TYPES.invoice, id, { expectedVersion: version });
    expect(refusal(await errorOf(remove))).toEqual([
      expect.objectContaining({ code: 'document_posted' }),
    ]);
    expect((await invoice(id)).version).toBe(version);
  });

  it('when it fails after its number was taken: the next posting gets that number', async () => {
    const own = await to.sweden();
    const { id } = await draft({ legal_entity: own });
    usePostingFaultForTests(() => {
      throw new Error('cut off');
    });
    expect(await refusedPost(id)).toEqual(new Error('cut off'));
    usePostingFaultForTests(null);
    expect((await posted(id)).number).toMatch(FIRST);
    const was = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => usePostingFaultForTests(() => {})).toThrow('not in production');
    } finally {
      process.env.NODE_ENV = was;
    }
  });

  it('when a number it prints exists', async () => {
    const own = await to.sweden();
    const { id } = await draft({ legal_entity: own });
    // As a posted invoice of this company from an older pattern holds it.
    const year = Number(ISSUED.slice(0, 4));
    const older = await draft({ legal_entity: own });
    await inTenant(
      'admin',
      'tenant',
      tenantId,
      async (c) => {
        await must(c, 'update tenant.rt_invoice set version = version where id = $1::uuid', [
          older.id,
        ]);
        expect(await postOutcome(c, older.id, `INV-${year}-000001`)).toBe(OK);
      },
      true,
    );
    expect(await refusedPost(id)).toEqual(issue(fieldId('invoice', 'number'), 'number_taken'));
    // A poster who may not see the number is not told where.
    const noNumber = await memberOf(w, adminWithout({ invoice: ['number'] }));
    expect(await refusedPost(id, {}, undefined, noNumber)).toEqual(issue('', 'number_taken'));
  });
});

// ---------- the reference ----------

describe('the payment reference', () => {
  it('is an OCR with the setting, else the number', async () => {
    const own = await to.sweden();
    const patch = { ocr: true };
    await setInvoicingSettings(w.ctx, { legalEntityId: own, patch });
    const header = await posted((await draft({ legal_entity: own })).id);
    const digits = String(header.number).replace(/\D/g, '');
    expect(header.payment_reference).toMatch(new RegExp(`^${digits}\\d+$`));
  });
});

describe('a pattern of the tenant of which no OCR can be made', () => {
  it('refuses the posting, and the number it took is free again', async () => {
    const field = objectOf('field', 'number', TYPES.invoice);
    const autoNumber = (field.body as { autoNumber: JsonObject }).autoNumber;
    const longer = {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: {
        ...field.body,
        autoNumber: { ...autoNumber, pattern: `INV-${'1'.repeat(20)}-{FY}-{seq:6}` },
      },
    } as unknown as ConfigObject;
    const own = await invoicingWorkspace([longer]);
    const client = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, client);
    const legalEntityId = await maker.sweden();
    await setInvoicingSettings(own.ctx, { legalEntityId, patch: { ocr: true } });
    const { id } = await maker.draft({ legal_entity: legalEntityId, buyer_name: 'Kim' });
    let taken = 0;
    usePostingFaultForTests(() => {
      taken += 1;
    });
    expect(await refusedPost(id, {}, undefined, client)).toEqual(
      issue('payment_reference', 'ocr_not_possible'),
    );
    expect(taken).toBe(1);
    const { version: expectedVersion } = await invoicingSettingsOf(own.ws.db, legalEntityId);
    await setInvoicingSettings(own.ctx, { legalEntityId, expectedVersion, patch: { ocr: false } });
    expect((await post(client, { id })).refused).toBeNull();
    const header = await storedInvoice(own.ws.tenantId, id);
    expect(header.number).toMatch(/-000001$/);
    expect(header.payment_reference).toBe(header.number);
  }, 60_000);
});

// ---------- the total the poster saw ----------

describe('the total the poster was shown', () => {
  it('stops a posting when somebody else changed a line, before any job has run', async () => {
    const other = await memberOf(w, templateRole('finance'));
    const lineOf = async (id: string) => String((await linesOf(id))[0]?.id);
    const changed = async () => {
      const { id } = await draft();
      const { version } = await invoice(id);
      const line = await lineOf(id);
      const row = await other.store.get(TYPES.line, line);
      await other.store.update(TYPES.line, line, {
        expectedVersion: row?.version ?? 0,
        values: valuesOf('line', { quantity: 7 }),
      });
      // Nothing of it shows on the header.
      expect((await invoice(id)).version).toBe(version);
      return { id, expectedVersion: Number(version) };
    };
    const { id, ...seen } = await changed();
    expect(await refusedPost(id, { ...seen, expectedTotal: SEK(12_500) })).toEqual({
      conflict: 'stale_version',
    });
    // Loaded again, with what it comes to now.
    expect(await posted(id, { ...seen, expectedTotal: SEK(87_500) })).toMatchObject({
      total: 87_500,
    });
    // Without it nothing notices: the posting takes the lines as they are stored.
    const { id: unsaid, ...version } = await changed();
    expect(await posted(unsaid, version)).toMatchObject({ total: 87_500 });
  });

  it('is held to the amount and to the currency', async () => {
    const { id } = await draft();
    for (const expectedTotal of [EUR(12_500), SEK(12_499), SEK(-12_500), SEK(12_500.5), SEK(0)]) {
      expect(await refusedPost(id, { expectedTotal })).toEqual({ conflict: 'stale_version' });
    }
    // What stands against the document is still said.
    const nameless = await draft({ buyer_name: null });
    expect(await refusedPost(nameless.id, { expectedTotal: SEK(1) })).toEqual(
      issue('buyer_name', 'required'),
    );
    await posted(id, { expectedTotal: SEK(12_500) });
  });

  it('is no way to ask for a hidden total', async () => {
    const { id } = await draft();
    const blind = await memberOf(w, NO_TOTAL);
    for (const amount of [12_500, 12_499]) {
      expect(await refusedPost(id, { expectedTotal: SEK(amount) }, undefined, blind)).toEqual(
        issue('expectedTotal', 'hidden_field'),
      );
    }
    // Said of what they sent, also when more is hidden from them.
    const blinder = await memberOf(w, adminWithout({ invoice: ['total'], line: ['unit_price'] }));
    expect(await refusedPost(id, { expectedTotal: SEK(1) }, undefined, blinder)).toEqual(
      issue('expectedTotal', 'hidden_field'),
    );
    await posted(id, {}, undefined, blind);
  });

  it('changes nothing for a command sent again', async () => {
    const { id } = await draft();
    const { version: expectedVersion } = await invoice(id);
    const input = { commandId: newId(), expectedVersion, expectedTotal: SEK(12_500) };
    const first = await posted(id, input);
    const before = await traces(id);
    for (const expectedTotal of [SEK(12_500), SEK(1)]) {
      const again = await post(admin, { id, ...input, expectedTotal });
      expect(again.refused).toBeNull();
      expect(again.row?.version).toBe(first.version);
    }
    expect(await traces(id)).toEqual(before);
  });
});

// ---------- generated invoices ----------

describe('30 generated invoices', () => {
  /** A seeded generator (mulberry32): the same invoices on every run. */
  const generator = (seed: number) => {
    let state = seed >>> 0;
    return (low: number, high: number): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return low + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * (high - low + 1));
    };
  };

  it('balance in the company`s currency, and the ledger takes each as an entry', async () => {
    const next = generator(20_260_615);
    const pick = <T>(of: readonly T[]) => of[next(0, of.length - 1)] as T;
    const seen = { currencies: new Set<string>(), several: 0, discounts: 0 };
    for (let n = 0; n < 30; n += 1) {
      const currency = pick(['SEK', 'EUR', 'JPY', 'KWD'] as const);
      const lines = Array.from({ length: next(1, 12) }, () => ({
        quantity: next(1, 9_999) / 1_000,
        unit_price: { amount: next(1, 1_000_000), currency },
        // Buyers at home only: what a consumer abroad is charged is no matter of the balance.
        tax_code: pick(['S25', 'S12', 'S6', 'E']),
        ...(next(0, 2) === 0 ? { discount_percent: next(1, 9_900) / 100 } : {}),
      }));
      const { id } = await draft({ currency }, lines);
      const rate = `${next(0, 20)}.${String(next(1, 999_999)).padStart(6, '0')}`;
      // `post` checks the sums of the stored base amounts.
      const { refused } = await post(admin, {
        id,
        ...(currency === 'SEK' ? {} : { exchangeRate: rate }),
      });
      const what = `invoice ${n}: ${currency} ${rate} ${JSON.stringify(lines)}`;
      expect(refused, what).toBeNull();

      const [header, own, taxes] = [await invoice(id), await linesOf(id), await taxesOf(id)];
      const entry = invoiceEntry(
        {
          kind: 'invoice',
          customerId: null,
          buyerVatNumber: null,
          totalBase: Number(header.total_base),
          lines: own.map((line) => ({
            netBase: Number(line.net_base),
            taxCode: String(line.posted_tax_code),
            category: String(line.tax_category),
            supply: 'goods' as const,
            revenueAccountId: null,
          })),
          taxRows: taxes.map((row) => ({
            taxCode: String(row.tax_code),
            category: String(row.category),
            taxableBase: Number(row.taxable_base),
            taxBase: Number(row.tax_base),
          })),
        },
        { role: (key) => key, taxAccount: () => null },
      );
      expect(entry, what).toMatchObject({ ok: true });
      seen.currencies.add(currency);
      if (taxes.length > 1) seen.several += 1;
      if (lines.some((line) => 'discount_percent' in line)) seen.discounts += 1;
    }
    // The seed gives what the case is about.
    expect(seen.currencies.size).toBe(4);
    expect(Math.min(seen.several, seen.discounts)).toBeGreaterThan(10);
  }, 60_000);
});

// ---------- currencies ----------

describe('an invoice in another currency', () => {
  const euro = (header: ValuesPatch = {}) =>
    draft({ currency: 'EUR', ...header }, [
      { unit_price: EUR(3_333) },
      { unit_price: EUR(3_333) },
      { unit_price: EUR(3_334), tax_code: 'S12' },
    ]);

  it('takes the rate of its day, or the one sent', async () => {
    const without = await euro({ issue_date: '2019-01-02' });
    expect(await refusedPost(without.id)).toEqual(issue('exchangeRate', 'no_rate'));
    await euroRate('11.2345');
    const { id } = await euro();
    expect(await posted(id)).toMatchObject({
      exchange_rate: 11.2345,
      currency: 'EUR',
      net_total: 10_000,
      net_total_base_currency: 'SEK',
      open_amount_currency: 'EUR',
    });
    expect(await posted((await euro()).id, { exchangeRate: '12' })).toMatchObject({
      exchange_rate: 12,
      net_total_base: 120_000,
    });
  });

  it.each(['17012.123456789012', '0.000000512345'])(
    'at the rate %s has the base amounts of the rate as it is stored',
    async (exchangeRate) => {
      const { id } = await euro();
      await posted(id, { exchangeRate });
      const [stored] = await sql<{ rate: string }>(
        tenantId,
        'select trim_scale(exchange_rate)::text as rate from tenant.rt_invoice where id = $1::uuid',
        [id],
      );
      const rate = String(stored?.rate);
      for (const row of await taxesOf(id)) {
        const at = (amount: unknown) => convertAmount(Number(amount), 'EUR', 'SEK', rate);
        expect([row.taxable_base, row.tax_base]).toEqual([at(row.taxable), at(row.tax)]);
      }
    },
  );

  it('computes with the rate as it is read back, where the text sent gives another amount', async () => {
    // 2,000,000,000.00 EUR: at the text sent the net in kronor ends in 802, at the stored rate in 803.
    const sent = '17012.123456789012';
    const amount = 200_000_000_000;
    const { id } = await draft({ currency: 'EUR' }, [{ unit_price: EUR(amount) }]);
    const header = await posted(id, { exchangeRate: sent });
    const [stored] = await sql<{ rate: string }>(
      tenantId,
      'select trim_scale(exchange_rate)::text as rate from tenant.rt_invoice where id = $1::uuid',
      [id],
    );
    const rate = String(stored?.rate);
    const net = convertAmount(amount, 'EUR', 'SEK', rate);
    expect(net).not.toBe(convertAmount(amount, 'EUR', 'SEK', sent));
    expect(header.net_total_base).toBe(net);
    expect((await linesOf(id)).map((line) => line.net_base)).toEqual([net]);
    expect((await taxesOf(id)).map((row) => row.taxable_base)).toEqual([net]);
  });

  it('refuses a rate that is none, one that is not needed, and amounts out of range', async () => {
    const { id } = await euro();
    for (const exchangeRate of ['999999999999.999999999999', '0', '-1', 'x', '1,5', '']) {
      expect(await refusedPost(id, { exchangeRate }), exchangeRate).toEqual(
        issue('exchangeRate', 'invalid_rate'),
      );
    }
    expect(await refusedPost(id, { exchangeRate: '999999999999' })).toEqual(
      issue('total', 'out_of_range'),
    );
    const home = await draft();
    expect(await refusedPost(home.id, { exchangeRate: '1' })).toEqual(
      issue('exchangeRate', 'not_needed'),
    );
  });
});

// ---------- the buyer's VAT number ----------

describe('the VAT number of a buyer abroad', () => {
  /** A check of `days` days ago. */
  const checkedAgo = (vatNumber: string, days: number) => {
    const then = new Date(Date.now() - days * 86_400_000);
    const answer = { status: 'valid' as const, checkedAt: then.toISOString() };
    return checkVatNumber(
      w.ctx,
      { vatNumber, requester: { legalEntityId: seller }, maxAgeDays: 0 },
      { adapter: { ...vies(), check: async () => answer }, now: () => then },
    );
  };
  const to_ = (buyer_vat_number: string) => draft({ buyer_country: 'DE', buyer_vat_number });
  const unavailable = () => ({ adapter: vies('unavailable') });

  it('is asked once for, and the audit row names the check', async () => {
    const adapter = vies();
    // The day is the one VIES names, here three days back, and not that of the posting.
    const checkedAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const check: typeof adapter.check = async (query) => ({
      ...(await adapter.check(query)),
      checkedAt,
    });
    const { id } = await to_('DE131313136');
    await posted(id, {}, { adapter: { ...adapter, check } });
    expect(adapter.calls).toHaveLength(1);
    const [row] = await audit(id);
    expect(row?.detail).toMatchObject({
      vatCheck: { day: checkedAt.slice(0, 10), requestIdentifier: '' },
    });
    // The number is in the changes at most, never beside them.
    const { changes: _changes, ...beside } = (row as { detail: JsonObject }).detail;
    expect(JSON.stringify(beside)).not.toContain('131313136');
  });

  it('with VIES down goes by a valid check of the last year, else it is refused', async () => {
    const { id } = await to_('DE141414149');
    expect(await refusedPost(id, {}, unavailable())).toEqual(
      issue('buyer_vat_number', 'vat_check_unavailable'),
    );
    await checkedAgo('DE141414149', 60);
    expect(await posted(id, {}, unavailable())).toMatchObject({ tax_total: 0 });
    await checkedAgo('DE151515152', 400);
    expect(await refusedPost((await to_('DE151515152')).id, {}, unavailable())).toEqual(
      issue('buyer_vat_number', 'vat_check_unavailable'),
    );
  });

  it('that is invalid is refused at the line', async () => {
    const adapter = vies('invalid');
    const { id, lines } = await to_('DE161616162');
    // The answer of VIES is kept: only the posting leaves nothing.
    const { refused } = await post(admin, { id }, { adapter });
    expect(refused).toEqual(issue(`lines.${lines[0]}`, 'vat_number_invalid'));
    expect((await invoice(id)).status).toBe('draft');
  });
});

// ---------- the same command again ----------

describe('a command sent again', () => {
  it('answers the first posting, and names no other', async () => {
    const { id } = await draft();
    const commandId = newId();
    const { version: expectedVersion } = await invoice(id);
    const first = await posted(id, { commandId, expectedVersion });
    const before = await traces(id);
    const again = await post(admin, { id, commandId, expectedVersion });
    expect(again.refused).toBeNull();
    expect(again.row?.version).toBe(first.version);
    expect(await traces(id)).toEqual(before);
    const other = await draft();
    expect(await refusedPost(other.id, { commandId })).toEqual(issue('commandId', 'key_reused'));
    expect(await refusedPost(other.id, { commandId: 'x' })).toEqual(
      issue('commandId', 'invalid_format'),
    );
  });

  it('ten times at once posts once', async () => {
    const own = await to.sweden();
    const { id } = await draft({ legal_entity: own });
    const input = { id, commandId: newId(), expectedVersion: (await invoice(id)).version };
    const all = await Promise.all(Array.from({ length: 10 }, () => post(admin, input)));
    expect(all.map((o) => o.refused)).toEqual(Array(10).fill(null));
    expect(new Set(all.map((o) => o.row?.version)).size).toBe(1);
    expect(await audit(id)).toHaveLength(1);
    expect((await posted((await draft({ legal_entity: own })).id)).number).toMatch(/2$/);
  });

  it('answers it although the posting would be refused by now', async () => {
    const own = await to.sweden();
    const adapter = vies();
    const drafts = await memberOf(w, onlyDrafts);
    const { id } = await draft(
      {
        legal_entity: own,
        currency: 'EUR',
        buyer_country: 'DE',
        buyer_vat_number: 'DE171717175',
        // No rate is known of this day: the first call sends one, the second does not.
        issue_date: '2018-01-02',
      },
      [{ unit_price: EUR(100) }],
    );
    const input = { commandId: newId(), expectedVersion: (await invoice(id)).version };
    const first = await posted(id, { ...input, exchangeRate: '11' }, { adapter }, drafts);
    await archive(own);
    const again = await post(drafts, { id, ...input }, { adapter: vies('unavailable') });
    expect(again.refused).toBeNull();
    expect(again.row?.version).toBe(first.version);
    // Another command of the same person is told that there is no draft any more.
    expect(await refusedPost(id, {}, undefined, drafts)).toEqual(issue('id', 'not_draft'));
  });

  it('after a refusal posts, once the reason is gone', async () => {
    const { id } = await draft({ buyer_name: null });
    const commandId = newId();
    expect(await refusedPost(id, { commandId })).toEqual(issue('buyer_name', 'required'));
    await to.change('invoice', id, { buyer_name: 'Kim Berg' });
    await posted(id, { commandId });
  });
});

// ---------- what the poster may see ----------

describe('what is hidden from the poster', () => {
  it('stops no sound invoice: the amounts are those another poster gets', async () => {
    await checked(w, seller, 'DE181818188');
    const of = async (client: InvoicingContext) => {
      const { id } = await draft({ buyer_country: 'DE', buyer_vat_number: 'DE181818188' }, [
        { quantity: 3 },
        { tax_code: 'S25', unit_price: SEK(333) },
      ]);
      const { net_total, tax_total, total } = await posted(id, {}, undefined, client);
      return { net_total, tax_total, total, taxes: (await taxesOf(id)).map((t) => t.category) };
    };
    const all = await of(admin);
    for (const role of [
      adminWithout({ line: ['unit_price'] }),
      adminWithout({ invoice: ['buyer_vat_number', 'buyer_country'] }),
      adminWithout({}, { line: null }),
      adminWithout({}, { line: { read: { allow: true, when: ofLine(1) } } as never }),
    ]) {
      expect(await of(await memberOf(w, role))).toEqual(all);
    }
  });

  it('hides the cause of a refusal: one answer for every cause', async () => {
    const unsound = [
      (await draft({}, [{}, { unit_price: EUR(1) }])).id,
      (await draft({}, [{ tax_code: 'S99' }])).id,
      (await draft({}, [])).id,
      (await draft({ buyer_country: 'DE', buyer_vat_number: 'DE191919191' })).id,
      (await draft({ currency: 'XQQ' })).id,
      (await draft({ currency: 'EUR', issue_date: '2019-01-02' }, [{ unit_price: EUR(1) }])).id,
    ];
    for (const role of [
      adminWithout({ line: ['unit_price'] }),
      adminWithout({ invoice: ['buyer_vat_number'] }),
      adminWithout({ invoice: ['status'] }),
      // No rule on the lines at all: none of them is theirs to hear of.
      adminWithout({}, { line: null }),
    ]) {
      const client = await memberOf(w, role);
      for (const id of unsound) {
        expect(await refusedPost(id, {}, undefined, client)).toEqual(issue('id', 'hidden_field'));
      }
      // What they sent themselves is still answered.
      expect(
        await refusedPost(unsound[0] as string, { exchangeRate: 'x' }, undefined, client),
      ).toEqual(issue('exchangeRate', 'invalid_rate'));
    }
    // A line their rules leave out.
    const some = await memberOf(
      w,
      adminWithout({}, { line: { read: { allow: true, when: ofLine(1) } } as never }),
    );
    expect(await refusedPost(unsound[0] as string, {}, undefined, some)).toEqual(
      issue('id', 'hidden_field'),
    );
    // Somebody who sees all of it is told, and so is a poster who sees less of something else.
    const noNote = await memberOf(w, adminWithout({ invoice: ['note'] }));
    expect(await refusedPost(unsound[2] as string, {}, undefined, noNote)).toEqual(
      issue('lines', 'no_lines'),
    );
  }, 60_000);

  it('hides that a field the posting would fill is empty', async () => {
    // Without a due date the terms lead out of the calendar; with one they are not asked.
    const { id } = await draft({ issue_date: '9999-12-20' });
    const blind = await memberOf(w, adminWithout({ invoice: ['due_date'] }));
    expect(await refusedPost(id, {}, undefined, blind)).toEqual(issue('id', 'hidden_field'));
  });

  it('is never copied from the customer', async () => {
    const customer = await to.company({
      name: 'Secret AB',
      country: 'SE',
      billing_email: 'secret@example.test',
      payment_terms_days: 5,
    });
    const nameless = await memberOf(w, adminWithout({ company: ['name'] }));
    const { id } = await to.draft({ legal_entity: seller, customer });
    expect(await refusedPost(id, {}, undefined, nameless)).toEqual(issue('buyer_name', 'required'));
    // The same as for a customer without one that they may not see.
    const less = await memberOf(
      w,
      adminWithout({ company: ['billing_email', 'payment_terms_days'] }),
    );
    expect(await posted(id, {}, undefined, less)).toMatchObject({
      buyer_name: 'Secret AB',
      buyer_email: null,
      due_date: '2026-07-15',
    });
    // A VAT number they may not see: the same refusal, whether there is one or not.
    const noVat = await memberOf(w, adminWithout({ company: ['vat_number'] }));
    for (const vat_number of ['DE181818188', null]) {
      const buyer = await to.company({ country: 'DE', vat_number });
      const other = await to.draft({ legal_entity: seller, customer: buyer });
      expect(await refusedPost(other.id, {}, undefined, noVat)).toEqual(
        issue('buyer_vat_number', 'buyer_vat_required'),
      );
    }
  });

  it('is not guessed: an empty supply under a product whose kind they may not see', async () => {
    const noKind = await memberOf(w, adminWithout({ product: ['kind'] }));
    const { id, lines } = await draft({ buyer_country: 'NO' }, [
      { product: await to.product({ kind: 'goods' }) },
    ]);
    // The field starts as `services`, so it is emptied by hand.
    await to.change('line', String(lines[0]), { supply: null });
    expect(await refusedPost(id, {}, undefined, noKind)).toEqual(
      issue(`lines.${lines[0]}`, 'supply_required'),
    );
    await posted(id);
    expect((await linesOf(id)).map((line) => line.tax_category)).toEqual(['G']);
  });

  it('is cut from the log, which says who posted', async () => {
    const { id } = await draft();
    await posted(id);
    const [row] = await audit(id);
    expect(row).toMatchObject({
      action: 'invoicing.document.post',
      actor: w.ws.members.admin.userId,
      detail: { typeId: TYPES.invoice, version: (await invoice(id)).version },
    });
    expect(Object.keys(row?.detail as JsonObject).sort()).toEqual(['changes', 'typeId', 'version']);
    const changes = (row as { detail: { changes: Record<string, unknown> } }).detail.changes;
    expect(changes[fieldId('invoice', 'total')]).toEqual([null, SEK(12_500)]);
    await expectEventPerVersion(tenantId, id);
    const events = await sql(
      tenantId,
      `select payload from (select topic, payload from tenant.outbox
         union all select topic, payload from tenant.outbox_v2) o
        where topic = 'invoicing.document.posted' and payload ->> 'id' = $1`,
      [id],
    );
    expect(events).toEqual([
      { payload: { typeId: TYPES.invoice, id, kind: 'invoice', legalEntityId: seller } },
    ]);
  });
});

/** A condition on a line: its position. */
function ofLine(position: number) {
  const left = { field: fieldId('line', 'position') };
  return { v: 1, root: { op: 'eq', left, right: { value: position } } };
}

const audit = (id: string) =>
  sql<{ action: string; actor: string; detail: JsonObject }>(
    tenantId,
    `select action, actor_user_id::text as actor, detail
       from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
      where object_id = $1 and action = 'invoicing.document.post'`,
    [id],
  );

// ---------- at the same time ----------

describe('postings at the same time', () => {
  it('of one invoice by two posters: one wins', async () => {
    const { id } = await draft();
    const finance = await memberOf(w, templateRole('finance'));
    const expectedVersion = (await invoice(id)).version;
    const both = await Promise.all([
      post(admin, { id, expectedVersion }),
      post(finance, { id, expectedVersion }),
    ]);
    const lost = both.filter((o) => o.refused !== null);
    expect(lost).toHaveLength(1);
    expect(lost[0]?.refused).toEqual(issue('id', 'not_draft'));
    expect(await audit(id)).toHaveLength(1);
  });

  it('the first two of a company, many rounds: both are posted', async () => {
    for (let round = 0; round < 8; round += 1) {
      const own = await to.sweden();
      const ids = [
        (await draft({ legal_entity: own })).id,
        (await draft({ legal_entity: own })).id,
      ];
      const both = await Promise.all(ids.map((id) => post(admin, { id })));
      expect(both.map((o) => o.refused)).toEqual([null, null]);
      expect((await numbersOf(ids)).sort()).toEqual([1, 2]);
    }
  }, 60_000);

  it('thirty of them: numbers without a gap', async () => {
    const own = await to.sweden();
    const ids: string[] = [];
    for (let i = 0; i < 30; i += 1) ids.push((await draft({ legal_entity: own })).id);
    const all = await Promise.all(ids.map((id) => post(admin, { id })));
    expect(all.map((o) => o.refused)).toEqual(Array(30).fill(null));
    const numbers = (await numbersOf(ids)).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  }, 60_000);

  it('beside a person saving a line, many rounds: no deadlock, and the amounts are of the lines', async () => {
    const outcomes = new Set<string>();
    for (let round = 0; round < 16; round += 1) {
      const { id, lines } = await draft({}, [{}, {}, {}]);
      const save = (line: string) =>
        errorOf(async () => {
          await to.change('line', line, { quantity: 2 });
          return 'saved';
        });
      const [outcome, ...saves] = await Promise.all([
        post(admin, { id }),
        ...[...lines].reverse().map(save),
      ]);
      for (const error of saves) {
        if (error === 'no error was thrown' || error instanceof ConflictError) continue;
        expect(refusal(error)).toEqual([expect.objectContaining({ code: 'document_posted' })]);
      }
      outcomes.add(outcome.refused === null ? 'posted' : JSON.stringify(outcome.refused));
      if (outcome.refused === null) {
        const quantities = (await linesOf(id)).map((l) => Number(l.quantity));
        expect((await invoice(id)).net_total).toBe(
          quantities.reduce((sum, quantity) => sum + quantity * 10_000, 0),
        );
      }
    }
    outcomes.delete('posted');
    outcomes.delete(JSON.stringify({ conflict: 'stale_version' }));
    expect([...outcomes]).toEqual([]);
  }, 60_000);

  it('beside the job that keeps the draft`s figures: no deadlock', async () => {
    for (let round = 0; round < 8; round += 1) {
      const { id } = await draft({}, [{}, {}]);
      const { version } = await invoice(id);
      const eventId = newId();
      const run = recalcInvoices(
        {
          job: 'invoicing.recalc',
          tenantId,
          attempt: 1,
          lastAttempt: false,
          signal: new AbortController().signal,
          db: w.ws.db,
          actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
          event: {
            id: eventId,
            topic: 'record.updated',
            payload: { typeId: TYPES.invoice, id, version },
            createdAt: new Date(),
          },
          idempotencyKey: `invoicing.recalc:${eventId}`,
          commit: (change) => commitChange(w.ws.db, change),
        },
        { adapter: null },
      );
      const [outcome] = await Promise.all([post(admin, { id, expectedVersion: version }), run]);
      if (outcome.refused !== null) expect(outcome.refused).toEqual({ conflict: 'stale_version' });
      if (outcome.refused !== null) await posted(id);
      expect((await invoice(id)).total).toBe(25_000);
    }
  }, 60_000);
});

const numbersOf = async (ids: string[]) =>
  Promise.all(ids.map(async (id) => Number(String((await invoice(id)).number).slice(-6))));

describe('what changes between the reading and the lock', () => {
  /** An adapter that runs `change` while the posting waits for VIES: after everything was read. */
  const during = (change: () => Promise<unknown>) => ({
    adapter: {
      ...vies(),
      check: async (): Promise<ViesAnswer> => {
        await change();
        return { status: 'valid', checkedAt: new Date().toISOString() };
      },
    },
  });
  let asked = 0;
  /** A draft whose posting asks VIES: every number is new. */
  const abroad = async (header: ValuesPatch = {}) => {
    asked += 1;
    const base = String(20_000_000 + asked).padStart(8, '0');
    // ISO 7064 MOD 11,10, the check digit of a German number.
    let rest = 10;
    for (const digit of base) {
      const sum = (Number(digit) + rest) % 10 || 10;
      rest = (2 * sum) % 11;
    }
    const customer = await to.company({
      country: 'DE',
      vat_number: `DE${base}${(11 - rest) % 10}`,
    });
    return { customer, ...(await draft({ customer, ...header }, [{}, {}])) };
  };
  const changed = async (
    change: (of: { id: string; lines: string[]; customer: string }) => unknown,
  ) => {
    const of = await abroad();
    const { refused } = await post(
      admin,
      { id: of.id },
      during(async () => change(of)),
    );
    expect((await invoice(of.id)).status).toBe('draft');
    expect(await audit(of.id)).toEqual([]);
    return refused;
  };
  const STALE = { conflict: 'stale_version' };

  it('a line, one more, one less, the header or the customer: the poster looks again', async () => {
    expect(
      await changed((of) => to.change('line', of.lines[1] as string, { quantity: 9 })),
    ).toEqual(STALE);
    expect(await changed((of) => to.line(of.id))).toEqual(STALE);
    expect(await changed((of) => to.remove('line', of.lines[0] as string))).toEqual(STALE);
    expect(await changed((of) => to.change('invoice', of.id, { note: 'x' }))).toEqual(STALE);
    expect(await changed((of) => to.change('company', of.customer, { name: 'New AB' }))).toEqual(
      STALE,
    );
    const gone = await changed((of) => to.remove('invoice', of.id)).catch(() => 'NOT_FOUND');
    expect(gone).toBe('NOT_FOUND');
  });

  it('a line past the thousandth: the poster looks again, and the change reads no part of them', async () => {
    const of = await abroad();
    await fill(of.id, 998);
    const { refused } = await post(
      admin,
      { id: of.id },
      during(() => to.line(of.id)),
    );
    expect(refused).toEqual(STALE);
    expect((await invoice(of.id)).status).toBe('draft');
    expect(await linesOf(of.id)).toHaveLength(1_001);
  }, 30_000);

  it('what a poster may not see makes no difference: no posting is stale for that alone', async () => {
    const less = await memberOf(
      w,
      adminWithout({ line: ['quantity'], company: ['billing_email'], invoice: ['buyer_country'] }),
    );
    const { id } = await abroad();
    await posted(id, {}, { adapter: vies() }, less);
  });

  it('the company: archived, or another country, currency or VAT number', async () => {
    for (const [change, answer] of [
      [(own: string) => archive(own), issue('legalEntityId', 'archived_entity')],
      [(own: string) => entityChange(own, { vatNumber: 'SE556677889902' }), STALE],
      [(own: string) => entityChange(own, { baseCurrency: 'EUR' }), STALE],
    ] as const) {
      const own = await to.sweden();
      const { id } = await abroad({ legal_entity: own });
      const { refused } = await post(
        admin,
        { id },
        during(() => change(own)),
      );
      expect(refused).toEqual(answer);
      expect((await invoice(id)).status).toBe('draft');
    }
  });
});

const entityChange = async (id: string, patch: Partial<EntityInput>) => {
  const [row] = await sql<{ version: number }>(
    tenantId,
    'select version from tenant.legal_entities where id = $1::uuid',
    [id],
  );
  return updateEntity(w.ctx, { id, expectedVersion: Number(row?.version), patch });
};

describe('beside a change of its company, in both orders', () => {
  /** Lets a posting reach the write of its header, starts `other` there and waits until it waits. */
  async function postFirst(own: string, other: () => Promise<unknown>) {
    const { id } = await draft({ legal_entity: own });
    let second: Promise<unknown> = Promise.resolve();
    usePostingFaultForTests(async (tx: TenantWriteTx) => {
      const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      second = errorOf(other);
      await untilWaiting(Number(row?.pid));
    });
    await posted(id);
    return second;
  }
  /** Holds `text` on the company while a posting waits for it, then commits it. */
  async function otherFirst(own: string, text: string, params: unknown[] = []) {
    const { id } = await draft({ legal_entity: own });
    let posting: Promise<Awaited<ReturnType<typeof post>>> | null = null;
    await whileHeld(
      tenantId,
      text,
      [own, ...params],
      async ({ waiter }) => {
        posting = post(admin, { id });
        await waiter();
      },
      true,
    );
    const outcome = await (posting as unknown as ReturnType<typeof post>);
    expect((await invoice(id)).status).toBe('draft');
    return outcome.refused;
  }

  it('archiving it', async () => {
    const [a, b] = [await to.sweden(), await to.sweden()];
    expect(await postFirst(a, () => archive(a))).toBe('no error was thrown');
    const text = `update tenant.legal_entities set archived_at = now(), version = version + 1
                   where id = $1::uuid returning id`;
    expect(await otherFirst(b, text)).toEqual(issue('legalEntityId', 'archived_entity'));
    // A company that has posted before writes nothing on its own row any more: the posting still
    // waits for the change of it, and reads the row after the wait.
    usePostingFaultForTests(null);
    const c = await to.sweden();
    await posted((await draft({ legal_entity: c })).id);
    expect(await otherFirst(c, text)).toEqual(issue('legalEntityId', 'archived_entity'));
    const d = await to.sweden();
    await posted((await draft({ legal_entity: d })).id);
    const renumbered = `update tenant.legal_entities set vat_number = 'SE556677889902',
                          version = version + 1 where id = $1::uuid returning id`;
    expect(await otherFirst(d, renumbered)).toEqual({ conflict: 'stale_version' });
  }, 30_000);

  it('another base currency', async () => {
    const [a, b] = [await to.sweden(), await to.sweden()];
    const change = () => entityChange(a, { baseCurrency: 'EUR' });
    expect(refusal(await postFirst(a, change))).toEqual([
      expect.objectContaining({ path: 'baseCurrency' }),
    ]);
    const text = `update tenant.legal_entities set base_currency = 'EUR', version = version + 1
                   where id = $1::uuid returning id`;
    expect(await otherFirst(b, text)).toEqual({ conflict: 'stale_version' });
  });

  it('closing its period', async () => {
    const [a, b] = [await to.sweden(), await to.sweden()];
    expect(await postFirst(a, () => lockSales(a))).toBe('no error was thrown');
    // As `lockPeriod` does it: the row of the company first, then the lock.
    const text = `with e as (select tenant_id, id from tenant.legal_entities where id = $1::uuid for update)
      insert into tenant.period_locks (tenant_id, legal_entity_id, area, locked_through)
      select tenant_id, id, 'sales', '2026-11-30' from e returning legal_entity_id`;
    expect(await otherFirst(b, text)).toEqual(issue('issue_date', 'period_locked'));
  });
});

// ---------- later ----------

describe('after the posting', () => {
  it('a newer pack changes nothing of it', async () => {
    try {
      useXa(() => {});
      const own = (await w.addEntity({ country: 'XA', baseCurrency: 'EUR' })).id;
      await applyPack(w.ctx, { legalEntityId: own });
      const { id } = await draft({ legal_entity: own }, [{ unit_price: EUR(10_000) }]);
      await posted(id);
      const before = [await invoice(id), await linesOf(id), await taxesOf(id)];
      useXa((pack) => {
        pack.version = '2099-01-01';
      });
      await applyPack(w.ctx, { legalEntityId: own });
      expect([await invoice(id), await linesOf(id), await taxesOf(id)]).toEqual(before);
    } finally {
      usePackRegistryForTests(null);
    }
  });
});

// ---------- a tenant's own fields ----------

describe('a customer the tenant defined otherwise', () => {
  const THING = newId();
  const thing = [
    {
      id: THING,
      kind: 'record_type',
      key: 'x_thing',
      rev: 1,
      body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
    },
    {
      id: newId(),
      kind: 'field',
      key: 'x_name',
      rev: 1,
      body: { typeId: THING, type: 'text', name: { en: 'Name' }, order: 10 },
    },
  ] as ConfigObject[];

  /** Posts a draft of a workspace of its own as `client` and answers what it said and holds. */
  async function inOwn(own: InvoicingWorkspace, values: (customer: string) => ValuesPatch) {
    const role = adminWithout({});
    role.rules[THING] = { read: { allow: true }, create: { allow: true } };
    const client = await memberOf(own, role);
    const maker = documentMaker(own, client);
    const entity = await maker.sweden();
    const customer = (await client.store.create(THING, { values: {} })).id;
    const id = await maker.make('invoice', { legal_entity: entity, issue_date: ISSUED });
    await maker.line(id);
    const row = await client.store.get(TYPES.invoice, id);
    await client.store.update(TYPES.invoice, id, {
      expectedVersion: row?.version ?? 0,
      values: values(customer),
    });
    const nameless = (await post(client, { id })).refused;
    const now = await client.store.get(TYPES.invoice, id);
    await client.store.update(TYPES.invoice, id, {
      expectedVersion: now?.version ?? 0,
      values: valuesOf('invoice', { buyer_name: 'Typed AB' }),
    });
    expect((await post(client, { id })).refused).toBeNull();
    return { nameless, header: await storedInvoice(own.ws.tenantId, id) };
  }

  it('without a name and payment terms: both come from elsewhere', async () => {
    const field = objectOf('field', 'customer', TYPES.invoice);
    const pointed = {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: { ...field.body, targetTypeId: THING },
    } as ConfigObject;
    const own = await invoicingWorkspace([...thing, pointed]);
    const { nameless, header } = await inOwn(own, (customer) => valuesOf('invoice', { customer }));
    expect(nameless).toEqual(issue('buyer_name', 'required'));
    expect(header).toMatchObject({ buyer_name: 'Typed AB', due_date: '2026-07-15', total: 12_500 });
  }, 60_000);

  it('is refused in words when the tenant took the numbering away, also where it is hidden', async () => {
    const field = objectOf('field', 'number', TYPES.invoice);
    const { autoNumber: _taken, ...body } = field.body as JsonObject;
    const plain = { ...field, base: { layer: w.ws.pin.templateId, rev: field.rev }, body };
    const own = await invoicingWorkspace([plain as unknown as ConfigObject]);
    const sees = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, sees);
    const { id } = await maker.draft({ legal_entity: await maker.sweden(), buyer_name: 'Kim' });
    const number = fieldId('invoice', 'number');
    for (const [hidden, path] of [
      [[], number],
      [['number'], ''],
      [['buyer_vat_number'], number],
    ] as const) {
      const client = await memberOf(own, adminWithout({ invoice: [...hidden] }));
      expect(await refusedPost(id, {}, undefined, client)).toEqual(
        issue(path, 'no_number_at_posting'),
      );
    }
  }, 60_000);

  it('whose field is no reference: its value is no record, and the buyer is typed', async () => {
    const field = objectOf('field', 'customer', TYPES.invoice);
    const base = { layer: w.ws.pin.templateId, rev: field.rev };
    const { indexed: _indexed, targetTypeId: _target, ...body } = field.body as JsonObject;
    const PERSON = newId();
    const own = await invoicingWorkspace([
      { id: field.id, kind: 'field', key: field.key, rev: field.rev, base, removed: true },
      { id: PERSON, kind: 'field', key: 'x_person', rev: 1, body: { ...body, type: 'user' } },
    ] as unknown as ConfigObject[]);
    const client = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, client);
    const legal_entity = await maker.sweden();
    const { userId } = own.ws.members.admin;
    const of = async (values: ValuesPatch) => {
      const { id } = await maker.draft({ legal_entity, ...values });
      const row = await client.store.get(TYPES.invoice, id);
      await client.store.update(TYPES.invoice, id, {
        expectedVersion: row?.version ?? 0,
        values: { [PERSON]: userId },
      });
      return id;
    };
    expect(await refusedPost(await of({}), {}, undefined, client)).toEqual(
      issue('buyer_name', 'required'),
    );
    const id = await of({ buyer_name: 'Typed AB' });
    expect((await post(client, { id })).refused).toBeNull();
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({
      customer_id: userId,
      buyer_name: 'Typed AB',
      due_date: '2026-07-15',
      total: 12_500,
    });
  }, 60_000);

  it('whose address the invoice`s own field cannot hold: said in words, with nothing written', async () => {
    // The tenant maps the column with a field of one line; the customer's address has two.
    const field = objectOf('field', 'buyer_address', TYPES.invoice);
    const base = { layer: w.ws.pin.templateId, rev: field.rev };
    const ONE_LINE = newId();
    const own = await invoicingWorkspace([
      { id: field.id, kind: 'field', key: field.key, rev: field.rev, base, removed: true },
      {
        id: ONE_LINE,
        kind: 'field',
        key: 'x_address',
        rev: 1,
        body: { ...(field.body as JsonObject), type: 'text' },
      },
    ] as unknown as ConfigObject[]);
    const client = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, client);
    const customer = await maker.company({
      country: 'SE',
      billing_address: 'Street 1\n111 22 Town',
    });
    const { id } = await maker.draft({ legal_entity: await maker.sweden(), customer });
    expect(await refusedPost(id, {}, undefined, client)).toEqual(
      issue('buyer_address', 'invalid_format'),
    );
    // Hidden from the poster, the field is not said to be empty.
    const role = adminWithout({});
    const rule = role.rules[TYPES.invoice];
    if (!rule) throw new Error('no rule');
    rule.fields = { ...rule.fields, [ONE_LINE]: 'hidden' };
    expect(await refusedPost(id, {}, undefined, await memberOf(own, role))).toEqual(
      issue('id', 'hidden_field'),
    );
    // Typed on the invoice in a form the field takes, nothing is copied.
    const row = await client.store.get(TYPES.invoice, id);
    await client.store.update(TYPES.invoice, id, {
      expectedVersion: row?.version ?? 0,
      values: { [ONE_LINE]: 'Street 1, 111 22 Town' },
    });
    expect((await post(client, { id })).refused).toBeNull();
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({
      status: 'posted',
      buyer_address: 'Street 1, 111 22 Town',
    });
  }, 60_000);

  /** The template's field `key`, worked out by a formula. */
  const template = (key: string, type: string, computed: JsonObject) => {
    const field = objectOf('field', key, type);
    const { defaultValue: _none, required: _any, ...body } = field.body as JsonObject;
    const base = { layer: w.ws.pin.templateId, rev: field.rev };
    return { ...field, base, body: { ...body, computed } } as unknown as ConfigObject;
  };

  it('whose field for the seller`s address holds one line: said in words, with nothing written', async () => {
    const field = objectOf('field', 'seller_address', TYPES.invoice);
    const address = newId();
    const base = { layer: w.ws.pin.templateId, rev: field.rev };
    const own = await invoicingWorkspace([
      { id: field.id, kind: 'field', key: field.key, rev: field.rev, base, removed: true },
      {
        id: address,
        kind: 'field',
        key: 'x_address',
        rev: 1,
        body: { ...(field.body as JsonObject), type: 'text' },
      },
    ] as unknown as ConfigObject[]);
    const client = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, client);
    const [two, one] = [
      await maker.sweden({ address: { line1: 'Street 1', postalCode: '111 22', city: 'Town' } }),
      await maker.sweden({ address: { line1: 'Street 1, 111 22 Town' } }),
    ];
    const { id } = await maker.draft({ legal_entity: two, buyer_name: 'Kim Berg' });
    expect(await refusedPost(id, {}, undefined, client)).toEqual(
      issue('seller_address', 'invalid_format'),
    );
    // Hidden from the poster, the field is not said to be of another form.
    const role = adminWithout({});
    const rule = role.rules[TYPES.invoice];
    if (!rule) throw new Error('no rule');
    rule.fields = { ...rule.fields, [address]: 'hidden' };
    expect(await refusedPost(id, {}, undefined, await memberOf(own, role))).toEqual(
      issue('id', 'hidden_field'),
    );
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({
      status: 'draft',
      number: null,
    });
    await maker.change('invoice', id, { legal_entity: one });
    expect((await post(client, { id })).refused).toBeNull();
  }, 60_000);

  it('is refused when a formula would make it contradict itself, or keeps a field empty', async () => {
    const said = async (field: ConfigObject, bought = false) => {
      const own = await invoicingWorkspace([field]);
      const client = await memberOf(own, templateRole('admin'));
      const maker = documentMaker(own, client);
      const { id } = await maker.draft({
        legal_entity: await maker.sweden(),
        buyer_name: 'Kim',
        ...(bought ? { customer: await maker.company({ country: 'SE' }) } : {}),
      });
      const before = await traces(id, own.ws.tenantId);
      const { refused } = await post(client, { id });
      if (refused !== null) expect(await traces(id, own.ws.tenantId)).toEqual(before);
      const [line] = await storedRows(own.ws.tenantId, 'rt_invoice_line', id);
      const { status, number, total } = await storedInvoice(own.ws.tenantId, id);
      return { refused, status, number, total, net: line?.net_amount, code: line?.tax_code };
    };
    // The amounts are computed without the discount, and writing them would give the line one.
    const discount = { formula: 'IF(AMOUNT(net_amount) > 5, 50, 0)' };
    expect(await said(template('discount_percent', TYPES.line, discount))).toEqual({
      refused: issue('lines', 'formula_conflict'),
      status: 'draft',
      number: null,
      total: null,
      net: null,
      code: null,
    });
    // The customer's country cannot be kept on the invoice.
    const none = { formula: 'IF(LEN(note) > 1000, "SE", "")' };
    const country = template('buyer_country', TYPES.invoice, none);
    expect(await said(country, true)).toMatchObject({
      refused: issue('buyer_country', 'formula_conflict'),
      status: 'draft',
      number: null,
    });
    // Nor may the posting itself empty what stood there: this one goes with the reference.
    const gone = { formula: 'IF(LEN(payment_reference) > 0, "", "556000-0001")' };
    const registered = template('buyer_registration_number', TYPES.invoice, gone);
    expect(await said(registered)).toMatchObject({
      refused: issue('buyer_registration_number', 'formula_conflict'),
      status: 'draft',
      number: null,
    });
    // Without a customer there is nothing to keep; a line keeps its code as `posted_tax_code`.
    expect(await said(country)).toMatchObject({ refused: null, total: 12_500 });
    const empty = { formula: 'IF(quantity > 1000, "S25", "")' };
    expect(await said(template('tax_code', TYPES.line, empty))).toMatchObject({
      refused: null,
      total: 12_500,
    });
  }, 120_000);

  it('is refused when a formula of the header reads what the posting writes, also over a second field', async () => {
    const said = async (fields: ConfigObject[]) => {
      const own = await invoicingWorkspace(fields);
      const client = await memberOf(own, templateRole('admin'));
      const maker = documentMaker(own, client);
      const { id } = await maker.draft({ legal_entity: await maker.sweden(), buyer_name: 'Kim' });
      const tenant = own.ws.tenantId;
      const before = await traces(id, tenant);
      const { refused } = await post(client, { id });
      expect(await traces(id, tenant)).toEqual(before);
      const { status, number, buyer_country } = await storedInvoice(tenant, id);
      return { refused, status, number, buyer_country };
    };
    // Computed for a buyer at home; with the seller's name written, the buyer would be abroad.
    const conflict = {
      refused: issue('buyer_country', 'formula_conflict'),
      status: 'draft',
      number: null,
      buyer_country: 'SE',
    };
    const direct = { formula: 'IF(LEN(seller_name) > 0, "DE", "SE")' };
    expect(await said([template('buyer_country', TYPES.invoice, direct)])).toEqual(conflict);
    const length = {
      id: newId(),
      kind: 'field',
      key: 'x_seller_length',
      rev: 1,
      body: {
        typeId: TYPES.invoice,
        name: { en: 'Length' },
        order: 900,
        type: 'number',
        computed: { formula: 'LEN(seller_name)' },
      },
    } as unknown as ConfigObject;
    const chained = { formula: 'IF(x_seller_length > 0, "DE", "SE")' };
    expect(await said([length, template('buyer_country', TYPES.invoice, chained)])).toEqual(
      conflict,
    );
  }, 120_000);

  it('is refused while a value of the money is worked out only when shown, or not stored yet', async () => {
    const added = (key: string, body: JsonObject) =>
      ({
        id: newId(),
        kind: 'field',
        key,
        rev: 1,
        body: { typeId: TYPES.product, name: { en: key }, order: 900, ...body },
      }) as unknown as ConfigObject;
    const like = added('x_like', { type: 'reference', targetTypeId: TYPES.product, indexed: true });
    const half = added('x_half', { type: 'number' });
    /** A workspace with these fields, and what posting a line of a product with a like answers. */
    const said = async (extra: ConfigObject[], line: ValuesPatch = {}) => {
      const own = await invoicingWorkspace([like, half, ...extra]);
      const client = await memberOf(own, templateRole('admin'));
      const maker = documentMaker(own, client);
      const other = await client.store.create(TYPES.product, {
        values: { ...valuesOf('product', { name: 'S12' }), [half.id]: 50 },
      });
      const product = await client.store.create(TYPES.product, {
        values: { ...valuesOf('product', { name: 'Thing' }), [like.id]: other.id, [half.id]: 50 },
      });
      const { id, lines } = await maker.draft(
        { legal_entity: await maker.sweden(), buyer_name: 'Kim' },
        [{ product: product.id, ...line }],
      );
      const before = await traces(id, own.ws.tenantId);
      const { refused } = await post(client, { id });
      if (refused !== null) expect(await traces(id, own.ws.tenantId)).toEqual(before);
      const { status, number, total } = await storedInvoice(own.ws.tenantId, id);
      return { refused, line: `lines.${lines[0]}`, status, number, total };
    };
    const discount = template('discount_percent', TYPES.line, { formula: 'product.x_half' });
    expect(await said([discount])).toMatchObject({
      refused: issue('lines', 'value_not_stored'),
      status: 'draft',
      number: null,
    });
    for (const [computed, code] of [
      [{ formula: 'x_like.name' }, 'value_not_stored'],
      [{ formula: 'x_like.name', stored: true }, 'value_not_ready'],
    ] as const) {
      const extra = [template('tax_code', TYPES.product, computed)];
      const { refused, line, status } = await said(extra);
      expect(refused).toEqual(issue(line, code));
      expect(status).toBe('draft');
      // A line that says its code does not ask the product.
      expect(await said(extra, { tax_code: 'S25' })).toMatchObject({
        refused: null,
        total: 12_500,
      });
    }
    // A formula over the record itself is stored with it.
    const own = template('tax_code', TYPES.product, { formula: '"S12"' });
    expect(await said([own])).toMatchObject({ refused: null, total: 11_200 });
  }, 120_000);

  it('is not posted under a configuration that is not the published one', async () => {
    const { id } = await draft();
    const schema: SchemaView = structuredClone(admin.schema);
    for (const type of schema.types) if (type.id === TYPES.line) type.key = 'x_old';
    expect(await refusedPost(id, {}, undefined, { ...admin, schema })).toEqual({
      conflict: 'stale_version',
    });
  });
});

// ---------- through the API ----------

describe('the procedure that posts', () => {
  const as = (role: 'admin' | 'sales' | 'viewer') =>
    testApp().as(w.ws.members[role].session, w.ws.host);
  const call = (role: 'admin' | 'sales' | 'viewer', sent: { id: string }) =>
    postByCall(tenantId, as(role), sent);
  const input = async (id: string) => ({
    id,
    expectedVersion: (await invoice(id)).version,
    commandId: newId(),
  });

  it('answers the record, and the refusals with the contract`s codes', async () => {
    const { id } = await draft();
    const first = await input(id);
    expect((await call('sales', first)).status).toBe(403);
    expect(await call('viewer', first)).toMatchObject({
      status: 403,
    });
    const stale = { ...first, expectedVersion: 99 };
    expect(await call('admin', stale)).toMatchObject({
      status: 409,
      data: { data: { reason: 'stale_version' } },
    });
    const unseen = { ...first, expectedTotal: SEK(1) };
    const said = await call('admin', unseen);
    expect(said).toMatchObject({ status: 409, data: { data: { reason: 'stale_version' } } });
    expect(textWithoutIds(said.data)).not.toContain('12500');
    const seen = { ...first, expectedTotal: SEK(12_500) };
    const res = await call('admin', seen);
    expect(res).toMatchObject({ status: 200, data: { id, typeId: TYPES.invoice } });
    const again = await call('admin', await input(id));
    expect(again).toMatchObject({
      status: 422,
      data: { data: { issues: issue('id', 'not_draft') } },
    });
    const unknown = { ...first, id: newId() };
    expect((await call('admin', unknown)).status).toBe(404);
    const extra = { ...first, status: 'posted' };
    expect((await call('admin', extra)).status).toBe(400);
  });

  it('is not there without the feature', async () => {
    const { id } = await draft();
    await overrideFeatures(tenantId, { 'invoicing.core': false });
    try {
      const res = await call('admin', await input(id));
      expect(res.status).toBe(404);
      expect((await invoice(id)).status).toBe('draft');
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true });
    }
  });

  it('leaves an entry in the log whose reader sees only what their role shows', async () => {
    const { id } = await draft();
    await posted(id);
    const read = async (session: string) => {
      const res = await testApp()
        .as(session, w.ws.host)
        .call('audit.list', { action: 'invoicing.document.post', limit: 100 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return JSON.stringify(res.data);
    };
    const total = fieldId('invoice', 'total');
    expect(await read(w.ws.members.admin.session)).toContain(total);
    await setUserRoles(w.ws.db, w.ctx.actor, w.ws.mover.userId, [NO_TOTAL.id]);
    const cut = await read(w.ws.mover.session);
    expect(cut).not.toContain(total);
    expect(cut).toContain(fieldId('invoice', 'net_total'));
  });
});
