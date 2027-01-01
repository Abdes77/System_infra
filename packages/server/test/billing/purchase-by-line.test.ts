// A payment counts as a signup's only when it is for the price the signup stored (TOF2S07; Q42.209;
// `strangePurchase`, src/billing/events.ts). The pages here are made past our server, as one of an old
// server or one paid beside the stored one: a page this server stored is the signup's whatever it says.
// Stripe is the stand-in, the workspace is made by the real provisioning.
import { type PlanPrice, platformApi, type Signup } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { checkoutParams, createCheckout, onBillingEvent } from '../../src/billing/index.ts';
import { unique } from '../request-path/support.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  currentOf,
  type OnceRig,
  onceRig,
  paySession,
  platformSql,
  sessionEvent,
  tenantOf,
  workspacesOf,
} from './once-support.ts';
import { type LinedPlan, linedPlan, retirePlans } from './price-lines.ts';
import { ensureStandardPlan, planKeyOf } from './support.ts';

let rig: OnceRig;
const keys: string[] = [];
beforeAll(async () => {
  rig = await onceRig();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await platformSql('delete from platform.alerts where key = any($1::text[])', [keys]);
  await retirePlans();
  await rig?.close();
});

const PAGES = { successUrl: 'https://x.erp.test/', cancelUrl: 'https://x.erp.test/' };
const plan = (unitAmount?: number) =>
  linedPlan(rig, 'pbl', unitAmount === undefined ? {} : { unitAmount });
/** A started signup of the plan; with a line (in use now) it has stored it. */
async function signupOf(p: LinedPlan, line?: PlanPrice): Promise<Signup> {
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
  return made;
}
/** A page made past our server, which names the signup and sells the Stripe price. */
async function strayPage(signup: Signup, priceId: string | null): Promise<string> {
  const params = checkoutParams({
    ...PAGES,
    signupId: signup.id,
    seats: signup.seats,
    email: signup.email,
    priceId: priceId as string,
  });
  return (await rig.stripe.checkout.sessions.create(params)).id;
}
const keyedPrice = (planKey: string) => {
  const price = [...rig.mock.state.prices.values()].find((p) => p.lookup_key === planKey);
  return price as { id: string; product: string; lookup_key: string | null; active: boolean };
};
const reasonsOf = async (session: string) => {
  const key = `billing_unmatched:${session}`;
  keys.push(key);
  const rows = await platformSql(
    `select params->>'reason' as reason from platform.alerts where key = $1`,
    [key],
  );
  return rows.map((row) => row.reason);
};

/** Nothing is made, nothing is cancelled, and staff are told once, also when the event comes twice. */
async function expectRefused(signup: Signup, session: string) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const subscription = await paySession(rig, session);
  for (const _ of [1, 2]) expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
  expect(await reasonsOf(session)).toEqual(['other_purchase']);
  expect(await platformApi().signup_get(signup.id)).toMatchObject({ status: 'started' });
  expect(await workspacesOf(signup)).toBe(0);
  expect((await rig.stripe.subscriptions.retrieve(subscription)).status).toBe('active');
}
/** The workspace is made with the signup's plan and this subscription, and nobody is told anything. */
async function expectMade(signup: Signup, session: string) {
  const subscription = await paySession(rig, session);
  for (const _ of [1, 2]) expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
  const tenantId = await tenantOf(signup.id);
  expect(await currentOf(tenantId)).toEqual([subscription]);
  expect(await planKeyOf(tenantId)).toBe(signup.planKey);
  expect(await workspacesOf(signup)).toBe(1);
  expect(await reasonsOf(session)).toEqual([]);
}

describe('a signup that stored its price (Q42.209)', () => {
  it('another price of the same plan and product is not its purchase, in use or not', async () => {
    const p = await plan();
    const cheaper = await p.sell({ amountMinor: 500 });
    const shown = await p.sell({ amountMinor: 900 });
    for (const which of ['before', 'now'] as const) {
      const signup = await signupOf(p, which === 'before' ? shown : undefined);
      if (which === 'now') {
        // It stored 9.00, which is out of use; the page sells the one in use.
        await platformSql('update platform.signups set price_id = $2::uuid where id = $1::uuid', [
          signup.id,
          shown.id,
        ]);
      }
      const other = which === 'before' ? cheaper : await p.sell({ amountMinor: 1200 });
      const product = (line: PlanPrice) =>
        rig.mock.state.prices.get(line.stripePriceId as string)?.product;
      expect(product(other)).toBe(product(shown));
      await expectRefused(signup, await strayPage(signup, other.stripePriceId));
    }
  });

  it('its own price is, also when it is out of use and archived at Stripe', async () => {
    const p = await plan();
    const shown = await p.sell({ amountMinor: 900 });
    const signup = await signupOf(p, shown);
    const page = await strayPage(signup, shown.stripePriceId);
    await p.sell({ amountMinor: 1200 });
    Object.assign(rig.mock.state.prices.get(shown.stripePriceId as string) as object, {
      active: false,
    });
    await expectMade(signup, page);
  });

  it('a price without a line is not, though it has the lookup key of the plan', async () => {
    const p = await plan(1000);
    const shown = await p.sell({ amountMinor: 900 });
    const signup = await signupOf(p, shown);
    await expectRefused(signup, await strayPage(signup, keyedPrice(p.key).id));
  });

  it('the page this server made and stored is its purchase', async () => {
    const p = await plan();
    const signup = await signupOf(p, await p.sell({ amountMinor: 900 }));
    const page = await createCheckout(
      { signupId: signup.id, seats: signup.seats, ...PAGES },
      { stripe: rig.stripe },
    );
    await p.sell({ amountMinor: 1200 });
    await expectMade(signup, page.id);
  });
});

describe('a signup without a stored price', () => {
  it('a line of its plan is right, in use or not, whatever product it is of', async () => {
    const p = await plan(1000);
    const before = await p.sell({ amountMinor: 900 });
    await p.sell({ amountMinor: 1200 });
    const signup = await signupOf(p);
    expect(keyedPrice(p.key).product).not.toBe(
      rig.mock.state.prices.get(before.stripePriceId as string)?.product,
    );
    await expectMade(signup, await strayPage(signup, before.stripePriceId));
  });

  it('a line of another plan is not, although it has the lookup key and the product of its own', async () => {
    const [p, other] = [await plan(1000), await plan()];
    const line = await other.sell({ amountMinor: 100 });
    const own = keyedPrice(p.key);
    Object.assign(rig.mock.state.prices.get(line.stripePriceId as string) as object, {
      product: own.product,
    });
    const signup = await signupOf(p);
    await expectRefused(signup, await strayPage(signup, line.stripePriceId));
    // The line of a plan that was retired since is one of that plan all the same.
    await platformSql(`update platform.plans set status = 'retired' where key = $1`, [other.key]);
    const second = await signupOf(p);
    await expectRefused(second, await strayPage(second, line.stripePriceId));
  });

  it('a price without a line is judged by its lookup key, as before', async () => {
    const [p, other] = [await plan(1000), await plan(1000)];
    const right = await signupOf(p);
    await expectMade(right, await strayPage(right, keyedPrice(p.key).id));
    const wrong = await signupOf(p);
    await expectRefused(wrong, await strayPage(wrong, keyedPrice(other.key).id));
  });
});

it('our lines cannot be read: nothing is made, nobody is told, and the event comes again', async () => {
  const p = await plan();
  const shown = await p.sell({ amountMinor: 900 });
  const signup = await signupOf(p, shown);
  const page = await strayPage(signup, shown.stripePriceId);
  const subscription = await paySession(rig, page);
  const event = await sessionEvent(rig, page);
  const platform = {
    ...platformApi(),
    plan_price_by_stripe: () => Promise.reject(new Error('no database')),
  };
  await expect(onBillingEvent(event, { ...rig.deps, platform })).rejects.toThrow('no database');
  expect(await platformApi().signup_get(signup.id)).toMatchObject({ status: 'started' });
  expect(await reasonsOf(page)).toEqual([]);
  expect(await rig.post(event)).toBe(200);
  expect(await currentOf(await tenantOf(signup.id))).toEqual([subscription]);
});
