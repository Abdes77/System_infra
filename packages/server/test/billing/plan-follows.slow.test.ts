// KB1 across processes (T06BS08a; design part 6, 2.16): the time from a plan change to the new
// plan's features in another process, whose tenant state is cached 30 s and never hears of the
// change (a second `runtimeReader`, primed just before the change). Once for `billing.change` and
// once for a `customer.subscription.updated` the stand-in sends for a change made at Stripe; each
// time is printed and below 60 s. Left out of `pnpm verify`; `ERP_SLOW_TESTS=1` runs it.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RUNTIME_TTL_MS, runtimeReader } from '../../src/middleware/tenant-state.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  grantSelfService,
  type PaidTenant,
  paidTenant,
  planKeyOf,
  testPlan,
} from './support.ts';

const LIMIT_MS = 60_000;

let rig: BillingRig;
let paid: PaidTenant;
let owner = { cookie: '' };
let plus = '';
let other = '';

/** Polls the other process's reader until the tenant has `feature`; answers the time since `from`. */
async function untilFeature(
  reader: ReturnType<typeof runtimeReader>,
  feature: string,
  from: number,
): Promise<number> {
  for (;;) {
    const state = await reader.get(paid.tenantId);
    if (state?.features.includes(feature)) return Date.now() - from;
    if (Date.now() - from > LIMIT_MS) return Date.now() - from;
    await new Promise((done) => setTimeout(done, 250));
  }
}

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  plus = await testPlan(rig, 'kbplus', {
    unitAmount: 2500,
    features: ['core', 'builder', 'calendar.view'],
  });
  other = await testPlan(rig, 'kbother', {
    unitAmount: 2000,
    features: ['core', 'builder', 'records.history'],
  });
  paid = await paidTenant(rig, 2);
  await grantSelfService(paid.tenantId);
  owner = await signInAs(paid.ownerEmail, paid.host);
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('KB1: from a plan change to the features in another process', () => {
  it('billing.change', async () => {
    const reader = runtimeReader();
    expect((await reader.get(paid.tenantId))?.features).not.toContain('calendar.view');
    const from = Date.now();
    const res = await testApp()
      .as(owner, paid.host)
      .call('billing.change', {
        planKey: plus,
        seats: 2,
        prorationDate: Math.floor(Date.now() / 1000),
      });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await planKeyOf(paid.tenantId)).toBe(plus);
    const ms = await untilFeature(reader, 'calendar.view', from);
    console.log(
      `KB1 billing.change -> features in another process (cache ${RUNTIME_TTL_MS} ms): ${ms} ms`,
    );
    expect(ms).toBeLessThan(LIMIT_MS);
  }, 90_000);

  it('customer.subscription.updated from the stand-in', async () => {
    const reader = runtimeReader();
    expect((await reader.get(paid.tenantId))?.features).not.toContain('records.history');
    const sub = await rig.stripe.subscriptions.retrieve(paid.subscriptionId);
    const price = (await rig.stripe.prices.list({ lookup_keys: [other], limit: 1 })).data[0];
    const from = Date.now();
    await rig.stripe.subscriptions.update(paid.subscriptionId, {
      items: [{ id: sub.items.data[0]?.id as string, price: price?.id as string, quantity: 2 }],
      proration_behavior: 'create_prorations',
    });
    expect(await planKeyOf(paid.tenantId)).toBe(other);
    const ms = await untilFeature(reader, 'records.history', from);
    console.log(
      `KB1 customer.subscription.updated -> features in another process (cache ${RUNTIME_TTL_MS} ms): ${ms} ms`,
    );
    expect(ms).toBeLessThan(LIMIT_MS);
  }, 90_000);
});
