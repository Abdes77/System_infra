// One look at the provider becomes the state of a payment and the effect of its purpose, in one
// transaction (autobuild/SPEC.md Q45.905). The events of the provider (./events.ts) and the jobs
// that look again use this one function, so an event and a job at the same moment give one effect:
// both take the row's lock, and the second one finds the fact already there.
//
// A look knows when it began (`readLook`), because one that began earlier may be stored later: a
// dispute can go back and counts from the latest look only. For what was given back the lists of
// refunds themselves say which is the later one (./facts.ts). Its beginning is the database's own
// time from before the provider was asked, kept as text with its microseconds.
//
// What the provider caused leaves ids and codes in the audit row and the events, and no sum: nobody
// can erase them. Whether the tenant still has the feature is not asked: a running payment is
// worked off (Q45.909).
import type { Actor, Change, Json, Row, TenantDb, TenantWriteTx } from '@erp/db';
import type { ErrorReporter } from '../middleware/report.ts';
import { mergeFacts, type PaymentFacts, type RefundFacts, stateOf } from './facts.ts';
import { type AdminNoticeCode, tellAdmins } from './notices.ts';
import type { PaymentProvider } from './provider/index.ts';
import { paymentPurpose } from './purposes.ts';
import {
  lockPayment,
  type PaymentAlarmCode,
  paymentAlarm,
  paymentRow,
  reportPaymentAlarm,
} from './rows.ts';
import type { PaymentPurpose, PaymentRow, PaymentSnapshot, PaymentState } from './types.ts';

/** What the provider says of a payment, and since when that is at least true. */
export interface PaymentLook {
  /** `clock_timestamp()` of the tenant's database before the provider was asked. */
  began: string;
  snapshot: PaymentSnapshot;
}

/** Looks at a payment. Every snapshot that is stored comes from here, so each has its beginning. */
export async function readLook(
  db: TenantDb,
  provider: PaymentProvider,
  of: { accountId: string; sessionId: string },
): Promise<PaymentLook> {
  const [now] = await db.read((tx) =>
    tx.query<{ began: string }>('select clock_timestamp()::text as began'),
  );
  if (now === undefined) throw new Error('payments: the database told no time');
  return { began: now.began, snapshot: await provider.readPayment(of) };
}

export interface ApplySnapshotInput {
  /** `(change) => commitChange(db, change)`, or `ctx.commit` of a job. */
  commit: <T>(change: Change<T>) => Promise<T>;
  actor: Actor;
  /** Found by the caller in its own tenant, on the account the look was made on. */
  paymentId: string;
  look: PaymentLook;
  /** The event that caused the look; its id is stored with its effect. Null for a job. */
  event: { id: string; type: string } | null;
  /** One of our refunds whose caller waits for the outcome: the admins are not told that it failed. */
  awaited?: string;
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

/** Our refunds of a payment, the oldest first. */
async function refundsOf(tx: Reads, paymentId: string): Promise<RefundFacts[]> {
  const rows = await tx.query<Row>(
    `select id, provider_refund_id, amount_minor, state
       from tenant.payment_refunds
      where tenant_id = $1::uuid and payment_id = $2::uuid
      order by created_at, id`,
    [tx.tenantId, paymentId],
  );
  return rows.map((row) => ({
    id: row.id as string,
    providerRefundId: row.provider_refund_id as string | null,
    amountMinor: Number(row.amount_minor),
    state: row.state as RefundFacts['state'],
  }));
}

/** The facts of a payment as they are stored; `row` is its row, locked when they are to change. */
export const factsOf = async (tx: Reads, row: Row): Promise<PaymentFacts> => ({
  id: row.id as string,
  amountMinor: Number(row.amount_minor),
  currency: row.currency as string,
  sessionId: row.session_id as string | null,
  intentId: row.intent_id as string | null,
  receivedMinor: Number(row.received_minor),
  receivedCurrency: row.received_currency as string | null,
  paid: row.paid_at !== null,
  waiting: row.waiting_at !== null,
  expired: row.expired_at !== null,
  refundedMinor: Number(row.refunded_minor),
  refundPending: row.refund_pending as boolean,
  refundsListed: row.refunds_listed as number,
  refundsFailed: row.refunds_failed as number,
  refunds: await refundsOf(tx, row.id as string),
  dispute: row.dispute as PaymentFacts['dispute'],
});

/**
 * Whether a look began later than the last one whose facts were merged into the locked payment. A
 * stored time ahead of the clock is that of a clock that was set back since, and counts as old.
 */
async function isLatest(tx: TenantWriteTx, paymentId: string, began: string): Promise<boolean> {
  const [row] = await tx.query<{ latest: boolean }>(
    `select merged_look_at is null or merged_look_at < $3::timestamptz
              or merged_look_at > clock_timestamp() as latest
       from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, paymentId, began],
  );
  return row?.latest === true;
}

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

/**
 * Stores the facts and that a look was tried now; answers the row. `began`: the beginning of the
 * look they come from when it is the latest one; null leaves the time that is stored. `refunded_at`
 * goes by the number of refunds: the sum need not rise with a new one when another failed.
 */
async function storeFacts(
  tx: TenantWriteTx,
  f: PaymentFacts,
  began: string | null,
): Promise<PaymentRow> {
  const [row] = await tx.query<Row>(
    `update tenant.payments
        set session_id = $3, intent_id = $4,
            received_minor = $5::bigint, received_currency = $6,
            paid_at = case when $7::boolean then coalesce(paid_at, now()) end,
            waiting_at = case when $8::boolean then coalesce(waiting_at, now()) end,
            expired_at = case when $9::boolean then coalesce(expired_at, now()) end,
            refunded_minor = $10::bigint, dispute = $11, state = $12::text,
            refunded_at = case when $15::int > refunds_listed and $10::bigint > 0 then now()
                               else refunded_at end,
            refund_pending = $14::boolean, refunds_listed = $15::int, refunds_failed = $16::int,
            email = case when $12::text = 'started' then email end,
            merged_look_at = coalesce($13::timestamptz, merged_look_at),
            looked_at = now(), updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid
      returning *`,
    [
      ...[tx.tenantId, f.id, f.sessionId, f.intentId, f.receivedMinor, f.receivedCurrency],
      ...[f.paid, f.waiting, f.expired, f.refundedMinor, f.dispute, stateOf(f), began],
      ...[f.refundPending, f.refundsListed, f.refundsFailed],
    ],
  );
  if (row === undefined) throw new Error('payments: the payment was not stored');
  return paymentRow(row);
}

/** Stores what became of our refunds; answers those that changed. */
async function storeRefunds(
  tx: TenantWriteTx,
  before: PaymentFacts,
  after: PaymentFacts,
): Promise<RefundFacts[]> {
  const changed = after.refunds.filter((refund) => !before.refunds.includes(refund));
  for (const { id, state, providerRefundId } of changed) {
    // The reason of the state before is over with it.
    await tx.query(
      `update tenant.payment_refunds
          set state = $3, provider_refund_id = $4, updated_at = now(),
              error_code = case when state = $3 then error_code end
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id, state, providerRefundId],
    );
  }
  return changed;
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
  /** The dispute is another one than before. */
  disputed: boolean;
  /** Those of ours that changed. */
  refunds: RefundFacts[];
}

/** The ids by which a payment is known in an event of the outbox. */
const idsOf = ({ id, purpose, referenceId }: PaymentRow) => ({
  paymentId: id,
  purpose,
  referenceId,
});

/** What the admins are told of a dispute. */
const DISPUTE_NOTICE = {
  open: 'dispute_open',
  won: 'dispute_won',
  lost: 'dispute_lost',
} satisfies Record<string, AdminNoticeCode>;

/**
 * Merges a look into the payment and calls the handler of its purpose for what became true: the id
 * of the event, the state, the effect and the notice to the admins are stored together or not at
 * all. Any failure, that of the handler or an unknown purpose too, reaches the caller, and nothing
 * is stored.
 */
export async function applySnapshot(input: ApplySnapshotInput): Promise<AppliedSnapshot> {
  const { commit, actor, paymentId, look, event, after } = input;

  const apply = async (tx: TenantWriteTx): Promise<Applied> => {
    const row = await lockPayment(tx, paymentId);
    const before = await factsOf(tx, row);
    const latest = await isLatest(tx, paymentId, look.began);
    const merged = mergeFacts(before, look.snapshot, latest);
    const { facts, outcome, alarms, became, answerBy } = merged;
    if (event !== null && !(await insertEvent(tx, paymentId, event, outcome))) {
      throw new AlreadyDone(paymentRow(row));
    }
    // A look about something else learned nothing, and must not make an earlier one an old one.
    const began = latest && outcome !== 'mismatch' ? look.began : null;
    const payment = await storeFacts(tx, facts, began);
    const refunds = await storeRefunds(tx, before, facts);
    const newAlarms: PaymentAlarmCode[] = [];
    // Every later look finds the same again; it is told once, and again when more money left.
    const again = alarms.includes(row.alarm_code as PaymentAlarmCode) && became.refunded === 0;
    for (const code of again ? [] : alarms) {
      await paymentAlarm(tx, paymentId, code);
      newAlarms.push(code);
    }
    const moves = (['paid', 'differs', 'waiting', 'expired'] as const).filter((m) => became[m]);
    for (const move of moves) await purposeOf(payment)[move](tx, payment);
    if (became.refunded !== 0) await purposeOf(payment).refunded(tx, payment, became.refunded);
    if (became.differs) await tellAdmins(tx, { paymentId, code: 'differs', day: null });
    // One that was refused here before only got its id there: that was told then.
    const failedBefore = before.refunds.filter((r) => r.state === 'failed').map((r) => r.id);
    const unheard = refunds.some(
      ({ id, state }) => state === 'failed' && id !== input.awaited && !failedBefore.includes(id),
    );
    if (became.refunded < 0 || unheard) {
      await tellAdmins(tx, { paymentId, code: 'refund_failed', day: null });
    }
    if (became.disputed && payment.dispute !== null) {
      await purposeOf(payment).disputed(tx, payment);
      // The last day of an open one, in UTC as every time.
      const day = answerBy?.toISOString().slice(0, 10) ?? null;
      await tellAdmins(tx, { paymentId, code: DISPUTE_NOTICE[payment.dispute], day });
    }
    await after?.(tx, payment);
    const topics = moves.map((move) => `payments.${move}`);
    if (became.disputed) topics.push('payments.disputed');
    if (became.refunded > 0) topics.push('payments.refunded');
    if (became.refunded < 0) topics.push('payments.refund_failed');
    return {
      tenantId: tx.tenantId,
      payment,
      from: stateOf(before),
      outcome,
      alarms: newAlarms,
      topics: topics.length > 0 ? topics : ['payments.checked'],
      disputed: became.disputed,
      refunds,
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
      audit: ({ payment, from, outcome, disputed, refunds }): Json => ({
        eventId: event?.id ?? null,
        referenceId: payment.referenceId,
        from,
        to: payment.state,
        outcome,
        ...(disputed ? { dispute: payment.dispute } : {}),
        ...(refunds.length === 0
          ? {}
          : { refunds: refunds.map(({ id, state }) => ({ refundId: id, state })) }),
      }),
      events: ({ payment, topics }) => {
        const payload = idsOf(payment);
        return topics.map((topic) => ({
          topic,
          payload:
            topic === 'payments.disputed' ? { ...payload, dispute: payment.dispute } : payload,
        }));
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

/**
 * Notes an event that is about a payment of ours and says nothing the table of Q45.905 knows: its id
 * is stored, and nothing changes.
 */
export async function noteEvent(input: {
  commit: ApplySnapshotInput['commit'];
  actor: Actor;
  paymentId: string;
  event: { id: string; type: string };
}): Promise<void> {
  const { commit, actor, paymentId, event } = input;
  try {
    await commit<PaymentRow>({
      actor,
      action: 'payments.event',
      object: { kind: 'payment', id: paymentId },
      // As above: the provider said it of a payment of this tenant.
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const payment = paymentRow(await lockPayment(tx, paymentId));
        if (!(await insertEvent(tx, paymentId, event, 'no_change'))) throw new AlreadyDone(payment);
        return payment;
      },
      audit: ({ referenceId, state }) => ({
        eventId: event.id,
        referenceId,
        from: state,
        to: state,
        outcome: 'noted',
      }),
      events: (payment) => [{ topic: 'payments.noted', payload: idsOf(payment) }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyDone)) throw error;
  }
}
