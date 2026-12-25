// Migration 5987 (TUI08S12c, second reading): the alert about a payment that is not what a signup
// bought, and the Stripe ids of the subscriptions a tenant runs on.
import { afterAll, describe, expect, it } from 'vitest';
import { platformApi, type UnmatchedPayment } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const api = () => platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const made: string[] = [];
const sessions: string[] = [];
const stripeId = (kind: string) => `${kind}_unm_${uuid().replaceAll('-', '')}`;

afterAll(async () => {
  await sql('delete from platform.alerts where key = any($1::text[])', [sessions]);
  await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [made]);
  await sql('delete from auth.organization where id = any($1::uuid[])', [made]);
});

const alertsOf = (sessionId: string) =>
  sql(
    `select rule, code, severity, subject_kind, subject_id, params,
            resolved_at is not null as resolved
       from platform.alerts where key = $1 order by first_seen_at`,
    [`billing_unmatched:${sessionId}`],
  );
function payment(change: Partial<UnmatchedPayment> = {}): UnmatchedPayment {
  const sessionId = stripeId('cs');
  sessions.push(`billing_unmatched:${sessionId}`);
  return {
    sessionId,
    signupId: uuid(),
    subscriptionId: 'sub_1',
    invoiceId: 'in_1',
    reason: 'other_reference',
    ...change,
  };
}

describe('billing_unmatched_open', () => {
  it('one open alert per session, ids and a reason only', async () => {
    const paid = payment();
    expect(await api().billing_unmatched_open(paid)).toBe(true);
    const alert = {
      rule: 'billing_unmatched',
      code: 'billing_unmatched',
      severity: 'critical',
      subject_kind: 'platform',
      subject_id: paid.signupId,
      params: { ...paid },
      resolved: false,
    };
    expect(await alertsOf(paid.sessionId)).toEqual([alert]);
    // The same session again, now known better: the one alert is brought up to date.
    const again = { ...paid, invoiceId: 'https://x', reason: 'other_purchase' } as const;
    expect(await api().billing_unmatched_open(again)).toBe(true);
    expect(await alertsOf(paid.sessionId)).toEqual([
      { ...alert, params: { ...again, invoiceId: 'none' } },
    ]);
  });

  it('says it also of a payment that names no signup, subscription or invoice', async () => {
    const paid = payment({ signupId: null, subscriptionId: null, invoiceId: null });
    expect(await api().billing_unmatched_open(paid)).toBe(true);
    expect(await alertsOf(paid.sessionId)).toMatchObject([
      {
        subject_id: null,
        params: { signupId: 'none', subscriptionId: 'none', invoiceId: 'none' },
      },
    ]);
  });

  it('fails rather than tell nobody: a session id or a reason that is none', async () => {
    for (const change of [
      { sessionId: '' },
      { sessionId: null as never },
      { sessionId: 'https://x' },
      { reason: 'because' as never },
      { reason: null as never },
    ]) {
      await expect(api().billing_unmatched_open(payment(change))).rejects.toThrow();
    }
  });

  it('closed by staff it is not opened again for the same reason; closed by itself it is', async () => {
    const paid = payment();
    await api().billing_unmatched_open(paid);
    const resolve = (by: string) =>
      sql(
        `update platform.alerts set resolved_at = now(), params = params || $2::jsonb
          where key = $1 and resolved_at is null`,
        [`billing_unmatched:${paid.sessionId}`, by === 'staff' ? { resolvedBy: by } : {}],
      );
    await resolve('itself');
    expect(await api().billing_unmatched_open(paid)).toBe(true);
    await resolve('staff');
    expect(await api().billing_unmatched_open(paid)).toBe(false);
    expect((await alertsOf(paid.sessionId)).map((a) => a.resolved)).toEqual([true, true]);
    expect(await api().billing_unmatched_open({ ...paid, reason: 'other_purchase' })).toBe(true);
  });
});

describe('billing_current_subscriptions', () => {
  it("answers the tenant's own subscriptions that are active, trialing or past due", async () => {
    const [mine, theirs, none] = [
      await createTestTenant(),
      await createTestTenant(),
      await createTestTenant(),
    ].map((t) => t.tenantId) as [string, string, string];
    made.push(mine, theirs, none);
    const add = async (tenantId: string, status: string, customer: string | null) => {
      const id = stripeId('sub');
      await sql(
        `insert into auth.organization (id, name, slug, created_at)
         values ($1::uuid, 'Unmatched', $2, now()) on conflict (id) do nothing`,
        [tenantId, `unm-${tenantId}`],
      );
      await sql(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_subscription_id, stripe_customer_id, status, seats)
         values ($1::uuid, 'standard', $2::uuid, $3, $4, $5, 1)`,
        [uuid(), tenantId, id, customer, status],
      );
      return { subscriptionId: id, customerId: customer };
    };
    const current = [
      await add(mine, 'active', 'cus_1'),
      await add(mine, 'trialing', null),
      await add(mine, 'past_due', 'cus_2'),
    ];
    for (const over of ['unpaid', 'paused', 'canceled', 'incomplete', 'incomplete_expired']) {
      await add(mine, over, 'cus_1');
    }
    const other = await add(theirs, 'active', 'cus_1');
    const sorted = <T extends { subscriptionId: string }>(all: T[]) =>
      [...all].sort((a, b) => (a.subscriptionId < b.subscriptionId ? -1 : 1));
    expect(sorted(await api().billing_current_subscriptions(mine))).toEqual(sorted(current));
    expect(await api().billing_current_subscriptions(theirs)).toEqual([other]);
    expect(await api().billing_current_subscriptions(none)).toEqual([]);
  });
});
