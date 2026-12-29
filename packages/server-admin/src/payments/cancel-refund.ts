// Staff end a refund of a closed tenant that nobody can settle any more, so that its deletion can go on
// (track TWS9-F1, autobuild/archive/TWS9F1/SPEC.md Q45.917, Q45.919). A refund that is `asked` may have
// been sent: money may have left. So the provider is looked at first, in its own list and never in what
// is stored here; what it has is stored as it stands there, and nothing is cancelled. Only what it does
// not have is cancelled: `failed` with the code `cancelled_by_staff`, under the payment's lock, and only
// while it is still `asked`.
//
// A sender may be under way at that very moment: it read `asked`, and its money leaves after our look.
// It finds its refund at the provider, and the guard of 4533 lets the row go from `failed` to `done`
// then. When it dies before that, the refund's own job, planned here a
// little later, looks and finds it (it sends nothing any more), or the event of the
// provider, or the daily comparison. The deletion waits for all that (`CANCEL_SETTLES_MINUTES`).
//
// This process knows no payment's purpose, so what the provider has is stored by the refund's own job.
// No job runs for a tenant that an earlier deletion had begun to remove, also when its database was
// opened again since: that is said (`CANNOT_SETTLE`) as when nobody could ask, for else the refund would
// stay `asked` and hold the next deletion for ever.
//
// When the provider cannot be asked at all (the account is gone, no answer, no key in this process),
// nobody here knows whether money left: that is said, and `withoutProvider` has to be given.
import { commitChange, type Json, platformApi, type Row, type TenantDb } from '@erp/db';
import { enqueueJob } from '@erp/jobs';
import {
  ACCOUNT_CLOSED,
  applySnapshot,
  CANCELLED_BY_STAFF,
  factsOf,
  findPayment,
  isAccountGone,
  isRefundOf,
  lockPayment,
  mismatchOf,
  PAYMENTS_REFUND_JOB,
  type PaymentLook,
  PaymentProviderError,
  paymentProvider,
  paymentPurpose,
  type RefundState,
  readLook,
  tellAdmins,
} from '@erp/server/payments/settling';

/** What the look at the provider may take. */
const LOOK_BUDGET_MS = 12_000;
/** By then every sender that was under way has ended: its provider object has 20 seconds. */
const LOOK_AGAIN_MS = 120_000;

/** The provider has the refund, and no job will ever store it here. */
export const CANNOT_SETTLE = 'cannot_settle';

/** What became of the refund. */
export interface CancelOutcome {
  outcome: 'cancelled' | 'settled' | 'settling';
  state: RefundState;
  code: string | null;
}

/**
 * The provider could not be asked, or what it has cannot be stored, and `withoutProvider` was not given.
 * Nothing was changed.
 */
export class ProviderUnaskedError extends Error {
  constructor(readonly code: string) {
    super(`cancelRefund: the provider could not be asked (${code})`);
    this.name = 'ProviderUnaskedError';
  }
}

/** Takes the change back: the refund was settled by another process. */
class SettledMeanwhile extends Error {}

type Reads = Parameters<typeof findPayment>[0];

const refundRow = async (tx: Reads, refundId: string): Promise<Row | null> => {
  const [row] = await tx.query<Row>(
    `select id, payment_id, amount_minor, state, error_code
       from tenant.payment_refunds where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, refundId],
  );
  return row ?? null;
};
const settledAs = (row: Row | null): CancelOutcome => ({
  outcome: 'settled',
  state: (row?.state ?? 'asked') as RefundState,
  code: (row?.error_code ?? null) as string | null,
});

/** What the provider says of the payment, or the code that says why nobody could ask. */
async function askProvider(
  db: TenantDb,
  payment: { accountId: string; sessionId: string | null },
): Promise<{ look: PaymentLook } | { unasked: string; gone: boolean }> {
  const { accountId, sessionId } = payment;
  if (sessionId === null) return { unasked: 'no_session', gone: false };
  const provider = paymentProvider({ budgetMs: LOOK_BUDGET_MS });
  if (provider === null) return { unasked: 'payments_not_configured', gone: false };
  try {
    return { look: await readLook(db, provider, { accountId, sessionId }) };
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    return { unasked: error.code, gone: await isAccountGone(accountId, error) };
  }
}

/**
 * Cancels the refund `refundId` of the tenant of `db`, or settles it when the provider has it; null
 * when the tenant has no such refund. The caller has checked who asks, that the tenant is closed, and
 * the reason; `stillClosed` throws when the tenant was opened again, and is asked once more right before
 * the change, for the look at the provider takes its time. Throws `ProviderUnaskedError`.
 */
export async function cancelRefund(
  db: TenantDb,
  who: { staffId: string; requestId: string },
  input: { refundId: string; reason: string; withoutProvider: boolean },
  stillClosed: () => Promise<void>,
): Promise<CancelOutcome | null> {
  const { refundId, reason, withoutProvider } = input;
  const actor = { userId: null, staffId: who.staffId, requestId: who.requestId };
  const [refund, row, facts] = await db.read(async (tx) => {
    const found = await refundRow(tx, refundId);
    const payment = found && (await findPayment(tx, found.payment_id as string));
    return [found, payment, payment && (await factsOf(tx, payment))] as const;
  });
  if (refund === null || row === null || facts === null) return null;
  if (refund.state !== 'asked') return settledAs(refund);
  const paymentId = row.id as string;

  const answer = await askProvider(db, {
    accountId: row.account_id as string,
    sessionId: facts.sessionId,
  });
  let unasked = 'unasked' in answer ? answer.unasked : null;
  if ('look' in answer) {
    const { look } = answer;
    const own = { id: refundId, amountMinor: Number(refund.amount_minor) };
    // An answer about something else says nothing of this refund.
    if (mismatchOf(facts, look.snapshot) !== null) unasked = 'mismatch';
    else if (look.snapshot.refunds.some((seen) => isRefundOf(own, seen))) {
      const isKnownHere = paymentPurpose(row.purpose as string) !== undefined;
      if (isKnownHere) {
        await applySnapshot({
          commit: (change) => commitChange(db, change),
          ...{ actor, paymentId, look, event: null },
        });
        return settledAs(await db.read((tx) => refundRow(tx, refundId)));
      }
      if (await platformApi('admin').tenant_settles(db.tenantId)) {
        // Only the processes of the client app know what this payment is for: their job stores it now.
        // It leaves a refund out whose account was gone; the account answered just now.
        await commitChange(db, {
          actor,
          action: 'payments.refund_look',
          object: { kind: 'payment', id: paymentId },
          authorize: async () => {},
          validate: async () => {},
          apply: async (tx) => {
            await lockPayment(tx, paymentId);
            await tx.query(
              `update tenant.payment_refunds set error_code = null, updated_at = now()
                where tenant_id = $1::uuid and id = $2::uuid
                  and state = 'asked' and error_code = $3`,
              [tx.tenantId, refundId, ACCOUNT_CLOSED],
            );
            await enqueueJob(tx, PAYMENTS_REFUND_JOB, { refundId });
          },
          audit: (): Json => ({ refundId }),
          events: () => [{ topic: 'payments.refund_look', payload: { paymentId, refundId } }],
        });
        return { outcome: 'settling', state: 'asked', code: null };
      }
      unasked = CANNOT_SETTLE;
    }
  }
  if (unasked !== null && !withoutProvider) throw new ProviderUnaskedError(unasked);

  try {
    await commitChange<void>(db, {
      actor,
      action: 'payments.refund_cancelled',
      object: { kind: 'payment', id: paymentId },
      authorize: stillClosed,
      validate: async () => {},
      apply: async (tx) => {
        await lockPayment(tx, paymentId);
        const rows = await tx.query(
          `update tenant.payment_refunds
              set state = 'failed', error_code = $3, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid
              and state = 'asked' and provider_refund_id is null
            returning id`,
          [tx.tenantId, refundId, CANCELLED_BY_STAFF],
        );
        if (rows.length === 0) throw new SettledMeanwhile();
        // Whoever was to get this money still may be owed it, and only the tenant can see to that.
        const code = unasked === null ? 'refund_failed' : 'refund_unclear';
        await tellAdmins(tx, { paymentId, code, day: null });
        if ('unasked' in answer && answer.gone) return;
        const runAt = new Date(Date.now() + LOOK_AGAIN_MS);
        await enqueueJob(tx, PAYMENTS_REFUND_JOB, { refundId }, { runAt });
      },
      audit: (): Json => ({ refundId, reason, ...(unasked === null ? {} : { unasked }) }),
      events: () => [{ topic: 'payments.refund_cancelled', payload: { paymentId, refundId } }],
    });
  } catch (error) {
    if (!(error instanceof SettledMeanwhile)) throw error;
    return settledAs(await db.read((tx) => refundRow(tx, refundId)));
  }
  return { outcome: 'cancelled', state: 'failed', code: CANCELLED_BY_STAFF };
}
