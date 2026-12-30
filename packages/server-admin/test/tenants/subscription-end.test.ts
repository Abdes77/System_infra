// What staff are told of a subscription that is over or set to end (review E3 of 24 December 2026): the
// same on `tenants.get` and `overrides.get`. State, stage and lock stay those of a paying customer until
// the last paid day; from then on the workspace is shut (migration 5990).
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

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
  periodEnd?: Date;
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
          s.periodEnd ?? at(20),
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
  return { said: overrides?.subscription, tenant, overrides };
}

describe('a subscription that is over or set to end', () => {
  it('ended with time left that was paid: since when, and still the state of a paying customer', async () => {
    const { said, tenant, overrides } = await read(
      await tenantWith(
        { status: 'canceled', canceledAt: at(-90), endedAt: at(-60) },
        { status: 'canceled', canceledAt: at(-30), endedAt: at(-2) },
        // He came back, and the first payment never came: that is no subscription.
        { status: 'incomplete_expired', endedAt: at(-1) },
      ),
    );
    expect(said).toEqual({ ended: true, at: at(-2).toISOString() });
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
    const { said, overrides } = await read(
      await tenantWith({ status: 'canceled', periodEnd: at(-3), endedAt: at(-3) }),
    );
    expect(said).toEqual({ ended: true, at: at(-3).toISOString() });
    expect(overrides).toMatchObject({
      stage: 'shut',
      billingState: 'shut',
      restrictedAt: null,
      shutAt: at(-3).toISOString(),
    });
  });

  it('ended without a time in our row: said without one', async () => {
    const { said } = await read(await tenantWith({ status: 'canceled' }));
    expect(said).toEqual({ ended: true, at: null });
  });

  it('cancelled to the end of the period, paid and in a trial with a card', async () => {
    const paid = await read(await tenantWith({ status: 'active', ends: true, periodEnd: at(12) }));
    expect(paid.said).toEqual({ ended: false, at: at(12).toISOString() });
    expect(paid.overrides).toMatchObject({ billingState: 'active', stage: 'ok' });
    const trial = await read(
      await tenantWith(
        { status: 'canceled', endedAt: at(-40) },
        { status: 'trialing', ends: true, periodEnd: at(5) },
      ),
    );
    expect(trial.said).toEqual({ ended: false, at: at(5).toISOString() });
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
  });
});
