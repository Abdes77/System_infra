// The payments of a posted invoice (design part 15, 3.3 and 4.6; Q15.67): what was paid or paid
// back, on which day. A payment is added and may be voided once; it is never changed. The rows of
// `tenant.invoicing_payments` are the truth: each change adds them up anew and writes the paid and
// the open amount and the payment state of the invoice in the same transaction. Server only.
//
// ONE AT A TIME. The table knows no open amount and takes any two payments, so everything here
// happens under the lock of the invoice (`lockDocument`), as the posting of a credit note does. The
// lock order is that of `post.ts`: document, company (`assertPeriodOpen`), then the payment's row.
//
// WHO. The action `pay` of the invoice's type decides, asked of the row under its lock. A refusal
// that rests on a value of the invoice hidden from the caller says only `hidden_field`, and from
// whom the status is hidden, so does a right missing on this invoice alone. What the caller sent
// themselves they are told as it is; that a payment they may list is voided too, unless their right
// to pay goes by a hidden field (`forPayer`).
import { isDeepStrictEqual } from 'node:util';
import { conditionFields } from '@erp/config';
import {
  COMMAND_ID,
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type OutboxEvent,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { localDay } from '@erp/money';
import { namedRule } from '@erp/permissions';
import type { AccessRule, RecordRow, RecordTypeDef } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { lockDocument, type SystemCtx, writeSystemColumns } from '@erp/records/system';
import { assertPeriodOpen } from '../finance/periods.ts';
import { entityIn } from '../money/entities.ts';
import { publishedSchemaIn } from '../packs/index.ts';
import { checkPayment, openAmount, paymentStateOf } from './amounts.ts';
import {
  columns,
  type InvoicingContext,
  type InvoicingTypes,
  invoicingTypes,
  requireInvoicingTypes,
} from './context.ts';
import { InvoicingConflict, InvoicingNotFound } from './errors.ts';
import { recordDetail, rowEvents } from './events.ts';
import { cellsOf, hiddenOf } from './load.ts';
import { storeOn, unfit, valuesByField } from './rows.ts';
import { unstorable } from './settings.ts';
import { dueDate } from './terms.ts';

export const PAYMENT_METHODS = ['bank', 'card', 'cash', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** The column checks of the table, in code points. */
const TEXT_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A row as it is read; an alias, as `tx.query` asks for one. */
export type Payment = {
  id: string;
  documentId: string;
  /** `YYYY-MM-DD` */
  paidOn: string;
  /** Minor units; negative for money paid back. */
  amount: { amount: number; currency: string };
  method: PaymentMethod;
  reference: string;
  note: string;
  /** Null for a payment that counts. */
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  /** The user; null for the system. */
  createdBy: string | null;
};

export interface RecordPaymentInput {
  documentId: string;
  paidOn: string;
  amount: { amount: number; currency: string };
  method: PaymentMethod;
  reference?: string | undefined;
  note?: string | undefined;
  /** A lower-case UUID per action of a person: sent again, it answers the same payment. */
  commandId: string;
}

export interface VoidPaymentInput {
  id: string;
  reason: string;
}

const refused = (path: string, code: string) => new ValidationError([{ path, code }]);

// ---------- rows ----------

const COLUMNS = `id::text as id, document_id::text as "documentId", paid_on::text as "paidOn",
  json_build_object('amount', amount, 'currency', currency) as amount, method, reference, note,
  to_char(voided_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "voidedAt",
  nullif(void_reason, '') as "voidReason",
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "createdAt",
  created_by::text as "createdBy"`;

const paymentOn = async (tx: TenantReadTx, id: string): Promise<Payment | null> => {
  if (!UUID.test(id)) return null;
  const [row] = await tx.query<Payment>(
    `select ${COLUMNS} from tenant.invoicing_payments
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  return row ?? null;
};

/** What the payments of the invoice that count come to, and whether one of them is a refund. */
async function paidOf(tx: TenantReadTx, id: string): Promise<{ paid: number; refunds: boolean }> {
  const [row] = await tx.query<{ paid: string; refunds: boolean }>(
    `select coalesce(sum(amount), 0)::text as paid, coalesce(bool_or(amount < 0), false) as refunds
       from tenant.invoicing_payments
      where tenant_id = $1::uuid and document_id = $2::uuid and voided_at is null`,
    [tx.tenantId, id],
  );
  return { paid: Number(row?.paid), refunds: row?.refunds === true };
}

// ---------- what the caller may see ----------

/** The columns of the invoice a refusal may rest on. */
const READ = [
  'kind',
  'status',
  'legal_entity_id',
  'currency',
  'total',
  'credited_amount',
  'paid_amount',
  'open_amount',
] as const;

/** What a reading of payments needs of its caller. */
type Reader = Pick<InvoicingContext, 'db' | 'schema' | 'policy' | 'store'>;

/** Whether the caller may not see one of `read`: columns of the invoice, or ids of its fields. */
function hides(ctx: Reader, types: InvoicingTypes, read: readonly string[]): boolean {
  // As the store applies it: a computed field over a hidden one is hidden too.
  const hidden = hiddenOf(effectivePolicy(ctx.policy, ctx.schema), types.invoice);
  return read.some((name) => hidden.has(columns(types.invoice)[name] ?? name));
}

/** The invoice `id` as the caller reads it, or `InvoicingNotFound`. */
async function readable(ctx: Reader, types: InvoicingTypes, id: string) {
  const [row] = await ctx.store.getMany(types.invoice.id, [id]);
  if (row === undefined) throw new InvoicingNotFound();
  return row;
}

/**
 * Whether the caller's right to pay goes by a field hidden from them: one its condition names, or
 * one the rule of the record names that a link of it leads to. A number, a time or a formula may
 * follow the state, so any hidden field counts.
 */
function payTells(ctx: InvoicingContext, { invoice }: InvoicingTypes): boolean {
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const policyOf = (type: RecordTypeDef) => policy.types[type.id] ?? policy.all;
  const own = policyOf(invoice);
  if (own === undefined) return false;
  const byHidden = (type: RecordTypeDef, rule: Pick<AccessRule, 'when'> | undefined): boolean => {
    const hidden = hiddenOf(policy, type);
    return rule?.when !== undefined && conditionFields(rule.when).some((id) => hidden.has(id));
  };
  const right = namedRule(own, 'pay');
  const links = right.via ?? [];
  return (
    [right, ...links].some((rule) => byHidden(invoice, rule)) ||
    links.some(({ field, action }) => {
      const targetId = invoice.fields.find((f) => f.id === field)?.targetTypeId;
      const target = ctx.schema.types.find((type) => type.id === targetId);
      if (target === undefined) return false;
      const of = policyOf(target);
      return byHidden(target, of?.read) || (action === 'update' && byHidden(target, of?.update));
    })
  );
}

/**
 * What the caller is told in place of `error`, raised inside the change. From whom the status is
 * hidden, the right that is missing on this invoice and a change made meanwhile are the refusal of
 * every other cause: some are reached by a draft alone and others by the rest. The command id is
 * judged before the invoice, so it is told as it is.
 */
function forPayer(ctx: InvoicingContext, types: InvoicingTypes, path: string, error: unknown) {
  const blind = hides(ctx, types, ['status']);
  if (error instanceof ForbiddenError || error instanceof InvoicingConflict) {
    return blind ? refused(path, 'hidden_field') : error;
  }
  if (!(error instanceof ValidationError)) return error;
  // Neither rests on a value of the invoice. The second is said only once the right holds, so where
  // that goes by something hidden it would tell it.
  const beside = ({ path: at, code }: { path: string; code: string }) =>
    at === 'commandId' || (code === 'already_voided' && !(blind && payTells(ctx, types)));
  if (error.issues.every(beside)) return error;
  // An issue at a field of the invoice says what would be written there.
  const read = [...READ, ...error.issues.map((issue) => issue.path)];
  return hides(ctx, types, read) ? refused(path, 'hidden_field') : error;
}

/**
 * The payments of the invoice, the newest day first, voided ones too. `InvoicingNotFound` for an
 * invoice the caller may not read, `ForbiddenError` when its paid amount is hidden from them.
 */
export async function listPayments(
  ctx: Reader,
  { documentId }: { documentId: string },
): Promise<Payment[]> {
  const types = requireInvoicingTypes(ctx.schema);
  const { id } = await readable(ctx, types, documentId);
  if (hides(ctx, types, ['paid_amount'])) throw new ForbiddenError();
  return ctx.db.read((tx) =>
    tx.query<Payment>(
      `select ${COLUMNS} from tenant.invoicing_payments p
        where p.tenant_id = $1::uuid and p.document_id = $2::uuid
        order by p.paid_on desc, p.created_at desc, p.id desc`,
      [tx.tenantId, id],
    ),
  );
}

/** The payment `id` as `listPayments` shows it to the caller; null when it does not. */
export async function shownPayment(ctx: Reader, id: string): Promise<Payment | null> {
  const types = invoicingTypes(ctx.schema);
  if (types === null || hides(ctx, types, ['paid_amount'])) return null;
  const payment = await ctx.db.read((tx) => paymentOn(tx, id));
  if (payment === null) return null;
  const [row] = await ctx.store.getMany(types.invoice.id, [payment.documentId]);
  return row === undefined ? null : payment;
}

// ---------- the change ----------

interface Locked {
  system: SystemCtx;
  /** The invoice under its lock. */
  before: RecordRow;
  status: string;
}

/** Locks the invoice and asks `pay` of the row as it is now. */
async function lockInvoice(
  tx: TenantWriteTx,
  ctx: InvoicingContext,
  types: InvoicingTypes,
  id: string,
): Promise<Locked> {
  const schema = await publishedSchemaIn(tx);
  if (!isDeepStrictEqual(invoicingTypes(schema), types))
    throw new InvoicingConflict('stale_version');
  const system: SystemCtx = { tx, schema, actor: ctx.actor };
  const locked = await lockDocument(system, types.invoice.id, id);
  if (locked === null) throw new InvoicingNotFound();
  const own = storeOn(tx, { schema, policy: ctx.policy, actor: ctx.actor });
  if (!(await own.allows(types.invoice.id, 'pay', id))) throw new ForbiddenError();
  const { status, ...before } = locked;
  return { system, before, status };
}

/** The amounts of the invoice that say what is still to pay. */
function amountsOf(types: InvoicingTypes, row: RecordRow) {
  const cells = cellsOf(types.invoice, row);
  const of = (column: string) => cells.money(column)?.amount ?? 0;
  return {
    currency: cells.text('currency') as string,
    total: of('total'),
    credited: of('credited_amount'),
  };
}

/** Writes what the payments come to now on the invoice; the caller holds its lock. */
async function writePaid(types: InvoicingTypes, { system, before }: Locked): Promise<RecordRow> {
  const { currency, total, credited } = amountsOf(types, before);
  const { paid } = await paidOf(system.tx, before.id);
  const open = openAmount({ total, credited, paid });
  const values = {
    paid_amount: { amount: paid, currency },
    open_amount: { amount: open, currency },
    // What was owed before any payment, as after a credit.
    payment_state: paymentStateOf(total - credited, open),
  };
  // The tenant may have mapped a column with another field since the invoice was posted.
  const issues = unfit(types.invoice, values);
  if (issues.length > 0) throw new ValidationError(issues);
  return writeSystemColumns(
    system,
    types.invoice.id,
    before.id,
    valuesByField(types.invoice, values),
  );
}

interface Written {
  before: RecordRow;
  after: RecordRow;
  payment: Payment;
}

/** The audit detail and the events of a change of a payment: amounts stand only in `changes`. */
const auditOf = ({ before, after, payment }: Written) => ({
  ...recordDetail(before, after),
  paymentId: payment.id,
});
const eventsOf = (topic: string, { before, after, payment }: Written): OutboxEvent[] => [
  ...rowEvents([before], [after]),
  { topic, payload: { id: payment.id, documentId: payment.documentId } },
];

// ---------- recording ----------

/** Refuses text the table does not take. */
function textIssue(path: string, value: string) {
  if (unstorable(value)) return [{ path, code: 'invalid_value' }];
  return [...value].length > TEXT_MAX ? [{ path, code: 'too_long' }] : [];
}

/** A real calendar day `YYYY-MM-DD`; the table would also take `infinity`, which no lock reaches. */
function isDay(value: string): boolean {
  try {
    return dueDate(value, 0) === value;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** Ends the change of a command that was carried out before; never leaves this file. */
class Replay extends Error {
  constructor(readonly made: string) {
    super('the command was carried out before');
  }
}

/**
 * Records a payment, or with a negative amount money paid back, on a posted or reversed invoice.
 * `InvoicingNotFound` for one the caller may not read, `ForbiddenError` without the action `pay`
 * (missing on this invoice alone it is `hidden_field` to who may not see the status).
 * Refusals: `not_posted` and `not_payable` (a credit note: its money moves on the invoice it
 * credits) at `documentId`; `currency_mix`, `amount_zero`, `overpayment` and `refund_exceeds` at
 * `amount`; `invalid_day`, `in_future` and `period_locked` at `paidOn`. A repeated command answers
 * the first payment; that it was voided since is told only to who may list it.
 */
export async function recordPayment(
  ctx: InvoicingContext,
  input: RecordPaymentInput,
  now: Date = new Date(),
): Promise<Payment> {
  const types = requireInvoicingTypes(ctx.schema);
  // As stored: the claim, the audit and the events name the row as it is kept.
  const { id: documentId } = await readable(ctx, types, input.documentId);
  if (!(await ctx.store.allows(types.invoice.id, 'pay'))) throw new ForbiddenError();
  const { commandId, paidOn, amount, method, reference = '', note = '' } = input;
  const issues = [
    ...(COMMAND_ID.test(commandId) ? [] : [{ path: 'commandId', code: 'invalid_format' }]),
    ...(isDay(paidOn) ? [] : [{ path: 'paidOn', code: 'invalid_day' }]),
    ...(Number.isSafeInteger(amount.amount) ? [] : [{ path: 'amount', code: 'out_of_range' }]),
    ...(amount.amount === 0 ? [{ path: 'amount', code: 'amount_zero' }] : []),
    ...(PAYMENT_METHODS.includes(method) ? [] : [{ path: 'method', code: 'invalid_value' }]),
    ...textIssue('reference', reference),
    ...textIssue('note', note),
  ];
  if (issues.length > 0) throw new ValidationError(issues);

  const action = 'invoicing.payment.record';
  const object = { kind: 'record', id: documentId };
  try {
    const { payment } = await commitChange<Written>(ctx.db, {
      actor: ctx.actor,
      action,
      object,
      authorize: async (tx) => {
        const claim = { commandId, actor: ctx.actor, action, object };
        const { replay, result } = { result: null, ...(await claimCommand(tx, claim)) };
        if (replay) throw new Replay((result as { id: string }).id);
      },
      validate: async () => {},
      apply: async (tx) => {
        const locked = await lockInvoice(tx, ctx, types, documentId);
        const { before, status } = locked;
        const cells = cellsOf(types.invoice, before);
        if (status === 'draft') throw refused('documentId', 'not_posted');
        if (cells.text('kind') !== 'invoice') throw refused('documentId', 'not_payable');
        const { currency, total, credited } = amountsOf(types, before);
        if (amount.currency !== currency) throw refused('amount', 'currency_mix');
        // Of the invoice, never of the caller: its company's locks hold for the payment.
        const entityId = cells.text('legal_entity_id') as string;
        const entity = await entityIn(tx, entityId);
        if (entity === null) throw new InvoicingConflict('stale_version');
        if (paidOn > localDay(now, entity.timeZone)) throw refused('paidOn', 'in_future');
        const { paid } = await paidOf(tx, documentId);
        const check = checkPayment(openAmount({ total, credited, paid }), amount.amount);
        if (!check.ok) throw refused('amount', check.code);
        await assertPeriodOpen(tx, entityId, 'sales', paidOn, 'paidOn');
        const id = newId();
        await tx.query(
          `insert into tenant.invoicing_payments
             (tenant_id, id, document_id, legal_entity_id, paid_on, amount, currency, method,
              reference, note, created_by)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, $6::bigint, $7, $8, $9, $10,
              $11::uuid)`,
          [
            tx.tenantId,
            id,
            documentId,
            entityId,
            paidOn,
            amount.amount,
            currency,
            method,
            reference,
            note,
            ctx.actor.userId ?? null,
          ],
        );
        const after = await writePaid(types, locked);
        await completeCommand(tx, commandId, { typeId: types.invoice.id, id, version: 1 });
        return { before, after, payment: (await paymentOn(tx, id)) as Payment };
      },
      audit: auditOf,
      events: (written) => eventsOf('invoicing.payment.recorded', written),
    });
    return payment;
  } catch (error) {
    if (!(error instanceof Replay)) throw forPayer(ctx, types, 'documentId', error);
    const payment = await ctx.db.read((tx) => paymentOn(tx, error.made));
    if (payment === null) throw new Error('a command names a payment that is not there');
    // Its void and the reason stand in the list only: who may not list gets the first answer again.
    const listed = !hides(ctx, types, ['paid_amount']);
    return listed ? payment : { ...payment, voidedAt: null, voidReason: null };
  }
}

// ---------- voiding ----------

/**
 * Voids a payment, once and with a reason; the row stays. `InvoicingNotFound` for a payment of an
 * invoice the caller may not read, `ForbiddenError` without the action `pay` or when the paid
 * amount is hidden from them: the answer shows the payment; `hidden_field` as in `recordPayment`.
 * Refusals: `already_voided` at `id`,
 * `period_locked` at `id` (the day of the payment is closed), and `refund_exceeds` at `id` when
 * money was paid back that is owed back only because of this payment.
 */
export async function voidPayment(
  ctx: InvoicingContext,
  { id: asked, reason: sent }: VoidPaymentInput,
): Promise<Payment> {
  const types = requireInvoicingTypes(ctx.schema);
  const found = await ctx.db.read((tx) => paymentOn(tx, asked));
  if (found === null) throw new InvoicingNotFound();
  const { id, documentId } = found;
  await readable(ctx, types, documentId);
  if (!(await ctx.store.allows(types.invoice.id, 'pay')) || hides(ctx, types, ['paid_amount'])) {
    throw new ForbiddenError();
  }
  const reason = sent.trim();
  const issues =
    reason === '' ? [{ path: 'reason', code: 'required' }] : textIssue('reason', reason);
  if (issues.length > 0) throw new ValidationError(issues);
  try {
    const { payment } = await commitChange<Written>(ctx.db, {
      actor: ctx.actor,
      action: 'invoicing.payment.void',
      object: { kind: 'record', id: documentId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const locked = await lockInvoice(tx, ctx, types, documentId);
        const { before } = locked;
        // Read anew: whoever voided it held the same lock.
        const stored = await paymentOn(tx, id);
        if (stored === null) throw new InvoicingNotFound();
        if (stored.voidedAt !== null) throw refused('id', 'already_voided');
        const entityId = cellsOf(types.invoice, before).text('legal_entity_id') as string;
        await assertPeriodOpen(tx, entityId, 'sales', stored.paidOn, 'id');
        await tx.query(
          `update tenant.invoicing_payments
              set voided_at = now(), voided_by = $3::uuid, void_reason = $4
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, ctx.actor.userId ?? null, reason],
        );
        const { total, credited } = amountsOf(types, before);
        const { paid, refunds } = await paidOf(tx, documentId);
        // Money is paid back only while it is owed back, so with a refund nothing may be open.
        if (refunds && openAmount({ total, credited, paid }) > 0) {
          throw refused('id', 'refund_exceeds');
        }
        const after = await writePaid(types, locked);
        return { before, after, payment: (await paymentOn(tx, id)) as Payment };
      },
      audit: auditOf,
      events: (written) => eventsOf('invoicing.payment.voided', written),
    });
    return payment;
  } catch (error) {
    throw forPayer(ctx, types, 'id', error);
  }
}
