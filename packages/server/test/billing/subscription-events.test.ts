// What an event of a subscription does when another one is lost or comes later (keeper repairs 18): a debt
// whose `invoice.payment_failed` never came starts the clock all the same, once; the first row of a
// subscription is given to nobody it does not belong to; and the list of the events Stripe must send.
import { readFileSync } from 'node:fs';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { attachTenantCheckout, HANDLED_EVENTS, onBillingEvent } from '../../src/billing/events.ts';
import { createCheckout, createTenantCheckout } from '../../src/billing/index.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  cardlessOffer,
  ensureStandardPlan,
  startSignup,
  subscriptionsOf,
  testPlan,
  trialTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
let planKey: string;
const urls = { successUrl: 'https://app.erp.test/d', cancelUrl: 'https://app.erp.test/c' };
beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
  planKey = await testPlan(rig, 'subevents', { unitAmount: 1000 });
}, 60_000);
afterAll(async () => {
  await rig?.close();
});

/** A workspace that signed up and paid, with its subscription. */
async function paid() {
  const signup = await startSignup(2);
  const checkout = await createCheckout(
    { signupId: signup.id, seats: 2, ...urls },
    { stripe: rig.stripe },
  );
  const session = await rig.mock.pay(checkout.id);
  const tenantId = (await platformApi().signup_get(signup.id))?.tenantId as string;
  return { tenantId, sub: session.subscription as string };
}
const trial = async () => trialTenant(rig, await cardlessOffer(), 5);
const clockOf = async (tenantId: string) =>
  (await platformApi().tenant_runtime(tenantId))?.pastDueSince ?? null;
const held = (sub: string) => {
  const found = rig.mock.state.subscriptions.get(sub);
  if (!found) throw new Error(`the stand-in has no subscription ${sub}`);
  return found;
};
/** What `change` causes at Stripe; its events are delivered, but for those of the types in `lost`. */
async function without(lost: string[], change: () => Promise<unknown>) {
  rig.held.length = 0;
  await rig.hold(change);
  const events = rig.held.map((text) => JSON.parse(text) as { id: string; type: string });
  for (const event of events) {
    if (!lost.includes(event.type)) expect((await rig.post(event)).status).toBe(200);
  }
  return events;
}
const updated = (sub: string) => buildEvent('customer.subscription.updated', held(sub));
const post = async (event: { id: string }) => expect((await rig.post(event)).status).toBe(200);
const LOST = ['invoice.payment_failed'];

describe('a failed payment whose event never came', () => {
  it('starts the clock with the event of the subscription, and the late event changes nothing', async () => {
    const { tenantId, sub } = await paid();
    const events = await without(LOST, () => rig.mock.renew(sub, 'failed'));
    const since = await clockOf(tenantId);
    expect(since).not.toBeNull();
    // It comes after all, and the subscription is told of again: one clock, with its start.
    const late = events.find((e) => e.type === 'invoice.payment_failed');
    await post(late as { id: string });
    await post(updated(sub));
    expect(await clockOf(tenantId)).toEqual(since);
    // And it stops as any other.
    await rig.mock.renew(sub, 'paid');
    await rig.mock.payInvoice(lastOpen(sub));
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('starts it when the subscription is `unpaid`, also with a draft as its newest invoice', async () => {
    const { tenantId, sub } = await paid();
    await rig.hold(() => rig.mock.renew(sub, 'failed'));
    held(sub).status = 'unpaid';
    const invoice = rig.mock.state.invoices.get(held(sub).latest_invoice as string);
    Object.assign(invoice ?? {}, { status: 'draft', attempted: false });
    await post(updated(sub));
    expect(await clockOf(tenantId)).not.toBeNull();
  });

  it('starts it when only the end is told', async () => {
    const { tenantId, sub } = await paid();
    await rig.hold(() => rig.mock.renew(sub, 'failed'));
    expect(await clockOf(tenantId)).toBeNull();
    await rig.mock.cancel(sub);
    expect((await subscriptionsOf(tenantId)).map((r) => r.status)).toEqual(['canceled']);
    expect(await clockOf(tenantId)).not.toBeNull();
  });

  it('starts it no sooner than the invoice was asked for, also with an old event', async () => {
    const { tenantId, sub } = await paid();
    await rig.hold(() => rig.mock.renew(sub, 'failed'));
    const invoice = rig.mock.state.invoices.get(held(sub).latest_invoice as string);
    const old = { ...updated(sub), created: Math.floor(Date.now() / 1000) - 20 * 86_400 };
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.billing_subscription_marks set newest_event_at = now() - interval '30 days'
          where stripe_subscription_id = $1`,
        [sub],
      ),
    );
    await post(old);
    const since = (await clockOf(tenantId))?.getTime() ?? 0;
    expect(since).toBeGreaterThanOrEqual((invoice?.created as number) * 1000);
  });

  it('starts none while the payment of one that is over is still on its way', async () => {
    const { tenantId, sub } = await paid();
    await rig.hold(() => rig.mock.renew(sub, 'failed'));
    const status = { value: 'processing' };
    const data = [{ payment: { type: 'payment_intent', payment_intent: { status: '' } } }];
    const stripe = Object.create(rig.stripe) as typeof rig.stripe;
    const list = async () => ({
      data: data.map((one) => ({
        payment: { ...one.payment, payment_intent: { status: status.value } },
      })),
      has_more: false,
    });
    Object.defineProperty(stripe, 'invoicePayments', { value: { list } });
    await rig.hold(() => rig.mock.cancel(sub));
    const end = () => buildEvent('customer.subscription.deleted', held(sub));
    const apply = (event: unknown) =>
      onBillingEvent(event as Parameters<typeof onBillingEvent>[0], { stripe });
    await apply(end());
    expect(await clockOf(tenantId)).toBeNull();
    status.value = 'requires_payment_method';
    await apply(end());
    expect(await clockOf(tenantId)).not.toBeNull();
  });

  it('starts none for an invoice that was paid, forgiven, voided or never tried', async () => {
    const { tenantId, sub } = await paid();
    // Everything is paid, and the customer leaves.
    await rig.mock.cancel(sub);
    expect(await clockOf(tenantId)).toBeNull();
    for (const [status, more] of [
      ['paid', {}],
      ['void', {}],
      ['uncollectible', { status_details: { uncollectible: { reason: 'user_forgiven' } } }],
      ['open', { attempted: false, due_date: null }],
    ] as const) {
      const other = await paid();
      await rig.hold(() => rig.mock.renew(other.sub, 'failed'));
      const invoice = rig.mock.state.invoices.get(held(other.sub).latest_invoice as string);
      Object.assign(invoice ?? {}, { status, ...more });
      // Overdue still at Stripe for a moment, then over.
      await post(updated(other.sub));
      expect(await clockOf(other.tenantId), `${status}, overdue`).toBeNull();
      await rig.mock.cancel(other.sub);
      expect(await clockOf(other.tenantId), `${status}, over`).toBeNull();
    }
  });

  it('starts none when the workspace came back on another subscription that was paid', async () => {
    const { tenantId, sub } = await paid();
    await rig.hold(async () => {
      await rig.mock.renew(sub, 'failed');
      await rig.mock.cancel(sub);
    });
    const end = rig.held.map((t) => JSON.parse(t)).find((e) => e.type.endsWith('.deleted'));
    // Our row says so already, so that another plan can be bought before the event is here.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.subscription set status = 'canceled' where stripe_subscription_id = $1`,
        [sub],
      ),
    );
    const { url } = await createTenantCheckout(
      { tenantId, planKey, seats: 2, ...urls, seatsInUse: async () => 1, email: 'a@b.c' },
      { stripe: rig.stripe },
    );
    await rig.mock.pay(url.split('/').at(-1) as string);
    await post(end);
    expect(await clockOf(tenantId)).toBeNull();
  });
});

/** The oldest open invoice of a subscription. */
function lastOpen(sub: string): string {
  const [open] = [...rig.mock.state.invoices.values()].filter(
    (i) => i.status === 'open' && JSON.stringify(i.parent ?? {}).includes(sub),
  );
  return open?.id as string;
}

describe('the first row of a subscription', () => {
  it('is not made for a closed workspace: staff are told by its Checkout', async () => {
    const { tenantId } = await trial();
    const { url } = await createTenantCheckout(
      { tenantId, planKey, seats: 2, ...urls, seatsInUse: async () => 1, email: 'a@b.c' },
      { stripe: rig.stripe },
    );
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenants set status = 'closed', closed_at = now() where id = $1`, [
        tenantId,
      ]),
    );
    rig.held.length = 0;
    const session = await rig.hold(() => rig.mock.pay(url.split('/').at(-1) as string));
    const events = rig.held.map((t) => JSON.parse(t) as { id: string; type: string });
    const sub = (session as { subscription: string }).subscription;
    await post(updated(sub));
    expect(await subscriptionsOf(tenantId)).toEqual([]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await post(events.find((e) => e.type === 'checkout.session.completed') as { id: string });
    expect(await subscriptionsOf(tenantId)).toEqual([]);
    const told = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select code, params->>'reason' as reason from platform.alerts
          where subject_id = $1 and resolved_at is null`,
        [tenantId],
      ),
    );
    expect(told).toEqual([{ code: 'billing_unattached', reason: 'workspace_closed' }]);
  });

  it('is not made for the workspace named beside a signup: that is the signup’s', async () => {
    const { tenantId } = await trial();
    const { sub: like } = await paid();
    const id = `sub_${crypto.randomUUID().replaceAll('-', '')}`;
    const customer = `cus_${crypto.randomUUID().replaceAll('-', '')}`;
    const metadata = { signupId: newId(), tenantId };
    rig.mock.state.subscriptions.set(id, {
      ...structuredClone(held(like)),
      id,
      customer,
      metadata,
    });
    await post(updated(id));
    expect(await subscriptionsOf(tenantId)).toEqual([]);
    // Nor by a Checkout of the workspace whose subscription says so.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const session = {
      id: `cs_${newId()}`,
      mode: 'subscription',
      metadata: { tenantId },
      client_reference_id: null,
      subscription: id,
      invoice: null,
    };
    const kept = await attachTenantCheckout(
      platformApi(),
      { stripe: rig.stripe },
      session as unknown as Parameters<typeof attachTenantCheckout>[2],
    );
    expect(kept).toBe(false);
    expect(await subscriptionsOf(tenantId)).toEqual([]);
    // Without the signup it is the workspace's: so it was the signup alone that kept it away.
    held(id).metadata = { tenantId };
    await post(updated(id));
    expect((await subscriptionsOf(tenantId)).map((r) => r.status)).toEqual(['active']);
  });
});

it('docs/HUMAN_TODO.md names exactly the events this server handles, for the endpoint at Stripe', () => {
  const text = readFileSync('docs/HUMAN_TODO.md', 'utf8');
  const lists = [...text.matchAll(/<!-- billing-events -->([\s\S]*?)<!-- \/billing-events -->/g)];
  expect(lists).toHaveLength(1);
  const named = [...(lists[0]?.[1] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  expect(named.sort()).toEqual([...HANDLED_EVENTS].sort());
});
