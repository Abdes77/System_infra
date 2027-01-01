// Credit notes (step T15IS09; design part 15, 4.6; Q15.66): the draft made of a posted invoice, what
// posting it says and costs the invoice, sums to the last cent in both currencies, who may do and
// learn what, and credits at the same time as other work. Every posting goes through `post` of
// `support.ts`, which checks that the base amounts balance (KI2).
import type { ConfigObject } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { createRegistry, PACKS } from '@erp/country-packs';
import { commitChange, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RoleDef } from '@erp/permissions';
import type { ValuesPatch } from '@erp/records';
import { getEntity } from '@erp/records/entities';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { lockPeriod } from '../../src/finance/periods.ts';
import { createRegistration } from '../../src/finance/registrations.ts';
import { checkVatNumber } from '../../src/finance/vat.ts';
import { type CalculatedInvoice, calculateInvoice } from '../../src/invoicing/calculate.ts';
import { type InvoicingContext, requireInvoicingTypes } from '../../src/invoicing/context.ts';
import { creditInvoice } from '../../src/invoicing/credit.ts';
import { preparePosting, usePostingFaultForTests, writePosting } from '../../src/invoicing/post.ts';
import { recalcInvoices } from '../../src/invoicing/recalc.ts';
import { updateEntity } from '../../src/money/entities.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { useXa } from '../packs/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  type DocumentMaker,
  documentMaker,
  errorOf,
  expectEventPerVersion,
  fieldId,
  type InvoicingWorkspace,
  ISSUED,
  invoicingWorkspace,
  memberOf,
  type PostOutcome,
  pastMidnight,
  post,
  refusal,
  SEK,
  type Stored,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
  valuesOf,
  vies,
  whileHeld,
} from './support.ts';

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let tenantId = '';
/** The Swedish company of tests that do not look at its numbers. */
let seller = '';

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
}, 120_000);
afterEach(() => {
  usePackRegistryForTests(null);
  usePostingFaultForTests(null);
});

const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const invoice = (id: string) => storedInvoice(tenantId, id);
const linesOf = (id: string) => storedRows(tenantId, 'rt_invoice_line', id);
const taxesOf = (id: string) => storedRows(tenantId, 'rt_invoice_tax', id);
const issue = (path: string, code: string) => [{ path, code }];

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
/** A posted invoice with these lines. */
async function sale(
  header: ValuesPatch = {},
  lines?: ValuesPatch[],
  over?: Parameters<typeof posted>[1],
  deps?: Parameters<typeof posted>[2],
): Promise<string> {
  const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg', ...header }, lines);
  await posted(id, over, deps);
  return id;
}
/** When `credit` makes its drafts: in the year of `ISSUED`, so that all numbers are of one series. */
const CREDITED = new Date('2026-06-20T10:00:00Z');
const credit = async (
  id: string,
  client: InvoicingContext = admin,
  commandId = newId(),
  now = CREDITED,
) => (await creditInvoice(client, { id, commandId }, now)).id;
const creditRefused = async (id: string, client?: InvoicingContext, commandId?: string) =>
  refusal(await errorOf(() => credit(id, client, commandId)));

/** The draft of a credit note of `id` whose lines are as `keep` says: null takes the line away. */
async function part(id: string, keep: (ValuesPatch | null)[]): Promise<string> {
  const note = await credit(id);
  const lines = await linesOf(note);
  expect(lines).toHaveLength(keep.length);
  for (const [i, values] of keep.entries()) {
    const line = (lines[i] as Stored).id;
    if (values === null) await to.remove('line', line);
    else if (Object.keys(values).length > 0) await to.change('line', line, values);
  }
  return note;
}
/** The credit note posted, or what refused it: then nothing of it, or of its invoice, changed. */
async function refusedPost(
  id: string,
  source: string,
  client: InvoicingContext = admin,
  over: Partial<Parameters<typeof post>[1]> = {},
): Promise<unknown> {
  const all = async () => [
    await invoice(id),
    await linesOf(id),
    await taxesOf(id),
    await invoice(source),
    await sql(
      tenantId,
      `select (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes)::text as n,
              (select count(*) from tenant.record_versions)::int as v,
              (select count(*) from tenant.command_log)::int as c`,
    ),
  ];
  const before = await all();
  const { refused, row } = await post(client, { id, ...over });
  expect(row).toBeNull();
  expect(await all()).toEqual(before);
  return refused;
}

const SUMS = [
  'net_total',
  'tax_total',
  'total',
  'net_total_base',
  'tax_total_base',
  'total_base',
] as const;
const sumsOf = (row: Stored) => SUMS.map((column) => Number(row[column]));
/** The credit notes together are the invoice, in both currencies and in every tax row. */
async function expectSettled(id: string, notes: string[]): Promise<void> {
  const headers = await Promise.all(notes.map(invoice));
  const total = SUMS.map((column) => headers.reduce((sum, row) => sum + Number(row[column]), 0));
  const source = await invoice(id);
  expect(total).toEqual(sumsOf(source));
  expect(source).toMatchObject({
    status: 'reversed',
    credited_amount: source.total,
    open_amount: 0 - Number(source.paid_amount),
    payment_state: 'paid',
  });
  const rows = (await Promise.all(notes.map(taxesOf))).flat();
  for (const row of await taxesOf(id)) {
    const own = rows.filter((r) => r.category === row.category && r.rate === row.rate);
    for (const column of ['taxable', 'tax', 'taxable_base', 'tax_base']) {
      const sum = own.reduce((so, r) => so + Number(r[column]), 0);
      expect(sum, `${row.category} ${row.rate} ${column}`).toBe(Number(row[column]));
    }
  }
}
/**
 * What `notes` credited of the invoice `id` so far lies between 0 and the invoice's amount, in every
 * tax row and in the totals, and no line of a note has a base net of the other sign than its net.
 */
async function expectWithin(id: string, notes: string[]): Promise<void> {
  const source = await invoice(id);
  const headers = await Promise.all(notes.map(invoice));
  const rows = (await Promise.all(notes.map(taxesOf))).flat();
  const within = (parts: Stored[], whole: Stored, columns: readonly string[], name: string) => {
    for (const column of columns) {
      const full = Number(whole[column]);
      const sum = parts.reduce((so, part) => so + Number(part[column]), 0);
      expect(sum, `${name} ${column}`).toBeGreaterThanOrEqual(Math.min(full, 0));
      expect(sum, `${name} ${column}`).toBeLessThanOrEqual(Math.max(full, 0));
    }
  };
  within(headers, source, SUMS, `${notes.length} notes`);
  for (const row of await taxesOf(id)) {
    const own = rows.filter((r) => r.category === row.category && r.rate === row.rate);
    const name = `${notes.length} notes, ${row.category} ${row.rate}`;
    within(own, row, ['taxable', 'tax', 'taxable_base', 'tax_base'], name);
  }
  for (const line of (await Promise.all(notes.map(linesOf))).flat()) {
    const [net, base] = [Number(line.net_amount), Number(line.net_base)];
    expect(net * base, `net ${net}, net_base ${base}`).toBeGreaterThanOrEqual(0);
  }
}

/** The job on the invoice `id` as it stands. */
async function job(id: string, on: InvoicingWorkspace = w): Promise<void> {
  const { tenantId, db } = on.ws;
  const { version } = await storedInvoice(tenantId, id);
  const event = {
    id: newId(),
    topic: 'record.updated',
    payload: { typeId: TYPES.invoice, id, version } as JsonObject,
    createdAt: new Date(),
  };
  await recalcInvoices(
    {
      job: 'invoicing.recalc',
      tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event,
      idempotencyKey: `invoicing.recalc:${event.id}`,
      commit: (change) => commitChange(db, change),
    },
    { adapter: null },
  );
}
const calculated = (id: string, client = admin): Promise<CalculatedInvoice> =>
  calculateInvoice(client, id, { adapter: null });
/** The figures of a stored document as `calculate` answers them. */
async function storedFigures(id: string) {
  const header = await invoice(id);
  return {
    totals: [header.net_total, header.tax_total, header.total],
    lines: (await linesOf(id)).map((l) => [l.net_amount, l.tax_category, l.tax_rate]),
    rows: (await taxesOf(id)).map((t) => [
      t.category,
      t.rate,
      t.taxable,
      t.tax,
      t.exemption_code,
      t.exemption_text,
    ]),
  };
}
/** Posts the credit note once the draft's figures, the job and the posting agreed about it. */
async function agreed(id: string): Promise<Stored> {
  const said = await calculated(id);
  expect(said.issues).toEqual([]);
  await job(id);
  const kept = await storedFigures(id);
  const header = await posted(id, {}, { adapter: vies('unavailable') });
  expect(await storedFigures(id)).toEqual(kept);
  expect(kept).toEqual({
    totals: [said.netTotal, said.taxTotal, said.total],
    lines: said.lines.map((l) => [l.net, l.category, Number(l.rate)]),
    rows: said.breakdown
      .map((t) => [t.category, Number(t.rate), t.taxable, t.tax, t.exemptionCode, t.exemptionText])
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1) || Number(a[1]) - Number(b[1])),
  });
  return header;
}
/** The payment a later step books: written as the system writes it. */
const pay = (id: string, amount: number) =>
  inTenant(
    'admin',
    'tenant',
    tenantId,
    async (c) => {
      await c.query(`select set_config('erp.document_write', 'on', true)`);
      await c.query(
        `update tenant.rt_invoice
            set paid_amount = $2, open_amount = total - credited_amount - $2::bigint,
                payment_state = case when total = $2::bigint then 'paid' else 'partial' end
          where id = $1::uuid`,
        [id, amount],
      );
    },
    true,
  );

// ---------- the draft ----------

describe('the draft of a credit note', () => {
  it('takes over the buyer, the currency and every line with the code it was posted with', async () => {
    const own = await to.sweden({ timeZone: 'Europe/Stockholm' });
    const customer = await to.company({ country: 'SE', name: 'Köpare AB', payment_terms_days: 10 });
    const product = await to.product({ tax_code: 'S12', kind: 'goods' });
    const header = { legal_entity: own, customer, buyer_name: null, buyer_reference: 'PO 7' };
    const id = await sale(header, [
      { quantity: 3, unit_price: SEK(333), discount_percent: 10, unit: 'HUR', supply: 'services' },
      { product, supply: 'goods', description: 'Thing', quantity: 2 },
    ]);
    const before = await invoice(id);
    // Half past midnight in Stockholm, the day before in UTC.
    const note = await credit(id, admin, newId(), new Date('2026-06-30T22:30:00Z'));
    expect(await invoice(note)).toMatchObject({
      kind: 'credit_note',
      status: 'draft',
      credits_id: id,
      number: null,
      customer_id: customer,
      legal_entity_id: own,
      currency: 'SEK',
      buyer_name: 'Köpare AB',
      buyer_country: 'SE',
      buyer_reference: 'PO 7',
      issue_date: '2026-07-01',
      due_date: null,
      version: 1,
      created_by: w.ws.members.admin.userId,
    });
    const taken = (rows: Stored[]) =>
      rows.map((l) => [
        l.position,
        l.product_id,
        l.description,
        l.quantity,
        l.unit,
        l.unit_price,
        l.discount_percent,
        l.supply,
        l.posted_tax_code ?? l.tax_code,
      ]);
    const lines = await linesOf(note);
    expect(taken(lines)).toEqual(taken(await linesOf(id)));
    expect(lines.map((l) => [l.tax_code, l.posted_tax_code, l.net_amount])).toEqual([
      ['S25', null, 899],
      ['S12', null, 20_000],
    ]);
    // Nothing of the invoice changed, and each row that was made is told of once.
    expect(await invoice(id)).toEqual(before);
    await expectEventPerVersion(tenantId, note);
    const [row] = await sql<{ detail: JsonObject; actor: string }>(
      tenantId,
      `select detail, actor_user_id::text as actor
         from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where object_id = $1 and action = 'invoicing.document.credit'`,
      [id],
    );
    expect(row).toEqual({
      actor: w.ws.members.admin.userId,
      detail: { typeId: TYPES.invoice, version: before.version, changes: {}, creditNoteId: note },
    });
  });

  it.each([
    ['Pacific/Kiritimati', '2027-01-01', 'INV-2027-000001'],
    ['Pacific/Pago_Pago', '2026-12-30', 'INV-2026-000002'],
    // A company nobody gave a time zone has UTC, also with the Swedish pack.
    [undefined, '2026-12-31', 'INV-2026-000002'],
  ])(
    'of a company in %s is of its day there, %s, and numbered %s',
    async (timeZone, day, number) => {
      const id = await sale({ legal_entity: await to.sweden(timeZone ? { timeZone } : {}) });
      expect((await invoice(id)).number).toBe('INV-2026-000001');
      const note = await credit(id, admin, newId(), new Date('2026-12-31T10:30:00Z'));
      expect(await invoice(note)).toMatchObject({ issue_date: day });
      expect(await posted(note)).toMatchObject({ issue_date: day, number });
    },
  );

  it('is of today where the company is when no moment is given', async () => {
    // Midway is 25 hours behind Kiritimati: the two never have the same day, so one is not the UTC day.
    for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Midway']) {
      const id = await sale({ legal_entity: await to.sweden({ timeZone }) });
      const today = () => new Date().toLocaleDateString('sv-SE', { timeZone });
      const before = today();
      const note = (await creditInvoice(admin, { id, commandId: newId() })).id;
      // Midnight may have passed meanwhile.
      expect([before, today()], timeZone).toContain((await invoice(note)).issue_date);
    }
  });

  it('of more lines than one page takes each over once, at its place', async () => {
    const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg' }, []);
    await sql(
      tenantId,
      `insert into tenant.rt_invoice_line
         (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
          unit_price_currency)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line ' || n, n, 100, 'SEK'
         from generate_series(1, 401) n`,
      [tenantId, TYPES.line, id],
      true,
    );
    const { refused } = await post(admin, { id });
    expect(refused).toBeNull();
    const note = await credit(id);
    const places = async (of: string) =>
      (await storedRows(tenantId, 'rt_invoice_line', of))
        .map((line) => [line.position, line.description, Number(line.quantity)] as const)
        .sort((a, b) => Number(a[0]) - Number(b[0]));
    const expected = Array.from({ length: 401 }, (_, i) => [i + 1, `Line ${i + 1}`, i + 1]);
    expect(await places(id)).toEqual(expected);
    expect(await places(note)).toEqual(expected);
    const total = (401 * 402 * 100 * 1.25) / 2;
    expect((await storedInvoice(tenantId, id)).total).toBe(total);
    expect((await calculateInvoice(admin, note, { adapter: null })).total).toBe(total);
  }, 30_000);

  it('of 1,000 lines is made and posted within the time of a change, and refused for one too large', async () => {
    const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg' }, []);
    await sql(
      tenantId,
      `insert into tenant.rt_invoice_line
         (tenant_id, id, type_id, invoice_id, position, description, quantity, unit_price,
          unit_price_currency)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line', 1, 100, 'SEK'
         from generate_series(1, 1000) n`,
      [tenantId, TYPES.line, id],
      true,
    );
    await posted(id);
    const from = performance.now();
    const note = await credit(id);
    // The API's own limit; the tests run with a longer one.
    expect(performance.now() - from).toBeLessThan(5_000);
    const lines = await linesOf(note);
    expect(lines).toHaveLength(1_000);
    const large = String(lines[499]?.id);
    await to.change('line', large, { quantity: 1_000_000, unit_price: SEK(9_000_000_000_000_000) });
    expect(await refusedPost(note, id)).toEqual(issue(`lines.${large}`, 'out_of_range'));
    await to.change('line', large, { quantity: 1, unit_price: SEK(100) });
    const outcome = await post(admin, { id: note });
    expect(outcome.refused).toBeNull();
    expect(outcome.ms).toBeLessThan(5_000);
    expect((await invoice(note)).total).toBe(125_000);
    await expectSettled(id, [note]);
  }, 60_000);

  it('without a day is computed on one day when midnight falls between two readings', async () => {
    const note = await credit(await sale());
    await to.change('invoice', note, { issue_date: null });
    const deps = { adapter: null, now: pastMidnight() };
    expect(await calculateInvoice(admin, note, deps)).toMatchObject({
      taxPoint: '2026-06-15',
      total: 12_500,
    });
  });

  it('takes over the place of a service', async () => {
    const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim' }, [
      { description: 'here' },
      { description: 'there', service_place: 'customer' },
    ]);
    expect((await post(admin, { id })).refused).toBeNull();
    const rows = await storedRows(tenantId, 'rt_invoice_line', await credit(id));
    expect(rows.map((l) => [l.description, l.service_place])).toEqual([
      ['here', 'supplier'],
      ['there', 'customer'],
    ]);
  }, 30_000);

  it('is refused for a draft, a credit note, and an invoice that is not there', async () => {
    const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim' });
    expect(await creditRefused(id)).toEqual(issue('id', 'not_posted'));
    const source = await sale();
    const note = await credit(source);
    expect(await creditRefused(note)).toEqual(issue('id', 'not_posted'));
    await posted(note);
    expect(await creditRefused(note)).toEqual(issue('id', 'not_creditable'));
    expect(await creditRefused(source)).toEqual(issue('id', 'fully_credited'));
    for (const unknown of [newId(), 'no id'])
      expect(await creditRefused(unknown)).toBe('NOT_FOUND');
    expect(await creditRefused(await sale(), admin, 'x')).toEqual(
      issue('commandId', 'invalid_format'),
    );
  });

  it('ten repeats at once make one, and a repeat answers it after the full credit too', async () => {
    const id = await sale();
    const commandId = newId();
    const all = await Promise.all(Array.from({ length: 10 }, () => credit(id, admin, commandId)));
    expect(new Set(all).size).toBe(1);
    const notes = await sql(
      tenantId,
      'select id from tenant.rt_invoice where credits_id = $1::uuid',
      [id],
    );
    expect(notes).toEqual([{ id: all[0] }]);
    await posted(all[0] as string);
    expect(await credit(id, admin, commandId)).toBe(all[0]);
    expect(await creditRefused(id)).toEqual(issue('id', 'fully_credited'));
    expect(await creditRefused(await sale(), admin, commandId)).toEqual(
      issue('commandId', 'key_reused'),
    );
  });
});

// ---------- rights ----------

/** The template's admin with one part of its rule on a type changed. */
function adminRule(type: 'invoice' | 'line', patch: Record<string, unknown>): RoleDef {
  const role = structuredClone(templateRole('admin'));
  role.rules[TYPES[type]] = { ...role.rules[TYPES[type]], ...patch } as RoleDef['rules'][string];
  return role;
}
const only = (type: 'invoice' | 'line', key: string, value: string | number | null) => ({
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: fieldId(type, key) }, right: { value } } },
});
const count = async (table: string) =>
  (await sql<{ n: number }>(tenantId, `select count(*)::int as n from tenant.${table}`))[0]?.n;

describe('who may make a credit note', () => {
  it('only who may post the invoice, create both types and see all that is copied', async () => {
    const id = await sale({}, [{}, { quantity: 2 }]);
    const before = [await count('rt_invoice'), await count('rt_invoice_line')];
    for (const [name, role] of [
      ['sales', templateRole('sales')],
      ['viewer', templateRole('viewer')],
      ['no create', adminRule('invoice', { create: { allow: false } })],
      ['no create of lines', adminRule('line', { create: { allow: false } })],
      [
        'a create rule the copy does not meet',
        adminRule('invoice', { create: only('invoice', 'kind', 'invoice') }),
      ],
      [
        'one of its lines does not meet',
        adminRule('line', { create: only('line', 'quantity', 2) }),
      ],
      [
        'a post rule it does not meet',
        adminRule('invoice', { actions: { post: only('invoice', 'status', 'draft') } }),
      ],
      ['a hidden unit price', adminWithout({ line: ['unit_price'] })],
      ['a hidden code', adminWithout({ line: ['posted_tax_code'] })],
      ['a hidden buyer', adminWithout({ invoice: ['buyer_email'] })],
      ['a line left out', adminRule('line', { read: only('line', 'quantity', 2) })],
    ] as const) {
      expect(await creditRefused(id, await memberOf(w, role)), name).toBe('FORBIDDEN');
    }
    const blind = await memberOf(w, adminWithout({}, { invoice: null }));
    expect(await creditRefused(id, blind)).toBe('NOT_FOUND');
    expect([await count('rt_invoice'), await count('rt_invoice_line')]).toEqual(before);
    // A condition the copies meet lets them through, and so does a hidden field that is not copied.
    const meets = adminRule('invoice', { create: only('invoice', 'kind', 'credit_note') });
    await credit(id, await memberOf(w, meets));
    await credit(id, await memberOf(w, adminWithout({ invoice: ['note', 'due_date'] })));
    const note = await credit(id, await memberOf(w, templateRole('finance')));
    // Who may not make one may not post one that another made.
    for (const role of ['sales', 'viewer'] as const) {
      const { refused } = await post(await memberOf(w, templateRole(role)), { id: note });
      expect(refused, role).toBe('FORBIDDEN');
    }
    expect((await invoice(note)).status).toBe('draft');
  });
});

// ---------- the invoice after a credit ----------

describe('a posted credit note', () => {
  it('of the whole invoice reverses it', async () => {
    const own = await to.sweden();
    const id = await sale({ legal_entity: own }, [
      { quantity: 3, unit_price: SEK(333) },
      { tax_code: 'S12' },
    ]);
    const before = [await invoice(id), await linesOf(id), await taxesOf(id)] as const;
    const note = await credit(id);
    const header = await posted(note);
    expect(header).toMatchObject({
      status: 'posted',
      kind: 'credit_note',
      total: before[0].total,
      open_amount: 0,
      payment_state: 'paid',
      paid_amount: 0,
      credited_amount: 0,
      due_date: null,
      buyer_name: 'Kim Berg',
    });
    // One number series, one document posted.
    expect([before[0].number, header.number]).toEqual(['INV-2026-000001', 'INV-2026-000002']);
    await expectSettled(id, [note]);
    // The columns of the open amount alone changed.
    const after = await invoice(id);
    const changed = Object.keys(after).filter(
      (key) => JSON.stringify(after[key]) !== JSON.stringify(before[0][key]),
    );
    expect(changed.sort()).toEqual(
      ['credited_amount', 'open_amount', 'payment_state', 'status', 'updated_at', 'version'].sort(),
    );
    expect(after.version).toBe(before[0].version + 1);
    expect([await linesOf(id), await taxesOf(id)]).toEqual([before[1], before[2]]);
    await expectEventPerVersion(tenantId, id);
    await expectEventPerVersion(tenantId, note);
    const events = await sql(
      tenantId,
      `select payload from (select topic, payload from tenant.outbox
         union all select topic, payload from tenant.outbox_v2) o
        where topic = 'invoicing.document.posted' and payload ->> 'id' = any ($1)`,
      [[note, id]],
    );
    expect(events.map((e) => (e.payload as JsonObject).kind).sort()).toEqual([
      'credit_note',
      'invoice',
    ]);
  });

  it('of a part leaves the rest open, and the last one takes what remains', async () => {
    const id = await sale({}, [{ quantity: 3, unit_price: SEK(333) }]);
    const total = Number((await invoice(id)).total);
    const notes: string[] = [];
    for (const quantity of [1, 1]) {
      const note = await part(id, [{ quantity }]);
      await posted(note);
      notes.push(note);
      const { credited_amount, open_amount, payment_state, status } = await invoice(id);
      expect(Number(credited_amount) + Number(open_amount)).toBe(total);
      expect([payment_state, status]).toEqual(['open', 'posted']);
    }
    // One cent too much: the row has 3.33 left.
    const more = await part(id, [{ quantity: 1, unit_price: SEK(334) }]);
    const [line] = await linesOf(more);
    expect(await refusedPost(more, id)).toEqual(issue(`lines.${line?.id}`, 'credit_exceeds'));
    await to.change('line', String(line?.id), { unit_price: SEK(333) });
    await posted(more);
    await expectSettled(id, [...notes, more]);
  });

  it('of cents: every order of partial credits ends at the invoice', async () => {
    const cents = [10, 10, 9, 9].map((amount) => ({ unit_price: SEK(amount) }));
    for (const order of [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [2, 0, 3, 1],
    ]) {
      const id = await sale({}, cents);
      const notes: string[] = [];
      for (const kept of order) {
        const note = await part(
          id,
          cents.map((_, i) => (i === kept ? {} : null)),
        );
        await posted(note);
        notes.push(note);
      }
      await expectSettled(id, notes);
    }
  }, 60_000);

  it('of an invoice with many rates credits each at its own', async () => {
    const codes = ['S25', 'S12', 'S6', 'E'];
    const id = await sale(
      {},
      codes.flatMap((tax_code) => [
        { tax_code, unit_price: SEK(1_003) },
        { tax_code, unit_price: SEK(107), quantity: 3, discount_percent: 7 },
      ]),
    );
    expect(await taxesOf(id)).toHaveLength(4);
    const first = await part(id, [{}, null, {}, null, null, {}, null, {}]);
    const second = await part(id, [null, {}, null, {}, {}, null, {}, null]);
    await agreed(first);
    await agreed(second);
    await expectSettled(id, [first, second]);
  });

  it('beside a discount row closes the invoice only with all of its VAT', async () => {
    const lines = [
      { unit_price: SEK(100_000) },
      { unit_price: SEK(40_000), quantity: -1, tax_code: 'S12' },
    ];
    const id = await sale({}, lines);
    expect((await invoice(id)).total).toBe(80_200);
    const most = await part(id, [{ unit_price: SEK(64_159) }, null]);
    const cent = await part(id, [{ unit_price: SEK(1) }, null]);
    const waiting = await part(id, [{ unit_price: SEK(100) }, null]);
    await posted(most);
    expect(await invoice(id)).toMatchObject({ status: 'posted', open_amount: 1 });
    expect(await refusedPost(waiting, id)).toEqual(issue('total', 'credit_exceeds'));
    // All the money, but not the VAT of the goods that are left: the draft says so, as the posting.
    expect(await refusedPost(cent, id)).toEqual(issue('total', 'vat_uncredited'));
    expect((await calculated(cent)).issues).toEqual(issue('total', 'vat_uncredited'));
    const rest = await part(id, [{ unit_price: SEK(35_841) }, {}]);
    await posted(rest);
    await expectSettled(id, [most, rest]);
    expect(await invoice(id)).toMatchObject({
      status: 'reversed',
      credited_amount: 80_200,
      open_amount: 0,
      payment_state: 'paid',
    });
    expect(await creditRefused(id)).toEqual(issue('id', 'fully_credited'));
    expect(await refusedPost(waiting, id)).toEqual(issue('credits', 'fully_credited'));
    expect((await calculated(waiting)).issues).toEqual(issue('credits', 'fully_credited'));
  });

  it('of an invoice of 0 reverses it, which it was not before', async () => {
    const id = await sale({}, [{}, { quantity: -1 }]);
    expect(await invoice(id)).toMatchObject({ total: 0, status: 'posted', payment_state: 'paid' });
    const note = await credit(id);
    await posted(note);
    expect(await invoice(id)).toMatchObject({ status: 'reversed', credited_amount: 0 });
  });

  it('of a part of an invoice of 0 does not reverse it, though its credited amount is its total', async () => {
    const id = await sale({}, [
      { unit_price: SEK(10_000) },
      { unit_price: SEK(12_500), quantity: -1, tax_code: 'E' },
    ]);
    expect(await invoice(id)).toMatchObject({ total: 0, status: 'posted' });
    const first = await part(id, [{ unit_price: SEK(4_000) }, { unit_price: SEK(5_000) }]);
    await posted(first);
    expect(await invoice(id)).toMatchObject({ status: 'posted', credited_amount: 0 });
    const last = await part(id, [{ unit_price: SEK(6_000) }, { unit_price: SEK(7_500) }]);
    await posted(last);
    await expectSettled(id, [first, last]);
  });

  it('of 0 or less, or of more VAT of one rate than was charged, is refused', async () => {
    const id = await sale({}, [{}, { tax_code: 'S12' }]);
    const zero = await part(id, [{ unit_price: SEK(0) }, null]);
    expect(await refusedPost(zero, id)).toEqual(issue('total', 'credit_not_positive'));
    const negative = await part(id, [{ quantity: -1 }, null]);
    const [line] = await linesOf(negative);
    expect(await refusedPost(negative, id)).toEqual(issue(`lines.${line?.id}`, 'credit_exceeds'));
    // 225.00 is less than the 237.00 that were charged, but its VAT is more than that of 25 %.
    const vat = await part(id, [{ unit_price: SEK(18_000) }, null]);
    const [over] = await linesOf(vat);
    expect(await refusedPost(vat, id)).toEqual(issue(`lines.${over?.id}`, 'credit_exceeds'));
    const foreign = await part(id, [{ tax_code: 'S6' }, {}]);
    const [unknown] = await linesOf(foreign);
    expect(await refusedPost(foreign, id)).toEqual(
      issue(`lines.${unknown?.id}`, 'unknown_tax_code'),
    );
    const empty = await part(id, [null, null]);
    expect(await refusedPost(empty, id)).toEqual(issue('lines', 'no_lines'));
  });

  it('of a paid invoice leaves what is owed back', async () => {
    const id = await sale();
    await pay(id, 12_500);
    const note = await part(id, [{ unit_price: SEK(4_000) }]);
    await posted(note);
    expect(await invoice(id)).toMatchObject({
      paid_amount: 12_500,
      credited_amount: 5_000,
      open_amount: -5_000,
      payment_state: 'paid',
      status: 'posted',
    });
    const partly = await sale();
    await pay(partly, 2_500);
    await posted(await part(partly, [{ unit_price: SEK(4_000) }]));
    expect(await invoice(partly)).toMatchObject({ open_amount: 5_000, payment_state: 'partial' });
  });
});

// ---------- the buyer ----------

describe('the buyer of a credit note', () => {
  it('is the buyer as issued, whatever the customer is today', async () => {
    const customer = await to.company({
      name: 'Då AB',
      country: 'SE',
      registration_number: '556000-0001',
      billing_address: 'Gamla gatan 1',
      payment_terms_days: 10,
    });
    const id = await sale({ customer, buyer_name: null });
    await to.change('company', customer, {
      name: 'Nu GmbH',
      country: 'DE',
      vat_number: 'DE111111118',
      billing_address: 'Neue Straße 2',
      billing_email: 'neu@example.test',
    });
    const note = await credit(id);
    await to.change('invoice', note, {
      buyer_name: null,
      buyer_country: null,
      buyer_address: 'Rättad gata 3',
      buyer_registration_number: null,
    });
    const adapter = vies('unavailable');
    expect(await posted(note, {}, { adapter })).toMatchObject({
      buyer_name: 'Då AB',
      buyer_country: 'SE',
      buyer_registration_number: '556000-0001',
      // Corrected on the draft.
      buyer_address: 'Rättad gata 3',
      // Empty on the invoice.
      buyer_vat_number: null,
      buyer_email: null,
      due_date: null,
      tax_total: 2_500,
    });
    expect(adapter.calls).toEqual([]);
  });

  it('may not get another country or VAT number, which the tax rests on', async () => {
    const id = await sale({ buyer_country: 'SE' });
    const note = await credit(id);
    await to.change('invoice', note, { buyer_country: 'NO', buyer_vat_number: 'SE556677889901' });
    const both = [
      { path: 'buyer_country', code: 'credit_mismatch' },
      { path: 'buyer_vat_number', code: 'credit_mismatch' },
    ];
    expect(await refusedPost(note, id)).toEqual(both);
    expect((await calculated(note)).issues).toEqual(both);
  });
});

// ---------- what it credits ----------

describe('what a credit note credits', () => {
  const mismatch = issue('credits', 'credit_mismatch');
  it.each<[string, () => Promise<ValuesPatch>, unknown]>([
    ['none', async () => ({ credits: null }), issue('credits', 'required')],
    ['one that is not there', async () => ({ credits: newId() }), mismatch],
    [
      'a draft',
      async () => ({
        credits: (await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg' })).id,
      }),
      mismatch,
    ],
    [
      'a credit note',
      async () => {
        const note = await credit(await sale());
        await posted(note);
        return { credits: note };
      },
      issue('credits', 'not_creditable'),
    ],
    [
      'a reversed one',
      async () => {
        const id = await sale();
        await posted(await credit(id));
        return { credits: id };
      },
      issue('credits', 'fully_credited'),
    ],
    ['one of another customer', async () => ({ customer: await to.company() }), mismatch],
    [
      'one in another currency',
      async () => ({ currency: 'EUR' }),
      [...mismatch, { path: expect.stringMatching(/^lines\./), code: 'currency_mix' }],
    ],
    ['one of another company', async () => ({ legal_entity: await to.sweden() }), mismatch],
  ])('is no invoice it may credit: %s', async (_name, values, want) => {
    const open = await sale();
    const note = await credit(open);
    await planted(note, await values());
    const refused = await refusedPost(note, open);
    expect(refused).toEqual(want);
    expect((await calculated(note)).issues).toEqual(refused);
  });

  it('keeps its tax: OSS, reverse charge with VIES down and other texts, and a rate since changed', async () => {
    // Goods to a consumer, at the rate of the country they go to.
    const oss = await to.sweden();
    await createRegistration(w.ctx, {
      legalEntityId: oss,
      country: 'SE',
      scheme: 'oss',
      validFrom: '2020-01-01',
    });
    const german = await sale({ legal_entity: oss, buyer_country: 'DE' }, [
      { supply: 'goods', quantity: 3 },
    ]);
    expect(await taxesOf(german)).toMatchObject([{ rate: 19 }]);
    const parts = [await part(german, [{ quantity: 1 }]), await part(german, [{ quantity: 2 }])];
    for (const note of parts) await agreed(note);
    await expectSettled(german, parts);

    // A check of 60 days ago carried the invoice; the credit asks nobody.
    const own = await to.sweden();
    const then = new Date(Date.now() - 60 * 86_400_000);
    await checkVatNumber(
      w.ctx,
      { vatNumber: 'DE121212127', requester: { legalEntityId: own }, maxAgeDays: 0 },
      {
        adapter: {
          ...vies(),
          check: async () => ({ status: 'valid', checkedAt: then.toISOString() }),
        },
        now: () => then,
      },
    );
    const abroad = { legal_entity: own, buyer_country: 'DE', buyer_vat_number: 'DE121212127' };
    const id = await sale(abroad, [{ quantity: 2 }], {}, { adapter: vies('unavailable') });
    const [was] = await taxesOf(id);
    expect(was).toMatchObject({ category: 'AE', exemption_text: 'Reverse charge' });
    const first = await part(id, [{ quantity: 1 }]);
    await agreed(first);
    const changed = PACKS.map((pack) =>
      JSON.parse(JSON.stringify(pack).replaceAll('Reverse charge', 'Another text')),
    );
    usePackRegistryForTests(createRegistry(changed));
    await applyPack(w.ctx, { legalEntityId: own });
    const second = await credit(id);
    await to.change('line', String((await linesOf(second))[0]?.id), { quantity: 1 });
    await agreed(second);
    for (const note of [first, second]) {
      const [row] = await taxesOf(note);
      expect([row?.exemption_text, row?.exemption_code]).toEqual([
        was?.exemption_text,
        was?.exemption_code,
      ]);
    }
    await expectSettled(id, [first, second]);
  }, 60_000);

  it('keeps a rate that changed since', async () => {
    useXa(() => {});
    const own = (await w.addEntity({ country: 'XA', baseCurrency: 'EUR' })).id;
    await applyPack(w.ctx, { legalEntityId: own });
    const id = await sale({ legal_entity: own }, [{ unit_price: EUR(10_000), quantity: 2 }]);
    const parts = [await part(id, [{ quantity: 1 }]), await part(id, [{ quantity: 1 }])];
    // An invoice of this day has 21 %.
    for (const note of parts) await to.change('invoice', note, { issue_date: '2027-02-01' });
    const { id: today } = await to.draft(
      { legal_entity: own, buyer_name: 'Kim', issue_date: '2027-02-01' },
      [{ unit_price: EUR(10_000) }],
    );
    expect((await calculated(today)).taxTotal).toBe(2_100);
    for (const note of parts) expect(await agreed(note)).toMatchObject({ tax_total: 2_000 });
    await expectSettled(id, parts);
  });

  it('two taxes behind one chosen code: each line is credited at its own', async () => {
    await checkVatNumber(
      w.ctx,
      { vatNumber: 'DE131313136', requester: { legalEntityId: seller }, maxAgeDays: 0 },
      { adapter: vies() },
    );
    const id = await sale({ buyer_country: 'DE', buyer_vat_number: 'DE131313136' }, [
      { supply: 'goods', tax_code: 'S25' },
      { supply: 'services', tax_code: 'S25' },
    ]);
    const goods = await part(id, [{}, null]);
    const service = await part(id, [null, {}]);
    await agreed(goods);
    await agreed(service);
    expect((await taxesOf(goods)).map((t) => t.category)).toEqual(['K']);
    expect((await taxesOf(service)).map((t) => t.category)).toEqual(['AE']);
    await expectSettled(id, [goods, service]);
  });

  it.each(['17012.123456789012', '0.000000512345', '11.2345'])(
    'keeps the exchange rate %s, and the base amounts add up',
    async (exchangeRate) => {
      const lines = [3_333, 3_333, 3_334].map((amount) => ({ unit_price: EUR(amount) }));
      const id = await sale({ currency: 'EUR' }, lines, { exchangeRate });
      const notes = [
        await part(id, [{}, null, null]),
        await part(id, [null, {}, null]),
        await part(id, [null, null, {}]),
      ];
      const sent = await refusedPost(notes[0] as string, id, admin, { exchangeRate: '2' });
      expect(sent).toEqual(issue('exchangeRate', 'not_needed'));
      const rate = (await invoice(id)).exchange_rate;
      for (const note of notes) expect(await posted(note)).toMatchObject({ exchange_rate: rate });
      await expectSettled(id, notes);
    },
  );

  // 100.01 SEK are 8.77 EUR and 50.00 are 4.39; their VAT of 25.00 is 2.19 and that of 12.50 is
  // 1.10: two halves, each rounded for itself, are more than the whole in both.
  it.each([
    ['of one row', [], [[5_000], [5_000], [1]]],
    [
      'of a discount too',
      [{ unit_price: SEK(100_000), tax_code: 'S12' }],
      [
        [5_000, 40_000],
        [5_000, 40_000],
        [1, 20_000],
      ],
    ],
    // The cents of 10.01, cut in fifteen and shuffled once.
    [
      'in many small parts',
      null,
      [[52], [168], [98], [120], [98], [120], [9], [120], [52], [29], [29], [63], [7], [7], [29]],
    ],
  ] as const)(
    'the base amounts credited never pass the invoice`s, whatever the rounding: %s',
    async (_, beside, parts) => {
      const legal_entity = await to.sweden({ baseCurrency: 'EUR' });
      const whole = beside === null ? 1_001 : 10_001;
      const sign = beside?.length ? -1 : 1;
      const id = await sale(
        { legal_entity, currency: 'SEK' },
        [{ unit_price: SEK(whole), quantity: sign }, ...(beside ?? [])],
        { exchangeRate: '0.08772' },
      );
      expect(parts.reduce((sum, [amount]) => sum + amount, 0)).toBe(whole);
      if (beside !== null) {
        const row = (await taxesOf(id)).find((r) => r.rate === 25);
        expect([row?.taxable_base, row?.tax_base]).toEqual([877 * sign, 219 * sign]);
      }
      const notes: string[] = [];
      for (const amounts of parts) {
        const note = await part(
          id,
          amounts.map((amount) => ({ unit_price: SEK(amount) })),
        );
        await posted(note);
        notes.push(note);
        await expectWithin(id, notes);
      }
      await expectSettled(id, notes);
    },
    60_000,
  );
});

/** Values of a draft no person can write (the credited invoice), or the store may refuse. */
const planted = (id: string, values: ValuesPatch, tenant = tenantId) => {
  const column = {
    credits: 'credits_id',
    customer: 'customer_id',
    legal_entity: 'legal_entity_id',
  };
  return inTenant(
    'admin',
    'tenant',
    tenant,
    async (c) => {
      await c.query(`select set_config('erp.document_write', 'on', true)`);
      for (const [key, value] of Object.entries(values)) {
        const name = column[key as keyof typeof column] ?? key;
        await c.query(`update tenant.rt_invoice set ${name} = $2 where id = $1::uuid`, [id, value]);
      }
    },
    true,
  );
};

// ---------- refusals ----------

describe('a refused credit note', () => {
  it('in a closed period', async () => {
    const own = await to.sweden();
    const id = await sale({ legal_entity: own });
    const note = await credit(id);
    await to.change('invoice', note, { issue_date: ISSUED });
    await lockPeriod(
      { db: w.ws.db, actor: w.ctx.actor },
      { legalEntityId: own, area: 'sales', through: '2026-06-30' },
    );
    expect(await refusedPost(note, id)).toEqual(issue('issue_date', 'period_locked'));
    // The invoice stands in the closed period; its open amount may still change.
    await to.change('invoice', note, { issue_date: '2026-07-01' });
    await posted(note);
    await expectSettled(id, [note]);
  });

  it('that fails after its number was taken leaves the invoice as it was', async () => {
    const id = await sale();
    const note = await credit(id);
    usePostingFaultForTests(() => {
      throw new Error('cut off');
    });
    expect(await refusedPost(note, id)).toEqual(new Error('cut off'));
    usePostingFaultForTests(null);
    await posted(note);
    await expectSettled(id, [note]);
  });

  it('tells nothing of an invoice the poster may not read, or not wholly', async () => {
    const id = await sale({ note: 'secret' });
    await posted(await part(id, [{ unit_price: SEK(9_000) }]));
    const over = await part(id, [{ unit_price: SEK(2_000) }]);
    const nowhere = await part(id, [{ unit_price: SEK(2_000) }]);
    await planted(nowhere, { credits: newId() });
    const hidden = issue('id', 'hidden_field');
    for (const role of [
      adminWithout({ invoice: ['total'] }),
      adminWithout({ invoice: ['credited_amount'] }),
      adminWithout({ invoice: ['credits'] }),
      adminWithout({ line: ['posted_tax_code'] }),
      adminWithout({ tax: ['taxable'] }),
      adminWithout({}, { tax: null }),
    ]) {
      const client = await memberOf(w, role);
      for (const note of [over, nowhere]) {
        expect(await refusedPost(note, id, client)).toEqual(hidden);
        expect(refusal(await errorOf(() => calculated(note, client)))).toBe('FORBIDDEN');
      }
    }
    // Another credit note they may not read has used the invoice up.
    const cheap = adminRule('line', { read: only('line', 'unit_price', null) });
    expect(await refusedPost(over, id, await memberOf(w, cheap))).toEqual(hidden);
    // The invoice itself left out: the same answer as for one that is not there.
    const drafts = await memberOf(
      w,
      adminRule('invoice', { read: only('invoice', 'status', 'draft') }),
    );
    const absent = issue('credits', 'credit_mismatch');
    for (const note of [over, nowhere]) {
      expect(await refusedPost(note, id, drafts)).toEqual(absent);
      expect((await calculated(note, drafts)).issues).toEqual(absent);
    }
    // Also a sound one: posted, it would show them the buyer of an invoice they may not read.
    const sound = await part(id, [{ unit_price: SEK(500) }]);
    await to.change('invoice', sound, { buyer_name: null });
    expect(await refusedPost(sound, id, drafts)).toEqual(absent);
    expect((await calculated(sound, drafts)).issues).toEqual(absent);
    // Somebody who sees all of it is told; one whose rules hide something else too.
    const noNote = await memberOf(w, adminWithout({ invoice: ['note'] }));
    const [line] = await linesOf(over);
    expect(await refusedPost(over, id, noNote)).toEqual(
      issue(`lines.${line?.id}`, 'credit_exceeds'),
    );
  }, 60_000);

  it('hidden values stop no sound credit note', async () => {
    const id = await sale();
    const note = await credit(id);
    const less = adminWithout({ line: ['unit_price'], invoice: ['total', 'credited_amount'] });
    await posted(note, {}, undefined, await memberOf(w, less));
    await expectSettled(id, [note]);
  });

  it('is held to the total the poster was shown, as an invoice is', async () => {
    const id = await sale({}, [{ quantity: 3 }]);
    const note = await credit(id);
    const { version } = await invoice(note);
    const other = await memberOf(w, templateRole('finance'));
    const line = String((await linesOf(note))[0]?.id);
    const row = await other.store.get(TYPES.line, line);
    await other.store.update(TYPES.line, line, {
      expectedVersion: row?.version ?? 0,
      values: valuesOf('line', { quantity: 2 }),
    });
    const seen = { commandId: newId(), expectedVersion: Number(version) };
    for (const expectedTotal of [SEK(37_500), EUR(25_000)]) {
      expect(await refusedPost(note, id, admin, { ...seen, expectedTotal })).toEqual({
        conflict: 'stale_version',
      });
    }
    const blind = await memberOf(w, adminWithout({ invoice: ['total'] }));
    const answers = [];
    for (const amount of [25_000, 1]) {
      answers.push(await refusedPost(note, id, blind, { ...seen, expectedTotal: SEK(amount) }));
    }
    expect(answers[0]).toEqual([expect.objectContaining({ code: 'hidden_field' })]);
    expect(answers[1]).toEqual(answers[0]);
    const input = { ...seen, expectedTotal: SEK(25_000) };
    const first = await posted(note, input);
    expect(first.total).toBe(25_000);
    const again = await post(admin, { id: note, ...input });
    expect([again.refused, again.row?.version]).toEqual([null, first.version]);
    // Without it the lines are taken as they are stored.
    const rest = await part(id, [{ quantity: 1 }]);
    await posted(rest);
    await expectSettled(id, [note, rest]);
  });

  it('is held to that total also when another credit note is posted between', async () => {
    // A third of 9.99 has 0.83 of its 2.50 tax; the last one takes the 0.84 that are left.
    const id = await sale({}, [{ quantity: 3, unit_price: SEK(333) }]);
    const [first, second, last] = [
      await part(id, [{ quantity: 1 }]),
      await part(id, [{ quantity: 1 }]),
      await part(id, [{ quantity: 1 }]),
    ];
    await posted(first);
    const types = requireInvoicingTypes(admin.schema);
    const input = {
      id: last,
      commandId: newId(),
      expectedVersion: Number((await invoice(last)).version),
      expectedTotal: SEK(416),
    };
    const prepared = await preparePosting(admin, types, input, null);
    await posted(second);
    const before = await invoice(last);
    const late = () => writePosting(admin, types, input, prepared, new Date());
    expect(refusal(await errorOf(late))).toEqual({ conflict: 'stale_version' });
    expect(await invoice(last)).toEqual(before);
    // The refusal kept nothing, the command included.
    expect(await posted(last, { ...input, expectedTotal: SEK(417) })).toMatchObject({ total: 417 });
    await expectSettled(id, [first, second, last]);
  });

  it('lines left out by a rule are posted with the others, never without them', async () => {
    const id = await sale({}, [{}, { quantity: 2 }]);
    const note = await credit(id);
    const some = adminRule('line', { read: only('line', 'quantity', 2) });
    await posted(note, {}, undefined, await memberOf(w, some));
    // All three pieces, not the two the poster sees.
    expect(await invoice(note)).toMatchObject({ net_total: 30_000, total: 37_500 });
    await expectSettled(id, [note]);
  });
});

// ---------- at the same time ----------

describe('credit notes at the same time', () => {
  const refusedOf = (all: PostOutcome[]) => all.map((o) => o.refused).filter((r) => r !== null);

  it('two that together exceed: one is refused, and its number is not used', async () => {
    for (let round = 0; round < 6; round += 1) {
      const own = await to.sweden();
      const id = await sale({ legal_entity: own }, [{ quantity: 3 }]);
      const notes = [await part(id, [{ quantity: 2 }]), await part(id, [{ quantity: 2 }])];
      const both = await Promise.all(notes.map((note) => post(admin, { id: note })));
      expect(refusedOf(both)).toEqual([[expect.objectContaining({ code: 'credit_exceeds' })]]);
      expect(await invoice(id)).toMatchObject({ credited_amount: 25_000, open_amount: 12_500 });
      const last = await posted(await part(id, [{ quantity: 1 }]));
      expect(last.number).toBe('INV-2026-000003');
      expect(await invoice(id)).toMatchObject({ status: 'reversed', open_amount: 0 });
    }
  }, 60_000);

  it('two and the job that keeps their figures, many rounds: no deadlock, and the sums hold', async () => {
    for (let round = 0; round < 10; round += 1) {
      const id = await sale({}, [{ quantity: 3, unit_price: SEK(333) }]);
      const notes = [await part(id, [{ quantity: 1 }]), await part(id, [{ quantity: 2 }])];
      const [all] = await Promise.all([
        Promise.all(notes.map((note) => post(admin, { id: note }))),
        ...notes.map((note) => job(note)),
        job(id),
      ]);
      for (const [i, outcome] of all.entries()) {
        if (outcome.refused === null) continue;
        expect(outcome.refused).toEqual({ conflict: 'stale_version' });
        await posted(notes[i] as string);
      }
      await expectSettled(id, notes);
    }
  }, 60_000);

  it('locks the two documents in the order of their ids: while it waits for one it holds no later one', async () => {
    const id = await sale();
    const note = await credit(id);
    const [lower, higher] = [id, note].sort() as [string, string];
    const lock = 'select id from tenant.rt_invoice where id = $1::uuid for update';
    const outcome = await whileHeld(tenantId, lock, [lower], async (held) => {
      const waiting = post(admin, { id: note });
      await held.waiter();
      // Whoever locks many documents in that order comes to this one next.
      const free = await errorOf(() => sql(tenantId, `${lock} nowait`, [higher]));
      return { waiting, free };
    });
    expect((await outcome.waiting).refused).toBeNull();
    expect(outcome.free).toBe('no error was thrown');
    await expectSettled(id, [note]);
  });

  it('a draft made while the invoice is credited in full: whichever comes first', async () => {
    for (let round = 0; round < 6; round += 1) {
      const id = await sale();
      const note = await credit(id);
      const [outcome, made] = await Promise.all([
        post(admin, { id: note }),
        errorOf(() => credit(id)),
      ]);
      expect(outcome.refused).toBeNull();
      if (made !== 'no error was thrown') {
        expect(refusal(made)).toEqual(issue('id', 'fully_credited'));
      }
      await expectSettled(id, [note]);
    }
  }, 60_000);
});

// ---------- a tenant's own fields ----------

describe('a field on the credited invoice that points elsewhere', () => {
  it('changes nothing: the invoice is read by its own type', async () => {
    const field = objectOf('field', 'credits', TYPES.invoice);
    const pointed = {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: { ...field.body, targetTypeId: TYPES.company },
    } as ConfigObject;
    const own = await invoicingWorkspace([pointed]);
    const client = await memberOf(own, templateRole('admin'));
    const maker = documentMaker(own, client);
    const { id } = await maker.draft({ legal_entity: await maker.sweden(), buyer_name: 'Kim' });
    expect((await post(client, { id })).refused).toBeNull();
    const note = await credit(id, client);
    const company = await maker.company();
    await planted(note, { credits: company }, own.ws.tenantId);
    expect((await post(client, { id: note })).refused).toEqual(issue('credits', 'credit_mismatch'));
    const again = await credit(id, client);
    expect((await post(client, { id: again })).refused).toBeNull();
    expect((await storedInvoice(own.ws.tenantId, id)).status).toBe('reversed');
  }, 60_000);
});

describe('a column of the lines or the tax rows on a field that cannot hold what is written there', () => {
  type Table = 'invoice' | 'line' | 'tax';
  /** A field of the tenant's own, with the settings of the template's on that column, but `over`. */
  const instead = (table: Table, key: string, over: JsonObject) => {
    const field = objectOf('field', key, TYPES[table]);
    const id = newId();
    const body = { ...(field.body as JsonObject), ...over };
    return { was: field, id, own: { id, kind: 'field', key: `x_${key}`, body } };
  };
  const publishedOver = async (own: InvoicingWorkspace, fields: ReturnType<typeof instead>[]) => {
    const { db } = own.ws;
    const draft = await getDraft(db);
    const ops = fields.flatMap(({ was, own: object }) => [
      { op: 'remove', id: was.id },
      { op: 'add', object },
    ]);
    const { rev } = await applyDraftOps(db, own.ctx.actor, {
      expectedRev: draft?.rev ?? 0,
      ops: ops as unknown as Parameters<typeof applyDraftOps>[2]['ops'],
    });
    const versions = (await listVersions(db)).map(({ version }) => version);
    await publish(db, own.ctx.actor, { baseVersion: Math.max(...versions), expectedRev: rev });
    resetLoaderCaches();
  };
  const storedEntity = async (own: InvoicingWorkspace, id: string) => {
    const entity = await getEntity(own.ws.db, id);
    if (entity === null) throw new Error('no entity');
    return entity;
  };
  /** The template's admin without these fields of the tenant's own. */
  const without = (table: Table, ...ids: string[]): RoleDef => {
    const role = adminWithout({});
    const rule = role.rules[TYPES[table]];
    if (!rule) throw new Error('no rule');
    rule.fields = { ...rule.fields, ...Object.fromEntries(ids.map((id) => [id, 'hidden'])) };
    return role;
  };

  it('is said at the column, for an invoice, a credit note and its draft, and stops no job', async () => {
    const own = await invoicingWorkspace();
    const before = await memberOf(own, templateRole('admin'));
    const { tenantId: tenant } = own.ws;
    const make = documentMaker(own, before);
    const header = { legal_entity: await make.sweden(), buyer_name: 'Kim Berg' };
    const lines = [{}, { tax_code: 'E' }];
    const { id } = await make.draft(header, lines);
    expect((await post(before, { id })).refused).toBeNull();
    const [exempt] = await storedRows(tenant, 'rt_invoice_tax', id);
    expect(exempt).toMatchObject({ category: 'E', exemption_text: expect.any(String) });
    const note = await credit(id, before);
    const open = (await make.draft(header, lines)).id;
    for (const draft of [note, open]) {
      await job(draft, own);
      expect(await storedRows(tenant, 'rt_invoice_tax', draft)).toHaveLength(2);
    }

    const email = { type: 'email' };
    const ofLine = ['tax_category', 'posted_tax_code'].map((key) => instead('line', key, email));
    const ofTax = ['category', 'exemption_text'].map((key) => instead('tax', key, email));
    await publishedOver(own, [...ofLine, ...ofTax]);
    const client = await memberOf(own, templateRole('admin'));
    const all = ['tax_category', 'posted_tax_code', 'category', 'exemption_text'].map((path) => ({
      path,
      code: 'invalid_format',
    }));
    const trace = async () => [
      await storedInvoice(tenant, id),
      await sql(
        tenant,
        `select (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes)::text as n,
                (select count(*) from tenant.record_versions)::int as v,
                (select count(*) from tenant.rt_invoice)::int as i,
                (select count(*) from tenant.command_log)::int as c`,
      ),
    ];
    const was = await trace();
    const line = await memberOf(own, without('line', ofLine[1]?.id ?? ''));
    const tax = await memberOf(own, without('tax', ofTax[1]?.id ?? ''));
    for (const draft of [open, note]) {
      // The credit note's invoice was posted before, so its own values stand on those fields too.
      expect((await post(client, { id: draft })).refused).toEqual(all);
      expect(await calculated(draft, client)).toMatchObject({
        issues: all,
        breakdown: [],
        netTotal: null,
        total: null,
      });
      for (const blind of [line, tax]) {
        expect((await post(blind, { id: draft })).refused).toEqual(issue('id', 'hidden_field'));
      }
    }
    // The copies start with the category they were posted with.
    expect(await creditRefused(id, client)).toEqual(issue('tax_category', 'invalid_format'));
    expect(await trace()).toEqual(was);

    // The job has an answer too, at the next save of a person: there are no figures.
    for (const draft of [open, note]) {
      await documentMaker(own, client).change('invoice', draft, { buyer_reference: 'PO 7' });
      await job(draft, own);
      expect(await storedInvoice(tenant, draft)).toMatchObject({ status: 'draft', total: null });
      expect(await storedRows(tenant, 'rt_invoice_tax', draft)).toEqual([]);
      for (const row of await storedRows(tenant, 'rt_invoice_line', draft)) {
        expect(row).toMatchObject({ net_amount: expect.any(Number), tax_category: null });
      }
    }
  }, 60_000);

  it('the chosen code only where the posting fills it, and the copy of a credit note', async () => {
    const own = await invoicingWorkspace();
    const before = await memberOf(own, templateRole('admin'));
    const make = documentMaker(own, before);
    const header = { legal_entity: await make.sweden(), buyer_name: 'Kim Berg' };
    const { id } = await make.draft(header, [{ description: 'One' }]);
    const typed = (await make.draft(header, [{ tax_code: 'S12' }])).id;
    const empty = (await make.draft(header, [{}])).id;
    expect((await post(before, { id })).refused).toBeNull();
    const code = instead('line', 'tax_code', { type: 'email' });
    await publishedOver(own, [code]);
    const client = await memberOf(own, templateRole('admin'));
    const at = issue('tax_code', 'invalid_format');
    expect((await post(client, { id: empty })).refused).toEqual(at);
    expect((await post(client, { id: typed })).refused).toBeNull();
    expect(await creditRefused(id, client)).toEqual(at);
    const blind = await memberOf(own, without('line', code.id));
    expect(await creditRefused(id, blind)).toEqual(issue('id', 'hidden_field'));
    expect((await post(blind, { id: empty })).refused).toEqual(issue('id', 'hidden_field'));
  }, 60_000);

  it('nor one of the header: the seller as of today, and the buyer that is copied', async () => {
    const own = await invoicingWorkspace();
    const seller_address = instead('invoice', 'seller_address', { type: 'text' });
    await publishedOver(own, [seller_address]);
    const client = await memberOf(own, templateRole('admin'));
    const make = documentMaker(own, client);
    const entity = await own.addEntity({ vatNumber: 'SE556677889901' });
    await applyPack(own.ctx, { legalEntityId: entity.id });
    const header = { legal_entity: entity.id, buyer_name: 'Kim', buyer_address: 'Gata 1\nStad' };
    const { id } = await make.draft(header, [{}]);
    expect((await post(client, { id })).refused).toBeNull();
    const note = await credit(id, client);
    // The company moves to an address of two lines, which the field of one line does not take.
    const { version } = await storedEntity(own, entity.id);
    await updateEntity(own.ctx, {
      id: entity.id,
      expectedVersion: version,
      patch: { address: { line1: 'Gata 2', postalCode: '111 22', city: 'Stad' } },
    });
    const before = await storedInvoice(own.ws.tenantId, id);
    const refused = async (member: InvoicingContext) => (await post(member, { id: note })).refused;
    expect(await refused(client)).toEqual(issue('seller_address', 'invalid_format'));
    const blind = await memberOf(own, without('invoice', seller_address.id));
    expect(await refused(blind)).toEqual(issue('id', 'hidden_field'));
    expect(await storedInvoice(own.ws.tenantId, id)).toEqual(before);
    expect(await storedInvoice(own.ws.tenantId, note)).toMatchObject({
      status: 'draft',
      number: null,
    });
    await publishedOver(own, [instead('invoice', 'buyer_address', { type: 'text' })]);
    const later = await memberOf(own, templateRole('admin'));
    expect(await creditRefused(id, later)).toEqual(issue('buyer_address', 'invalid_format'));
  }, 60_000);

  it('a field of another type that holds the values is as good as the template`s', async () => {
    const own = await invoicingWorkspace();
    await publishedOwn(own);
    const client = await memberOf(own, templateRole('admin'));
    const make = documentMaker(own, client);
    const { id } = await make.draft({ legal_entity: await make.sweden(), buyer_name: 'Kim Berg' }, [
      {},
      { tax_code: 'E' },
    ]);
    expect((await post(client, { id })).refused).toBeNull();
    const note = await credit(id, client);
    await job(note, own);
    expect((await post(client, { id: note })).refused).toBeNull();
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({
      status: 'reversed',
      open_amount: 0,
    });
  }, 60_000);

  /** A choice that does not name the categories, whose options the system does not ask, and a text. */
  const publishedOwn = (own: InvoicingWorkspace) =>
    publishedOver(own, [
      instead('line', 'tax_category', {
        type: 'choice',
        options: [{ id: 'other', label: { en: 'Other' } }],
      }),
      instead('tax', 'exemption_text', { type: 'text' }),
    ]);
});

// ---------- through the API ----------

describe('invoicing.documents.credit', () => {
  const as = (role: 'admin' | 'sales' | 'viewer') =>
    testApp().as(w.ws.members[role].session, w.ws.host);
  const call = (role: 'admin' | 'sales' | 'viewer', input: unknown) =>
    as(role).call('invoicing.documents.credit', input);

  it('answers the id of the draft, and the refusals with the contract`s codes', async () => {
    const id = await sale();
    const input = { id, commandId: newId() };
    expect((await call('viewer', input)).status).toBe(403);
    expect((await call('sales', input)).status).toBe(403);
    const res = await call('admin', input);
    expect(res).toMatchObject({ status: 200, data: { id: expect.any(String) } });
    expect(await call('admin', input)).toMatchObject({ status: 200, data: res.data });
    const note = (res.data as { id: string }).id;
    expect(await call('admin', { id: note, commandId: newId() })).toMatchObject({
      status: 422,
      data: { data: { issues: issue('id', 'not_posted') } },
    });
    expect((await call('admin', { id: newId(), commandId: newId() })).status).toBe(404);
    expect((await call('admin', { id })).status).toBe(400);
    await overrideFeatures(tenantId, { 'invoicing.core': false });
    try {
      expect((await call('admin', input)).status).toBe(404);
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true });
    }
  });
});
