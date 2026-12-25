// Giving money back (autobuild/SPEC.md Q45.907): never more than came in, and once for each command.
// Five steps, and a process may die between any two of them: the payment is compared with the
// provider, so that refunds made by hand count; the refund is reserved under the payment's lock, with
// a job that carries on when we do not; it is sent; a new look sees it; what that look shows, the total
// and the state of the refund, is stored in one change. The answer of the sending settles nothing.
//
// A reserved refund is `asked` and counts against the limit until it is known what became of it.
// Only the provider's refusal of the sending proves that no money left. No answer proves nothing,
// and neither does a look that is refused. The provider forgets an idempotency key after about a
// day, so everybody but the very first sender looks for the refund before sending it, in the
// provider's own list and never in what is stored here: a look that was not stored, as an older one
// is not, has seen it all the same.
//
// The callers check the sign-in (./access.ts, `assertMoneyActor`). Neither the tenant's feature nor
// its billing stage is asked: who paid may still be owed money (Q45.909).
import {
  type Actor,
  type Change,
  commitChange,
  platformApi,
  type Row,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { assertMember } from './access.ts';
import {
  applySnapshot,
  factsOf,
  type PaymentLook,
  purposeOf,
  type Reads,
  readLook,
} from './apply.ts';
import { PaymentProviderError } from './errors.ts';
import { isRefundOf, mismatchOf, type RefundState } from './facts.ts';
import { tellAdmins } from './notices.ts';
import { isId } from './prepare.ts';
import { type PaymentProvider, paymentProvider } from './provider/index.ts';
import { lockPayment, paymentRow } from './rows.ts';
import type { PaymentRow, RefundPayment } from './types.ts';

/** The job that carries on with a reserved refund (./look.ts, `sendRefund`). */
export const PAYMENTS_REFUND_JOB = 'payments.refund.send';
/** By then the call that reserved it has ended: its provider object has 20 seconds. */
const FIRST_TRY_MS = 60_000;

/** The platform may no longer act on the tenant's account (Q45.905, `deauthorized`). */
export const ACCOUNT_CLOSED = 'account_closed';
/**
 * The code of a refund that staff ended for a closed workspace, because the provider did not have it.
 * A sender may have been under way: its job looks for it once more (`sendRefund`), and sends nothing.
 */
export const CANCELLED_BY_STAFF = 'cancelled_by_staff';

export const refused = (path: string, code: string, message?: string) =>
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

export async function findPayment(tx: Reads, paymentId: string): Promise<Row | null> {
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
   * Given by the job, where nobody waits for the outcome: the admins are told when it failed. Runs
   * last in the transaction that stores a look, when the refund is still `asked` after it.
   */
  stillAsked?: (tx: TenantWriteTx) => Promise<void>;
}

/** What became of a refund. */
export interface SettledRefund {
  state: RefundState;
  /** Why the provider refused it, or why nobody knows (`payment_refunds.error_code`, 4533). */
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
  const { commit, actor, stillAsked } = run;
  let settled: SettledRefund = { state: 'asked', errorCode: null };
  await applySnapshot({
    ...{ commit, actor, paymentId, look, event: null },
    ...(stillAsked ? {} : { awaited: refundId }),
    after: async (tx) => {
      settled = await stateOfRefund(tx, refundId);
      if (settled.state === 'asked') await stillAsked?.(tx);
    },
  });
  return settled;
}

/** The provider refused the sending: no money left, and the amount is free again. */
async function settleRefused(run: RefundRun, r: ToSend, code: string): Promise<SettledRefund> {
  const { paymentId, refundId } = r;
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
              and state = 'asked' and provider_refund_id is null
            returning id`,
          [tx.tenantId, refundId, code],
        );
        if (rows.length === 0) throw new Settled(await stateOfRefund(tx, refundId));
        if (run.stillAsked) await tellAdmins(tx, { paymentId, code: 'refund_failed', day: null });
        return { state: 'failed', errorCode: code };
      },
      audit: () => ({ refundId, code }),
      events: () => [{ topic: 'payments.refund_refused', payload: { paymentId, refundId } }],
    });
  } catch (error) {
    if (error instanceof Settled) return error.refund;
    throw error;
  }
}

/** Sends a refund, looks again and stores what that look shows. */
async function send(run: RefundRun, r: ToSend, sessionId: string): Promise<SettledRefund> {
  try {
    await run.provider.createRefund(r);
  } catch (error) {
    if (!(error instanceof PaymentProviderError && error.kind === 'refused')) throw error;
    const { code } = error;
    return settleRefused(run, r, code === 'account_revoked' ? ACCOUNT_CLOSED : code);
  }
  const { accountId, paymentId, refundId } = r;
  return settle(
    run,
    paymentId,
    refundId,
    await readLook(run.db, run.provider, { accountId, sessionId }),
  );
}

/**
 * Carries on with a refund that was reserved before and may have been sent: looks for it at the
 * provider first, and sends it only when it is not there, whatever became of it there. Nothing is
 * sent when a look fails (`PaymentProviderError`, whatever its kind) or is not about this payment.
 */
export async function resumeRefund(run: RefundRun, refundId: string): Promise<SettledRefund> {
  const [refund, payment, facts] = await run.db.read(async (tx) => {
    const found = await findRefund(tx, 'id', refundId);
    const row = found && (await findPayment(tx, found.paymentId));
    return [found, row, row && (await factsOf(tx, row))] as const;
  });
  if (refund === null || payment === null || facts === null) {
    throw new Error('payments: no such refund');
  }
  if (refund.state !== 'asked') return refund;
  const { paymentId, amountMinor } = refund;
  const accountId = payment.account_id as string;
  const { sessionId, intentId } = facts;
  if (sessionId === null || intentId === null) {
    throw new Error('payments: the payment of a refund has no session or no intent');
  }

  const look = await readLook(run.db, run.provider, { accountId, sessionId });
  const isThere = look.snapshot.refunds.some((seen) => isRefundOf(refund, seen));
  if (isThere || mismatchOf(facts, look.snapshot) !== null) {
    return settle(run, paymentId, refundId, look);
  }
  // Another sender of the command may have been refused meanwhile, and then the amount is free.
  const now = await run.db.read((tx) => stateOfRefund(tx, refundId));
  if (now.state !== 'asked') return now;
  return send(run, { refundId, paymentId, accountId, intentId, amountMinor }, sessionId);
}

/**
 * Whether `error` is a look at an account that will never answer again: the provider refuses the
 * platform's access, and the account is `closed` here. While it is not, a wrong key of the platform
 * may be the cause.
 */
export async function isAccountGone(accountId: string, error: unknown): Promise<boolean> {
  if (!(error instanceof PaymentProviderError && error.code === 'account_revoked')) return false;
  return (await platformApi().payment_account_find(accountId))?.state === 'closed';
}

/**
 * Nobody will ever find out here whether a refund of such an account was made. It stays `asked` and
 * holds its amount, there is no further try, and the admins are told once to look at the provider.
 */
export async function leaveToAdmins(
  run: Pick<RefundRun, 'actor' | 'commit'>,
  r: { paymentId: string; refundId: string },
): Promise<void> {
  const { paymentId, refundId } = r;
  try {
    await run.commit<void>({
      actor: run.actor,
      action: 'payments.refund_unclear',
      object: { kind: 'payment', id: paymentId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await lockPayment(tx, paymentId);
        const rows = await tx.query(
          `update tenant.payment_refunds set error_code = $3, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
              and state = 'asked' and error_code is distinct from $3
            returning id`,
          [tx.tenantId, refundId, ACCOUNT_CLOSED],
        );
        if (rows.length === 0) throw new Settled(await stateOfRefund(tx, refundId));
        await tellAdmins(tx, { paymentId, code: 'refund_unclear', day: null });
      },
      audit: () => ({ refundId, code: ACCOUNT_CLOSED }),
      events: () => [{ topic: 'payments.refund_unclear', payload: { paymentId, refundId } }],
    });
  } catch (error) {
    if (!(error instanceof Settled)) throw error;
  }
}

// ---- before a member decides ----

/** The provider of a member's call; its time counts from the first look on. */
export function memberProvider(): PaymentProvider {
  const provider = paymentProvider();
  if (provider === null) throw refused('payment', 'payments_not_configured');
  return provider;
}

/**
 * Compares a payment with the provider before a member decides about its money, so that what was
 * given back or disputed there counts although its event was lost. `code`: the refusal when the
 * provider does not show this payment.
 */
export async function lookFirst(
  db: TenantDb,
  actor: Actor,
  provider: PaymentProvider,
  payment: { id: string; accountId: string; sessionId: string },
  code: string,
): Promise<void> {
  const { id: paymentId, accountId, sessionId } = payment;
  let look: PaymentLook;
  try {
    look = await readLook(db, provider, { accountId, sessionId });
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    if (error.code === 'account_revoked') throw refused('payment', ACCOUNT_CLOSED);
    if (error.kind === 'refused') throw refused('payment', code, error.code);
    throw refused('payment', 'payments_provider_unavailable', error.code);
  }
  const commit = <T>(change: Change<T>) => commitChange(db, change);
  const { result } = await applySnapshot({ commit, actor, paymentId, look, event: null });
  // Not our payment any more, so what happened to its money is not known. The alarm is set.
  if (result === 'mismatch') throw refused('payment', code);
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
      if (payment.receivedMinor === 0 || intentId === null) {
        throw refused('payment', 'payment_not_paid');
      }
      // The bank decides about this money, and a refund beside it would pay twice.
      if (payment.dispute === 'open' || payment.dispute === 'lost') {
        throw refused('payment', 'payment_disputed');
      }
      if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
        throw refused('amountMinor', 'invalid_amount');
      }
      // What is `done` is in the provider's total.
      const { refunds } = await factsOf(tx, row);
      const asked = refunds.reduce((sum, r) => sum + (r.state === 'asked' ? r.amountMinor : 0), 0);
      if (amountMinor > payment.receivedMinor - payment.refundedMinor - asked) {
        throw refused('amountMinor', 'refund_too_large');
      }
      // Before money leaves: what it means has to be known where the answer is stored.
      purposeOf(payment);
      const refundId = newId();
      const inserted = await tx.query(
        `insert into tenant.payment_refunds
           (tenant_id, id, payment_id, command_id, amount_minor, state, created_by)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::bigint, 'asked', $6::uuid)
         on conflict (tenant_id, command_id) do nothing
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
      currency: payment.receivedCurrency,
    }),
    events: ({ refundId, payment }) => [
      {
        topic: 'payments.refund_requested',
        payload: {
          paymentId,
          purpose: payment.purpose,
          referenceId: payment.referenceId,
          refundId,
          refundMinor: amountMinor,
          currency: payment.receivedCurrency,
        },
      },
    ],
  });
}

/**
 * Gives a payment back, wholly or in part, in the currency that came in, also one whose sum
 * `differs`. The same command by the same person for the same payment and amount is one refund,
 * whenever it comes again; the answer is the payment as it is then. Another tenant's payment is a
 * `NotFoundError`, an actor who is no member or is in a support session a `ForbiddenError`; the
 * other refusals are the codes of the procedure `payments.refund` (`@erp/api-contract`).
 */
export const refundPayment: RefundPayment = async (db, actor, input) => {
  assertMember(actor);
  const { paymentId, amountMinor, commandId } = input;
  if (!isId(paymentId)) throw new NotFoundError();
  if (!isId(commandId)) throw refused('commandId', 'invalid_id');
  const [row, before] = await db.read(
    async (tx) =>
      [await findPayment(tx, paymentId), await findRefund(tx, 'command_id', commandId)] as const,
  );
  if (row === null) throw new NotFoundError();
  const accountId = row.account_id as string;

  const asItIs = async (): Promise<PaymentRow> => {
    const now = await db.read((tx) => findPayment(tx, paymentId));
    if (now === null) throw new NotFoundError();
    return paymentRow(now);
  };
  const runWith = (provider: PaymentProvider): RefundRun => ({
    db,
    actor,
    commit: (change) => commitChange(db, change),
    provider,
  });
  const answer = ({ state, errorCode }: SettledRefund): Promise<PaymentRow> => {
    if (errorCode === ACCOUNT_CLOSED) throw refused('payment', ACCOUNT_CLOSED);
    if (state === 'failed') throw refused('payment', 'refund_refused', errorCode ?? undefined);
    return asItIs();
  };
  const seenBefore = async (seen: StoredRefund, p?: PaymentProvider): Promise<PaymentRow> => {
    const same =
      seen.paymentId === paymentId &&
      seen.amountMinor === amountMinor &&
      seen.createdBy === actor.userId;
    if (!same) throw refused('commandId', 'key_reused');
    if (seen.state !== 'asked' || seen.errorCode === ACCOUNT_CLOSED) return answer(seen);
    const run = runWith(p ?? memberProvider());
    try {
      return await answer(await resumeRefund(run, seen.id));
    } catch (error) {
      if (!(error instanceof PaymentProviderError)) throw error;
      if (!(await isAccountGone(accountId, error))) return asItIs();
      const refund = { paymentId, refundId: seen.id };
      await leaveToAdmins(run, refund);
      return answer(await db.read((tx) => stateOfRefund(tx, seen.id)));
    }
  };

  const sessionId = row.session_id as string | null;
  if (sessionId === null) throw refused('payment', 'payment_not_paid');
  if (before !== null) return seenBefore(before);

  // One provider object: its time counts from the look on, and a call that stood still for long
  // does not send any more.
  const provider = memberProvider();
  const payment = { id: paymentId, accountId, sessionId };
  await lookFirst(db, actor, provider, payment, 'refund_refused');
  let reserved: Reserved;
  try {
    reserved = await reserve(db, actor, { paymentId, amountMinor, commandId });
  } catch (error) {
    if (!(error instanceof SeenBefore)) throw error;
    return seenBefore(error.refund, provider);
  }
  const { payment: _, ...toSend } = reserved;
  let settled: SettledRefund;
  try {
    settled = await send(runWith(provider), toSend, sessionId);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    // Without a clear answer the job carries on.
    return asItIs();
  }
  return answer(settled);
};
