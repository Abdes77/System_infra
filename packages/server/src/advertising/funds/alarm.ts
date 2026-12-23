/**
 * What staff must look at (track TADY, contract section 5): a code and ids, never an amount or a
 * name. Until somebody listens it goes to the error log.
 */
export type FundsAlarmCode =
  | 'invoice_mismatch'
  | 'paid_without_money'
  | 'refund_failed'
  | 'dispute'
  | 'fee_missing'
  | 'share_open';

export interface FundsAlarm {
  code: FundsAlarmCode;
  /** Null when Stripe's customer leads to no single tenant. */
  tenantId: string | null;
  chargeId?: string;
  invoiceId?: string;
  refundId?: string;
  disputeId?: string;
}

type Listener = (alarm: FundsAlarm) => void | Promise<void>;
let listener: Listener | null = null;

const log = (alarm: FundsAlarm): void => console.error('advertising.funds.alarm', alarm);

/** The one listener of the process; null: back to the error log. */
export function setFundsAlarm(next: Listener | null): void {
  listener = next;
}

/** Raises an alarm, after the commit it belongs to. Never throws: one its listener loses is logged. */
export async function fundsAlarm(alarm: FundsAlarm): Promise<void> {
  if (!listener) return log(alarm);
  try {
    await listener(alarm);
  } catch {
    // The listener's error may hold anything, so only the alarm is written.
    log(alarm);
  }
}
