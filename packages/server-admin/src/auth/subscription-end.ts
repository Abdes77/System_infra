// Whether a workspace's subscription is over or set to end, so that staff can tell it from a paying one
// (review E3 of 24 December 2026): the state and the stage of both are `active` and `ok`. Only the auth
// folders may name the `auth` tables; a subscription's `reference_id` is the tenant id. Read from our own
// rows, which the events of Stripe keep; Stripe is not asked.
import type { SubscriptionEnd } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';

/** As `SEATED_STATUSES` of the client server: the statuses of a subscription that is current. */
const CURRENT: ReadonlySet<string> = new Set(['active', 'trialing', 'past_due']);

const latest = (times: (Date | null)[]): string | null => {
  const known = times.flatMap((time) => (time ? [time.getTime()] : []));
  return known.length > 0 ? new Date(Math.max(...known)).toISOString() : null;
};

/**
 * `ended` false: every current subscription is cancelled to the end of its period, `at` is the last of
 * these. `ended` true: all are cancelled and over, `at` is when the last one was. Undefined: one goes on,
 * one is `unpaid` and still at Stripe, or there never was one (one whose first payment never came does
 * not count, as in rule 3 of `billing_state`).
 */
export async function subscriptionEnd(tenantId: string): Promise<SubscriptionEnd | undefined> {
  const rows = await authDb('admin').query<{
    status: string;
    ends: boolean;
    period_end: Date | null;
    over_at: Date | null;
  }>(
    `select s.status, coalesce(s.cancel_at_period_end, false) as ends, s.period_end,
            coalesce(s.ended_at, s.canceled_at) as over_at
       from auth.subscription s
      where s.reference_id = $1::uuid
        and s.status not in ('incomplete', 'incomplete_expired', 'paused')`,
    [tenantId],
  );
  const current = rows.filter((row) => CURRENT.has(row.status));
  if (current.length > 0) {
    if (!current.every((row) => row.ends && row.period_end)) return undefined;
    return { ended: false, at: latest(current.map((row) => row.period_end)) };
  }
  if (rows.length === 0 || rows.some((row) => row.status !== 'canceled')) return undefined;
  return { ended: true, at: latest(rows.map((row) => row.over_at)) };
}
