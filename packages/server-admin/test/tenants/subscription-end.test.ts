// What staff are told of a subscription that is over or set to end (review E3 of 24 December 2026), and of
// how long the data of a closed or ended workspace is kept (TUI26S04a): the same on `tenants.get` and
// `overrides.get`, the days those of `platform_api.workspace_end`. State, stage and lock stay those of a
// paying customer until the last paid day; from then on the workspace is shut (migration 5990).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { setAutoDelete } from '../lifecycle/delete-support.ts';

const app = staffApp();
const DAY = 86_400_000;
const NOW = Date.now();
const at = (days: number) => new Date(NOW + days * DAY);
let staff: StaffTestSession;

beforeAll(async () => {
  staff = await signInStaff('support');
});

interface Sub {
  status: string;
  ends?: boolean;
  /** Null: none is known. Default: 20 days to come. */
  periodEnd?: Date | null;
  canceledAt?: Date;
  endedAt?: Date;
}
async function tenantWith(...subs: Sub[]): Promise<string> {
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const { tenantId } = await seedTenant({
    subdomain: `se${id}`,
    plan: 'standard',
    users: [`se${id}@example.test`],
  });
  for (const s of subs) {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
            trial_end, cancel_at_period_end, canceled_at, ended_at)
         values (gen_random_uuid(), 'standard', $1::uuid, $2, $3, 1, now() - interval '9 days', $4,
                 $5, $6, $7, $8)`,
        [
          tenantId,
          `sub_${crypto.randomUUID()}`,
          s.status,
          s.periodEnd === undefined ? at(20) : s.periodEnd,
          s.status === 'trialing' ? (s.periodEnd ?? at(20)) : null,
          s.ends ?? false,
          s.canceledAt ?? null,
          s.endedAt ?? null,
        ],
      ),
    );
  }
  return tenantId;
}

type Answer = { billing: Record<string, unknown> };
/** The billing part of the two reads; both must say the same of the subscription. */
async function read(tenantId: string) {
  const [tenant, overrides] = await Promise.all(
    ['tenants.get', 'overrides.get'].map(async (path) => {
      const res = await app.call(path, { tenantId }, staff.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as Answer).billing;
    }),
  );
  expect(tenant?.subscription).toEqual(overrides?.subscription);
  expect(tenant?.keep).toEqual(overrides?.keep);
  return { said: overrides?.subscription, keep: overrides?.keep, tenant, overrides };
}
const iso = (days: number) => at(days).toISOString();
const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
/** Sets one column of the tenant's billing row, or of its overrides. */
const set = (table: 'tenant_billing' | 'tenant_overrides', column: string) => {
  return (tenantId: string, value: string | null) =>
    sql(
      `insert into platform.${table} (tenant_id, ${column}) values ($1::uuid, $2::text::timestamptz)
       on conflict (tenant_id) do update set ${column} = excluded.${column}`,
      [tenantId, value],
    );
};
const owesSince = set('tenant_billing', 'past_due_since');
const openUntilByStaff = set('tenant_overrides', 'shut_until');
const closeAt = (tenantId: string, days: number) =>
  sql(`update platform.tenants set status = 'closed', closed_at = $2 where id = $1::uuid`, [
    tenantId,
    iso(days),
  ]);
/** Kept until `until` days from now, nothing waiting and nothing deleted by itself. */
const kept = (until: number | null, days = 90) => ({
  days,
  until: until === null ? null : iso(until),
  pending: null,
  autoDelete: false,
});

describe('a subscription that is over or set to end', () => {
  it('ended with time left that was paid: since when, and still the state of a paying customer', async () => {
    const { said, keep, tenant, overrides } = await read(
      await tenantWith(
        { status: 'canceled', canceledAt: at(-90), endedAt: at(-60) },
        { status: 'canceled', canceledAt: at(-30), endedAt: at(-2) },
        // He came back, and the first payment never came: that is no subscription.
        { status: 'incomplete_expired', endedAt: at(-1) },
      ),
    );
    // The last paid day, not the day it was ended on.
    expect(said).toEqual({
      ended: true,
      at: iso(20),
      cancelled: true,
      openUntil: iso(20),
      ownUntil: iso(20),
    });
    expect(keep).toEqual(kept(110));
    expect(tenant).toMatchObject({ locked: false, pastDueSince: null });
    expect(overrides).toMatchObject({
      state: 'ok',
      stage: 'ok',
      billingState: 'active',
      restrictedAt: null,
      shutAt: null,
    });
  });

  it('ended and nothing left that was paid: shut from the last paid day, by no debt', async () => {
    const { said, keep, tenant, overrides } = await read(
      await tenantWith({ status: 'canceled', periodEnd: at(-3), endedAt: at(-3) }),
    );
    expect(said).toEqual({
      ended: true,
      at: iso(-3),
      cancelled: true,
      openUntil: iso(-3),
      ownUntil: iso(-3),
    });
    expect(keep).toEqual(kept(87));
    expect(tenant).toMatchObject({ locked: true, pastDueSince: null });
    expect(overrides).toMatchObject({
      stage: 'shut',
      billingState: 'shut',
      restrictedAt: null,
      shutAt: at(-3).toISOString(),
    });
  });

  it('ended without a time in our row: said without one', async () => {
    const { said, keep, overrides } = await read(
      await tenantWith({ status: 'canceled', periodEnd: null, canceledAt: at(-9) }),
    );
    // It stays open, and the day it was cancelled on is no last day.
    expect(said).toEqual({ ended: true, at: null, cancelled: false });
    expect(keep).toEqual(kept(null));
    expect(overrides).toMatchObject({ billingState: 'active', stage: 'ok' });
  });

  it('cancelled to the end of the period, paid and in a trial with a card', async () => {
    const paid = await read(await tenantWith({ status: 'active', ends: true, periodEnd: at(12) }));
    expect(paid.said).toEqual({
      ended: false,
      at: iso(12),
      cancelled: false,
      openUntil: iso(12),
      ownUntil: iso(12),
      // No closing asked for it.
      closing: false,
    });
    expect(paid.keep).toBeUndefined();
    expect(paid.overrides).toMatchObject({ billingState: 'active', stage: 'ok' });
    const trial = await read(
      await tenantWith(
        { status: 'canceled', periodEnd: at(-40), endedAt: at(-40) },
        { status: 'trialing', ends: true, periodEnd: at(5) },
      ),
    );
    expect(trial.said).toMatchObject({ ended: false, at: iso(5), openUntil: iso(5) });
    expect(trial.overrides).toMatchObject({ billingState: 'trialing', stage: 'ok' });
  });

  it.each<[string, Sub[]]>([
    ['a workspace that never had one, free or billed outside Stripe', []],
    ['a paying one', [{ status: 'active' }]],
    ['a running trial with a card', [{ status: 'trialing' }]],
    ['an overdue one', [{ status: 'past_due' }]],
    ['one that bought another', [{ status: 'canceled', endedAt: at(-9) }, { status: 'active' }]],
    ['one of two goes on', [{ status: 'active', ends: true }, { status: 'active' }]],
    ['one that is unpaid and still at Stripe', [{ status: 'unpaid' }]],
    ['one whose first payment never came', [{ status: 'incomplete_expired', endedAt: at(-1) }]],
  ])('%s: nothing is added', async (_name, subs) => {
    const { tenant, overrides } = await read(await tenantWith(...subs));
    expect(tenant).not.toHaveProperty('subscription');
    expect(overrides).not.toHaveProperty('subscription');
    expect(tenant).not.toHaveProperty('keep');
    expect(overrides).not.toHaveProperty('keep');
  });

  it('ended and open until a day staff gave', async () => {
    const id = await tenantWith({ status: 'canceled', periodEnd: at(-3), endedAt: at(-3) });
    await openUntilByStaff(id, iso(30));
    const { said, keep, tenant } = await read(id);
    expect(said).toEqual({
      ended: true,
      at: iso(-3),
      cancelled: true,
      openUntil: iso(30),
      ownUntil: iso(-3),
    });
    expect(keep).toEqual(kept(120));
    expect(tenant).toMatchObject({ locked: false });
  });

  it('ended and held until the customer was told: no day, neither of its end nor of its data', async () => {
    const id = await tenantWith({ status: 'canceled', periodEnd: at(-3), endedAt: at(-3) });
    await sql(
      `insert into platform.tenant_billing (tenant_id, end_hold_for, end_hold_at, end_hold_until)
       values ($1::uuid, $2, now(), 'infinity')
       on conflict (tenant_id) do update
         set end_hold_for = excluded.end_hold_for, end_hold_at = excluded.end_hold_at,
             end_hold_until = excluded.end_hold_until`,
      [id, iso(-3)],
    );
    const { said, keep, tenant } = await read(id);
    expect(said).toEqual({
      ended: true,
      at: iso(-3),
      cancelled: true,
      ownUntil: iso(-3),
      held: true,
    });
    expect(keep).toEqual(kept(null));
    expect(tenant).toMatchObject({ locked: false });
  });

  it('a debt that decides: not ended, without a day; said also when nobody asked for the end', async () => {
    const over = { status: 'canceled', periodEnd: at(-3), endedAt: at(-3) };
    const asked = await tenantWith({ ...over, ends: true });
    const given = await tenantWith(over);
    // Noted when Stripe ended it by itself: nobody had asked for that.
    await sql(
      `insert into platform.billing_end_checks (stripe_subscription_id, end_asked)
       select stripe_subscription_id, false from auth.subscription where reference_id = $1::uuid`,
      [given],
    );
    for (const id of [asked, given]) await owesSince(id, iso(-20));
    const ofAsked = await read(asked);
    expect(ofAsked.said).toEqual({ ended: false, at: null, cancelled: true });
    expect(ofAsked.keep).toBeUndefined();
    expect(ofAsked.tenant).toMatchObject({ pastDueSince: iso(-20) });
    const ofGiven = await read(given);
    expect(ofGiven.said).toEqual({ ended: false, at: null, cancelled: false });
    // Closed too, where the columns name no days that a payment opens it for.
    await closeAt(given, -1);
    expect((await read(given)).said).toEqual({ ended: false, at: null, cancelled: false });
    expect(ofGiven.keep).toBeUndefined();
    expect(ofGiven.tenant).toMatchObject({ pastDueSince: iso(-20) });
  });

  it('a debt from after the end shuts nothing: ended on its day, beside the debt', async () => {
    const id = await tenantWith({ status: 'canceled', periodEnd: at(-3), endedAt: at(-3) });
    await owesSince(id, iso(-1));
    const { said, keep, tenant } = await read(id);
    expect(said).toMatchObject({ ended: true, at: iso(-3), cancelled: true });
    expect(tenant).toMatchObject({ pastDueSince: iso(-1), locked: true });
    // The debt was heard of just now: gone since then at the earliest, so kept a little longer.
    expect(keep).toMatchObject({ days: 90, pending: null });
    const until = Date.parse((keep as { until: string }).until);
    expect(until).toBeGreaterThanOrEqual(at(87).getTime());
    expect(until).toBeLessThanOrEqual(Date.now() + 90 * DAY);
  });
});

describe('how long the data of a closed one is kept', () => {
  it('a trial that never paid: 30 days, and no word of a subscription', async () => {
    const id = await tenantWith();
    await set('tenant_billing', 'trial_ends_at')(id, iso(-40));
    await closeAt(id, -4);
    const { said, keep } = await read(id);
    expect(said).toBeUndefined();
    expect(keep).toEqual(kept(26, 30));
  });

  it('closed without a day yet: none', async () => {
    const id = await tenantWith();
    await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [id]);
    expect((await read(id)).keep).toEqual(kept(null));
  });

  it('a customer with a waiting deletion: its day, and only while it can come', async () => {
    const id = await tenantWith({ status: 'canceled', periodEnd: at(-90), endedAt: at(-90) });
    await closeAt(id, -85);
    await setAutoDelete(id);
    expect((await read(id)).keep).toEqual({ ...kept(5), autoDelete: true });
    const op = newId();
    await sql(
      `insert into platform.tenant_operations
         (id, tenant_id, kind, state, reason, not_before, notice_sent_at)
       values ($1::uuid, $2::uuid, 'delete', 'queued', 'automatic', $3, $4)`,
      [op, id, iso(7), iso(-3)],
    );
    const change = (what: string, params: unknown[] = []) =>
      sql(`update platform.tenant_operations set ${what} where id = $1::uuid`, [op, ...params]);
    const pending = async () => ((await read(id)).keep as { pending: string | null }).pending;
    expect((await read(id)).keep).toEqual({ ...kept(5), pending: iso(7), autoDelete: true });
    // Made while the days were 30: it does not run before the day of the workspace.
    await change('not_before = $2', [iso(1)]);
    expect(await pending()).toBe(iso(5));
    // Its email did not go out, though its day is near or has come: that day cannot be kept.
    await change('notice_sent_at = null');
    expect(await pending()).toBeNull();
    await closeAt(id, -100);
    await change('not_before = $2', [iso(-1)]);
    expect(await pending()).toBeNull();
    // Told since: 7 days after that.
    await change('notice_sent_at = $2', [iso(-3)]);
    expect(await pending()).toBe(iso(4));
    await closeAt(id, -85);
    await change('not_before = $2', [iso(1)]);
    // Its next look at an open refund is no day of a deletion, nor is one the switch holds.
    await change(`progress = '{"waitingFor":"refunds"}'`);
    expect(await pending()).toBeNull();
    await change(`progress = '{"paused":"switched_off"}'`);
    expect(await pending()).toBeNull();
    await change(`progress = '{}', state = 'cancelled'`);
    expect(await pending()).toBeNull();
    // One staff took over comes on its own day; the key says nothing of it.
    await change(`state = 'queued', requested_by = $2::uuid`, [newId()]);
    await setAutoDelete(id, false);
    expect((await read(id)).keep).toEqual({ ...kept(5), pending: iso(1) });
    await sql('delete from platform.tenant_operations where id = $1::uuid', [op]);
  });
});
