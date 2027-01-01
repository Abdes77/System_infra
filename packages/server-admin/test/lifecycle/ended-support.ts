// What the tests of a workspace that ended share (track TUI26, step TUI26S04b; autobuild/SPEC.md D8): one that is
// only shut, because its subscription was cancelled and is over, and the automatic deletion made for it. Who is
// gone is asked of the database, by its time: so everything here is dated against the real now, and only the
// clocks of the hourly part and of the runner move on from there.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { giveBillingUser, operationRow, setAutoDelete, unique } from './delete-support.ts';

export const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/** A subscription of the workspace that was cancelled and is over since `days` ago, its last paid day. */
export async function endedSince(tenantId: string, days: number): Promise<string> {
  const id = unique('sub_');
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     select $1::uuid, 'Ended', 'ended-' || $1::text, now()
      where not exists (select 1 from auth.organization where id = $1::uuid)`,
    [tenantId],
  );
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, period_end, cancel_at_period_end, ended_at)
     values ($1::uuid, 'standard', $2::uuid, $3, 'canceled', now() - make_interval(days => $4::int), true,
             now() - make_interval(days => $4::int))`,
    [newId(), tenantId, id, days],
  );
  return id;
}

/** Saves a subscription of the workspace through the function both servers save with; `dates` take the place of its own. */
export const saveSubscription = (
  tenantId: string,
  id: string,
  status: string,
  query: (text: string, params: unknown[]) => Promise<unknown> = sql,
  dates: Record<string, string> = {},
) =>
  query(
    `select platform_api.auth_subscription_save(jsonb_build_object(
       'id', gen_random_uuid(), 'plan', 'standard', 'reference_id', $1::text, 'stripe_subscription_id', $2::text,
       'stripe_customer_id', null, 'status', $3::text, 'seats', 1, 'period_start', now(),
       'period_end', now() + interval '30 days', 'trial_start', null, 'trial_end', null, 'cancel_at', null,
       'cancel_at_period_end', false, 'canceled_at', null, 'ended_at', null, 'billing_interval', 'month')
       || $4::text::jsonb)`,
    [tenantId, id, status, JSON.stringify(dates)],
  );

/** What the platform says of the workspace: its status, and since when it is gone. */
export async function standing(tenantId: string) {
  const [row] = await sql<{
    status: string;
    closed_at: string | null;
    gone_at: string | null;
    state: string;
  }>(
    `select t.status, t.closed_at::text as closed_at, e.gone_at::text as gone_at, s.state
       from platform.tenants t
      cross join lateral platform_api.workspace_end(t.id) e
      cross join lateral platform_api.billing_state(t.id) s
      where t.id = $1::uuid`,
    [tenantId],
  );
  return row;
}

/** The workspace is as it was before its deletion came to the line: shut, with `/billing` open to it. */
export async function expectGivenBack(tenantId: string, opId: string): Promise<void> {
  expect(await standing(tenantId)).toMatchObject({
    status: 'active',
    closed_at: null,
    state: 'shut',
  });
  const op = await operationRow(opId);
  expect(op?.cursor.removalStartedAt).toBeNull();
  expect(op?.cursor).not.toHaveProperty('closedHere');
  expect(op?.progress).not.toHaveProperty('removalStartedAt');
}

/** An automatic deletion of the workspace that may run now: told 8 days ago. Its id. */
export async function deletionToldOf(tenantId: string): Promise<string> {
  await setAutoDelete(tenantId);
  await giveBillingUser(tenantId);
  const { id } = await createOperation(newId(), 'delete', { reason: 'automatic' });
  await sql(
    `update platform.tenant_operations
        set tenant_id = $2::uuid, created_at = now() - interval '9 days',
            notice_sent_at = now() - interval '8 days', not_before = now() - interval '1 day'
      where id = $1::uuid`,
    [id, tenantId],
  );
  return id;
}
