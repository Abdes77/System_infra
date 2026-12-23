// Giving money back (autobuild/SPEC.md Q45.907): never more than was paid, and once for each
// command. Four steps, and a process may die between any two of them: the payment is compared with
// the provider, so that refunds made by hand are in our rows; the refund is reserved under the
// payment's lock, with a job that carries on when we do not; it is sent; the answer is stored.
//
// A reserved refund counts against the limit until it is known that no money left. Only the
// provider's refusal of the sending proves that. No answer proves nothing, and neither does a look
// that is refused. The provider forgets an idempotency key after about a day, so everybody but the
// very first sender looks for the refund before sending it.
//
// The callers check the sign-in (./access.ts, `assertMoneyActor`). Whether the tenant still has the
// feature is not asked: who paid may still be owed money (Q45.909).
import {
  type Actor,
  type Change,
  commitChange,
  ForbiddenError,
  type Row,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import {
  applySnapshot,
  factsOf,
  type PaymentLook,
  purposeOf,
  type Reads,
  readLook,
} from './apply.ts';
import { PaymentProviderError } from './errors.ts';
import { mergeFacts, type RefundState } from './facts.ts';
import { isId } from './prepare.ts';
import { type PaymentProvider, paymentProvider } from './provider/index.ts';
import { lockPayment, paymentRow } from './rows.ts';
import type { PaymentRow, ProviderRefund, RefundPayment } from './types.ts';

/** The job that carries on with a reserved refund (./look.ts, `sendRefund`). */
export const PAYMENTS_REFUND_JOB = 'payments.refund.send';
/** By then the call that reserved it has ended: its provider object has 20 seconds. */
const FIRST_TRY_MS = 60_000;

const refused = (path: string, code: string, message?: string) =>
  new ValidationError([{ path, code, ...(message === undefined ? {} : { message }) }]);

// ---- the rows ----

interface StoredRefund {
  id: string;
  paymentId: string;
  amountMinor: number;
  state: RefundState;
  errorCode: string | null;
  createdBy: string | null;
}

async function findRefund(
  tx: Reads,
  by: 'id' | 'command_id',
  value: string,
): Promise<StoredRefund | null> {
  const [row] = await tx.query<Row>(
    `select id, payment_id, amount_minor, state, error_code, created_by
       from tenant.payment_refunds where tenant_id = $1::uuid and ${by} = $2::uuid`,
    [tx.tenantId, value],
  );
  if (row === undefined) return null;
  return {
    id: row.id as string,
    paymentId: row.payment_id as string,
    amountMinor: Number(row.amount_minor),
    state: row.state as RefundState,
    errorCode: row.error_code as string | null,
    createdBy: row.created_by as string | null,
  };
}

async function findPayment(tx: Reads, paymentId: string): Promise<Row | null> {
  const [row] = await tx.query<Row>(
    'select * from tenant.payments where tenant_id = $1::uuid and id = $2::uuid',
    [tx.tenantId, paymentId],
  );
  return row ?? null;
}

/** What the provider is asked for. */
interface ToSend {
  refundId: string;
  paymentId: string;
  accountId: string;
  intentId: string;
  amountMinor: number;
}

/** Who carries on with a refund: a request, or a run of the job. */
export interface RefundRun {
  db: TenantDb;
  actor: Actor;
  /** `(change) => commitChange(db, change)`, or `ctx.commit` of a job. */
  commit: <T>(change: Change<T>) => Promise<T>;
  provider: PaymentProvider;
  /**
   * Runs last in the transaction that stores the provider's answer, when the refund still waits
   * after it: the answer was not about it.
   */
  stillWaits?: (tx: TenantWriteTx) => Promise<void>;
}

/** What became of a refund. */
export interface SettledRefund {
  state: RefundState;
  /** Why the provider refused it. */
  errorCode: string | null;
}

// ---- sending and settling ----

/** Takes a change back that has nothing to write any more. */
class Settled extends Error {
  constructor(readonly refund: SettledRefund) {
    super('the refund was settled meanwhile');
  }
}

async function stateOfRefund(tx: Reads, refundId: string): Promise<SettledRefund> {
  const refund = await findRefund(tx, 'id', refundId);
  if (refund === null) throw new Error('payments: no such refund');
  return { state: refund.state, errorCode: refund.errorCode };
}

/** Stores what the provider holds of the payment, this refund with it. */
async function settle(
  run: RefundRun,
  paymentId: string,
  refundId: string,
  look: PaymentLook,
): Promise<SettledRefund> {
  let settled: SettledRefund = { state: 'requested', errorCode: null };
  await applySnapshot({
    commit: run.commit,
    actor: run.actor,
    paymentId,
    look,
    event: null,
    after: async (tx) => {
      settled = await stateOfRefund(tx, refundId);
      if (settled.state === 'requested') await run.stillWaits?.(tx);
    },
  });
  return settled;
}

/** The provider refused the sending: no money left, and the amount is free again. */
async function settleRefused(run: RefundRun, r: ToSend, code: string): Promise<SettledRefund> {
  const { paymentId, refundId, amountMinor } = r;
  try {
    return await run.commit<SettledRefund>({
      actor: run.actor,
      action: 'payments.refund_refused',
      object: { kind: 'payment', id: paymentId },
      // Nobody asks for this: the provider said it of a refund of this tenant.
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await lockPayment(tx, paymentId);
        const rows = await tx.query(
          `update tenant.payment_refunds
              set state = 'failed', error_code = $3, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
              and state = 'requested' and provider_refund_id is null
            returning id`,
          [tx.tenantId, refundId, code],
        );
        if (rows.length === 0) throw new Settled(await stateOfRefund(tx, refundId));
        return { state: 'failed', errorCode: code };
      },
      audit: () => ({ refundId, amountMinor, code }),
      events: () => [
        { topic: 'payments.refund_refused', payload: { paymentId, refundId, amountMinor } },
      ],
    });
  } catch (error) {
    if (error instanceof Settled) return error.refund;
    throw error;
  }
}

/** Sends a refund and stores the answer; `look`: the last look at its payment. */
async function send(run: RefundRun, r: ToSend, look: PaymentLook): Promise<SettledRefund> {
  let answer: ProviderRefund;
  try {
    answer = await run.provider.createRefund(r);
  } catch (error) {
    if (!(error instanceof PaymentProviderError && error.kind === 'refused')) throw error;
    return settleRefused(run, r, error.code);
  }
  const { began, snapshot } = look;
  const refunds = [...snapshot.refunds, { ...answer, refundRef: r.refundId }];
  return settle(run, r.paymentId, r.refundId, { began, snapshot: { ...snapshot, refunds } });
}

/**
 * Carries on with a refund that was reserved before and may have been sent: looks for it at the
 * provider first, and sends it only when it is not there. Nothing is sent when the look fails
 * (`PaymentProviderError`, whatever its kind) or is not about this payment.
 */
export async function resumeRefund(run: RefundRun, refundId: string): Promise<SettledRefund> {
  const [refund, payment] = await run.db.read(async (tx) => {
    const found = await findRefund(tx, 'id', refundId);
    return [found, found && (await findPayment(tx, found.paymentId))] as const;
  });
  if (refund === null || payment === null) throw new Error('payments: no such refund');
  if (refund.state !== 'requested') return refund;
  const { paymentId, amountMinor } = refund;
  const accountId = payment.account_id as string;
  const sessionId = payment.session_id as string | null;
  if (sessionId === null) throw new Error('payments: the payment of a refund has no session');

  const look = await readLook(run.db, run.provider, { accountId, sessionId });
  // What storing this look would make of the refund, by the same rules; a dispute is not asked here.
  const seen = await run.db.read(async (tx) =>
    mergeFacts(await factsOf(tx, payment), look.snapshot, true),
  );
  const waits = seen.facts.refunds.some((r) => r.id === refundId && r.state === 'requested');
  const { intentId } = seen.facts;
  if (seen.outcome === 'mismatch' || !waits || intentId === null) {
    return settle(run, paymentId, refundId, look);
  }
  return send(run, { refundId, paymentId, accountId, intentId, amountMinor }, look);
}

// ---- asking for a refund ----

/** The command has its refund already: another call reserved it before this one had the lock. */
class SeenBefore extends Error {
  constructor(readonly refund: StoredRefund) {
    super('the refund was reserved already');
  }
}

type Reserved = ToSend & { payment: PaymentRow };

/** Reserves the refund under the payment's lock, with the job that sends it when we do not. */
function reserve(
  db: TenantDb,
  actor: Actor,
  input: { paymentId: string; amountMinor: number; commandId: string },
): Promise<Reserved> {
  const { paymentId, amountMinor, commandId } = input;
  return commitChange<Reserved>(db, {
    actor,
    action: 'payments.refund',
    object: { kind: 'payment', id: paymentId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const row = await lockPayment(tx, paymentId);
      const seen = await findRefund(tx, 'command_id', commandId);
      if (seen !== null) throw new SeenBefore(seen);
      const payment = paymentRow(row);
      const intentId = row.intent_id as string | null;
      if (payment.paidAt === null || intentId === null) {
        throw refused('payment', 'payment_not_paid');
      }
      // The bank decides about this money, and a refund beside it would pay twice.
      if (payment.dispute === 'open' || payment.dispute === 'lost') {
        throw refused('payment', 'payment_disputed');
      }
      if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
        throw refused('amountMinor', 'invalid_amount');
      }
      const { refunds } = await factsOf(tx, row);
      const taken = refunds.reduce((sum, r) => sum + (r.state === 'failed' ? 0 : r.amountMinor), 0);
      if (amountMinor > payment.receivedMinor - taken) {
        throw refused('amountMinor', 'refund_too_large');
      }
      // Before money leaves: what it means has to be known where the answer is stored.
      purposeOf(payment);
      const refundId = newId();
      const inserted = await tx.query(
        `insert into tenant.payment_refunds
           (tenant_id, id, payment_id, source, command_id, amount_minor, state, created_by)
         values ($1::uuid, $2::uuid, $3::uuid, 'own', $4::uuid, $5::bigint, 'requested', $6::uuid)
         on conflict (tenant_id, command_id) where command_id is not null do nothing
         returning id`,
        [tx.tenantId, refundId, paymentId, commandId, amountMinor, actor.userId],
      );
      if (inserted.length === 0) {
        // The same command for another payment, whose lock is not ours.
        const other = await findRefund(tx, 'command_id', commandId);
        if (other === null) throw new Error('payments: the refund was not stored');
        throw new SeenBefore(other);
      }
      const runAt = new Date(Date.now() + FIRST_TRY_MS);
      await enqueueJob(tx, PAYMENTS_REFUND_JOB, { refundId }, { runAt });
      const { accountId } = payment;
      return { refundId, paymentId, accountId, intentId, amountMinor, payment };
    },
    audit: ({ refundId, payment }) => ({
      refundId,
      referenceId: payment.referenceId,
      amountMinor,
      currency: payment.currency,
    }),
    events: ({ refundId, payment }) => [
      {
        topic: 'payments.refund_requested',
        payload: {
          paymentId,
          purpose: payment.purpose,
          referenceId: payment.referenceId,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          refundId,
          refundMinor: amountMinor,
        },
      },
    ],
  });
}

/** Compares the payment with the provider, so that refunds made by hand are in our rows. */
async function lookFirst(
  run: RefundRun,
  payment: PaymentRow,
  sessionId: string,
): Promise<PaymentLook> {
  const { id: paymentId, accountId } = payment;
  let look: PaymentLook;
  try {
    look = await readLook(run.db, run.provider, { accountId, sessionId });
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    if (error.kind === 'refused') throw refused('payment', 'refund_refused', error.code);
    throw refused('payment', 'payments_provider_unavailable', error.code);
  }
  const { commit, actor } = run;
  const { result } = await applySnapshot({ commit, actor, paymentId, look, event: null });
  // Not our payment any more: what was given back of it is not known. The alarm is set.
  if (result === 'mismatch') throw refused('payment', 'refund_refused');
  return look;
}

/**
 * Gives a payment back, wholly or in part. The same command by the same person for the same
 * payment and amount is one refund, whenever it comes again; the answer is the payment as it is
 * then, which counts the refund only once it succeeded. Another tenant's payment is a
 * `NotFoundError`, an actor who is no member or is in a support session a `ForbiddenError`; the
 * other refusals are the codes of the procedure `payments.refund` (`@erp/api-contract`).
 */
export const refundPayment: RefundPayment = async (db, actor, input) => {
  if (actor.userId === null || actor.staffId !== null) {
    throw new ForbiddenError('a member of the tenant gives money back');
  }
  const { paymentId, amountMinor, commandId } = input;
  if (!isId(paymentId)) throw new NotFoundError();
  if (!isId(commandId)) throw refused('commandId', 'invalid_id');
  const [row, before] = await db.read(
    async (tx) =>
      [await findPayment(tx, paymentId), await findRefund(tx, 'command_id', commandId)] as const,
  );
  if (row === null) throw new NotFoundError();

  const asItIs = async (): Promise<PaymentRow> => {
    const now = await db.read((tx) => findPayment(tx, paymentId));
    if (now === null) throw new NotFoundError();
    return paymentRow(now);
  };
  const provider = (): PaymentProvider => {
    const configured = paymentProvider();
    if (configured === null) throw refused('payment', 'payments_not_configured');
    return configured;
  };
  const runWith = (p: PaymentProvider): RefundRun => ({
    db,
    actor,
    commit: (change) => commitChange(db, change),
    provider: p,
  });
  /** Waits for what became of the refund; without an answer the job carries on. */
  const answered = async (settling: Promise<SettledRefund>): Promise<PaymentRow> => {
    let settled: SettledRefund;
    try {
      settled = await settling;
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error;
      return asItIs();
    }
    if (settled.state === 'failed') {
      throw refused('payment', 'refund_refused', settled.errorCode ?? undefined);
    }
    return asItIs();
  };
  const seenBefore = (seen: StoredRefund, p?: PaymentProvider): Promise<PaymentRow> => {
    const same =
      seen.paymentId === paymentId &&
      seen.amountMinor === amountMinor &&
      seen.createdBy === actor.userId;
    if (!same) throw refused('commandId', 'key_reused');
    if (seen.state !== 'requested') return answered(Promise.resolve(seen));
    return answered(resumeRefund(runWith(p ?? provider()), seen.id));
  };

  const sessionId = row.session_id as string | null;
  if (sessionId === null) throw refused('payment', 'payment_not_paid');
  if (before !== null) return seenBefore(before);

  // One provider object: its time counts from the look on, and a call that stood still for long
  // does not send any more.
  const run = runWith(provider());
  const look = await lookFirst(run, paymentRow(row), sessionId);
  let reserved: Reserved;
  try {
    reserved = await reserve(db, actor, { paymentId, amountMinor, commandId });
  } catch (error) {
    if (!(error instanceof SeenBefore)) throw error;
    return seenBefore(error.refund, run.provider);
  }
  const { payment: _, ...toSend } = reserved;
  return answered(send(run, toSend, look));
};
