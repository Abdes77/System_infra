// The row of a payment (`tenant.payments`, 4531) in code, its lock and its alarms.
import type { Row, TenantWriteTx } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import type { DisputeState, PaymentRow, PaymentState } from './types.ts';

/** A database row of `tenant.payments` as callers see it. */
export function paymentRow(row: Row): PaymentRow {
  return {
    id: row.id as string,
    purpose: row.purpose as string,
    referenceId: row.reference_id as string,
    // `bigint` arrives as text; the table keeps all three within the whole numbers.
    amountMinor: Number(row.amount_minor),
    currency: row.currency as string,
    state: row.state as PaymentState,
    dispute: row.dispute as DisputeState | null,
    receivedMinor: Number(row.received_minor),
    receivedCurrency: row.received_currency as string | null,
    refundedMinor: Number(row.refunded_minor),
    accountId: row.account_id as string,
    createdAt: row.created_at as Date,
    paidAt: row.paid_at as Date | null,
  };
}

/**
 * The row of a payment under its lock. `for no key update`, never `for update`: an event or a
 * refund inserted meanwhile takes a key-share lock on the payment and must not wait (4531).
 */
export async function lockPayment(tx: TenantWriteTx, paymentId: string): Promise<Row> {
  const [row] = await tx.query(
    `select * from tenant.payments
      where tenant_id = $1::uuid and id = $2::uuid
        for no key update`,
    [tx.tenantId, paymentId],
  );
  if (row === undefined) throw new Error('payments: no such payment');
  return row;
}

/**
 * Nothing came in and it has not ended: looks go on, and the time or the end of the account may end
 * it. In SQL as the predicate of `payments_look_idx` (4531) has it.
 */
export const isOpenState = (state: unknown): boolean => state === 'started' || state === 'waiting';
export const OPEN_STATES = `state in ('started', 'waiting')`;

// ---- the end of the page ----

/**
 * When the page at the provider ends: 35 minutes after the pay address stops making one. The
 * provider wants at least 30, also for a page made in the last minute. Always of the stored row,
 * because the request for the page must be the same every time.
 */
export const pageEnd = (payUntil: Date): Date => new Date(payUntil.getTime() + 35 * 60_000);

// ---- alarms ----

/** What an operator has to look at; stored as `alarm_code` of the payment. */
export type PaymentAlarmCode =
  | 'session_mismatch'
  | 'session_refused'
  /** Money came in, and a later look shows another sum for the same page. */
  | 'amount_mismatch'
  | 'payment_stuck'
  /** The provider holds two refunds for one of ours: money left twice. */
  | 'refund_double'
  /** More was given back than came in. */
  | 'refund_excess'
  /** A bank returned a refund that had succeeded. */
  | 'refund_returned'
  /** For 7 days nobody could find out whether a refund was made; it is not tried any more. */
  | 'refund_stuck';

/**
 * Sets the alarm of a payment in the transaction; false when it has this one already. After the
 * commit the caller tells the operators of a new one (`reportPaymentAlarm`).
 */
export async function paymentAlarm(
  tx: TenantWriteTx,
  paymentId: string,
  code: PaymentAlarmCode,
): Promise<boolean> {
  const rows = await tx.query(
    `update tenant.payments set alarm_code = $3, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and alarm_code is distinct from $3
      returning id`,
    [tx.tenantId, paymentId, code],
  );
  return rows.length > 0;
}

/**
 * Tells the platform's operators of an alarm: ids and the code, nothing else. The
 * server log names the payment, because `reportError` sends nothing without `SENTRY_DSN`. An
 * alarm that cannot be sent fails nothing; one of the row stands there, committed before.
 */
export async function reportPaymentAlarm(
  alarm: {
    tenantId: string;
    paymentId: string;
    /** `mail_not_configured`, `no_admin`: the admins could not be told (./notices.ts). */
    code: PaymentAlarmCode | 'mail_not_configured' | 'no_admin';
    requestId: string;
  },
  report: ErrorReporter = reportError,
): Promise<void> {
  const { tenantId, paymentId, code, requestId } = alarm;
  console.error(`payments: ${code} ${JSON.stringify({ tenantId, paymentId, requestId })}`);
  try {
    await report(new Error(`payments: ${code}`), { requestId });
  } catch (failure) {
    console.error('payments: the alarm could not be sent', scrubError(failure));
  }
}
