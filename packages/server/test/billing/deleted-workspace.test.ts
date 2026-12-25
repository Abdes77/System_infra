// The payment page of a workspace lives for an hour. Paid after staff deleted the workspace, its event is
// done, and the subscription goes on charging: staff have to hear of it, because nothing here can end it
// and no later event says it again. Stripe is the stand-in, no live call.
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  type OnceRig,
  onceRig,
  platformSql,
  sessionAt,
  sessionEvent,
  subscriptionAt,
  workspaceSession,
} from './once-support.ts';
import { recorded } from './support.ts';

let rig: OnceRig;
beforeAll(async () => {
  rig = await onceRig();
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
