// Migration 5980 (TUI08S12a): the stored Checkout session of a tenant changes only from
// the version that was read, and the trace of a second paid subscription, or of one that nobody
// gets, is one alert per subscription.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { type BillingUnattachedReason, platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const api = () => platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const codeOf = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    () => null,
    (e: { code?: unknown }) => e.code,
  );
const TERMS = 'a'.repeat(64);
const made: string[] = [];
const stripeId = () => `sub_once_${uuid().replaceAll('-', '')}`;

/** A tenant with its organization; no subscription. */
async function tenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Once', $2, now()) on conflict (id) do nothing`,
    [tenantId, `once-${tenantId}`],
  );
  return tenantId;
}
async function subscribe(tenantId: string, status = 'active'): Promise<string> {
  const id = stripeId();
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
     values ($1::uuid, 'standard', $2::uuid, $3, $4, 1)`,
    [uuid(), tenantId, id, status],
  );
  return id;
}
const alerts = (tenantId: string) =>
  sql(
    `select key, severity, params, resolved_at is not null as resolved
       from platform.alerts where subject_id = $1 order by first_seen_at`,
    [tenantId],
  );

afterAll(async () => {
  await sql('delete from platform.alerts where subject_id = any($1::text[])', [made]);
  await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [made]);
  await sql('delete from auth.organization where id = any($1::uuid[])', [made]);
});

describe('billing_checkout_session and billing_checkout_store', () => {
  let t = '';
  beforeEach(async () => {
    t = await tenant();
  });

  it('stores from the version read, once, and answers what is stored', async () => {
    expect(await api().billing_checkout_session(t)).toEqual({
      sessionId: null,
      terms: null,
      version: 0,
    });
    expect(await api().billing_checkout_store(t, 0, 'cs_test_1', TERMS)).toBe(true);
    expect(await api().billing_checkout_store(t, 0, 'cs_test_2', TERMS)).toBe(false);
    expect(await api().billing_checkout_session(t)).toEqual({
      sessionId: 'cs_test_1',
      terms: TERMS,
      version: 1,
    });
    // Forgotten: the version is raised all the same.
    expect(await api().billing_checkout_store(t, 1, null, null)).toBe(true);
    expect(await api().billing_checkout_session(t)).toEqual({
      sessionId: null,
      terms: null,
      version: 2,
    });
  });

  it('of requests at the same moment exactly one stores, with a billing row and without one', async () => {
    for (const withRow of [true, false]) {
      t = await tenant();
      await sql('delete from platform.tenant_billing where tenant_id = $1::uuid', [t]);
      if (withRow) {
        await sql('insert into platform.tenant_billing (tenant_id) values ($1::uuid)', [t]);
      }
      const won = await Promise.all(
        [1, 2, 3, 4].map((n) => api().billing_checkout_store(t, 0, `cs_test_${n}`, TERMS)),
      );
      expect(won.filter(Boolean), `with a row: ${withRow}`).toHaveLength(1);
      const { sessionId, version } = await api().billing_checkout_session(t);
      expect([sessionId, version]).toEqual([`cs_test_${won.indexOf(true) + 1}`, 1]);
    }
  });

  it('stores no session while the tenant has a current subscription, and one after it ended', async () => {
    const sub = await subscribe(t);
    expect(await api().billing_checkout_store(t, 0, 'cs_test_1', TERMS)).toBe(false);
    expect((await api().billing_checkout_session(t)).version).toBe(0);
    await sql(
      `update auth.subscription set status = 'canceled' where stripe_subscription_id = $1`,
      [sub],
    );
    expect(await api().billing_checkout_store(t, 0, 'cs_test_1', TERMS)).toBe(true);
  });

  it('refuses an unknown tenant, a session without terms and an address in place of an id', async () => {
    expect(await codeOf(api().billing_checkout_store(uuid(), 0, 'cs_test_1', TERMS))).toBe('23503');
    expect(await codeOf(api().billing_checkout_store(t, 0, 'cs_test_1', null))).toBe('23514');
    expect(await codeOf(api().billing_checkout_store(t, 0, 'https://x', TERMS))).toBe('23514');
  });
});

describe('billing_duplicate_open and billing_duplicate_settle', () => {
  it('opens one trace per subscription and says how it ended', async () => {
    const t = await tenant();
    const kept = await subscribe(t);
    const dup = stripeId();
    const answers = await Promise.all(
      [1, 2, 3].map(() => api().billing_duplicate_open(t, dup, 'in_1')),
    );
    for (const answer of answers) {
      expect(answer).toEqual({
        keptSubscriptionId: kept,
        state: 'not_cancelled_yet',
        kind: 'second_checkout',
      });
    }
    const key = `billing_duplicate:${dup}`;
    const params = {
      tenantId: t,
      keptSubscriptionId: kept,
      duplicateSubscriptionId: dup,
      invoiceId: 'in_1',
      kind: 'second_checkout',
    };
    expect(await alerts(t)).toEqual([
      {
        key,
        severity: 'critical',
        params: { ...params, state: 'not_cancelled_yet' },
        resolved: false,
      },
    ]);
    expect(await api().billing_duplicate_settle(dup, 'cancelled')).toBe(true);
    expect(await api().billing_duplicate_settle(dup, 'cancelled')).toBe(false);
    expect(await api().billing_duplicate_settle(dup, 'kept')).toBe(false);
    expect(await api().billing_duplicate_open(t, dup, 'in_1')).toEqual({
      keptSubscriptionId: kept,
      state: 'cancelled',
      kind: 'second_checkout',
    });
    expect(await alerts(t)).toEqual([
      { key, severity: 'warning', params: { ...params, state: 'cancelled' }, resolved: false },
    ]);
  });

  it('a trace settled as kept is resolved', async () => {
    const t = await tenant();
    await subscribe(t);
    const dup = stripeId();
    await api().billing_duplicate_open(t, dup, null);
    expect(await api().billing_duplicate_settle(dup, 'kept')).toBe(true);
    expect(await alerts(t)).toEqual([
      expect.objectContaining({
        params: expect.objectContaining({ state: 'kept', invoiceId: 'none' }),
        resolved: true,
      }),
    ]);
  });

  it('writes nothing for the subscription kept, for another tenant’s, or without a current one', async () => {
    const [a, b, none] = [await tenant(), await tenant(), await tenant()];
    const [subA, subB] = [await subscribe(a), await subscribe(b)];
    await subscribe(none, 'canceled');
    expect(await api().billing_duplicate_open(a, subA, null)).toBeNull();
    expect(await api().billing_duplicate_open(a, subB, null)).toBeNull();
    expect(await api().billing_duplicate_open(none, stripeId(), null)).toBeNull();
    expect(await api().billing_duplicate_open(a, 'not an id', null)).toBeNull();
    for (const t of [a, b, none]) expect(await alerts(t)).toEqual([]);
    expect(await api().billing_duplicate_settle(stripeId(), 'cancelled')).toBe(false);
  });

  it('opens one for a subscription whose own row has ended, only for its own tenant', async () => {
    const [t, other] = [await tenant(), await tenant()];
    const kept = await subscribe(t);
    await subscribe(other);
    const back = await subscribe(t, 'unpaid');
    expect(await api().billing_duplicate_open(other, back, null)).toBeNull();
    expect(await alerts(other)).toEqual([]);
    const opened = {
      keptSubscriptionId: kept,
      state: 'not_cancelled_yet',
      kind: 'late_payment',
    };
    expect(await api().billing_duplicate_open(t, back, 'in_1')).toEqual(opened);
    // The kind is the trace's: it stays, whatever became of the row, and when it is settled.
    await sql('delete from auth.subscription where stripe_subscription_id = $1', [back]);
    expect(await api().billing_duplicate_open(t, back, 'in_1')).toEqual(opened);
    expect(await api().billing_duplicate_settle(back, 'cancelled')).toBe(true);
    const [alert, ...more] = await sql(
      'select key, rule, code, params from platform.alerts where subject_id = $1',
      [t],
    );
    expect(more).toEqual([]);
    expect(alert).toMatchObject({
      key: `billing_duplicate:${back}`,
      rule: 'billing_duplicate',
      code: 'billing_duplicate_late',
      params: { kind: 'late_payment', state: 'cancelled' },
    });
  });
});

describe('billing_unattached_open', () => {
  const unattached = (t: string, sub: string, reason = 'other_customer') =>
    api().billing_unattached_open(t, sub, 'in_1', reason as BillingUnattachedReason);

  it('keeps one open alert per subscription, with the last reason, until it is settled', async () => {
    const [t, other] = [await tenant(), await tenant()];
    const sub = stripeId();
    expect(await unattached(t, sub)).toBe(true);
    expect(await unattached(t, sub, 'workspace_closed')).toBe(true);
    // Another tenant's alert of the same subscription is not rewritten.
    expect(await unattached(other, sub)).toBe(false);
    const row = {
      key: `billing_unattached:${sub}`,
      severity: 'critical',
      params: {
        tenantId: t,
        subscriptionId: sub,
        invoiceId: 'in_1',
        reason: 'workspace_closed',
      },
    };
    expect(await alerts(t)).toEqual([{ ...row, resolved: false }]);
    await api().billing_duplicate_settle(sub, 'kept');
    expect(await alerts(t)).toEqual([{ ...row, resolved: true }]);
    expect(await alerts(other)).toEqual([]);
  });

  it('writes nothing for an attached subscription, an unknown tenant or reason, or no id', async () => {
    const t = await tenant();
    expect(await unattached(t, await subscribe(t))).toBe(false);
    expect(await unattached(uuid(), stripeId())).toBe(false);
    expect(await unattached(t, stripeId(), 'because')).toBe(false);
    expect(await unattached(t, 'not an id')).toBe(false);
    expect(await alerts(t)).toEqual([]);
  });
});
