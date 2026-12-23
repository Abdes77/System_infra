// One look at the provider becomes the state of a payment and the effect of its purpose, in one
// transaction (autobuild/SPEC.md Q45.905). The events of the provider (./events.ts) and the jobs
// that look again use this one function, so an event and a job at the same moment give one effect:
// both take the row's lock, and the second one finds the fact already there.
//
// Whether the tenant still has the feature is not asked: a running payment is worked off
// (Q45.909).
import type { Actor, Change, Json, Row, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { ErrorReporter } from '../middleware/report.ts';
import { mergeFacts, type PaymentFacts, type RefundFacts, stateOf } from './facts.ts';
import { paymentPurpose } from './purposes.ts';
import {
  lockPayment,
  type PaymentAlarmCode,
  paymentAlarm,
  paymentRow,
  reportPaymentAlarm,
} from './rows.ts';
import type { PaymentPurpose, PaymentRow, PaymentSnapshot, PaymentState } from './types.ts';

export interface ApplySnapshotInput {
  /** `(change) => commitChange(db, change)`, or `ctx.commit` of a job. */
  commit: <T>(change: Change<T>) => Promise<T>;
  actor: Actor;
  /** Found by the caller in its own tenant, on the account the snapshot was read from. */
  paymentId: string;
  snapshot: PaymentSnapshot;
  /** The event that caused the look; its id is stored with its effect. Null for a job. */
  event: { id: string; type: string } | null;
  /** Runs last in the transaction, with the row as it is then. */
  after?: (tx: TenantWriteTx, payment: PaymentRow) => Promise<void>;
  /** Where alarms go; default `reportError`. */
  report?: ErrorReporter;
}

export interface AppliedSnapshot {
  /** `already_done`: the event was worked off before, and nothing was written now. */
  result: 'changed' | 'no_change' | 'mismatch' | 'already_done';
  payment: PaymentRow;
}

/** Takes the change back when another process has worked the event off. */
class AlreadyDone extends Error {
  constructor(readonly payment: PaymentRow) {
    super('the event was worked off already');
  }
}

/** What can read: a transaction of either kind. */
export type Reads = Pick<TenantWriteTx, 'tenantId' | 'query'>;

/** The refunds of a payment, the oldest first. */
async function refundsOf(tx: Reads, paymentId: string): Promise<RefundFacts[]> {
  const rows = await tx.query<Row>(
    `select id, source, provider_refund_id, amount_minor, state, told_at is not null as told
       from tenant.payment_refunds
      where tenant_id = $1::uuid and payment_id = $2::uuid
      order by created_at, id`,
    [tx.tenantId, paymentId],
  );
  return rows.map((row) => ({
    id: row.id as string,
    source: row.source as RefundFacts['source'],
    providerRefundId: row.provider_refund_id as string | null,
    amountMinor: Number(row.amount_minor),
    state: row.state as RefundFacts['state'],
    told: row.told as boolean,
  }));
}

/** The facts of a payment as they are stored; `row` is its row, locked when they are to change. */
export const factsOf = async (tx: Reads, row: Row): Promise<PaymentFacts> => ({
  id: row.id as string,
  amountMinor: Number(row.amount_minor),
  currency: row.currency as string,
  sessionId: row.session_id as string | null,
  intentId: row.intent_id as string | null,
  paid: row.paid_at !== null,
  expired: row.expired_at !== null,
  refundedMinor: Number(row.refunded_minor),
  refunds: await refundsOf(tx, row.id as string),
  disputeCount: row.dispute_count as number,
  disputeState: row.dispute_state as PaymentFacts['disputeState'],
});

/** Stores the id of an event, once; false when it is there. */
async function insertEvent(
  tx: TenantWriteTx,
  paymentId: string,
  event: { id: string; type: string },
  outcome: string,
): Promise<boolean> {
  const rows = await tx.query(
    `insert into tenant.payment_events (tenant_id, event_id, payment_id, type, outcome)
     values ($1::uuid, $2, $3::uuid, $4, $5)
     on conflict (tenant_id, event_id) do nothing
     returning event_id`,
    [tx.tenantId, event.id, paymentId, event.type, outcome],
  );
  return rows.length > 0;
}

/** Stores the facts and that they were compared now; answers the row. */
async function storeFacts(tx: TenantWriteTx, f: PaymentFacts): Promise<PaymentRow> {
  const [row] = await tx.query<Row>(
    `update tenant.payments
        set session_id = $3, intent_id = $4,
            paid_at = case when $5::boolean then coalesce(paid_at, now()) end,
            expired_at = case when $6::boolean then coalesce(expired_at, now()) end,
            dispute_count = $7::int, dispute_state = $8, state = $9::text,
            refunded_minor = $10::bigint,
            email = case when $9::text = 'started' then email end,
            looked_at = now(), updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid
      returning *`,
    [
      tx.tenantId,
      f.id,
      f.sessionId,
      f.intentId,
      f.paid,
      f.expired,
      f.disputeCount,
      f.disputeState,
      stateOf(f),
      f.refundedMinor,
    ],
  );
  if (row === undefined) throw new Error('payments: the payment was not stored');
  return paymentRow(row);
}

type StoredRefund = RefundFacts & { id: string };

/** Stores the refunds that are new or changed; answers these, each with its id. */
async function storeRefunds(
  tx: TenantWriteTx,
  before: PaymentFacts,
  after: PaymentFacts,
): Promise<StoredRefund[]> {
  const stored: StoredRefund[] = [];
  for (const refund of after.refunds) {
    if (before.refunds.includes(refund)) continue;
    const { source, providerRefundId, amountMinor, state, told } = refund;
    const id = refund.id ?? newId();
    if (refund.id === null) {
      await tx.query(
        `insert into tenant.payment_refunds
           (tenant_id, id, payment_id, source, amount_minor, state, provider_refund_id, told_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5::bigint, $6, $7,
                 case when $8::boolean then now() end)`,
        [tx.tenantId, id, after.id, source, amountMinor, state, providerRefundId, told],
      );
    } else {
      await tx.query(
        `update tenant.payment_refunds
            set state = $3, provider_refund_id = $4, updated_at = now(),
                told_at = case when $5::boolean then coalesce(told_at, now()) end
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, state, providerRefundId, told],
      );
    }
    stored.push({ ...refund, id });
  }
  return stored;
}

/** The purpose of a payment whose handler has to run; without it nothing may be stored. */
export function purposeOf(payment: PaymentRow): PaymentPurpose {
  const purpose = paymentPurpose(payment.purpose);
  if (purpose === undefined) {
    throw new Error(`payments: the purpose "${payment.purpose}" is not known in this process`);
  }
  return purpose;
}

interface Applied {
  tenantId: string;
  payment: PaymentRow;
  from: PaymentState;
  outcome: 'changed' | 'no_change' | 'mismatch';
  /** Those that are new. */
  alarms: PaymentAlarmCode[];
  topics: string[];
  /** The refunds that are new or changed. */
  refunds: StoredRefund[];
  /** Those of them that succeeded just now. */
  refunded: StoredRefund[];
}

/**
 * Merges `snapshot`, read from the provider just now, into the payment and calls the handler of its
 * purpose for what became true: the id of the event, the state and the effect are stored together
 * or not at all. Any failure, that of the handler or an unknown purpose too, reaches the caller,
 * and nothing is stored.
 */
export async function applySnapshot(input: ApplySnapshotInput): Promise<AppliedSnapshot> {
  const { commit, actor, paymentId, snapshot, event, after } = input;

  const apply = async (tx: TenantWriteTx): Promise<Applied> => {
    const row = await lockPayment(tx, paymentId);
    const before = await factsOf(tx, row);
    const { facts, outcome, alarms, became } = mergeFacts(before, snapshot);
    if (event !== null && !(await insertEvent(tx, paymentId, event, outcome))) {
      throw new AlreadyDone(paymentRow(row));
    }
    const payment = await storeFacts(tx, facts);
    const refunds = await storeRefunds(tx, before, facts);
    const refunded = refunds.filter((r) =>
      became.refunded.some((told) => told.providerRefundId === r.providerRefundId),
    );
    const newAlarms: PaymentAlarmCode[] = [];
    for (const code of alarms) {
      const isNew = await paymentAlarm(tx, paymentId, code);
      // A mismatch is found again by every look; what is wrong with a refund happens once each time.
      if (isNew || outcome !== 'mismatch') newAlarms.push(code);
    }
    if (became.paid) await purposeOf(payment).paid(tx, payment);
    if (became.expired) await purposeOf(payment).expired(tx, payment);
    for (const refund of refunded) {
      await purposeOf(payment).refunded(tx, payment, refund.amountMinor);
    }
    await after?.(tx, payment);
    const topics = (['paid', 'expired', 'disputed'] as const)
      .filter((fact) => became[fact])
      .map((fact) => `payments.${fact}`);
    return {
      tenantId: tx.tenantId,
      payment,
      from: stateOf(before),
      outcome,
      alarms: newAlarms,
      topics: topics.length + refunded.length > 0 ? topics : ['payments.checked'],
      refunds,
      refunded,
    };
  };

  let applied: Applied;
  try {
    applied = await commit<Applied>({
      actor,
      action: 'payments.event',
      object: { kind: 'payment', id: paymentId },
      // Nobody asks for this: the provider said it, and the caller found the payment in the tenant
      // of the account.
      authorize: async () => {},
      validate: async () => {},
      apply,
      audit: ({ payment, from, outcome, refunds }): Json => ({
        eventId: event?.id ?? null,
        referenceId: payment.referenceId,
        from,
        to: payment.state,
        outcome,
        ...(refunds.length === 0
          ? {}
          : {
              refunds: refunds.map(({ id, amountMinor, state }) => ({
                refundId: id,
                amountMinor,
                state,
              })),
            }),
      }),
      events: ({ payment, topics, refunded }) => {
        const { purpose, referenceId, amountMinor, currency } = payment;
        const payload = { paymentId, purpose, referenceId, amountMinor, currency };
        return [
          ...topics.map((topic) => ({ topic, payload })),
          ...refunded.map((r) => ({
            topic: 'payments.refunded',
            payload: { ...payload, refundId: r.id, refundMinor: r.amountMinor },
          })),
        ];
      },
    });
  } catch (error) {
    if (error instanceof AlreadyDone) return { result: 'already_done', payment: error.payment };
    throw error;
  }
  const { tenantId, payment, outcome, alarms } = applied;
  for (const code of alarms) {
    const { requestId } = actor;
    await reportPaymentAlarm({ tenantId, paymentId, code, requestId }, input.report);
  }
  return { result: outcome, payment };
}
