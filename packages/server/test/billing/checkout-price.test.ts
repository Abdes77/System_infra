// The price of a payment page (TOF2S06; Q42.206): a signup pays the line it stored, a company that never
// paid the line of its signup, everybody else the price of now; and a line that Stripe does not have as we
// have it is not sold. On the real functions of migration 4220 and the stand-in of tools/stripe-mock.
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import {
  BillingError,
  createCheckout,
  createTenantCheckout,
  TenantCheckoutError,
} from '../../src/billing/index.ts';
import { unique } from '../request-path/support.ts';
import { type LinedPlan, linedPlan, retirePlans } from './price-lines.ts';
import { type BillingRig, billingRig, ensureStandardPlan } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let rig: BillingRig;
beforeAll(async () => {
  rig = await billingRig();
  await ensureStandardPlan();
}, 60_000);
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await retirePlans();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
});

const plan = (unitAmount?: number) =>
  linedPlan(rig, 'cp', unitAmount === undefined ? {} : { unitAmount });

/** A started signup; with a line (in use now) it has stored it. */
async function signup(p: LinedPlan, line?: PlanPrice): Promise<string> {
  const email = `${unique('owner')}@example.test`;
  const made = await platformApi().signup_create({
    id: newId(),
    email,
    userId: await findOrCreateUser(email),
    companyName: `Company ${unique('c')}`,
    subdomain: unique('s'),
    planKey: p.key,
    seats: 2,
  });
  if (line) expect(await platformApi().signup_set_price(made.id, line.id)).toBe(true);
  return made.id;
}
const paySignup = (signupId: string) =>
  createCheckout(
    {
      signupId,
      seats: 2,
      successUrl: 'https://app.erp.test/done',
      cancelUrl: 'https://app.erp.test/cancel',
    },
    { stripe: rig.stripe },
  );
const payTenant = (tenantId: string, planKey: string, seats = 1) =>
  createTenantCheckout(
    {
      tenantId,
      planKey,
      seats,
      email: 'owner@example.test',
      successUrl: 'https://w.erp.test/billing?checkout=done',
      cancelUrl: 'https://w.erp.test/billing',
      seatsInUse: async () => 1,
    },
    { stripe: rig.stripe },
  );

interface Session {
  id: string;
  status: string;
  client_reference_id: string | null;
  metadata: Record<string, string>;
  _line_items: { price: string; quantity: number }[];
}
const sessions = () => [...rig.mock.state.sessions.values()] as unknown as Session[];
const session = (id: string) => sessions().find((s) => s.id === id) as Session;
const priceOn = (opened: { id: string }) => session(opened.id)._line_items[0]?.price;
const pay = (id: string) =>
  fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' });
const atStripe = (line: PlanPrice) =>
  rig.mock.state.prices.get(line.stripePriceId as string) as unknown as Record<string, unknown>;
const openAlerts = async (line: PlanPrice) =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `select params->>'reason' as reason from platform.alerts
          where key = $1 and resolved_at is null`,
        [`billing_price_differs:${line.id}`],
      ),
    )
  ).map((row) => row.reason);

/** The reason a signup gets no payment page. */
const refused = async (signupId: string) => {
  const error = await paySignup(signupId).then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof BillingError)) throw error ?? new Error('it was not refused');
  return error.reason;
};
const refusedTenant = async (tenantId: string, planKey: string) => {
  const error = await payTenant(tenantId, planKey).then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof TenantCheckoutError)) throw error ?? new Error('it was not refused');
  return error.refusal;
};
const NO_PRICE = { kind: 'validation', path: 'planKey', code: 'no_price' };

describe('a signup', () => {
  it('pays the line it stored, also out of use; one without pays the price of now', async () => {
    const p = await plan();
    const before = await p.sell({ amountMinor: 900 });
    const holds = await signup(p, before);
    const without = await signup(p);
    const now = await p.sell({ amountMinor: 1200 });
    expect(priceOn(await paySignup(holds))).toBe(before.stripePriceId);
    expect(priceOn(await paySignup(without))).toBe(now.stripePriceId);
    await p.stop(now);
    expect(priceOn(await paySignup(holds))).toBe(before.stripePriceId);
    expect(await refused(without)).toBe('no_price');
  });

  it('a plan without a line is sold at the price of its lookup key, drafts or not', async () => {
    const p = await plan(1000);
    await p.draft({ amountMinor: 1300 });
    const opened = await paySignup(await signup(p));
    const price = rig.mock.state.prices.get(priceOn(opened) as string);
    expect(price).toMatchObject({ lookup_key: p.key, unit_amount: 1000 });
  });

  it.each([
    ['archived', (price: Record<string, unknown>) => (price.active = false)],
    ['differs', (price: Record<string, unknown>) => (price.unit_amount = 901)],
  ] as const)(
    'a stored price that is %s at Stripe is not sold, and staff hear of it',
    async (reason, change) => {
      const p = await plan();
      const line = await p.sell({ amountMinor: 900 });
      const id = await signup(p, line);
      // There is another one in use, which it must not get instead.
      await p.sell({ amountMinor: 1200 });
      change(atStripe(line));
      expect(await refused(id)).toBe('no_price');
      expect(await openAlerts(line)).toEqual([reason]);
      expect(sessions().filter((s) => s.client_reference_id === id)).toEqual([]);
    },
  );

  it('a stored price of the other mode is not sold, and not replaced by the one of now', async () => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const id = await signup(p, line);
    const asked = rig.mock.prices.asked.length;
    // A made-up live key: the client in use stays the one of the stand-in.
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_made_up');
    expect(await refused(id)).toBe('no_price');
    expect(rig.mock.prices.asked.length).toBe(asked);
    expect(await openAlerts(line)).toEqual([]);
  });

  it('who paid hears of the payment, although the price went meanwhile', async () => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const id = await signup(p, line);
    const opened = await paySignup(id);
    await rig.hold(() => pay(opened.id));
    atStripe(line).active = false;
    expect(await refused(id)).toBe('payment_processing');
  });

  it('an open page with another price is replaced: never two that can be paid', async () => {
    const p = await plan();
    await p.sell({ amountMinor: 900 });
    const id = await signup(p);
    const first = await paySignup(id);
    const now = await p.sell({ amountMinor: 1200 });
    const second = await paySignup(id);
    expect(second.id).not.toBe(first.id);
    expect(priceOn(second)).toBe(now.stripePriceId);
    const open = sessions().filter((s) => s.client_reference_id === id && s.status === 'open');
    expect(open.map((s) => s.id)).toEqual([second.id]);
  });
});

describe('a company', () => {
  it('that never paid pays the line of its signup; another plan costs its price of now', async () => {
    const p = await plan();
    const other = await plan();
    const before = await p.sell({ amountMinor: 900 });
    await other.sell({ amountMinor: 2000 });
    const tenantId = await p.trial(before);
    await p.sell({ amountMinor: 1200 });
    const otherNow = await other.sell({ amountMinor: 2500 });
    expect(priceOn(await payTenant(tenantId, p.key))).toBe(before.stripePriceId);
    expect(priceOn(await payTenant(tenantId, other.key))).toBe(otherNow.stripePriceId);
    // And back: what it holds did not go.
    const back = await payTenant(tenantId, p.key);
    expect(priceOn(back)).toBe(before.stripePriceId);
    const open = sessions().filter((s) => s.metadata.tenantId === tenantId && s.status === 'open');
    expect(open.map((s) => s.id)).toEqual([back.id]);
  });

  it('whose signup stored none pays the price of now', async () => {
    const p = await plan();
    await p.sell({ amountMinor: 900 });
    const tenantId = await p.trial();
    const now = await p.sell({ amountMinor: 1200 });
    expect(priceOn(await payTenant(tenantId, p.key))).toBe(now.stripePriceId);
  });

  it('that had a subscription which ended buys at the price of now', async () => {
    const p = await plan();
    const before = await p.sell({ amountMinor: 900 });
    const tenantId = await p.trial(before);
    const opened = await payTenant(tenantId, p.key);
    await pay(opened.id);
    const now = await p.sell({ amountMinor: 1200 });
    const subscription = (session(opened.id) as unknown as { subscription: string }).subscription;
    expect(await refusedTenant(tenantId, p.key)).toMatchObject({ code: 'has_subscription' });
    await rig.stripe.subscriptions.cancel(subscription);
    expect(priceOn(await payTenant(tenantId, p.key))).toBe(now.stripePriceId);
  });

  it('whose held price differs at Stripe buys nothing, and not at the price of now', async () => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const tenantId = await p.trial(line);
    await p.sell({ amountMinor: 1200 });
    atStripe(line).unit_amount = 950;
    expect(await refusedTenant(tenantId, p.key)).toEqual(NO_PRICE);
    expect(await openAlerts(line)).toEqual(['differs']);
  });
});
