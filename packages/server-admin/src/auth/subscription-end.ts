// Whether a workspace's subscription is over or set to end, and until when its data is kept, so that staff
// can tell it from a paying one (review E3 of 24 December 2026): the state and the stage of both are
// `active` and `ok` until access ends. Every day comes from `platform_api.workspace_end` (migration 5990), the
// one place that decides who is gone and since when; nothing is counted here and Stripe is not asked.
import type { KeptData, Overrides, SubscriptionEnd } from '@erp/api-contract-admin';
import { authDb, platformApi, type SqlRunner, type WorkspaceEnd } from '@erp/db';
import { takingBackOwed } from '../lifecycle/closing.ts';
import { NOTICE_LEAD_MS } from '../lifecycle/delete.ts';
import { autoDeleteOnSql, phaseBegunSql, switchedOffSql } from '../lifecycle/operations.ts';

const iso = (time: Date | null): string | null => time?.toISOString() ?? null;

/**
 * What the columns of `workspace_end` say of the subscription; undefined when it goes on or there never was
 * one, and when a debt decides and nobody asked for an end (`endOf` adds that one when it is over). `ended` only when no debt decides: with the last
 * paid day, or with null when none is known. While it is false `at` is the planned last day, and null when
 * every subscription is over but a debt decides.
 */
export function subscriptionOf(end: WorkspaceEnd): SubscriptionEnd | undefined {
  const ended = end.endedAt !== null || end.dayUnknown;
  if (!ended && end.endsAt === null && !end.cancelled) return undefined;
  return {
    ended,
    at: iso(ended ? end.endedAt : end.endsAt),
    cancelled: end.cancelled,
    ...(end.openUntil ? { openUntil: end.openUntil.toISOString() } : {}),
    ...(end.ownUntil ? { ownUntil: end.ownUntil.toISOString() } : {}),
    ...(end.held ? { held: true } : {}),
  };
}

/**
 * How long the data of a closed or ended workspace is kept, and the deletion that waits. Undefined while a deletion
 * that runs has removed some of it, on whatever day: it may wait for hours in its last phases. The mark of its line
 * alone removed nothing. After one that failed with some of it removed `until` is null, for the data is not kept
 * whole any more; the day of the next one (`pending`) stands all the same.
 */
async function keptOf(tenantId: string, end: WorkspaceEnd): Promise<KeptData | undefined> {
  // Not one its switch holds, and not one that waits for refunds or money: its next look is no day of a
  // deletion. An automatic one never runs before the day of its tenant, whatever it was made for. Nor
  // sooner than 7 days after its notice: while nobody was told, a day less than 7 days away cannot hold.
  const [row] = await authDb('admin').query<{
    pending: Date | null;
    auto_delete: boolean;
    begun: boolean;
    failed: boolean;
  }>(
    `select ${autoDeleteOnSql('$1::uuid')} as auto_delete,
            exists (select 1 from platform.tenant_operations o
                     where o.tenant_id = $1::uuid and o.kind = 'delete' and o.state = 'running'
                       and (o.cursor->>'filesRemoved' is not null or ${phaseBegunSql('o')})) as begun,
            exists (select 1 from platform.tenant_operations o
                     where o.tenant_id = $1::uuid and o.kind = 'delete' and o.state = 'failed'
                       and (o.cursor->>'filesRemoved' is not null or ${phaseBegunSql('o')})) as failed,
            (select case when o.requested_by is not null then o.not_before
                         when o.notice_sent_at is not null or d.day >= now() + d.lead
                         then greatest(d.day, o.notice_sent_at + d.lead) end
               from platform.tenant_operations o
              cross join lateral (select greatest(o.not_before, $2::timestamptz) as day,
                                         make_interval(secs => ${NOTICE_LEAD_MS / 1000}) as lead) d
              where o.tenant_id = $1::uuid and o.kind = 'delete' and o.state = 'queued'
                and not ${switchedOffSql('o')} and not coalesce(o.progress ? 'waitingFor', false)
              limit 1) as pending`,
    [tenantId, iso(end.deleteAt)],
  );
  if (row?.begun) return undefined;
  return {
    days: end.keepDays,
    until: row?.failed ? null : iso(end.keepUntil),
    pending: iso(row?.pending ?? null),
    autoDelete: row?.auto_delete === true,
  };
}

/**
 * `subscriptionOf` with what the columns do not say: that it is over where a debt decides and nobody asked for its
 * end, so that staff know that a new plan is needed; and of one that is set to end whether that may be the end of a
 * closing which is not taken back yet (../lifecycle/closing.ts). Nothing of a company that went on with an offer
 * after its plan (migration 6190): it is open by that offer, and with a debt no new plan is needed but the payment.
 */
async function standingOf(
  { id, status }: { id: string; status: string },
  end: WorkspaceEnd,
): Promise<SubscriptionEnd | undefined> {
  const said = subscriptionOf(end);
  if (!said) {
    const over = end.wouldEndAt === null && (await subscriptionsOver(authDb('admin'), id));
    return over ? { ended: false, at: null, cancelled: false } : undefined;
  }
  // Closed, it counts as ended by its old plan, or by a debt; opened again, it is on its offer.
  if (status === 'closed' && (await onOfferAfterPlan(authDb('admin'), id))) {
    return undefined;
  }
  if (said.ended || said.at === null || status !== 'active') return said;
  return { ...said, closing: await takingBackOwed(id) };
}

/** Whether it took the offer its plan names after that plan had ended, and bought nothing since. */
export async function onOfferAfterPlan(conn: SqlRunner, tenantId: string): Promise<boolean> {
  const [row] = await conn.query<{ on_offer: boolean | null }>(
    'select platform.offer_after_plan($1::uuid) as on_offer',
    [tenantId],
  );
  return row?.on_offer === true;
}

/** That offer and since when it is on it, for staff; undefined while it is on none (migration 6190). */
export async function offerAfterPlanOf(
  tenantId: string,
): Promise<Overrides['billing']['offerAfterPlan']> {
  const [row] = await authDb('admin').query<{
    family: string;
    code: string | null;
    title: Record<string, string> | null;
    since: Date;
  }>(
    `select o.family::text as family, o.code, o.title, b.offer_taken_at as since
       from platform.tenant_billing b join platform.trial_offers o on o.id = b.trial_offer_id
      where b.tenant_id = $1::uuid and b.offer_taken_at is not null
        and platform.offer_after_plan(b.tenant_id)`,
    [tenantId],
  );
  return row && { ...row, since: row.since.toISOString() };
}

/** Both parts of the billing answer of `tenants.get` and `overrides.get`; a part that says nothing is absent. */
export async function endOf(tenant: {
  id: string;
  status: string;
}): Promise<{ subscription?: SubscriptionEnd; keep?: KeptData }> {
  const end = await platformApi('admin').workspace_end(tenant.id);
  const subscription = await standingOf(tenant, end);
  const keep =
    tenant.status === 'closed' || subscription?.ended ? await keptOf(tenant.id, end) : undefined;
  return { ...(subscription ? { subscription } : {}), ...(keep ? { keep } : {}) };
}

/**
 * True of a subscription `s` that goes on being charged, or would once a debt of it is paid: current or
 * `unpaid`, without an end. A current one with a day of its own (`cancel_at`) counts too: it is charged until that
 * day. Not an `unpaid` one, which charges nothing by itself: a closing sets such a day on it, after the last one of
 * those that run, so that its debt does not disappear beside them.
 */
const CHARGES = `(s.status in ('active', 'trialing', 'past_due', 'unpaid')
  and not coalesce(s.cancel_at_period_end, false)
  and not (s.status = 'unpaid' and s.cancel_at is not null)
  and coalesce(s.stripe_subscription_id, '') <> '')`;

/**
 * Whether the tenant had a subscription and that is over, a debt beside it or not: none runs, and one is over,
 * beside which others may be left behind `unpaid` (one whose first payment never came does not count). To be
 * charged again it must buy a plan. Not whether access ended. False of a company that went on with an offer after its
 * plan: it needs no plan to go on.
 */
export async function subscriptionsOver(conn: SqlRunner, tenantId: string): Promise<boolean> {
  const [row] = await conn.query<{ over: boolean | null }>(
    `select bool_or(s.status = 'canceled') and bool_and(s.status in ('canceled', 'unpaid')) as over
       from auth.subscription s
      where s.reference_id = $1::uuid
        and s.status not in ('incomplete', 'incomplete_expired', 'paused')`,
    [tenantId],
  );
  return row?.over === true && !(await onOfferAfterPlan(conn, tenantId));
}

/** The Stripe ids of the tenant's subscriptions that go on being charged. */
export async function chargingSubscriptions(conn: SqlRunner, tenantId: string): Promise<string[]> {
  const rows = await conn.query<{ id: string }>(
    `select s.stripe_subscription_id as id from auth.subscription s
      where s.reference_id = $1::uuid and ${CHARGES} order by s.id`,
    [tenantId],
  );
  return rows.map((row) => row.id);
}

/** Closed tenants with a subscription that goes on being charged, and how many (`tenantIds`: a seam). */
export async function closedAndCharged(
  conn: SqlRunner,
  tenantIds: readonly string[] | null,
): Promise<{ tenantId: string; subscriptions: number }[]> {
  const rows = await conn.query<{ id: string; n: number }>(
    `select t.id::text as id, count(*)::int as n
       from platform.tenants t join auth.subscription s on s.reference_id = t.id
      where t.status = 'closed' and ${CHARGES}
        and ($1::uuid[] is null or t.id = any($1::uuid[]))
      group by t.id order by t.id`,
    [tenantIds],
  );
  return rows.map((row) => ({ tenantId: row.id, subscriptions: row.n }));
}
