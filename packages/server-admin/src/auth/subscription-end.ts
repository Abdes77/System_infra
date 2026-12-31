// Whether a workspace's subscription is over or set to end, and until when its data is kept, so that staff
// can tell it from a paying one (review E3 of 24 December 2026): the state and the stage of both are
// `active` and `ok` until access ends. Every day comes from `platform_api.workspace_end` (migration 5990), the
// one place that decides who is gone and since when; nothing is counted here and Stripe is not asked.
import type { KeptData, SubscriptionEnd } from '@erp/api-contract-admin';
import { authDb, platformApi, type WorkspaceEnd } from '@erp/db';
import { NOTICE_LEAD_MS } from '../lifecycle/delete.ts';
import { autoDeleteOnSql, switchedOffSql } from '../lifecycle/operations.ts';

const iso = (time: Date | null): string | null => time?.toISOString() ?? null;

/**
 * What the columns of `workspace_end` say of the subscription; undefined when it goes on or there never was
 * one, and when a debt decides and nobody asked for an end. `ended` only when no debt decides: with the last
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

/** How long the data of a closed or ended workspace is kept, and the deletion that waits. */
async function keptOf(tenantId: string, end: WorkspaceEnd): Promise<KeptData> {
  // Not one its switch holds, and not one that waits for refunds or money: its next look is no day of a
  // deletion. An automatic one never runs before the day of its tenant, whatever it was made for. Nor
  // sooner than 7 days after its notice: while nobody was told, a day less than 7 days away cannot hold.
  const [row] = await authDb('admin').query<{ pending: Date | null; auto_delete: boolean }>(
    `select ${autoDeleteOnSql('$1::uuid')} as auto_delete,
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
  return {
    days: end.keepDays,
    until: iso(end.keepUntil),
    pending: iso(row?.pending ?? null),
    autoDelete: row?.auto_delete === true,
  };
}

/** Both parts of the billing answer of `tenants.get` and `overrides.get`; a part that says nothing is absent. */
export async function endOf(tenant: {
  id: string;
  status: string;
}): Promise<{ subscription?: SubscriptionEnd; keep?: KeptData }> {
  const end = await platformApi('admin').workspace_end(tenant.id);
  const subscription = subscriptionOf(end);
  return {
    ...(subscription ? { subscription } : {}),
    ...(tenant.status === 'closed' || subscription?.ended
      ? { keep: await keptOf(tenant.id, end) }
      : {}),
  };
}
