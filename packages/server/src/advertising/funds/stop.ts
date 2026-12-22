/** The end of collection (track TADY, contract section 11). */
import type { OutboxEvent, TenantWriteTx } from '@erp/db';
import { lockFunding, saveFunding } from './book.ts';
import { unpaidCharges } from './charges.ts';
import { markVoid } from './invoice.ts';

/** Days until what is left is paid back: at once as far as spending allows, or by itself. */
export type RefundDays = 7 | 30;

export const inDays = (now: Date, days: RefundDays): Date =>
  new Date(now.getTime() + days * 86_400_000);

/**
 * The one way in which collection ends: no renewal, no budget in force, every unpaid charge void,
 * and the rest is due back after `days`, or earlier when it was already. The caller settles the
 * voids with Stripe after the commit and writes the events.
 */
export async function windDown(
  tx: TenantWriteTx,
  now: Date,
  days: RefundDays,
): Promise<OutboxEvent[]> {
  const { stoppedAt, refundAfter } = await lockFunding(tx);
  const due = inDays(now, days);
  await saveFunding(tx, {
    renew: false,
    budgetMinor: null,
    wantedMinor: null,
    nextBudgetMinor: null,
    nextFrom: null,
    stoppedAt: stoppedAt ?? now,
    refundAfter: refundAfter !== null && refundAfter < due ? refundAfter : due,
  });
  for (const { id } of await unpaidCharges(tx)) await markVoid(tx, id, now);
  return [{ topic: 'advertising.funds.lowered', payload: { cause: 'ended' } }];
}
