// The payment page of a workspace lives for an hour. Paid after staff deleted the workspace, its event is
// done, and the subscription goes on charging: staff have to hear of it, because nothing here can end it
// and no later event says it again. Stripe is the stand-in, no live call.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { onBillingEvent } from '../../src/billing/index.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  freeWorkspace,
  type OnceRig,
  onceRig,
  paySession,
  platformSql,
  sessionAt,
  sessionEvent,
  subscriptionAt,
  workspaceSession,
} from './once-support.ts';
import { buildEvent, ensureStandardPlan, recorded, subscriptionsOf } from './support.ts';

let rig: OnceRig;
beforeAll(async () => {
  rig = await onceRig();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterAll(async () => {
  await rig?.close();
});

it('a page that is paid after its workspace was deleted: staff are told what to cancel and refund, once', async () => {
  // Nothing is left of a deleted workspace (`deleteTenant`), so an id that never was one is the same.
  const page = await workspaceSession(rig, { tenantId: newId(), email: 'gone@example.test' });
  // Every event of the payment arrives as Stripe sends it.
  await rig.mock.pay(page);
  const { subscription, invoice } = sessionAt(rig, page);
  const alerts = () =>
    platformSql(
      `select code, severity, subject_id, params from platform.alerts
        where params ->> 'subscriptionId' = $1 or params ->> 'duplicateSubscriptionId' = $1`,
      [subscription],
    );
  const told = [
    {
      code: 'billing_unmatched',
      severity: 'critical',
      subject_id: null,
      params: {
        sessionId: page,
        signupId: 'none',
        subscriptionId: subscription,
        invoiceId: invoice,
        reason: 'other_reference',
      },
    },
  ];
  expect(await alerts()).toEqual(told);
  // Another event of the same payment, as for a delayed one: done as well, and no second alert.
  const again: Stripe.Event = await sessionEvent(
    rig,
    page,
    'checkout.session.async_payment_succeeded',
  );
  expect(await rig.post(again)).toBe(200);
  expect(await recorded(again.id)).toBe(true);
  expect(await alerts()).toEqual(told);
  // It is not ended by itself: the alert says that a person does it.
  expect(subscriptionAt(rig, subscription as string).status).toBe('active');
});

it.each(['closed', 'active'] as const)(
  'deleted while its payment was looked up, last seen as %s: staff are told all the same',
  async (status) => {
    const page = await workspaceSession(rig, { tenantId: newId(), email: 'going@example.test' });
    const subscription = await paySession(rig, page);
    // The first look still finds the workspace; every one after it finds nothing.
    const api = platformApi();
    const seen = await api.tenant_runtime((await freeWorkspace(rig)).tenantId);
    let looks = 0;
    const platform: typeof api = {
      ...api,
      tenant_runtime: async (id) => {
        looks += 1;
        return looks === 1 && seen ? { ...seen, status } : api.tenant_runtime(id);
      },
    };
    const event = await sessionEvent(rig, page);
    expect(await onBillingEvent(event, { ...rig.deps, platform })).toBe(true);
    const alerts = await platformSql(
      `select code, params ->> 'sessionId' as page from platform.alerts
        where params ->> 'subscriptionId' = $1`,
      [subscription],
    );
    expect(alerts).toEqual([{ code: 'billing_unmatched', page }]);
  },
);

it('what a deleted workspace or signup bought never becomes the subscription of another one', async () => {
  const other = await freeWorkspace(rig);
  // One customer for both, which only staff can make at Stripe.
  const customer = await rig.stripe.customers.create({ email: other.email });
  await platformSql('update auth.organization set stripe_customer_id = $2 where id = $1::uuid', [
    other.tenantId,
    customer.id,
  ]);
  const page = await workspaceSession(rig, { tenantId: newId(), email: other.email }, customer.id);
  const subscription = subscriptionAt(rig, await paySession(rig, page));
  const updated = (metadata: Record<string, string>) =>
    rig.post(buildEvent('customer.subscription.updated', { ...subscription, metadata }));
  expect(await updated(subscription.metadata)).toBe(200);
  expect(await subscriptionsOf(other.tenantId)).toEqual([]);
  subscription.metadata = { signupId: newId() };
  expect(await updated(subscription.metadata)).toBe(200);
  expect(await subscriptionsOf(other.tenantId)).toEqual([]);
  // One that staff made by hand for this customer names nobody, so it is nobody's.
  subscription.metadata = {};
  expect(await updated({})).toBe(200);
  expect(await subscriptionsOf(other.tenantId)).toEqual([]);
  // Once staff write the workspace on it, it is this workspace's.
  subscription.metadata = { tenantId: other.tenantId };
  expect(await updated(subscription.metadata)).toBe(200);
  expect(await subscriptionsOf(other.tenantId)).toMatchObject([
    { stripe_subscription_id: subscription.id },
  ]);
});
