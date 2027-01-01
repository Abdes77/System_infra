// Payments of invoices (step T15IS10; design part 15, 3.3 and 4.6; Q15.67): what an invoice has
// left to pay after any order of payments, refunds, voids and credits, what is refused and to whom
// it is told, and payments at the same time as other work. After each change `kept` compares the
// invoice with the rows of its payments.
import type { ConfigObject } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { decodeAuditCursor, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod, reopenPeriod } from '../../src/finance/periods.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { creditInvoice } from '../../src/invoicing/credit.ts';
import {
  listPayments,
  type Payment,
  type RecordPaymentInput,
  recordPayment,
  voidPayment,
} from '../../src/invoicing/payments.ts';
import { testApp } from '../../src/testing.ts';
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
  invoicingWorkspace,
  memberOf,
  post,
  refusal,
  SEK,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
  textWithoutIds,
  untilWaiting,
  whileHeld,
} from './support.ts';

/** Reads the log and the invoices, but not what was paid; published, for calls through the API. */
const NO_PAID = adminWithout({ invoice: ['paid_amount', 'open_amount'] });
const noPaidRole = {
  id: NO_PAID.id,
  kind: 'role',
  key: 'x_no_paid',
  rev: 1,
  body: { name: { en: 'No paid amount' }, grants: NO_PAID.grants, rules: NO_PAID.rules },
} as ConfigObject;

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let tenantId = '';
let seller = '';

beforeAll(async () => {
  w = await invoicingWorkspace([noPaidRole]);
  await overrideFeatures(w.ws.tenantId, { 'audit.log': true });
  tenantId = w.ws.tenantId;
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
}, 120_000);

const DAY = '2026-06-20';
/** What `errorOf` says of a call that was not refused. */
const OK = 'no error was thrown';
const issue = (path: string, code: string) => [{ path, code }];
const invoice = (id: string) => storedInvoice(tenantId, id);

/** A posted invoice of 125.00 SEK unless `lines` say otherwise. */
async function sale(
  header: ValuesPatch = {},
  lines?: ValuesPatch[],
  over: Partial<Parameters<typeof post>[1]> = {},
): Promise<string> {
  const { id } = await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg', ...header }, lines);
  expect((await post(admin, { id, ...over })).refused).toBeNull();
  return id;
}
/** Posts a credit note of `net` (and its 25 % VAT) of the invoice `id`. */
async function creditDraft(id: string, net: number): Promise<string> {
  const { id: note } = await creditInvoice(admin, { id, commandId: newId() });
  const [line] = await storedRows(tenantId, 'rt_invoice_line', note);
  await to.change('line', String(line?.id), { unit_price: SEK(net) });
  return note;
}
async function credited(id: string, net: number): Promise<void> {
  expect((await post(admin, { id: await creditDraft(id, net) })).refused).toBeNull();
}

const input = (
  documentId: string,
  amount: number,
  over: Partial<RecordPaymentInput> = {},
): RecordPaymentInput => ({
  documentId,
  paidOn: DAY,
  amount: SEK(amount),
  method: 'bank',
  commandId: newId(),
  ...over,
});
/** The rows are the truth: the invoice says what they come to, and nothing else. */
async function kept(id: string): Promise<{ paid: number; open: number; state: unknown }> {
  const header = await invoice(id);
  const [row] = await sql<{ paid: string }>(
    tenantId,
    `select coalesce(sum(amount) filter (where voided_at is null), 0)::text as paid
       from tenant.invoicing_payments where document_id = $1::uuid`,
    [id],
  );
  const paid = Number(row?.paid);
  const open = Number(header.total) - Number(header.credited_amount) - paid;
  expect([header.paid_amount, header.open_amount]).toEqual([paid, open]);
  return { paid, open, state: header.payment_state };
}
async function pay(
  id: string,
  amount: number,
  over: Partial<RecordPaymentInput> = {},
  client: InvoicingContext = admin,
  now?: Date,
): Promise<Payment> {
  const payment = await recordPayment(client, input(id, amount, over), now);
  await kept(id);
  return payment;
}
/** Everything a payment could leave behind. */
async function traces(id: string): Promise<unknown> {
  const [left] = await sql(
    tenantId,
    `select (select count(*) from tenant.command_log)::int as commands,
            (select count(*) from tenant.audit_log)::int
              + (select count(*) from tenant.audit_log_v2)::int as audit,
            (select count(*) from tenant.outbox)::int
              + (select count(*) from tenant.outbox_v2)::int as events,
            (select count(*) from tenant.record_versions)::int as versions,
            (select jsonb_agg(to_jsonb(p) order by p.id) from tenant.invoicing_payments p) as rows`,
  );
  return { left, header: await invoice(id) };
}
/** What refused `run`, and the proof that nothing of it stayed. */
async function refusedWith(id: string, run: () => Promise<unknown>): Promise<unknown> {
  const before = await traces(id);
  const said = refusal(await errorOf(run));
  expect(await traces(id)).toEqual(before);
  return said;
}
const refusedPay = (
  id: string,
  amount: number,
  over: Partial<RecordPaymentInput> = {},
  client: InvoicingContext = admin,
  now?: Date,
) => refusedWith(id, () => recordPayment(client, input(id, amount, over), now));
const voided = async (payment: Payment, reason = 'Wrong invoice', client = admin) => {
  const answer = await voidPayment(client, { id: payment.id, reason });
  await kept(payment.documentId);
  return answer;
};
const refusedVoid = (payment: Payment, reason = 'Wrong', client = admin) =>
  refusedWith(payment.documentId, () => voidPayment(client, { id: payment.id, reason }));

// ---------- recording ----------

describe('a payment', () => {
  it('of a part, then of the rest: not one cent more', async () => {
    const id = await sale();
    const before = await invoice(id);
    const first = await pay(id, 5_000, { reference: 'BG 1', note: 'Tack', method: 'cash' });
    expect(first).toEqual({
      id: expect.any(String),
      documentId: id,
      paidOn: DAY,
      amount: SEK(5_000),
      method: 'cash',
      reference: 'BG 1',
      note: 'Tack',
      voidedAt: null,
      voidReason: null,
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      createdBy: w.ws.members.admin.userId,
    });
    expect(await kept(id)).toEqual({ paid: 5_000, open: 7_500, state: 'partial' });
    expect(await refusedPay(id, 7_501)).toEqual(issue('amount', 'overpayment'));
    const second = await pay(id, 7_500, { paidOn: '2026-06-21' });
    expect(await kept(id)).toEqual({ paid: 12_500, open: 0, state: 'paid' });
    expect(await refusedPay(id, 1)).toEqual(issue('amount', 'overpayment'));
    expect(await listPayments(admin, { documentId: id })).toEqual([second, first]);

    // The three columns of the payment changed, and what every write moves.
    const after = await invoice(id);
    const changed = Object.keys(after).filter(
      (key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]),
    );
    expect(changed.sort()).toEqual(
      ['open_amount', 'paid_amount', 'payment_state', 'updated_at', 'version'].sort(),
    );
    await expectEventPerVersion(tenantId, id);
  });

  it('is told of by one event and one entry in the log, without an amount beside the changes', async () => {
    const id = await sale();
    const made = await pay(id, 1_234, { reference: 'geheim', note: 'geheim' });
    await voided(made, 'geheim');
    const events = await sql<{ topic: string; payload: JsonObject }>(
      tenantId,
      `select topic, payload from (select topic, payload, created_at from tenant.outbox
         union all select topic, payload, created_at from tenant.outbox_v2) o
        where topic like 'invoicing.payment.%' and payload ->> 'documentId' = $1
        order by created_at`,
      [id],
    );
    const payload = { id: made.id, documentId: id };
    expect(events).toEqual([
      { topic: 'invoicing.payment.recorded', payload },
      { topic: 'invoicing.payment.voided', payload },
    ]);
    const log = await sql<{ action: string; detail: { changes: JsonObject } & JsonObject }>(
      tenantId,
      `select action, detail from (select * from tenant.audit_log
         union all select * from tenant.audit_log_v2) a
        where object_kind = 'record' and object_id = $1 and action like 'invoicing.payment.%'
        order by at`,
      [id],
    );
    expect(log.map((row) => row.action)).toEqual([
      'invoicing.payment.record',
      'invoicing.payment.void',
    ]);
    const fields = ['paid_amount', 'open_amount', 'payment_state'].map((c) =>
      fieldId('invoice', c),
    );
    for (const { detail } of log) {
      const { changes, ...beside } = detail;
      expect(Object.keys(changes).sort()).toEqual([...fields].sort());
      expect(beside).toEqual({
        typeId: TYPES.invoice,
        version: expect.any(Number),
        paymentId: made.id,
      });
      expect(JSON.stringify(detail)).not.toContain('geheim');
    }
    expect(log[0]?.detail.changes[fieldId('invoice', 'paid_amount')]).toEqual([SEK(0), SEK(1_234)]);
  });

  it('is paid back only while something is owed back, and no more than that', async () => {
    const id = await sale();
    expect(await refusedPay(id, -1)).toEqual(issue('amount', 'refund_exceeds'));
    await pay(id, 12_500);
    expect(await refusedPay(id, -1)).toEqual(issue('amount', 'refund_exceeds'));
    await credited(id, 4_000);
    expect(await kept(id)).toEqual({ paid: 12_500, open: -5_000, state: 'paid' });
    expect(await refusedPay(id, -5_001)).toEqual(issue('amount', 'refund_exceeds'));
    expect(await refusedPay(id, 1)).toEqual(issue('amount', 'overpayment'));
    await pay(id, -2_000);
    await pay(id, -3_000);
    expect(await kept(id)).toEqual({ paid: 7_500, open: 0, state: 'paid' });
    // Credited in full: the invoice is reversed, and what is left goes back.
    await credited(id, 6_000);
    expect(await invoice(id)).toMatchObject({ status: 'reversed', open_amount: -7_500 });
    await pay(id, -7_500);
    expect(await kept(id)).toEqual({ paid: 0, open: 0, state: 'paid' });
  });

  it('in a currency without minor units, and only in that of the invoice', async () => {
    const yen = (amount: number) => ({ amount, currency: 'JPY' });
    const id = await sale({ currency: 'JPY' }, [{ unit_price: yen(1_000) }], {
      exchangeRate: '0.07',
    });
    expect(await refusedPay(id, 100)).toEqual(issue('amount', 'currency_mix'));
    await pay(id, 0, { amount: yen(1_249) });
    expect(await refusedPay(id, 0, { amount: yen(2) })).toEqual(issue('amount', 'overpayment'));
    await pay(id, 0, { amount: yen(1) });
    expect(await kept(id)).toEqual({ paid: 1_250, open: 0, state: 'paid' });
    expect(await invoice(id)).toMatchObject({
      paid_amount_currency: 'JPY',
      open_amount_currency: 'JPY',
    });
  });

  it('is refused on a draft, on a credit note and on what is not there', async () => {
    const { id: draft } = await to.draft({ legal_entity: seller, buyer_name: 'Kim' });
    expect(await refusedPay(draft, 1)).toEqual(issue('documentId', 'not_posted'));
    const id = await sale();
    const note = await creditDraft(id, 4_000);
    expect((await post(admin, { id: note })).refused).toBeNull();
    for (const amount of [1, -1]) {
      expect(await refusedPay(note, amount)).toEqual(issue('documentId', 'not_payable'));
    }
    for (const unknown of [newId(), 'no id']) {
      expect(await refusedWith(id, () => recordPayment(admin, input(unknown, 1)))).toBe(
        'NOT_FOUND',
      );
      expect(await refusedWith(id, () => listPayments(admin, { documentId: unknown }))).toBe(
        'NOT_FOUND',
      );
      const gone = () => voidPayment(admin, { id: unknown, reason: 'x' });
      expect(await refusedWith(id, gone)).toBe('NOT_FOUND');
    }
    expect(await listPayments(admin, { documentId: draft })).toEqual([]);
  });

  it('is refused for what is no amount, no text the table takes and no command', async () => {
    const id = await sale();
    for (const [over, path, code] of [
      [{ amount: SEK(0) }, 'amount', 'amount_zero'],
      [{ amount: SEK(1.5) }, 'amount', 'out_of_range'],
      [{ amount: SEK(2 ** 53) }, 'amount', 'out_of_range'],
      [{ method: 'cheque' as 'bank' }, 'method', 'invalid_value'],
      [{ reference: 'x'.repeat(501) }, 'reference', 'too_long'],
      [{ note: 'a\u0000b' }, 'note', 'invalid_value'],
      [{ commandId: 'x' }, 'commandId', 'invalid_format'],
    ] as const) {
      expect(await refusedPay(id, 1, over), code).toEqual(issue(path, code));
    }
    // 500 characters, each of two code units.
    expect((await pay(id, 1, { note: '😀'.repeat(500) })).note).toHaveLength(1_000);
  });
});

// ---------- the day ----------

describe('the day of a payment', () => {
  it('is a real day, before the invoice too, and never one of the caller`s infinity', async () => {
    const id = await sale();
    for (const paidOn of [
      'infinity',
      '-infinity',
      'today',
      '2026-02-30',
      '2026-6-1',
      '',
      '0000-01-01',
    ]) {
      expect(await refusedPay(id, 1, { paidOn }), paidOn).toEqual(issue('paidOn', 'invalid_day'));
    }
    expect((await pay(id, 1, { paidOn: '2025-12-31' })).paidOn).toBe('2025-12-31');
  });

  it('is at most today where the company is, east and west of UTC', async () => {
    const now = new Date('2026-07-10T10:30:00Z');
    for (const [timeZone, today, tomorrow] of [
      ['Pacific/Kiritimati', '2026-07-11', '2026-07-12'],
      ['Pacific/Pago_Pago', '2026-07-09', '2026-07-10'],
    ] as const) {
      const id = await sale({ legal_entity: await to.sweden({ timeZone }) });
      expect(await refusedPay(id, 1, { paidOn: tomorrow }, admin, now), timeZone).toEqual(
        issue('paidOn', 'in_future'),
      );
      await pay(id, 1, { paidOn: today }, admin, now);
    }
  });

  it('is in an open period of the invoice`s own company, for the void too', async () => {
    const own = await to.sweden();
    const id = await sale({ legal_entity: own });
    const early = await pay(id, 1_000, { paidOn: '2026-06-30' });
    const late = await pay(id, 1_000, { paidOn: '2026-07-01' });
    const period = { legalEntityId: own, area: 'sales' };
    const ctx = { db: w.ws.db, actor: w.ctx.actor };
    const { version } = await lockPeriod(ctx, { ...period, through: '2026-06-30' });
    expect(await refusedPay(id, 1, { paidOn: '2026-06-30' })).toEqual(
      issue('paidOn', 'period_locked'),
    );
    expect(await refusedVoid(early)).toEqual(issue('id', 'period_locked'));
    await voided(late);
    await reopenPeriod(ctx, {
      ...period,
      through: '2026-05-31',
      reason: 'forgotten',
      expectedVersion: version,
    });
    await voided(early);
    expect(await kept(id)).toMatchObject({ paid: 0, state: 'open' });
    // The company of the row is that of the invoice; the call cannot name one.
    const other = await to.sweden();
    await pay(id, 1, { legalEntityId: other } as never);
    const rows = await sql(
      tenantId,
      `select distinct legal_entity_id::text as entity from tenant.invoicing_payments
        where document_id = $1::uuid`,
      [id],
    );
    expect(rows).toEqual([{ entity: own }]);
  });
});

// ---------- voiding ----------

describe('a void', () => {
  it('takes the payment out once and keeps the row with its reason', async () => {
    const id = await sale();
    const [a, b] = [await pay(id, 5_000), await pay(id, 7_500, { paidOn: '2026-06-22' })];
    const done = await voided(a, '  Wrong invoice \n');
    expect(done).toEqual({
      ...a,
      voidedAt: expect.stringMatching(/Z$/),
      voidReason: 'Wrong invoice',
    });
    expect(await kept(id)).toEqual({ paid: 7_500, open: 5_000, state: 'partial' });
    expect(await refusedVoid(a)).toEqual(issue('id', 'already_voided'));
    // An id in capitals is the same id.
    await voided({ ...b, id: b.id.toUpperCase() });
    expect(await kept(id)).toEqual({ paid: 0, open: 12_500, state: 'open' });
    const [first, second] = await listPayments(admin, { documentId: id });
    expect([first?.id, second]).toEqual([b.id, done]);
    const [row] = await sql(
      tenantId,
      'select voided_by::text as by from tenant.invoicing_payments where id = $1::uuid',
      [a.id],
    );
    expect(row?.by).toBe(w.ws.members.admin.userId);
    await expectEventPerVersion(tenantId, id);
  });

  it('needs a reason of 1 to 500 characters', async () => {
    const made = await pay(await sale(), 1);
    for (const [reason, code] of [
      ['', 'required'],
      [' \t\n ', 'required'],
      ['x'.repeat(501), 'too_long'],
      ['a\u0000', 'invalid_value'],
    ] as const) {
      expect(await refusedVoid(made, reason), code).toEqual(issue('reason', code));
    }
    expect((await voided(made, ` ${'x'.repeat(500)} `)).voidReason).toHaveLength(500);
  });

  it('of a payment a refund rests on is refused, until the refund is voided', async () => {
    const id = await sale();
    const [small, large] = [await pay(id, 2_500), await pay(id, 10_000)];
    await credited(id, 4_000);
    const refund = await pay(id, -3_000);
    // 20.00 is still owed back: taking 25.00 out would leave more paid back than was owed.
    expect(await refusedVoid(small)).toEqual(issue('id', 'refund_exceeds'));
    expect(await refusedVoid(large)).toEqual(issue('id', 'refund_exceeds'));
    await voided(refund);
    expect(await kept(id)).toEqual({ paid: 12_500, open: -5_000, state: 'paid' });
    await voided(small);
    await voided(large);
    expect(await kept(id)).toEqual({ paid: 0, open: 7_500, state: 'open' });
  });
});

describe('a column the tenant mapped with another field since the invoice was posted', () => {
  it('is an issue there and leaves nothing behind; hidden, it says nothing', async () => {
    const own = await invoicingWorkspace();
    const before = await memberOf(own, templateRole('admin'));
    const make = documentMaker(own, before);
    const header = { legal_entity: await make.sweden(), buyer_name: 'Kim Berg' };
    const { id } = await make.draft(header, [{}]);
    expect((await post(before, { id })).refused).toBeNull();
    // An email address: no payment state is one.
    const was = objectOf('field', 'payment_state', TYPES.invoice);
    const { options: _options, ...others } = was.body as JsonObject;
    const body = { ...others, type: 'email' };
    const field = { id: newId(), kind: 'field', key: 'x_payment_state', body };
    const { db } = own.ws;
    const ops = [
      { op: 'remove', id: was.id },
      { op: 'add', object: field },
    ] as unknown as Parameters<typeof applyDraftOps>[2]['ops'];
    const draft = await getDraft(db);
    const { rev } = await applyDraftOps(db, own.ctx.actor, { expectedRev: draft?.rev ?? 0, ops });
    const versions = (await listVersions(db)).map(({ version }) => version);
    await publish(db, own.ctx.actor, { baseVersion: Math.max(...versions), expectedRev: rev });
    resetLoaderCaches();

    const blind = structuredClone(templateRole('admin'));
    const rule = blind.rules[TYPES.invoice] as RoleDef['rules'][string];
    rule.fields = { ...rule.fields, [field.id]: 'hidden' };
    for (const [role, said] of [
      [templateRole('admin'), issue('payment_state', 'invalid_format')],
      [blind, issue('documentId', 'hidden_field')],
    ] as const) {
      const client = await memberOf(own, role);
      expect(refusal(await errorOf(() => recordPayment(client, input(id, 1))))).toEqual(said);
      expect(await listPayments(client, { documentId: id })).toEqual([]);
    }
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({
      paid_amount: 0,
      open_amount: 12_500,
    });
  }, 60_000);
});

// ---------- rights ----------

/** The template's admin with a condition on the action `pay`. */
function payWhen(key: string, value: string): RoleDef {
  const role = structuredClone(templateRole('admin'));
  const rule = role.rules[TYPES.invoice] as RoleDef['rules'][string];
  const root = { op: 'eq', left: { field: fieldId('invoice', key) }, right: { value } };
  role.rules[TYPES.invoice] = {
    ...rule,
    actions: { ...rule.actions, pay: { allow: true, when: { v: 1, root } } },
  } as RoleDef['rules'][string];
  return role;
}
/** The template's admin without one of the two actions. */
function without(action: 'pay' | 'post'): RoleDef {
  const role = structuredClone(templateRole('admin'));
  const rule = role.rules[TYPES.invoice] as RoleDef['rules'][string];
  rule.actions = { ...rule.actions, [action]: { allow: false } };
  return role;
}

describe('who may record and void', () => {
  it('only who has the action `pay` on the invoice', async () => {
    const id = await sale();
    const made = await pay(id, 1_000);
    for (const [name, role] of [
      ['sales', templateRole('sales')],
      ['viewer', templateRole('viewer')],
      ['post without pay', without('pay')],
      ['a condition the invoice does not meet', payWhen('payment_state', 'open')],
    ] as const) {
      const client = await memberOf(w, role);
      expect(await refusedPay(id, 1, {}, client), name).toBe('FORBIDDEN');
      expect(await refusedVoid(made, 'x', client), name).toBe('FORBIDDEN');
      // The template's viewer does not see the paid amount either.
      const said = refusal(await errorOf(() => listPayments(client, { documentId: id })));
      expect(said, name).toBe(name === 'viewer' ? 'FORBIDDEN' : OK);
    }
    const blind = await memberOf(w, adminWithout({}, { invoice: null }));
    expect(await refusedPay(id, 1, {}, blind)).toBe('NOT_FOUND');
    expect(await refusedVoid(made, 'x', blind)).toBe('NOT_FOUND');
    expect(await refusedWith(id, () => listPayments(blind, { documentId: id }))).toBe('NOT_FOUND');
    const payer = await memberOf(w, without('post'));
    await voided(await pay(id, 1, {}, payer), 'x', payer);
    await pay(id, 1, {}, await memberOf(w, templateRole('finance')));
    // A condition that the first payment ends does not stop the repeat of that payment.
    const once = await memberOf(w, payWhen('payment_state', 'open'));
    const fresh = await sale();
    const sent = input(fresh, 1);
    const first = await recordPayment(once, sent);
    expect(await recordPayment(once, sent)).toEqual(first);
    expect(await refusedPay(fresh, 1, {}, once)).toBe('FORBIDDEN');
  }, 30_000);

  it.each([
    'paid_amount',
    'open_amount',
    'credited_amount',
    'total',
    'currency',
    'kind',
    'status',
    'legal_entity',
  ])('a refusal tells nothing to who may not see %s', async (column) => {
    const client = await memberOf(w, adminWithout({ invoice: [column] }));
    const hidden = issue('documentId', 'hidden_field');
    const id = await sale();
    const { id: draft } = await to.draft({ legal_entity: seller, buyer_name: 'Kim' });
    expect(await refusedPay(id, 12_501, {}, client)).toEqual(hidden);
    expect(await refusedPay(id, -1, {}, client)).toEqual(hidden);
    expect(await refusedPay(id, 1, { amount: { amount: 1, currency: 'EUR' } }, client)).toEqual(
      hidden,
    );
    expect(await refusedPay(draft, 1, {}, client)).toEqual(hidden);
    // What they sent themselves is still answered, and a sound payment is taken.
    expect(await refusedPay(id, 1, { paidOn: 'x' }, client)).toEqual(
      issue('paidOn', 'invalid_day'),
    );
    expect(await refusedPay(draft, 0, {}, client)).toEqual(issue('amount', 'amount_zero'));
    const made = await pay(id, 1, {}, client);
    if (column === 'paid_amount') {
      const list = () => listPayments(client, { documentId: id });
      expect(await refusedWith(id, list)).toBe('FORBIDDEN');
      expect(await refusedVoid(made, 'x', client)).toBe('FORBIDDEN');
    } else {
      await voided(made, 'x', client);
      // They may list the payment, and the list says that it is voided.
      expect(await refusedVoid(made, 'x', client)).toEqual(issue('id', 'already_voided'));
      // What the payments and the credits come to is of the invoice.
      const paid = await pay(id, 12_500);
      await credited(id, 4_000);
      await pay(id, -5_000);
      expect(await refusedVoid(paid, 'x', client)).toEqual(issue('id', 'hidden_field'));
    }
  });

  it('the repeat of a payment tells of its void only to who may list it', async () => {
    const id = await sale();
    const [blind, payer] = [await memberOf(w, NO_PAID), await memberOf(w, without('post'))];
    for (const client of [blind, payer]) {
      const sent = input(id, 1_000);
      const first = await recordPayment(client, sent);
      const now = await voided(first, 'geheim');
      expect(await recordPayment(client, sent)).toEqual(client === blind ? first : now);
    }
  });

  it('a reader of the log who may not see the paid amount finds no amount there', async () => {
    const id = await sale();
    await voided(await pay(id, 4_321));
    const read = async (session: string) => {
      const res = await testApp()
        .as(session, w.ws.host)
        .call('audit.list', { action: 'invoicing.payment.record', limit: 100 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { nextCursor, ...page } = res.data as { nextCursor: string | null };
      // The place in the log: a time and an id, and nothing else.
      if (nextCursor !== null) expect(decodeAuditCursor(nextCursor)).not.toBeNull();
      return { all: JSON.stringify(page), amounts: textWithoutIds(page) };
    };
    const [paid, open] = [fieldId('invoice', 'paid_amount'), fieldId('invoice', 'open_amount')];
    const whole = await read(w.ws.members.admin.session);
    expect(whole.all).toContain(paid);
    expect(whole.amounts).toContain('4321');
    await setUserRoles(w.ws.db, w.ctx.actor, w.ws.mover.userId, [NO_PAID.id]);
    const cut = await read(w.ws.mover.session);
    expect(cut.all).toContain(id);
    for (const field of [paid, open]) expect(cut.all).not.toContain(field);
    expect(cut.amounts).not.toContain('4321');
  });
});

// ---------- the same command again ----------

describe('a command sent again', () => {
  it('ten times at once records one payment', async () => {
    const id = await sale();
    const sent = input(id, 5_000);
    const all = await Promise.all(Array.from({ length: 10 }, () => recordPayment(admin, sent)));
    expect(new Set(all.map((p) => p.id)).size).toBe(1);
    expect(await kept(id)).toEqual({ paid: 5_000, open: 7_500, state: 'partial' });
    expect(await listPayments(admin, { documentId: id })).toHaveLength(1);
  });

  it('answers the first payment when others paid the rest, and names no other invoice', async () => {
    const id = await sale();
    const sent = input(id, 5_000);
    const first = await recordPayment(admin, sent);
    await pay(id, 7_500, {}, await memberOf(w, templateRole('finance')));
    const before = await traces(id);
    expect(await recordPayment(admin, sent)).toEqual(first);
    expect(await traces(id)).toEqual(before);
    const other = await sale();
    expect(await refusedPay(other, 1, { commandId: sent.commandId })).toEqual(
      issue('commandId', 'key_reused'),
    );
  });

  it('after a refusal records, once the reason is gone', async () => {
    const id = await sale();
    const made = await pay(id, 12_500);
    const sent = input(id, 5_000);
    expect(await refusedWith(id, () => recordPayment(admin, sent))).toEqual(
      issue('amount', 'overpayment'),
    );
    await voided(made);
    await recordPayment(admin, sent);
    expect(await kept(id)).toMatchObject({ paid: 5_000 });
  });
});

// ---------- at the same time ----------

const settled = (all: Promise<unknown>[]) =>
  Promise.all(all.map((one) => errorOf(() => one).then(refusal)));

describe('at the same time', () => {
  it('two payments that together are too much: one is refused', async () => {
    for (let round = 0; round < 8; round += 1) {
      const id = await sale();
      const said = await settled([1, 2].map(() => recordPayment(admin, input(id, 7_000))));
      expect(said).toHaveLength(2);
      expect(said).toContain(OK);
      expect(said).toContainEqual(issue('amount', 'overpayment'));
      expect(await kept(id)).toMatchObject({ paid: 7_000 });
    }
  }, 30_000);

  it('two voids of one payment: one is refused', async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = await sale();
      const made = await pay(id, 7_000);
      const said = await settled(
        [1, 2].map(() => voidPayment(admin, { id: made.id, reason: 'x' })),
      );
      expect(said).toContain(OK);
      expect(said).toContainEqual(issue('id', 'already_voided'));
      expect(await kept(id)).toMatchObject({ paid: 0 });
    }
  }, 30_000);

  it('a payment and a void', async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = await sale();
      const made = await pay(id, 12_500);
      const [taken, out] = await settled([
        recordPayment(admin, input(id, 5_000)),
        voidPayment(admin, { id: made.id, reason: 'x' }),
      ]);
      expect(out).toBe(OK);
      if (taken !== OK) expect(taken).toEqual(issue('amount', 'overpayment'));
      expect(await kept(id)).toMatchObject({ paid: taken === OK ? 5_000 : 0 });
    }
  }, 30_000);

  /** Holds the invoice until `first` and then `second` wait for it: they go on in that order. */
  async function inOrder(
    id: string,
    first: () => Promise<unknown>,
    second: () => Promise<unknown>,
  ): Promise<unknown[]> {
    const said = await whileHeld(
      tenantId,
      'select id from tenant.rt_invoice where id = $1::uuid for update',
      [id],
      async ({ waiter }) => {
        const one = errorOf(first);
        const pid = await waiter();
        const two = errorOf(second);
        // It waits for the one before it in the queue of the row.
        await untilWaiting(pid);
        return [one, two];
      },
    );
    return (await Promise.all(said)).map(refusal);
  }

  it('a payment and a credit note, in both orders', async () => {
    // Its posting answers a refusal; it does not throw.
    const credit = (note: string) => async () => {
      const { refused } = await post(admin, { id: note });
      if (refused !== null) throw refused;
    };
    const a = await sale();
    const noteA = await creditDraft(a, 4_000);
    expect(await inOrder(a, () => recordPayment(admin, input(a, 12_500)), credit(noteA))).toEqual([
      OK,
      OK,
    ]);
    expect(await kept(a)).toEqual({ paid: 12_500, open: -5_000, state: 'paid' });
    const b = await sale();
    const noteB = await creditDraft(b, 4_000);
    expect(await inOrder(b, credit(noteB), () => recordPayment(admin, input(b, 12_500)))).toEqual([
      OK,
      issue('amount', 'overpayment'),
    ]);
    expect(await kept(b)).toEqual({ paid: 0, open: 7_500, state: 'open' });
  });

  it('payments, a refund, a void and a credit note, many rounds: no deadlock, no drift', async () => {
    for (let round = 0; round < 8; round += 1) {
      const id = await sale();
      const made = await pay(id, 6_000);
      const note = await creditDraft(id, 4_000);
      const all = await settled([
        recordPayment(admin, input(id, 6_000)),
        post(admin, { id: note }).then(({ refused }) => expect(refused).toBeNull()),
        recordPayment(admin, input(id, -1_000)),
        voidPayment(admin, { id: made.id, reason: 'x' }),
        recordPayment(admin, input(id, 500)),
      ]);
      const allowed = ['overpayment', 'refund_exceeds'];
      for (const said of all) {
        if (said !== OK) expect(allowed).toContain((said as { code: string }[])[0]?.code);
      }
      await kept(id);
    }
  }, 60_000);
});

// ---------- through the API ----------

describe('invoicing.payments', () => {
  const call = (role: 'admin' | 'sales' | 'viewer', name: string, sent: unknown) =>
    testApp().as(w.ws.members[role].session, w.ws.host).call(`invoicing.payments.${name}`, sent);

  it('records, lists and voids, and answers the refusals with the contract`s codes', async () => {
    const id = await sale();
    const sent = input(id, 5_000);
    expect((await call('viewer', 'record', sent)).status).toBe(403);
    expect((await call('sales', 'record', sent)).status).toBe(403);
    const made = await call('admin', 'record', sent);
    expect(made).toMatchObject({ status: 200, data: { documentId: id, amount: SEK(5_000) } });
    expect((await call('viewer', 'list', { documentId: id })).status).toBe(403);
    expect(await call('admin', 'list', { documentId: id })).toMatchObject({
      status: 200,
      data: { payments: [made.data] },
    });
    expect(await call('admin', 'record', input(id, 7_501))).toMatchObject({
      status: 422,
      data: { data: { issues: issue('amount', 'overpayment') } },
    });
    expect((await call('admin', 'record', input(newId(), 1))).status).toBe(404);
    // Neither a company nor a void can be sent with a payment.
    for (const extra of [{ legalEntityId: seller }, { voidReason: 'x' }]) {
      expect((await call('admin', 'record', { ...input(id, 1), ...extra })).status).toBe(400);
    }
    const { id: paymentId } = made.data as { id: string };
    expect((await call('viewer', 'void', { id: paymentId, reason: 'x' })).status).toBe(403);
    expect((await call('sales', 'void', { id: paymentId, reason: 'x' })).status).toBe(403);
    expect(await call('admin', 'void', { id: paymentId, reason: 'x' })).toMatchObject({
      status: 200,
      data: { id: paymentId, voidReason: 'x' },
    });
    await kept(id);
    await overrideFeatures(tenantId, { 'invoicing.core': false });
    try {
      expect((await call('admin', 'list', { documentId: id })).status).toBe(404);
    } finally {
      await overrideFeatures(tenantId, { 'invoicing.core': true });
    }
  });
});
