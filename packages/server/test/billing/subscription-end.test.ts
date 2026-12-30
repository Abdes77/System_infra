// A subscription that ends without a failed payment (review E3 of 24 December 2026): what our own row
// keeps of a cancellation made at Stripe, and what `billing.status` tells the payer and a member. The
// workspace stays open for what was paid and is shut from the last paid day on (migration 5990).
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import {
  type BillingRig,
  billingRig,
  cardlessOffer,
  ensureStandardPlan,
  paidTenant,
  trialTenant,
} from './support.ts';

const DAY = 86_400;
let rig: BillingRig;

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

type Sub = NonNullable<ReturnType<BillingRig['mock']['state']['subscriptions']['get']>>;
const atStripe = (id: string): Sub => {
  const sub = rig.mock.state.subscriptions.get(id);
  if (!sub) throw new Error(`the stand-in has no subscription ${id}`);
  return sub;
};
const periodEnd = (id: string) => atStripe(id).items.data[0]?.current_period_end as number;
/** Changes the subscription at the stand-in, which sends the signed `customer.subscription.updated`. */
async function changed(id: string, fields: Partial<Sub>): Promise<void> {
  const sub = Object.assign(atStripe(id), fields);
  await rig.mock.setQuantity(id, sub.items.data[0]?.quantity as number);
}
const rowOf = async (id: string) => {
  const [row] = await sql(
    `select status, cancel_at_period_end as ends, period_end, ended_at
       from auth.subscription where stripe_subscription_id = $1`,
    [id],
  );
  return row as { status: string; ends: boolean; period_end: Date; ended_at: Date | null };
};

/** Who pays and a member of a workspace, and what each is told. */
async function people(t: { tenantId: string; host: string; ownerEmail: string }) {
  const other = `${unique('member')}@example.test`;
  await addOrganizationMember(t.tenantId, await findOrCreateUser(other));
  const sessions = {
    payer: await signInAs(t.ownerEmail, t.host),
    member: await signInAs(other, t.host),
  };
  return async (who: keyof typeof sessions) => {
    const res = await testApp().as(sessions[who], t.host).call('billing.status');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Record<string, unknown>;
  };
}
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

describe('what our row keeps of a cancellation at Stripe', () => {
  it('to the end of the period, and taken back', async () => {
    const { subscriptionId: id } = await paidTenant(rig);
    expect((await rowOf(id)).ends).toBe(false);
    await changed(id, { cancel_at_period_end: true, canceled_at: periodEnd(id) - 20 * DAY });
    const row = await rowOf(id);
    expect(row).toMatchObject({ status: 'active', ends: true, ended_at: null });
    expect(row.period_end.toISOString()).toBe(iso(periodEnd(id)));
    await changed(id, { cancel_at_period_end: false, canceled_at: null });
    expect((await rowOf(id)).ends).toBe(false);
  });

  it('as the date of the period’s end, which is how Stripe’s own page may say it', async () => {
    const { subscriptionId: id } = await paidTenant(rig);
    await changed(id, { cancel_at: periodEnd(id) });
    expect((await rowOf(id)).ends).toBe(true);
    // Another day than the end of the period: our row has no place for it, so nothing is claimed.
    await changed(id, { cancel_at: periodEnd(id) + 40 * DAY });
    expect((await rowOf(id)).ends).toBe(false);
  });
});

describe('billing.status', () => {
  it('a paid subscription: running, cancelled to the end of the period, kept after all, ended', async () => {
    const t = await paidTenant(rig, 3);
    const read = await people(t);
    const expectRunning = async () => {
      expect(await read('payer')).not.toHaveProperty('endsAt');
      const member = await read('member');
      expect(member).not.toHaveProperty('endsAt');
      expect(member).not.toHaveProperty('subscribed');
    };
    await expectRunning();

    await changed(t.subscriptionId, { cancel_at_period_end: true });
    const endsAt = iso(periodEnd(t.subscriptionId));
    const same = { state: 'active', stage: 'ok', seats: { used: 2, limit: 3 }, endsAt };
    expect(await read('payer')).toMatchObject({ ...same, subscribed: true });
    const member = await read('member');
    expect(member).toMatchObject(same);
    expect(member).not.toHaveProperty('subscribed');
    expect(member).not.toHaveProperty('portal');

    await changed(t.subscriptionId, { cancel_at_period_end: false });
    await expectRunning();

    await rig.mock.cancel(t.subscriptionId);
    for (const who of ['payer', 'member'] as const) {
      const ended = await read(who);
      // Cancelled at once at Stripe: the rest of the period was paid, so it stays open until its end.
      expect(ended).toMatchObject({ state: 'active', stage: 'ok', subscribed: false });
      expect(ended).not.toHaveProperty('endsAt');
    }
    expect((await read('member')).payer).toEqual({
      name: expect.any(String),
      email: t.ownerEmail,
    });
  });

  it('a trial with a card, cancelled before the first charge', async () => {
    const t = await paidTenant(rig, 3);
    const end = Math.floor(Date.now() / 1000) + 9 * DAY;
    const item = atStripe(t.subscriptionId).items.data[0];
    if (!item) throw new Error('no item');
    item.current_period_end = end;
    await changed(t.subscriptionId, { status: 'trialing', trial_end: end });
    const read = await people(t);
    expect(await read('payer')).not.toHaveProperty('endsAt');
    await changed(t.subscriptionId, { cancel_at_period_end: true });
    for (const who of ['payer', 'member'] as const) {
      expect(await read(who)).toMatchObject({
        state: 'trialing',
        trialEndsAt: iso(end),
        endsAt: iso(end),
      });
    }
  });

  it('two subscriptions: no end is said while one of them goes on, then the later end', async () => {
    const t = await paidTenant(rig, 3);
    const read = await people(t);
    await changed(t.subscriptionId, { cancel_at_period_end: true });
    const later = new Date((periodEnd(t.subscriptionId) + 5 * DAY) * 1000);
    // One that staff made by hand at Stripe, beside the first.
    const beside = `sub_${unique('beside')}`;
    await sql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end)
       values (gen_random_uuid(), 'standard', $1::uuid, $2, 'active', 1, now(), $3)`,
      [t.tenantId, beside, later],
    );
    expect(await read('member')).not.toHaveProperty('endsAt');
    await sql(
      `update auth.subscription set cancel_at_period_end = true where stripe_subscription_id = $1`,
      [beside],
    );
    expect(await read('member')).toMatchObject({ endsAt: later.toISOString() });
  });

  it('a workspace that never had a subscription, on a trial without a card and without one', async () => {
    const t = await trialTenant(rig, await cardlessOffer(), 5);
    const read = await people(t);
    const expectNothingNew = async (state: string) => {
      const payer = await read('payer');
      expect(payer).toMatchObject({ state, portal: false, subscribed: false });
      expect(payer).not.toHaveProperty('endsAt');
      const member = await read('member');
      expect(member.state).toBe(state);
      expect(member).not.toHaveProperty('subscribed');
      expect(member).not.toHaveProperty('endsAt');
    };
    await expectNothingNew('trialing');
    // A free workspace, or one staff bill outside Stripe: no trial, no customer, no subscription.
    await sql(
      'update platform.tenant_billing set trial_ends_at = null where tenant_id = $1::uuid',
      [t.tenantId],
    );
    await expectNothingNew('active');
  });

  it('a database without migration 5987 yet: the page answers as before', async () => {
    const t = await paidTenant(rig, 3);
    const read = await people(t);
    await changed(t.subscriptionId, { cancel_at_period_end: true });
    const name = 'platform_api.billing_current_subscriptions(uuid)';
    await sql(`alter function ${name} rename to billing_current_subscriptions_away`);
    try {
      const status = await read('payer');
      expect(status).toMatchObject({ state: 'active', subscribed: true });
      expect(status).not.toHaveProperty('endsAt');
    } finally {
      await sql(
        `alter function platform_api.billing_current_subscriptions_away(uuid)
           rename to billing_current_subscriptions`,
      );
    }
    expect(await read('payer')).toHaveProperty('endsAt');
  });
});

it('such a workspace has full use to the end of what was paid, then it is shut', async () => {
  const t = await paidTenant(rig);
  await rig.mock.cancel(t.subscriptionId);
  const OPEN = { state: 'active', stage: 'ok', restrictedAt: null, shutAt: null };
  expect(await platformApi().billing_state(t.tenantId)).toMatchObject(OPEN);
  const [row] = await sql(
    `update auth.subscription set period_end = now() - interval '1 hour', ended_at = now() - interval '2 hours'
      where stripe_subscription_id = $1 returning period_end`,
    [t.subscriptionId],
  );
  // No hold: while the pass over Stripe's list is open an end nobody knew of has one (ended-before-release).
  await sql(
    `update platform.tenant_billing set end_hold_for = null, end_hold_at = null, end_hold_until = null
      where tenant_id = $1::uuid`,
    [t.tenantId],
  );
  expect(await platformApi().billing_state(t.tenantId)).toMatchObject({
    state: 'shut',
    stage: 'shut',
    restrictedAt: null,
    shutAt: row?.period_end,
    closeAt: null,
  });
});
