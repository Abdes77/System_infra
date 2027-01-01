// A workspace on a plan that is not public pays for it and changes its seats by itself (TUI08S14, second
// reading; `openOwnPlan` in src/billing/sale.ts, migration 5988), through the procedures and as its
// billing user: `billing.plans` lists what can be chosen and nothing else, `billing.checkout`,
// `billing.preview` and `billing.change` take exactly that. Every other plan that is not public stays as
// an unknown one. Stripe is the stand-in.
import type * as db from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  cardlessOffer,
  ensureStandardPlan,
  grantSelfService,
  planKeyOf,
  subscriptionsOf,
  testPlan,
  trialTenant,
} from './support.ts';

// `platformApi()` with functions replaced by a test.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});

let rig: BillingRig;
let offerId = '';
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const privatePlan = () =>
  testPlan(rig, 'own', { public: false, unitAmount: 1000, seatMax: 5, features: ['core'] });
const retire = (key: string) =>
  sql(`update platform.plans set status = 'retired' where key = $1`, [key]);

/** A running card-less trial on `plan`, its billing user signed in. */
async function workspace(plan: string) {
  const t = await trialTenant(rig, offerId, 5);
  await grantSelfService(t.tenantId);
  await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [t.tenantId, plan]);
  const client = testApp().as(await signInAs(t.ownerEmail, t.host), t.host);
  const change = async (planKey: string, seats: number) => {
    const preview = await client.call('billing.preview', { planKey, seats });
    if (preview.status !== 200) return preview;
    const { prorationDate, dueNow } = preview.data as { prorationDate: number; dueNow: unknown };
    return client.call('billing.change', { planKey, seats, prorationDate, dueNow });
  };
  return {
    ...t,
    change,
    checkout: (planKey: string, seats: number) =>
      client.call('billing.checkout', { planKey, seats }),
    plans: async () => {
      const res = await client.call('billing.plans');
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as { current: { planKey: string; seats: number | null }; plans: Listed[] };
    },
  };
}
type Listed = { key: string; name: string; description: unknown; price: unknown };
type Answer = { status: number; data: unknown };

async function pay(answer: Answer): Promise<void> {
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  const { url } = answer.data as { url: string };
  const res = await fetch(`${url.replace(rig.mock.publicUrl, rig.mock.url)}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  expect(res.status).toBe(303);
}
/** The whole answer, so two refusals can be compared. */
const refused = ({ status, data }: Answer) => {
  expect(status, JSON.stringify(data)).toBe(422);
  return data;
};
const NOT_AVAILABLE = { data: { issues: [{ path: 'planKey', code: 'plan_not_available' }] } };

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  offerId = await cardlessOffer();
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

it('a trial on a private plan: the plan is listed first, by its key; it is paid, then its seats change', async () => {
  const [own, other] = [await privatePlan(), await privatePlan()];
  const t = await workspace(own);
  const before = await t.plans();
  expect(before.plans[0]).toEqual({
    key: own,
    name: own,
    description: {},
    price: { unitAmount: 1000, currency: 'eur', interval: 'month', tax: 'unspecified' },
    seatMin: 1,
    seatMax: 5,
    features: ['core'],
  });
  expect(before.plans.filter((plan) => plan.key === own)).toHaveLength(1);
  expect(before.plans.map((plan) => plan.key)).not.toContain(other);
  // Another private plan: the very answer of an unknown one.
  const unknown = refused(await t.checkout('no-such-plan', 2));
  expect(unknown).toMatchObject(NOT_AVAILABLE);
  expect(refused(await t.checkout(other, 2))).toEqual(unknown);
  expect(refused(await t.checkout(own, 6))).toMatchObject({
    data: { issues: [{ path: 'seats', code: 'seats_out_of_range' }] },
  });

  await pay(await t.checkout(own, 2));
  expect(await subscriptionsOf(t.tenantId)).toMatchObject([{ status: 'active', seats: 2 }]);
  const changed = await t.change(own, 3);
  expect(changed.status, JSON.stringify(changed.data)).toBe(200);
  expect(changed.data).toEqual({ planKey: own, seats: 3 });
  expect((await t.plans()).current).toMatchObject({ planKey: own, seats: 3 });
  expect(refused(await t.change(other, 3))).toEqual(refused(await t.change('no-such-plan', 3)));

  // Once it left the plan, the plan is closed to it as to everybody.
  expect((await t.change('standard', 3)).status).toBe(200);
  expect(await planKeyOf(t.tenantId)).toBe('standard');
  expect((await t.plans()).plans.map((plan) => plan.key)).not.toContain(own);
  expect(refused(await t.change(own, 3))).toMatchObject(NOT_AVAILABLE);
});

it('the plan was retired since: a running subscription changes its seats; nothing new is bought', async () => {
  const own = await privatePlan();
  const [running, trial] = [await workspace(own), await workspace(own)];
  await pay(await running.checkout(own, 2));
  await retire(own);
  expect((await running.plans()).plans[0]?.key).toBe(own);
  const changed = await running.change(own, 4);
  expect(changed.status, JSON.stringify(changed.data)).toBe(200);
  expect(await subscriptionsOf(running.tenantId)).toMatchObject([{ status: 'active', seats: 4 }]);
  // A purchase is refused, and the list does not offer it: the page shows the plan as not to be chosen.
  expect(refused(await trial.checkout(own, 2))).toMatchObject(NOT_AVAILABLE);
  const list = await trial.plans();
  expect(list.current.planKey).toBe(own);
  expect(list.plans.map((plan) => plan.key)).not.toContain(own);
});

it('a plan that is no longer public stays open to the workspace that has it', async () => {
  const own = await testPlan(rig, 'ownpub', { unitAmount: 1000 });
  const t = await workspace(own);
  expect((await t.plans()).plans.find((plan) => plan.key === own)?.name).toBe(`Plan ${own}`);
  await sql('update platform.plans set public = false where key = $1', [own]);
  expect((await t.plans()).plans[0]).toMatchObject({ key: own, name: own, description: {} });
  await pay(await t.checkout(own, 1));
  expect((await t.change(own, 2)).status).toBe(200);
});

it('before migration 5988 a workspace on a public plan sees the list and pays; only the others get an error', async () => {
  const [listed, hidden] = [
    await testPlan(rig, 'ownlist', { unitAmount: 1000 }),
    await privatePlan(),
  ];
  const [t, other] = [await workspace(listed), await workspace(hidden)];
  over.api = {
    tenant_own_plan: () => Promise.reject(new Error('function tenant_own_plan does not exist')),
  };
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await t.plans()).plans.map((plan) => plan.key)).toContain(listed);
    await pay(await t.checkout(listed, 2));
    expect((await t.change(listed, 3)).status).toBe(200);
    await expect(other.plans()).rejects.toThrow('500');
  } finally {
    errors.mockRestore();
    over.api = {};
  }
});
