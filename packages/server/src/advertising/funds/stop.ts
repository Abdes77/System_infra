/** The end of collection (track TADY, Q41.519, contract section 11). */
import type { Actor, OutboxEvent, TenantDb, TenantWriteTx } from '@erp/db';
import { DAY_MS } from './amounts.ts';
import { lockFunding, saveFunding } from './book.ts';
import { unpaidCharges } from './charges.ts';
import { changeFunds, type FundsDeps, nowOf } from './deps.ts';
import { markVoid } from './invoice.ts';
import { settleVoids } from './set-budget.ts';

/** Days until what is left is paid back: at once as far as spending allows, or by itself. */
export type RefundDays = 7 | 30;

export const inDays = (now: Date, days: RefundDays): Date =>
  new Date(now.getTime() + days * DAY_MS);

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

/**
 * A person ends collection; also with the feature key off. What is left goes back by itself after
 * 30 days, or after 7 with `refundNow`; a second stop can only bring that day forward. Collection
 * has ended once this is committed: when Stripe is silent the void stays unsettled, as after
 * `setBudget`, and the job settles it.
 */
export async function stopFunds(
  db: TenantDb,
  actor: Actor,
  { refundNow }: { refundNow: boolean },
  deps: FundsDeps = {},
): Promise<void> {
  await changeFunds(db, actor, {
    action: 'advertising.funds.stopped',
    apply: (tx) => windDown(tx, nowOf(deps), refundNow ? 7 : 30),
    audit: () => ({ refundNow }),
    events: (events) => events,
  });
  await deps.at?.('void_marked');
  await settleVoids(db, deps);
}
