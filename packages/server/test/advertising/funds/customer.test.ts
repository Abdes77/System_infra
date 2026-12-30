/** Whom and which card this track charges (Q41.510, Q41.511), and the rig all tests here use. */
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, type TenantDb } from '@erp/db';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFunding } from '../../../src/advertising/funds/book.ts';
import { cardOf, fundsCustomer } from '../../../src/advertising/funds/customer.ts';
import {
  changeFunds,
  type FundsDeps,
  fundsActor,
  fundsOn,
} from '../../../src/advertising/funds/deps.ts';
import { saveSubscription } from '../../../src/billing/store.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  Crash,
  change,
  crashAt,
  eventsOf,
  type FundsRig,
  fundsRig,
  START,
  setCustomer,
  whileAt,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterAll(async () => {
  await rig.close();
});

/** A subscription row of the tenant that names the customer, as a webhook writes it. */
const saveSubscriptionOf = (tenantId: string, stripeCustomerId: string) =>
  saveSubscription(tenantId, rig.planKey, {
    stripeSubscriptionId: `sub_${tenantId}`,
    stripeCustomerId,
    status: 'active',
    seats: 1,
    periodStart: START,
    periodEnd: null,
    trialStart: null,
    trialEnd: null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    endedAt: null,
    billingInterval: 'month',
  });

describe('customer: whose', () => {
  it('the customer of the tenant alone is the one to charge', async () => {
    const tenant = await rig.tenant();
    expect(await fundsCustomer(tenant.tenantId)).toBe(tenant.customer);
  });

  it('none: the tenant has no customer', async () => {
    const tenant = await rig.tenant();
    await setCustomer(tenant.tenantId, null);
    expect(await fundsCustomer(tenant.tenantId)).toBeNull();
  });

  it('one that two organizations share is charged for neither', async () => {
    const [one, two] = [await rig.tenant(), await rig.tenant()];
    await setCustomer(two.tenantId, one.customer);
    expect(await fundsCustomer(one.tenantId)).toBeNull();
    expect(await fundsCustomer(two.tenantId)).toBeNull();
    // As soon as it belongs to one again, that one can be charged.
    await setCustomer(two.tenantId, null);
    expect(await fundsCustomer(one.tenantId)).toBe(one.customer);
  });

  it("another tenant's, named by a subscription of this one, is not charged for this one", async () => {
    const [one, two] = [await rig.tenant(), await rig.tenant()];
    await setCustomer(two.tenantId, null);
    // Saving fills an empty organization row, so the customer is taken off it again.
    expect(await saveSubscriptionOf(two.tenantId, one.customer)).toBe(true);
    await setCustomer(two.tenantId, null);
    expect(await fundsCustomer(two.tenantId)).toBeNull();
    expect(await fundsCustomer(one.tenantId)).toBe(one.customer);
  });
});

describe('customer: which card', () => {
  const cardFor = (tenant: { tenantId: string; customer: string }) =>
    cardOf(tenant.customer, tenant.tenantId, rig.deps());

  it('the default card of the customer', async () => {
    const tenant = await rig.tenant();
    expect(tenant.card).toMatch(/^pm_/);
    expect(await cardFor(tenant)).toBe(tenant.card);
  });

  it('else that of its current subscription; the default of the customer goes before it', async () => {
    const tenant = await rig.tenant({ card: 'subscription' });
    const customer = (await rig.stripe.customers.retrieve(tenant.customer)) as Stripe.Customer;
    expect(customer.invoice_settings.default_payment_method).toBeNull();
    expect(tenant.card).toMatch(/^pm_/);
    expect(await cardFor(tenant)).toBe(tenant.card);

    const own = await rig.control<Stripe.PaymentMethod>(`/mock/customers/${customer.id}/cards`);
    expect(own.id).not.toBe(tenant.card);
    expect(await cardFor(tenant)).toBe(own.id);
  });

  it('a subscription that has ended, or whose row names another tenant, gives no card', async () => {
    const tenant = await rig.tenant({ card: 'subscription' });
    const other = await rig.tenant({ card: 'subscription' });
    expect(await cardFor(other)).toBe(other.card);
    // Its own subscription pays nothing of another customer.
    expect(await cardOf(tenant.customer, other.tenantId, rig.deps())).toBeNull();
    // Also with that customer on its organization: the subscription's row names the first tenant.
    await setCustomer(other.tenantId, tenant.customer);
    expect(await cardOf(tenant.customer, other.tenantId, rig.deps())).toBeNull();
    const [sub] = (await rig.stripe.subscriptions.list({ customer: tenant.customer })).data;
    await rig.stripe.subscriptions.cancel(sub?.id as string);
    expect(await cardFor(tenant)).toBeNull();
  });

  it('none: no card is saved, or it was taken away', async () => {
    expect(await cardFor(await rig.tenant({ card: 'none' }))).toBeNull();
    for (const card of ['customer', 'subscription'] as const) {
      const tenant = await rig.tenant({ card });
      await rig.control(`/mock/customers/${tenant.customer}/cards/remove`);
      expect(await cardFor(tenant), card).toBeNull();
    }
  });

  it('a customer that was deleted at Stripe has none; an unknown one is an error', async () => {
    const tenant = await rig.tenant();
    const deleted = {
      customers: { retrieve: async (id: string) => ({ id, object: 'customer', deleted: true }) },
    } as unknown as Stripe;
    expect(await cardOf(tenant.customer, tenant.tenantId, { stripe: deleted })).toBeNull();
    await expect(cardOf('cus_unknown', tenant.tenantId, rig.deps())).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('customer: the rig', () => {
  it('one clock for the code and the stand-in', async () => {
    const created = async () => (await rig.stripe.customers.create({})).created * 1000;
    try {
      expect(rig.deps().now?.()).toEqual(START);
      expect(await created()).toBe(START.getTime());
      await rig.advance(25 * 3_600);
      expect(rig.deps().now?.()).toEqual(new Date('2026-12-11T13:00:00Z'));
      expect(await created()).toBe(rig.now().getTime());
      await expect(rig.setClock(new Date(1))).rejects.toThrow('whole seconds');
    } finally {
      await rig.setClock(START);
    }
  });

  /** Two commits with a point between them, as the functions of later steps have them. */
  const twoCommits = async (db: TenantDb, budget: number, deps: FundsDeps) => {
    await change(db, (tx) =>
      tx.query('update tenant.ads_funding set budget_minor = $2 where tenant_id = $1::uuid', [
        tx.tenantId,
        budget,
      ]),
    );
    await deps.at?.('claimed');
    return (await db.read(readFunding))?.budgetMinor;
  };

  it('a wait at a point lets the other call run to its end, also on the same rows', async () => {
    const { db } = await rig.tenant({ card: 'none' });
    const seen = await whileAt(
      'claimed',
      (at) => twoCommits(db, 1, rig.deps(at)),
      () => twoCommits(db, 2, rig.deps()),
    );
    // The first goes on only after the second has committed, and sees what that one wrote.
    expect(seen).toEqual([2, 2]);
    await expect(
      whileAt(
        'draft',
        (at) => twoCommits(db, 3, rig.deps(at)),
        async () => 'never runs',
      ),
    ).rejects.toThrow('never was at draft');
  });

  it('a crash at a point leaves what was committed before it', async () => {
    const { db } = await rig.tenant({ card: 'none' });
    await expect(twoCommits(db, 7, rig.deps(crashAt('claimed')))).rejects.toThrow(Crash);
    expect((await db.read(readFunding))?.budgetMinor).toBe(7);
    expect(await twoCommits(db, 8, rig.deps(crashAt('draft')))).toBe(8);
  });

  it('a tenant has a member, a fee, a currency and the key, which a closed one cannot use', async () => {
    const tenant = await rig.tenant({ feeBp: null, currency: 'SEK' });
    const funding = await tenant.db.read(readFunding);
    expect(funding).toMatchObject({ currency: 'SEK', feeBpOverride: null });
    const members = await withConn('migrator', 'platform', (c) =>
      c.query('select user_id from auth.member where organization_id = $1::uuid', [
        tenant.tenantId,
      ]),
    );
    expect(members).toEqual([{ user_id: tenant.userId }]);
    expect(await fundsOn(tenant.tenantId)).toBe(true);
    const { tenantId: without } = await createTestTenant({ planKey: rig.planKey });
    expect(await fundsOn(without)).toBe(false);
    await closeTenant(tenant.tenantId);
    expect(await fundsOn(tenant.tenantId)).toBe(false);
  });

  it('a change names the tenant, and tells `updated` only when it has no event of its own', async () => {
    const { db, tenantId } = await rig.tenant({ card: 'none' });
    const actor = fundsActor();
    expect(actor).toMatchObject({ userId: null, staffId: null });
    const event = { topic: 'advertising.funds.lowered', payload: { cause: 'ended' } };
    const apply = async () => 7;
    const plain = { action: 'advertising.funds.plain', apply };
    expect(await changeFunds(db, actor, plain)).toBe(7);
    const told = { ...plain, action: 'advertising.funds.told', events: () => [event] };
    await changeFunds(db, actor, { ...told, audit: (result) => ({ result }) });

    const of = [tenantId, ['advertising.funds.plain', 'advertising.funds.told']];
    const rows = await getTenantDb(tenantId, 'admin').read(async (tx) => ({
      audit: await tx.query(
        `select action, object_kind, object_id, detail from ${AUDIT_LOG_SOURCE} a
          where tenant_id = $1::uuid and action = any($2::text[]) order by action`,
        of,
      ),
      updated: await tx.query(
        `select payload from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid
          and topic = 'advertising.funds.updated' and payload ->> 'what' = any($2::text[])`,
        of,
      ),
    }));
    const object = { object_kind: 'advertising_funds', object_id: tenantId };
    expect(rows.audit).toEqual([
      { action: 'advertising.funds.plain', ...object, detail: {} },
      { action: 'advertising.funds.told', ...object, detail: { result: 7 } },
    ]);
    expect(rows.updated).toEqual([{ payload: { what: 'advertising.funds.plain' } }]);
    expect(await eventsOf(tenantId)).toEqual([event]);
  });
});
