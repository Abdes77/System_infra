// Accepting a sum that differs (autobuild/SPEC.md Q45.912): money came in that is not our sum, and a
// member decides that it counts as paid. From then on the payment is one like any other, and the
// `paid` of its purpose runs in the same transaction.
//
// The payment is compared with the provider first, so that money that was given back or is disputed
// there is not accepted when the event of it was lost. Money in another currency is never accepted:
// it is paid back, and no sale is recorded with it.
//
// The caller's own procedure offers this and checks the grant `customize` and the sign-in
// (./access.ts, `assertMoneyActor`), as for `refundPayment`. Neither the tenant's feature nor its
// billing stage is asked (Q45.909).
import { type Actor, claimCommand, commitChange, type Row, type TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { assertMember } from './access.ts';
import { factsOf, purposeOf } from './apply.ts';
import { stateOf } from './facts.ts';
import { isId } from './prepare.ts';
import { findPayment, lookFirst, memberProvider, refused } from './refunds.ts';
import { lockPayment, paymentRow } from './rows.ts';
import type { AcceptPayment, PaymentRow } from './types.ts';

/** The command accepted this payment before; takes the change back, which has nothing to write. */
class AcceptedBefore extends Error {
  constructor(readonly payment: PaymentRow) {
    super('the payment was accepted by this command already');
  }
}

/** It began to differ after it was read, and was not compared. */
class NotCompared extends Error {
  constructor() {
    super('the payment was not compared with the provider');
  }
}

/** The decision, under the payment's lock. `compared`: the provider was asked just before. */
function accept(
  db: TenantDb,
  actor: Actor,
  { paymentId, commandId }: { paymentId: string; commandId: string },
  compared: boolean,
): Promise<PaymentRow> {
  const action = 'payments.accept';
  const object = { kind: 'payment', id: paymentId };
  return commitChange<PaymentRow>(db, {
    actor,
    action,
    object,
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const row = await lockPayment(tx, paymentId);
      const now = paymentRow(row);
      if ((await claimCommand(tx, { commandId, actor, action, object })).replay) {
        throw new AcceptedBefore(now);
      }
      if (now.state !== 'differs') throw refused('payment', 'payment_not_differs');
      if (!compared) throw new NotCompared();
      if (now.receivedCurrency !== now.currency) {
        throw refused('payment', 'payment_other_currency');
      }
      // The bank decides about this money, or has taken it back.
      if (now.dispute === 'open' || now.dispute === 'lost') {
        throw refused('payment', 'payment_disputed');
      }
      const facts = await factsOf(tx, row);
      if (facts.refunds.some((r) => r.state === 'asked')) {
        throw refused('payment', 'refund_under_way');
      }
      const [stored] = await tx.query<Row>(
        `update tenant.payments set paid_at = now(), state = $3, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning *`,
        [tx.tenantId, paymentId, stateOf({ ...facts, paid: true })],
      );
      if (stored === undefined) throw new Error('payments: the payment was not stored');
      const payment = paymentRow(stored);
      await purposeOf(payment).paid(tx, payment);
      return payment;
    },
    // A member decided this, so it says about what.
    audit: ({ referenceId, state, amountMinor, receivedMinor, currency }) => ({
      ...{ referenceId, from: 'differs', to: state },
      ...{ amountMinor, receivedMinor, currency },
    }),
    events: ({ purpose, referenceId }) => [
      { topic: 'payments.paid', payload: { paymentId, purpose, referenceId } },
    ],
  });
}

/**
 * Accepts what came in for a payment that `differs`. The same command by the same person answers the
 * payment as it is, for as long as commands are kept (`COMMAND_LOG_DAYS`). Another tenant's payment
 * is a `NotFoundError`, an actor who is no member or is in a support session a `ForbiddenError`.
 * Else a `ValidationError`: path `commandId`: `invalid_id`, `key_reused`; path `payment`:
 *
 * - `payment_not_differs`: nothing came in, or it is paid or given back already
 * - `payment_other_currency`: it can only be given back
 * - `payment_disputed`: the bank asks for the money, or took it
 * - `refund_under_way`: it is on its way back
 * - `account_closed`, `payments_not_configured`, `payments_provider_unavailable`,
 *   `payment_not_checked`: the provider could not be asked, or did not show this payment
 */
export const acceptPayment: AcceptPayment = async (db, actor, input) => {
  assertMember(actor);
  const { paymentId, commandId } = input;
  if (!isId(paymentId)) throw new NotFoundError();
  if (!isId(commandId)) throw refused('commandId', 'invalid_id');
  const row = await db.read((tx) => findPayment(tx, paymentId));
  if (row === null) throw new NotFoundError();

  const compare = async (): Promise<void> => {
    const now = await db.read((tx) => findPayment(tx, paymentId));
    const sessionId = (now?.session_id ?? null) as string | null;
    if (sessionId === null) throw refused('payment', 'payment_not_differs');
    const of = { id: paymentId, accountId: row.account_id as string, sessionId };
    await lookFirst(db, actor, memberProvider(), of, 'payment_not_checked');
  };
  const differs = row.state === 'differs';
  if (differs) await compare();
  try {
    try {
      return await accept(db, actor, input, differs);
    } catch (error) {
      if (!(error instanceof NotCompared)) throw error;
      await compare();
      return await accept(db, actor, input, true);
    }
  } catch (error) {
    if (!(error instanceof AcceptedBefore)) throw error;
    return error.payment;
  }
};
