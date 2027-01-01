// K1, part 15, invoicing (docs/design/part-15.md section 5). Case 8 (settings): in A,
// `invoicing.settings.get` and `.set` with B's legal entity id get the answer of a random id, B's
// settings row stays as it was and A gets no row; a page of B named in A's own settings is refused
// like a random one. Case 8: every procedure on a document or a payment, in A with B's ids. Case 9:
// a document of A that names B's invoice, company or product all the same, planted as the system,
// and a payment of A on B's invoice. Case
// 10: the job `invoicing.recalc` with events of A that name B's rows. Case 11: the two series of
// numbers. One world, built once for the file; the owners also hold the template's admin role, so
// they may read companies. Cases 8 to 11 post for companies of their own.
// The cases of the other tracks of part 15 are in their own files.
import './faults.ts';
import { readdirSync, readFileSync } from 'node:fs';
import { contract, procedurePaths } from '@erp/api-contract';
import { commitChange, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must, put } from '../../../db/test/documents/support.ts';
import { INVOICING_RECALC_JOB, registerInvoicingJobs } from '../../src/invoicing/jobs.ts';
import { portalApp, testApp } from '../../src/testing.ts';
import {
  postByCall,
  SEK,
  type Stored,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  valuesOf,
} from '../invoicing/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

const seedActor = { userId: null, staffId: null, requestId: 'k1-part-15-invoicing' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let w: World;
beforeAll(async () => {
  w = await createWorld(app);
  for (const t of [w.a, w.b]) {
    await overrideFeatures(t.ids.tenantId, { 'invoicing.core': true });
    await setUserRoles(t.db, seedActor, t.ids.ownerId, [w.shared.roleId, templateRole('admin').id]);
  }
}, 180_000);

/** A call as the owner of `t` on its own host. */
const as = (t: Tenant, path: string, input?: unknown) =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, path, input);

/** The invoicing settings rows of a tenant as the migrator reads them in it. */
const settingsRows = (t: Tenant): Promise<Record<string, unknown>[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    const rows = await c.query(
      `select legal_entity_id::text as entity, x::text as row from tenant.invoicing_settings x
        order by legal_entity_id`,
    );
    await c.query('commit');
    return rows;
  });

/** The version of an entity's settings as its own tenant's owner reads it. */
const versionOf = async (t: Tenant): Promise<number> => {
  const res = await as(t, 'invoicing.settings.get', { legalEntityId: t.ids.entityId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { version: number }).version;
};

describe('part 15: the invoicing settings with ids of another tenant', () => {
  beforeAll(async () => {
    // B has settings that show in any answer that holds them.
    const res = await as(w.b, 'invoicing.settings.set', {
      legalEntityId: w.b.ids.entityId,
      expectedVersion: await versionOf(w.b),
      patch: {
        paymentTermsDays: 77,
        accounts: [{ kind: 'bankgiro', account: '5050-1055' }],
        footer: { en: `${w.b.sentinel} footer` },
      },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });

  it("part 15 case 8 (settings): get and set in A with B's entity id answer as for a random id, and B's row is unchanged", async () => {
    const before = await fingerprint(w.b);
    const rowsOfB = await settingsRows(w.b);
    expect(rowsOfB.map((r) => r.entity)).toEqual([w.b.ids.entityId]);
    const rowsOfA = await settingsRows(w.a);

    const patch = { paymentTermsDays: 1, footer: { en: 'k1 taken over' } };
    const stored = await versionOf(w.b);
    const calls: [string, Record<string, unknown>][] = [
      ['invoicing.settings.get', {}],
      ['invoicing.settings.set', { patch }],
      ['invoicing.settings.set', { patch, expectedVersion: 0 }],
      ['invoicing.settings.set', { patch, expectedVersion: stored }],
      // Neither a patch that changes nothing nor one the rules refuse tells the two apart.
      ['invoicing.settings.set', { patch: {}, expectedVersion: stored }],
      ['invoicing.settings.set', { patch: { paymentTermsDays: 999 }, expectedVersion: stored }],
    ];
    for (const [path, rest] of calls) {
      const shown = `${path} ${JSON.stringify(rest)}`;
      const withB = await as(w.a, path, { legalEntityId: w.b.ids.entityId, ...rest });
      expect(withB.status, shown).toBe(404);
      expect((withB.data as { code?: string }).code, shown).toBe('NOT_FOUND');
      expect(leaksOf(withB.data, w.b), shown).toEqual([]);
      const random = await as(w.a, path, { legalEntityId: newId(), ...rest });
      expect(withB, shown).toEqual(random);
    }

    expect(await settingsRows(w.b), "B's settings").toEqual(rowsOfB);
    expect(await settingsRows(w.a), "A's settings").toEqual(rowsOfA);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The control: the same calls with A's own entity are answered and hold nothing of B.
    const own = await as(w.a, 'invoicing.settings.set', {
      legalEntityId: w.a.ids.entityId,
      expectedVersion: await versionOf(w.a),
      patch,
    });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toMatchObject({ legalEntityId: w.a.ids.entityId, ...patch });
    expect(leaksOf(own.data, w.b)).toEqual([]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("part 15 case 8 (settings): a page of B in A's own settings is refused like a random one", async () => {
    const before = await fingerprint(w.b);
    const set = async (pageId: string) =>
      as(w.a, 'invoicing.settings.set', {
        legalEntityId: w.a.ids.entityId,
        expectedVersion: await versionOf(w.a),
        patch: { printPageId: pageId, emailPageId: pageId },
      });
    const withB = await set(w.b.ids.pageId);
    expect(withB.status, JSON.stringify(withB.data)).toBe(422);
    expect((withB.data as { data?: { issues?: unknown } }).data?.issues).toEqual([
      { path: 'patch.printPageId', code: 'unknown_page' },
      { path: 'patch.emailPageId', code: 'unknown_page' },
    ]);
    expect(leaksOf(withB.data, w.b)).toEqual([]);
    expect(withB).toEqual(await set(newId()));
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    // The control: a page of A's own is taken.
    const own = await set(w.a.ids.pageId);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toMatchObject({ printPageId: w.a.ids.pageId, emailPageId: w.a.ids.pageId });
  });
});

// ---------- documents ----------

const answered = async <T>(t: Tenant, path: string, input?: unknown): Promise<T> => {
  const res = await as(t, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
};
/** A Swedish company with the shipped pack, under the code `code`; answers its id. */
async function seller(t: Tenant, code: string): Promise<string> {
  const { id } = await answered<{ id: string }>(t, 'money.entities.create', {
    code,
    name: `${t.sentinel} ${code}`,
    baseCurrency: 'SEK',
    country: 'SE',
    vatNumber: 'SE556677889901',
  });
  await answered(t, 'money.packs.apply', { legalEntityId: id });
  return id;
}
const make = async (t: Tenant, type: TypeName, values: Parameters<typeof valuesOf>[1]) =>
  (
    await answered<{ id: string }>(t, 'records.create', {
      typeId: TYPES[type],
      values: valuesOf(type, values),
    })
  ).id;
/** A draft with one line of 100.00 SEK. */
async function draft(
  t: Tenant,
  legal_entity: string,
  header: Parameters<typeof valuesOf>[1] = {},
): Promise<{ id: string; line: string }> {
  const id = await make(t, 'invoice', { legal_entity, issue_date: '2026-06-15', ...header });
  const values = { invoice: id, description: t.sentinel, quantity: 1, unit_price: SEK(10_000) };
  return { id, line: await make(t, 'line', values) };
}
const invoiceOf = (t: Tenant, id: string): Promise<Stored> => storedInvoice(t.ids.tenantId, id);
const post = async (t: Tenant, id: string) =>
  postByCall(t.ids.tenantId, { call: (path, input) => as(t, path, input) }, {
    id,
    expectedVersion: (await invoiceOf(t, id)).version,
    commandId: newId(),
  } as { id: string });
const posted = async (t: Tenant, id: string): Promise<Stored> => {
  const res = await post(t, id);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return invoiceOf(t, id);
};
/** Writes one column of a draft, or of its line, as the system does, whatever a person may write there. */
const plant = (
  t: Tenant,
  id: string,
  column: 'credits_id' | 'customer_id' | 'product_id',
  value: string,
) =>
  inTenant(
    'admin',
    'tenant',
    t.ids.tenantId,
    async (c) => {
      await documentWrite(c, true);
      await must(
        c,
        `update tenant.${column === 'product_id' ? 'rt_invoice_line' : 'rt_invoice'}
            set ${column} = $2::uuid, version = version + 1
          where id = $1::uuid`,
        [id, value],
      );
    },
    true,
  );
const unchangedB = async (before: Record<string, string>) =>
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

describe('part 15: the documents of another tenant', () => {
  /** What B has: a draft, an invoice credited in full, its credit note, an open one, a payment. */
  const b = { entity: '', draft: '', line: '', reversed: '', note: '', open: '', payment: '' };
  let companyOfB = '';
  let entityOfA = '';

  beforeAll(async () => {
    [entityOfA, b.entity] = await Promise.all([seller(w.a, 'K1INV'), seller(w.b, 'K1INV')]);
    // Every value of this buyer would show: in the figures, as it changes the tax, or as text.
    companyOfB = await make(w.b, 'company', {
      name: `${w.b.sentinel} buyer`,
      country: 'DE',
      vat_number: 'DE181818188',
      registration_number: `${w.b.sentinel} HRB`,
      billing_address: `${w.b.sentinel} street`,
      billing_email: `buyer@${w.b.sentinel}.example.test`,
    });
    const buyer = { buyer_name: `${w.b.sentinel} private` };
    const made = await draft(w.b, b.entity, buyer);
    [b.draft, b.line] = [made.id, made.line];
    b.reversed = (await posted(w.b, (await draft(w.b, b.entity, buyer)).id)).id;
    const credit = { id: b.reversed, commandId: newId() };
    b.note = (await answered<{ id: string }>(w.b, 'invoicing.documents.credit', credit)).id;
    await posted(w.b, b.note);
    b.open = (await posted(w.b, (await draft(w.b, b.entity, buyer)).id)).id;
    b.payment = (
      await answered<{ id: string }>(w.b, 'invoicing.payments.record', paymentOf(b.open))
    ).id;
    expect((await invoiceOf(w.b, b.reversed)).status).toBe('reversed');
  }, 60_000);

  const paymentOf = (documentId: string) => ({
    documentId,
    paidOn: '2026-06-20',
    amount: SEK(500),
    method: 'bank',
    reference: `${w.b.sentinel} paid`,
    commandId: newId(),
  });

  it("part 15 case 8: post, credit, calculate and the payments in A with B's ids answer as for a random id, word for word, and B's rows, counters and outbox stay as they were", async () => {
    const before = await fingerprint(w.b);
    // Each call would be valid for B with the id named last.
    const documents = [
      w.b.ids.invoiceId,
      w.b.ids.postedInvoiceId,
      b.reversed,
      b.note,
      b.open,
      b.draft,
    ];
    const version = (await invoiceOf(w.b, b.draft)).version;
    const calls: [string, (id: string) => Record<string, unknown>, string[]][] = [
      ['invoicing.documents.calculate', (id) => ({ id }), documents],
      [
        'invoicing.documents.post',
        (id) => ({ id, expectedVersion: version, commandId: newId() }),
        documents,
      ],
      ['invoicing.documents.credit', (id) => ({ id, commandId: newId() }), documents],
      ['invoicing.payments.list', (documentId) => ({ documentId }), documents],
      [
        'invoicing.payments.record',
        (id) => ({ ...paymentOf(id), reference: 'k1', commandId: newId() }),
        documents,
      ],
      // A reason that is none: an unknown payment is told before it.
      ['invoicing.payments.void', (id) => ({ id, reason: '' }), [b.payment]],
      [
        'invoicing.payments.void',
        (id) => ({ id, reason: 'k1' }),
        [w.b.ids.invoicePaymentId, b.payment],
      ],
      // An id that is another kind of thing of B.
      ['invoicing.payments.void', (id) => ({ id, reason: 'k1' }), [b.open, b.entity]],
      ['invoicing.documents.calculate', (id) => ({ id }), [b.payment, b.line, b.entity]],
      ['invoicing.settings.get', (legalEntityId) => ({ legalEntityId }), [b.entity]],
      [
        'invoicing.settings.set',
        (legalEntityId) => ({ legalEntityId, patch: { paymentTermsDays: 3 } }),
        [b.entity],
      ],
    ];
    for (const [path, input, ids] of calls) {
      const random = await as(w.a, path, input(newId()));
      expect(random, path).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
      for (const id of ids.flatMap((id) => [id, id.toUpperCase()])) {
        expect(await as(w.a, path, input(id)), `${path} ${id}`).toEqual(random);
      }
    }
    await unchangedB(before);

    // A command of B sent in A is a new command there, and names nothing of B.
    const twins = [];
    for (const [t, entity] of [
      [w.b, b.entity],
      [w.a, entityOfA],
    ] as const) {
      const { id } = await draft(t, entity, { buyer_name: 'k1' });
      twins.push({ t, id, version: (await invoiceOf(t, id)).version });
    }
    const [theirs, mine] = twins as [(typeof twins)[0], (typeof twins)[0]];
    const [posting, crediting, paying] = [newId(), newId(), newId()];
    const send = async ({ t, id, version }: typeof theirs) => {
      const call = { call: (path: string, input: unknown) => as(t, path, input) };
      const sent = { id, expectedVersion: version, commandId: posting };
      const row = await postByCall(t.ids.tenantId, call, sent);
      expect(row, JSON.stringify(row.data)).toMatchObject({ status: 200, data: { id } });
      const note = { id, commandId: crediting };
      const payment = { ...paymentOf(id), reference: 'k1', commandId: paying };
      return {
        note: (await answered<{ id: string }>(t, 'invoicing.documents.credit', note)).id,
        paid: await answered<{ id: string; documentId: string }>(
          t,
          'invoicing.payments.record',
          payment,
        ),
      };
    };
    const ofB = await send(theirs);
    const after = await fingerprint(w.b);
    const made = await send(mine);
    expect(made.note).not.toBe(ofB.note);
    expect((await invoiceOf(w.a, made.note)).credits_id).toBe(mine.id);
    expect(made.paid.id).not.toBe(ofB.paid.id);
    expect(made.paid.documentId).toBe(mine.id);
    await unchangedB(after);
  }, 60_000);

  it("part 15 case 8 (control): the same calls on such rows are B's own to make", async () => {
    const id = (await draft(w.b, b.entity, { buyer_name: 'k1 control' })).id;
    expect((await as(w.b, 'invoicing.documents.calculate', { id })).status).toBe(200);
    await posted(w.b, id);
    const paid = await answered<{ id: string }>(w.b, 'invoicing.payments.record', paymentOf(id));
    const listed = await answered<{ payments: { id: string }[] }>(w.b, 'invoicing.payments.list', {
      documentId: id,
    });
    expect(listed.payments.map((p) => p.id)).toEqual([paid.id]);
    await answered(w.b, 'invoicing.payments.void', { id: paid.id, reason: 'k1' });
  });

  it('part 15 case 9: a credit note in A whose `credits` is an invoice of B is refused at posting, like one of nothing', async () => {
    const before = await fingerprint(w.b);
    const mine = await posted(w.a, (await draft(w.a, entityOfA, { buyer_name: 'k1' })).id);
    const note = (
      await answered<{ id: string }>(w.a, 'invoicing.documents.credit', {
        id: mine.id,
        commandId: newId(),
      })
    ).id;
    // The versions differ from one to the next, so the answers hold none.
    const answers = async (credits: string) => {
      await plant(w.a, note, 'credits_id', credits);
      return [await as(w.a, 'invoicing.documents.calculate', { id: note }), await post(w.a, note)];
    };
    const random = await answers(newId());
    const issues = [{ path: 'credits', code: 'credit_mismatch' }];
    expect(random[0]).toMatchObject({ status: 200, data: { total: null, issues } });
    expect(random[1]).toMatchObject({ status: 422, data: { data: { issues } } });
    // B's own answers to these would be `fully_credited`, `not_creditable` and the mismatch.
    for (const id of [b.reversed, b.note, b.open, b.draft, w.b.ids.postedInvoiceId]) {
      expect(await answers(id), id).toEqual(random);
    }
    expect((await invoiceOf(w.a, note)).status).toBe('draft');
    await unchangedB(before);

    // The control: the same draft naming its own invoice is posted.
    await plant(w.a, note, 'credits_id', mine.id);
    expect((await posted(w.a, note)).total).toBe(mine.total);
    await unchangedB(before);
  });

  it('part 15 case 9: an invoice in A whose customer is a company of B gets no buyer from it, in the figures, by the job and at posting', async () => {
    registerJob();
    const before = await fingerprint(w.b);
    const FILLED = [
      'buyer_name',
      'buyer_vat_number',
      'buyer_registration_number',
      'buyer_country',
      'buyer_peppol_id',
      'buyer_address',
      'buyer_email',
    ];
    /** All a draft for `customer` leads to, without the ids and versions of its own. */
    const outcome = async (customer: string) => {
      const { id, line } = await draft(w.a, entityOfA);
      await plant(w.a, id, 'customer_id', customer);
      const calculated = await as(w.a, 'invoicing.documents.calculate', { id });
      await event(w.a, 'job.invoicing.recalc', { typeId: TYPES.invoice, id });
      expect((await runJob(w.a)).length).toBeGreaterThan(0);
      const figures = await invoiceOf(w.a, id);
      const nameless = await post(w.a, id);
      await answered(w.a, 'records.update', {
        typeId: TYPES.invoice,
        id,
        expectedVersion: (await invoiceOf(w.a, id)).version,
        values: valuesOf('invoice', { buyer_name: 'k1 named', buyer_country: 'SE' }),
      });
      const row = await posted(w.a, id);
      const buyer = Object.fromEntries(FILLED.map((column) => [column, row[column]]));
      expect(leaksOf([calculated, nameless, figures, row], w.b, [customer])).toEqual([]);
      const texts = JSON.stringify([calculated, nameless]).replaceAll(line, 'line');
      const amounts = [figures.net_total, figures.tax_total, figures.total];
      const taxes = (await storedRows(w.a.ids.tenantId, 'rt_invoice_tax', id)).map((t) => [
        t.category,
        t.rate,
        t.tax,
      ]);
      return { texts, amounts, buyer, total: row.total, taxes };
    };
    const random = await outcome(newId());
    expect(random).toMatchObject({
      // The tax rests on a country nobody named: nothing is computed, not even for B's own.
      amounts: [null, null, null],
      buyer: {
        ...Object.fromEntries(FILLED.map((c) => [c, null])),
        buyer_name: 'k1 named',
        buyer_country: 'SE',
      },
      total: 12_500,
      taxes: [['S', 25, 2_500]],
    });
    expect(random.texts).toContain('"path":"buyer_name","code":"required"');
    expect(await outcome(companyOfB)).toEqual(random);
    await unchangedB(before);

    // The control: the same company in A does fill the buyer.
    const own = await make(w.a, 'company', { name: 'k1 own', country: 'US' });
    const { id } = await draft(w.a, entityOfA, { customer: own });
    expect(await posted(w.a, id)).toMatchObject({
      buyer_name: 'k1 own',
      buyer_country: 'US',
    });
  }, 30_000);

  it('part 15 case 9: a line in A whose product is one of B gets no tax code from it, in the figures, by the job and at posting', async () => {
    registerJob();
    const values = { name: `${w.b.sentinel} thing`, tax_code: 'S12', kind: 'service' };
    const productOfB = await make(w.b, 'product', values);
    // B computes with it first: nothing of that may be kept for another tenant.
    const theirs = await draft(w.b, b.entity, { buyer_name: 'k1' });
    await plant(w.b, theirs.line, 'product_id', productOfB);
    const ofB = await as(w.b, 'invoicing.documents.calculate', { id: theirs.id });
    expect(ofB).toMatchObject({ status: 200, data: { total: 11_200, issues: [] } });
    const before = await fingerprint(w.b);
    /** All a draft with a line of `product` leads to, without the ids and versions of its own. */
    const outcome = async (product: string) => {
      const { id, line } = await draft(w.a, entityOfA, { buyer_name: 'k1' });
      await plant(w.a, line, 'product_id', product);
      const calculated = await as(w.a, 'invoicing.documents.calculate', { id });
      await event(w.a, 'job.invoicing.recalc', { typeId: TYPES.invoice, id });
      expect((await runJob(w.a)).length).toBeGreaterThan(0);
      const figures = await invoiceOf(w.a, id);
      const sent = await post(w.a, id);
      const lines = await storedRows(w.a.ids.tenantId, 'rt_invoice_line', id);
      expect(leaksOf([calculated, sent, figures, lines], w.b, [product])).toEqual([]);
      const refused = sent.status === 200 ? null : sent;
      return {
        texts: JSON.stringify([calculated, refused]).replaceAll(line, 'line'),
        status: sent.status,
        job: [figures.net_total, figures.tax_total, figures.total],
        lines: lines.map((l) => [l.description, l.supply, l.posted_tax_code, l.tax_rate]),
      };
    };
    const random = await outcome(newId());
    // A product that is not there is asked about: its code is not guessed, not even for B's own.
    expect(random).toMatchObject({ status: 422, job: [null, null, null] });
    expect(random.texts).toContain('"path":"lines.line","code":"tax_code_required"');
    expect(await outcome(productOfB)).toEqual(random);
    await unchangedB(before);
    // The control: the same product in A does give its code.
    const own = await outcome(await make(w.a, 'product', { ...values, name: 'k1 own' }));
    expect(own).toMatchObject({ status: 200, job: [10_000, 1_200, 11_200] });
    expect(own.lines).toEqual([[w.a.sentinel, 'services', 'S12', 12]]);
  }, 30_000);

  it('part 15 case 9: a payment in A on an invoice of B is neither voided nor told by its command sent again, like one of no invoice', async () => {
    const before = await fingerprint(w.b);
    const { tenantId, ownerId } = w.a.ids;
    const own = await posted(w.a, (await draft(w.a, entityOfA, { buyer_name: 'k1' })).id);
    /** A payment on `document_id` with the command that recorded it, as the product leaves them. */
    const paidOn = async (document_id: string) => {
      const [id, commandId] = [newId(), newId()];
      await inTenant(
        'admin',
        'tenant',
        tenantId,
        async (c) => {
          await put(c, 'invoicing_payments', {
            tenant_id: tenantId,
            id,
            document_id,
            legal_entity_id: entityOfA,
            paid_on: '2026-06-20',
            amount: 500,
            currency: 'SEK',
            method: 'bank',
          });
          await put(c, 'command_log', {
            tenant_id: tenantId,
            command_id: commandId,
            actor_user_id: ownerId,
            action: 'invoicing.payment.record',
            object_kind: 'record',
            object_id: document_id,
            result: { typeId: TYPES.invoice, id, version: 1 },
          });
        },
        true,
      );
      const command = { ...paymentOf(document_id), reference: 'k1', commandId };
      return {
        id,
        again: await as(w.a, 'invoicing.payments.record', command),
        void: await as(w.a, 'invoicing.payments.void', { id, reason: 'k1' }),
      };
    };
    // The control: on A's own invoice such a payment is told again and voided.
    const mine = await paidOn(own.id);
    expect(mine.again).toMatchObject({ status: 200, data: { id: mine.id, documentId: own.id } });
    expect(mine.void).toMatchObject({ status: 200, data: { id: mine.id, voidReason: 'k1' } });

    const { id: _id, ...random } = await paidOn(newId());
    const none = { status: 404, data: { code: 'NOT_FOUND' } };
    expect(random).toMatchObject({ again: none, void: none });
    expect(random.void).toEqual(
      await as(w.a, 'invoicing.payments.void', { id: newId(), reason: 'k1' }),
    );
    for (const document of [b.open, b.reversed, b.note, b.draft]) {
      const { id, ...answers } = await paidOn(document);
      expect(answers, document).toEqual(random);
      const [row] = await inTenant('admin', 'tenant', tenantId, (c) =>
        c.query('select voided_at from tenant.invoicing_payments where id = $1::uuid', [id]),
      );
      expect(row, document).toEqual({ voided_at: null });
    }
    await unchangedB(before);
  }, 30_000);

  it("part 15 case 10: the job invoicing.recalc with events of A that name B's invoice and B's line reads and writes nothing of B", async () => {
    registerJob();
    const mine = await draft(w.a, entityOfA, { buyer_name: 'k1' });
    const theirs = await draft(w.b, b.entity, { buyer_name: 'k1' });
    const before = await fingerprint(w.b);
    await runJob(w.a);
    const settled = await invoiceOf(w.a, mine.id);
    for (const [typeId, ids] of [
      [TYPES.invoice, [theirs.id, b.draft, b.open, b.note]],
      [TYPES.line, [theirs.line, b.line]],
    ] as const) {
      for (const id of ids) {
        const payload = { typeId, id, version: 1, tenantId: w.b.ids.tenantId };
        for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
          await event(w.a, topic, payload);
        }
        await event(w.a, 'job.invoicing.recalc', payload);
      }
    }
    const ran = await runJob(w.a);
    expect(ran.length).toBeGreaterThanOrEqual(6);
    await unchangedB(before);
    // The control: the job works in both; B's draft had no figures because no job of B ran.
    expect(settled.total).toBe(12_500);
    expect(await invoiceOf(w.a, mine.id)).toEqual(settled);
    expect((await invoiceOf(w.b, theirs.id)).total).toBeNull();
    await runJob(w.b);
    expect((await invoiceOf(w.b, theirs.id)).total).toBe(12_500);
  }, 60_000);

  afterAll(async () => {
    resetJobs();
    await closeJobsHarness();
  });

  /** Only the job of invoicing, as every other one of the product has its own case. */
  function registerJob(): void {
    resetJobs();
    registerInvoicingJobs();
  }
  async function runJob(t: Tenant) {
    const { tenantId } = t.ids;
    const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
    expect(ran.filter((run) => run.tenantId !== tenantId || run.outcome !== 'done')).toEqual([]);
    return ran.filter((run) => run.job === INVOICING_RECALC_JOB);
  }
  const event = (t: Tenant, topic: string, payload: Record<string, string | number>) =>
    commitChange(t.db, {
      actor: seedActor,
      action: 'k1.part15.event',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => writeEvent(tx, { topic, payload }),
      audit: () => ({}),
      events: () => [{ topic: 'k1.part15.noise', payload: {} }],
    });
});

describe('part 15: the statements of invoicing', () => {
  const code = (source: string) => source.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');
  const NAMED = /(?<![\w.])tenant\.\w+/g;
  interface Statement {
    /** The template, its expressions as they are written. */
    text: string;
    /** Whether the list of its parameters begins with the id of the tenant of the transaction. */
    asked: boolean;
  }

  /** The place after the template that starts at `index`. */
  function endOf(source: string, index: number): number {
    // What is open: a template, or an expression in one, which may hold templates of its own.
    const open = ['`'];
    let at = index + 1;
    for (; open.length > 0 && at < source.length; at += 1) {
      const inText = open.at(-1) === '`';
      const char = source[at];
      if (char === '`') {
        if (inText) open.pop();
        else open.push('`');
      } else if (inText ? source.startsWith('${', at) : char === '{') {
        open.push('{');
        if (inText) at += 1;
      } else if (!inText && char === '}') open.pop();
    }
    return at;
  }
  const FIRST = /^\[\s*(?:tx|db)\.tenantId\s*[,\]]/;
  /** Whether the parameters after the template that ends at `end` begin with the tenant's id. */
  function asksTenant(source: string, end: number): boolean {
    let rest = source.slice(end).trimStart();
    // The other branch of a choice between two statements stands before their one list.
    while (/^:\s*`/.test(rest)) rest = rest.slice(endOf(rest, rest.indexOf('`'))).trimStart();
    const list = /^,\s*/.exec(rest);
    if (list === null) return false;
    rest = rest.slice(list[0].length);
    const name = /^\w+/.exec(rest)?.[0];
    if (name === undefined) return FIRST.test(rest);
    // A list with a name: made with the id first, and only ever added to at its end.
    const uses = [...source.matchAll(new RegExp(`(?<![\\w.]|const )${name}\\b`, 'g'))];
    const made = [...source.matchAll(new RegExp(`\\bconst ${name}\\b[^=;]*= `, 'g'))];
    const kept = /^(?:\.push\(|\.length\b|\s*[,)])/;
    return (
      made.length === 1 &&
      made.every(({ index, 0: head }) => FIRST.test(source.slice(index + head.length))) &&
      uses.every(({ index }) => kept.test(source.slice(index + name.length)))
    );
  }
  /** The statements of `source` on tables of the tenant schema. */
  function statementsOf(source: string): Statement[] {
    const found: Statement[] = [];
    for (const { index } of source.matchAll(/`\s*(?:select|insert|update|delete|with)\b/g)) {
      const end = endOf(source, index);
      const text = source.slice(index, end);
      if (text.search(NAMED) >= 0) found.push({ text, asked: asksTenant(source, end) });
    }
    return found;
  }

  /** The text of a template with each expression, text in quotes and pair of brackets as one word. */
  function flat(template: string): { top: string; groups: string[] } {
    let text = template.replace(/^`|`$/g, '');
    for (let at = text.indexOf('${'); at >= 0; at = text.indexOf('${')) {
      // From the brace: it closes as an expression of a template does.
      let [depth, end] = [1, at + 2];
      for (; depth > 0 && end < text.length; end += 1) {
        if (text[end] === '{') depth += 1;
        else if (text[end] === '}') depth -= 1;
      }
      text = `${text.slice(0, at)}expression__${text.slice(end)}`;
    }
    text = text
      .replace(/'[^']*'/g, 'text__')
      .replace(/\s+/g, ' ')
      .toLowerCase()
      .trim();
    const groups: string[] = [];
    // The innermost first, so a group names those in it by their numbers.
    for (let inner = /\(([^()]*)\)/.exec(text); inner; inner = /\(([^()]*)\)/.exec(text)) {
      groups.push((inner[1] as string).trim());
      text = `${text.slice(0, inner.index)} #${groups.length - 1} ${text.slice(inner.index + inner[0].length)}`;
    }
    return {
      top: text.replace(/ +/g, ' ').trim(),
      groups: groups.map((g) => g.replace(/ +/g, ' ')),
    };
  }
  /**
   * The conditions that must all hold for `condition` to hold. None when it is a choice, or when it
   * holds what could hide one: an expression, a case, or an `and` that belongs to a `between`.
   */
  const conjuncts = (condition: string): string[] =>
    /\b(?:or|case|between|expression__)\b/.test(condition)
      ? []
      : condition.split(/ and /).map((one) => one.trim());

  /** The tables of one select, update, delete or insert that it does not hold to the tenant. */
  function openIn(arm: string, groups: readonly string[]): string[] {
    const tables = [
      ...arm.matchAll(
        /(\S+) tenant\.(\w+)(?: (?:as )?(?!(?:where|set|on|using|join|inner|left|right|full|cross|natural|for|order|group|having|limit|offset|returning|values)\b)([a-z_]\w*))?/g,
      ),
    ].map(([, before, table, alias]) => ({ before, table: table as string, alias }));
    const held = new Set<(typeof tables)[number]>();

    const group = (n: string | undefined) => groups[Number(n)] ?? '';
    const insert =
      /^insert into tenant\.\w+(?: as \w+)? #(\d+) values #(\d+)(?: on conflict #(\d+) do (?:nothing|update set .*))?(?: returning .*)?$/.exec(
        arm,
      );
    if (insert !== null) {
      const [, columns, values, key] = insert;
      const sound =
        /^tenant_id,/.test(group(columns)) &&
        /^\$1::uuid,/.test(group(values)) &&
        (key === undefined || /^tenant_id,/.test(group(key)));
      if (sound && tables[0] !== undefined) held.add(tables[0]);
    }

    const parts = arm.split(/ where /);
    const where = parts.length === 2 && insert === null ? (parts[1] as string) : '';
    const wheres = conjuncts(
      where.split(/ (?:group by|having|window|order by|limit|offset|fetch|for|returning)\b/)[0] ??
        '',
    );
    /** The conditions that hold for the rows of a joined table: those of its own `on`. */
    const joined = new Map<string | undefined, string[]>();
    for (const join of (parts[0] as string)
      .split(/ (?=(?:left |inner )?(?:outer )?join )/)
      .slice(1)) {
      const on = /^(?:left |inner )?(?:outer )?join tenant\.\w+ (?:as )?(\w+) on (.*)$/.exec(join);
      if (on !== null) joined.set(on[1], conjuncts(on[2] as string));
    }
    const outer = /\b(?:right|full|natural)\b/.test(parts[0] as string);
    // One held table may hold the next, so again until nothing is added.
    for (let size = -1; size !== held.size; ) {
      size = held.size;
      for (const table of outer ? [] : tables) {
        const name = table.alias === undefined ? '' : `${table.alias}.`;
        if (name === '' && tables.length > 1) continue;
        const conditions = [...wheres, ...(joined.get(table.alias) ?? [])];
        const others = [...held].flatMap(({ alias }) => (alias ? [`${alias}.tenant_id`] : []));
        const sound = ['$1::uuid', ...others].map((is) => `${name}tenant_id = ${is}`);
        if (conditions.some((one) => sound.includes(one))) held.add(table);
      }
    }
    return tables.filter((table) => !held.has(table)).map(({ table }) => table);
  }
  /**
   * The tables of a statement that it does not hold to one tenant itself. Held is a table whose own
   * `where` (or `on`, when it is joined) has `tenant_id = $1::uuid`, or the `tenant_id` of a table
   * that is held, as a condition that must hold; a sub-query answers for its own tables.
   */
  function openTables(statement: string): string[] {
    const { top, groups } = flat(statement);
    return [top, ...groups]
      .flatMap((text) => text.split(/ (?:union|intersect|except)(?: all| distinct)? /))
      .flatMap((arm) => openIn(arm, groups));
  }

  /** The parts of `file` that the functions `names` are and call in it, as one text each. */
  function calledOf(file: string, names: readonly string[]): Map<string, string> {
    const parts = new Map<string, string>();
    const start = /^(?=(?:export )?(?:async )?(?:function|const) \w)/m;
    for (const part of file.split(start)) {
      const name = /^(?:export )?(?:async )?(?:function|const) (\w+)/.exec(part)?.[1];
      if (name !== undefined) parts.set(name, part);
    }
    const called = new Map<string, string>();
    const take = (name: string) => {
      const part = parts.get(name);
      if (part === undefined || called.has(name)) return;
      called.set(name, part);
      for (const [word] of part.matchAll(/\b\w+\b/g)) take(word);
    };
    names.forEach(take);
    return called;
  }

  // The row protection of the database refuses the rows of another tenant whatever a statement says
  // (`tables.test.ts`), so no call can show that a condition is missing: the texts are read.
  it('part 15 case 8 (statements): every statement of invoicing on a tenant table, and of the periods and companies it asks, names the tenant itself', () => {
    const src = new URL('../../src/', import.meta.url);
    const read = (name: string) => code(readFileSync(new URL(name, src), 'utf8'));
    const own = readdirSync(new URL('invoicing/', src))
      .filter((name) => name.endsWith('.ts'))
      .map((name) => read(`invoicing/${name}`));
    const asked = ['finance/periods.ts', 'money/entities.ts'].map((file) => {
      const imports = own.flatMap((source) => [
        ...source.matchAll(new RegExp(`import \\{([^}]*)\\} from '\\.\\./${file}'`, 'g')),
      ]);
      const names = imports.flatMap(([, list]) => (list as string).match(/\b\w+\b/g) ?? []);
      return calledOf(read(file), names);
    });
    expect([...(asked[0]?.keys() ?? [])]).toContain('assertPeriodOpen');
    expect([...(asked[1]?.keys() ?? [])]).toContain('entityIn');
    const others = asked.flatMap((parts) => [...parts.values()]);
    expect(others.flatMap(statementsOf).length).toBeGreaterThanOrEqual(3);

    const sources = [...own, ...others];
    const statements = sources.flatMap(statementsOf);
    // None is left out: every table named in the code stands in one of them.
    const named = (texts: string[]) => texts.join('\n').match(NAMED)?.sort();
    expect(named(statements.map(({ text }) => text))?.length).toBeGreaterThanOrEqual(15);
    expect(named(statements.map(({ text }) => text))).toEqual(named(sources));
    expect(statements.filter(({ text }) => openTables(text).length > 0)).toEqual([]);
    expect(statements.filter((statement) => !statement.asked)).toEqual([]);
  });

  it('part 15 case 8 (statements): the reading finds a table that is not held to the tenant, and parameters that do not begin with it', () => {
    for (const [statement, open] of [
      ['select 1 from tenant.a where id = $2::uuid', ['a']],
      [
        'select 1 from tenant.a p join tenant.b q on q.id = p.b_id where p.tenant_id = $1::uuid',
        ['b'],
      ],
      ['update tenant.a set tenant_id = $2::uuid where id = $1::uuid', ['a']],
      ['update tenant.a set tenant_id = $1::uuid', ['a']],
      ['insert into tenant.a (id) values ($1::uuid)', ['a']],
      ['insert into tenant.a (tenant_id, id) values ($2::uuid, $1::uuid)', ['a']],
      ['insert into tenant.a (tenant_id, id) select $1::uuid, id from tenant.b', ['a', 'b']],
      // A condition beside another, of one table for two, or as a part of another condition.
      ['select 1 from tenant.a where tenant_id = $1::uuid or id = $2::uuid', ['a']],
      [
        'update tenant.a set x = 1 where tenant_id = $1::uuid and b_id in (select id from tenant.b where id = $2::uuid)',
        ['b'],
      ],
      ['select 1 from tenant.a where b_id = $2::uuid and tenant_id = $1::uuid is not null', ['a']],
      [
        'select 1 from tenant.a where tenant_id <> $1::uuid and (tenant_id = $1::uuid) is not true',
        ['a'],
      ],
      ['select 1 from tenant.a where not tenant_id = $1::uuid', ['a']],
      [`select 1 from tenant.a where id = $2::uuid and \${more}`, ['a']],
      [`select 1 from tenant.a where tenant_id = $1::uuid \${more}`, ['a']],
      ['select 1 from tenant.a where tenant_id = $1::uuid union select 1 from tenant.b', ['b']],
      ['select 1 from tenant.a p, tenant.b q where p.tenant_id = $1::uuid', ['b']],
      ['select 1 from tenant.a p left join tenant.b q on p.tenant_id = $1::uuid', ['a', 'b']],
      [
        'select 1 from tenant.a p where p.tenant_id = $1::uuid and exists (select from tenant.b q where p.tenant_id = $1::uuid)',
        ['b'],
      ],
    ] as const) {
      expect(openTables(`\`${statement}\``).sort(), statement).toEqual(open);
    }
    for (const statement of [
      'select 1 from tenant.a where tenant_id = $1::uuid and (id = $2::uuid or $2::uuid is null) for share',
      'select 1 from tenant.a p left join tenant.b q on q.tenant_id = p.tenant_id where p.tenant_id = $1::uuid',
      'insert into tenant.a (tenant_id, id) values ($1::uuid, $2) on conflict (tenant_id, id) do nothing',
    ]) {
      expect(openTables(`\`${statement}\``), statement).toEqual([]);
    }

    const asked = (rest: string) => {
      const found = statementsOf(`${rest.replace('SQL', '`select 1 from tenant.a`')}\n`);
      return found.map((statement) => statement.asked);
    };
    expect(asked('query(SQL, [tx.tenantId, id])')).toEqual([true]);
    expect(asked('const p = [tx.tenantId]; p.push(id); query(SQL, p)')).toEqual([true]);
    expect(asked('query(one ? SQL : `select 2 from tenant.b`, [tx.tenantId])')).toEqual([
      true,
      true,
    ]);
    for (const wrong of [
      'query(SQL)',
      'query(SQL, [id, tx.tenantId])',
      'query(SQL, [input.tenantId, id])',
      'query(SQL, [tx.tenantId ?? id])',
      'query(SQL, params)',
      'const p = [id]; query(SQL, p)',
      'const p = [tx.tenantId]; p[0] = id; query(SQL, p)',
      'const p = [tx.tenantId]; p.unshift(id); query(SQL, p)',
      'const p = [tx.tenantId]; query(SQL, p.slice(1))',
    ]) {
      expect(asked(wrong), wrong).toEqual([false]);
    }
  });
});

describe('part 15: a customer of the portal', () => {
  it('part 15 portal: a portal user reaches no procedure of invoices, on the portal or on the host of the workspace', async () => {
    const { host, portalHost, postedInvoiceId, entityId, invoicePaymentId } = w.a.ids;
    const before = await fingerprint(w.a);
    const calls: Record<string, Record<string, unknown>> = {
      'invoicing.documents.calculate': { id: postedInvoiceId },
      'invoicing.documents.post': { id: postedInvoiceId, expectedVersion: 1, commandId: newId() },
      'invoicing.documents.credit': { id: postedInvoiceId, commandId: newId() },
      'invoicing.payments.list': { documentId: postedInvoiceId },
      'invoicing.payments.record': {
        documentId: postedInvoiceId,
        paidOn: '2026-01-15',
        amount: SEK(1),
        method: 'bank',
        commandId: newId(),
      },
      'invoicing.payments.void': { id: invoicePaymentId, reason: 'k1' },
      'invoicing.settings.get': { legalEntityId: entityId },
      'invoicing.settings.set': { legalEntityId: entityId, patch: { paymentTermsDays: 3 } },
    };
    const paths = procedurePaths(contract).filter((path) => path.startsWith('invoicing.'));
    expect(Object.keys(calls).sort()).toEqual([...paths].sort());
    const portal = portalApp().as(w.a.portal, portalHost);
    for (const [path, input] of Object.entries(calls)) {
      expect((await portal.call(path, input)).status, `portal ${path}`).toBe(404);
      const { cookie } = w.a.portal;
      expect((await callAs(app, { host, cookie }, path, input)).status, path).toBe(401);
    }
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
  });
});

describe('part 15: the numbers of two tenants', () => {
  it('part 15 case 11: A and B with the same pattern and entity code post in turns and at once: each series has no gap, and neither moves the other', async () => {
    const sides = [w.a, w.b] as const;
    const entities = await Promise.all(sides.map((t) => seller(t, 'K1NUM')));
    const drafts = (i: number, count: number) =>
      Promise.all(
        Array.from({ length: count }, async () => {
          const made = await draft(sides[i] as Tenant, entities[i] as string, { buyer_name: 'k1' });
          return made.id;
        }),
      );
    const numbers: string[][] = [[], []];
    const send = async (i: number, id: string) => {
      const row = await posted(sides[i] as Tenant, id);
      numbers[i]?.push(row.number as string);
    };
    const ready = await Promise.all([drafts(0, 7), drafts(1, 5)]);
    // In turns: A twice for each of B.
    for (const [i, n] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [0, 2],
      [1, 1],
    ] as const) {
      await send(i, ready[i]?.[n] as string);
    }
    // At once: the rest of both.
    await Promise.all([
      ...(ready[0] as string[]).slice(3).map((id) => send(0, id)),
      ...(ready[1] as string[]).slice(2).map((id) => send(1, id)),
    ]);
    const parts = numbers.map((list) =>
      list
        .map((number) => /^(.*?)(\d+)$/.exec(number) as RegExpExecArray)
        .map((match) => ({ before: match[1], n: Number(match[2]) }))
        .sort((x, y) => x.n - y.n),
    );
    expect(parts[0]?.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(parts[1]?.map((p) => p.n)).toEqual([1, 2, 3, 4, 5]);
    // Both series look alike, so only the tenant tells them apart.
    const heads = new Set(parts.flat().map((p) => p.before));
    expect([...heads]).toEqual([expect.stringMatching(/^INV-/)]);
  }, 30_000);
});
