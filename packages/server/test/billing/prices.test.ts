// Which price holds, in which mode, and the check before a sale (TOF2S03a; Q42.210, Q42.211; O3 of
// docs/design/part-43.md 10.2), on the real functions of migration 4220 and the stand-in of
// tools/stripe-mock. Where a rule picks a line there are two, with different amounts, so that the wrong
// one would be seen. The keys here are made up: with one set, no request is made at all.
import { type PlanPrice, type PlatformApi, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  type BillingDeps,
  billingMode,
  chargedPrice,
  checkLine,
  createStripeClient,
  type PriceChoice,
  planOfPrice,
  priceFor,
  priceObjectOf,
  salePrice,
  shownPrice,
  storedPrice,
} from '../../src/billing/index.ts';
import { type LinedPlan, linedPlan, retirePlans } from './price-lines.ts';
import { testPlan } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let mock: Awaited<ReturnType<typeof startStripeMock>>;
let stripe: Stripe;
/** The functions of the database asked so far, and those that fail. */
const asked: string[] = [];
const failing = new Set<string>();
let deps: BillingDeps;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  stripe = createStripeClient({ mockUrl: mock.url });
  const platform = new Proxy(platformApi(), {
    get(api, name: keyof PlatformApi & string) {
      const real = api[name];
      if (typeof real !== 'function') return real;
      return (...args: unknown[]) => {
        asked.push(name);
        if (failing.has(name)) return Promise.reject(new Error(`no database: ${name}`));
        return (real as (...a: unknown[]) => unknown).apply(api, args);
      };
    },
  });
  deps = { stripe, platform };
});
beforeEach(() => {
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  forget();
});
afterEach(() => {
  failing.clear();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await retirePlans();
  await mock.close();
  await closeConnections();
  vi.resetModules();
});

/** From here on `asked` and the stand-in's list hold only what comes now. */
function forget(): void {
  asked.length = 0;
  mock.prices.asked.length = 0;
}
const hosted = (key: string) => {
  vi.stubEnv('APP_ENV', 'production');
  vi.stubEnv('STRIPE_SECRET_KEY', key);
};
const LIVE_KEY = 'sk_live_made_up';
const TEST_KEY = 'sk_test_made_up';

const plan = (prefix = 'pl', unitAmount?: number) =>
  linedPlan({ mock, stripe }, prefix, unitAmount === undefined ? {} : { unitAmount });
/** A plan with a price in use, and the one it was sold at before. */
async function repriced(): Promise<{ plan: LinedPlan; before: PlanPrice; now: PlanPrice }> {
  const p = await plan();
  const before = await p.sell({ amountMinor: 900 });
  const now = await p.sell({ amountMinor: 1200 });
  return { plan: p, before, now };
}
/** The Stripe price of a line, as a subscription on it carries it. */
const priceOf = (line: PlanPrice) => stripe.prices.retrieve(line.stripePriceId as string);
/** A Stripe price without a lookup key and without a line. */
const bare = async () => {
  const product = (await stripe.products.create({ name: 'By hand' })).id;
  return stripe.prices.create({
    currency: 'eur',
    product,
    unit_amount: 700,
    recurring: { interval: 'month' },
  });
};
const subscription = (choice: PriceChoice | null) =>
  choice?.by === 'subscription'
    ? { price: choice.price.id, line: choice.line?.id ?? null, held: choice.held }
    : choice;
const lineOf = (choice: PriceChoice | null) =>
  choice?.by === 'line' ? { line: choice.line.id, held: choice.held } : choice;
const alerts = (line: PlanPrice) =>
  withConn('migrator', 'platform', (c) =>
    c.query(`select params->>'reason' as reason, resolved_at from platform.alerts where key = $1`, [
      `billing_price_differs:${line.id}`,
    ]),
  );

describe('billingMode', () => {
  const env = (more: Record<string, string>) => more as NodeJS.ProcessEnv;
  it('reads the mode from the key as tenant payments do; no key is the stand-in, hosted nothing', () => {
    const live = { livemode: true, source: 'stripe' };
    const test = { livemode: false, source: 'stripe' };
    const of = (STRIPE_SECRET_KEY: string, APP_ENV = 'production') =>
      billingMode(env({ STRIPE_SECRET_KEY, APP_ENV }));
    expect(of(LIVE_KEY)).toEqual(live);
    expect(of('rk_live_made_up')).toEqual(live);
    expect(of(TEST_KEY)).toEqual(test);
    expect(of('rk_test_made_up')).toEqual(test);
    expect(of(LIVE_KEY, 'test')).toEqual(live);
    expect(of('', 'development')).toEqual({ livemode: false, source: 'standin' });
    expect(of('', 'test')).toEqual({ livemode: false, source: 'standin' });
    for (const name of ['production', 'preview', 'staging', '']) expect(of('', name)).toBeNull();
    expect(billingMode(env({}))).toBeNull();
  });
});

describe('planOfPrice', () => {
  it('our line first, then the lookup key, then null', async () => {
    const { plan: p, before } = await repriced();
    expect(await planOfPrice(await priceOf(before), deps)).toEqual({
      planKey: p.key,
      line: expect.objectContaining({ id: before.id, amountMinor: 900 }),
    });
    // The line wins over a key that names another plan.
    const other = { ...(await priceOf(before)), lookup_key: 'another' };
    expect((await planOfPrice(other, deps)).planKey).toBe(p.key);
    const keyed = mock.addPrice({ lookup_key: (await plan()).key, unit_amount: 500 });
    expect(await planOfPrice(keyed as unknown as Stripe.Price, deps)).toEqual({
      planKey: keyed.lookup_key,
      line: null,
    });
    expect(await planOfPrice(await bare(), deps)).toEqual({ planKey: null, line: null });
  });

  it('a line of the other mode counts as none: the mode is the one of the price, not of the key', async () => {
    const p = await plan();
    const line = await p.ready({ livemode: true });
    const test = await priceOf(line);
    expect(await planOfPrice(test, deps)).toEqual({ planKey: null, line: null });
    expect(await planOfPrice({ ...test, lookup_key: 'keyed' }, deps)).toEqual({
      planKey: 'keyed',
      line: null,
    });
    expect((await planOfPrice({ ...test, livemode: true }, deps)).line?.id).toBe(line.id);
  });

  it('a failure of the database is thrown, never taken for "no line"', async () => {
    const { before } = await repriced();
    const price = { ...(await priceOf(before)), lookup_key: 'another' };
    failing.add('plan_price_by_stripe');
    await expect(planOfPrice(price, deps)).rejects.toThrow('no database');
  });
});

describe('salePrice: the three cases (Q42.211)', () => {
  it('no line, or only drafts: priced exactly as priceObjectOf does', async () => {
    const p = await plan('pl', 1500);
    const as = async () => {
      const choice = await salePrice(p.key, deps);
      expect(choice).toEqual({ by: 'lookup', planKey: p.key, held: false });
      const today = await priceObjectOf(stripe, p.key, { fresh: true });
      expect(await chargedPrice(choice, deps)).toEqual(today);
      expect(await shownPrice(choice, deps)).toEqual({
        unitAmount: 1500,
        currency: 'eur',
        interval: 'month',
        tax: 'unspecified',
        seller: null,
      });
    };
    await as();
    await p.draft({ amountMinor: 1900 });
    await p.ready({ amountMinor: 2100 });
    await as();
    // Without a price of its key it has none, and that is said as today.
    const none = await salePrice((await plan()).key, deps);
    expect(none?.by).toBe('lookup');
    expect(await chargedPrice(none, deps)).toBeNull();
    expect(await shownPrice(none, deps)).toBeNull();
  });

  it('used and stopped: not sold, although the lookup key still has an active price', async () => {
    const p = await plan('pl', 1500);
    const line = await p.sell({ amountMinor: 900 });
    await p.ready({ amountMinor: 2100 });
    await p.stop(line);
    forget();
    expect(await salePrice(p.key, deps)).toBeNull();
    expect(await chargedPrice(await salePrice(p.key, deps), deps)).toBeNull();
    expect(await shownPrice(await salePrice(p.key, deps), deps)).toBeNull();
    expect(mock.prices.asked).toEqual([]);
    expect(await priceObjectOf(stripe, p.key, { fresh: true })).toMatchObject({ active: true });
  });

  it('O3: a line that exists and is not in use is neither shown nor sold', async () => {
    const p = await plan('pl', 1500);
    const sold = await p.sell({ amountMinor: 900 });
    const draft = await p.draft({ amountMinor: 100 });
    const ready = await p.ready({ amountMinor: 200, interval: 'year' });
    const choice = await salePrice(p.key, deps);
    expect(lineOf(choice)).toEqual({ line: sold.id, held: false });
    expect(await shownPrice(choice, deps)).toMatchObject({ unitAmount: 900, interval: 'month' });
    expect((await chargedPrice(choice, deps))?.id).toBe(sold.stripePriceId);
    // Nor to a company that holds nothing.
    const asks = { tenantId: newId(), planKey: p.key, subscribed: null };
    expect(lineOf(await priceFor(asks, deps))).toEqual({ line: sold.id, held: false });
    // With the sold one stopped, the two others still are not sold.
    await p.stop(sold);
    expect(await salePrice(p.key, deps)).toBeNull();
    expect([draft.inUse, ready.inUse]).toEqual([false, false]);
  });

  it('in use: the line, in the sale currency, by the month before by the year', async () => {
    const p = await plan('pl', 1500);
    const year = await p.sell({ amountMinor: 9000, interval: 'year' });
    const dollar = await p.sell({ amountMinor: 1100, currency: 'USD' });
    // EUR was first: it stays the sale currency, and its only price is the one by the year.
    expect(lineOf(await salePrice(p.key, deps))).toEqual({ line: year.id, held: false });
    const month = await p.sell({ amountMinor: 900 });
    expect(lineOf(await salePrice(p.key, deps))).toEqual({ line: month.id, held: false });
    await p.stop(year);
    await p.stop(month);
    expect(lineOf(await salePrice(p.key, deps))).toEqual({ line: dollar.id, held: false });
    forget();
    await shownPrice(await salePrice(p.key, deps), deps);
    expect(mock.prices.asked).toEqual([]);
  });

  it('when the sale currency has none in use in this mode: the currency of the line put in use first', async () => {
    const p = await plan();
    // The test lines are in use first; then live ones in CHF move the plan's one sale currency there.
    const first = await p.sell({ amountMinor: 1100, currency: 'USD' });
    await p.sell({ amountMinor: 900, currency: 'EUR' });
    const franc = await p.sell({ amountMinor: 1300, currency: 'CHF', livemode: true });
    const lines = await platformApi().plan_prices_in_use(p.key, false);
    expect(lines.saleCurrency).toBe('CHF');
    expect(lines.prices.map((line) => line.currency)).toEqual(['EUR', 'USD']);
    expect(lineOf(await salePrice(p.key, deps))).toEqual({ line: first.id, held: false });
    hosted(LIVE_KEY);
    expect(lineOf(await salePrice(p.key, deps))).toEqual({ line: franc.id, held: false });
  });

  it('a failure of the database is thrown, never answered by the lookup key', async () => {
    const p = await plan('pl', 1500);
    failing.add('plan_prices_in_use');
    await expect(salePrice(p.key, deps)).rejects.toThrow('no database');
  });
});

describe('the mode of the key (Q42.210)', () => {
  it('test lines do not exist under a live key nor live ones under a test key, and nothing is asked of Stripe', async () => {
    const p = await plan('pl', 1500);
    const test = await p.sell({ amountMinor: 900 });
    const live = await p.sell({ amountMinor: 1200, livemode: true });
    const company = await p.trial(test);
    const liveCompany = await p.trial(live);
    const ask = (tenantId: string) => ({ tenantId, planKey: p.key, subscribed: null });
    for (const [key, own, holder, other, otherHolder] of [
      [LIVE_KEY, live, liveCompany, test, company],
      [TEST_KEY, test, company, live, liveCompany],
    ] as const) {
      hosted(key);
      forget();
      expect(lineOf(await salePrice(p.key, deps))).toEqual({ line: own.id, held: false });
      expect(lineOf(await storedPrice(p.key, own.id, deps))).toEqual({ line: own.id, held: false });
      expect(await storedPrice(p.key, other.id, deps)).toBeNull();
      // The line of the other mode that a company holds is none: it gets the one of this mode.
      expect(lineOf(await priceFor(ask(holder), deps))).toEqual({ line: own.id, held: false });
      expect(lineOf(await priceFor(ask(otherHolder), deps))).toEqual({ line: own.id, held: false });
      // Nor is a line of the other mode charged or checked, if one is handed in.
      expect(await chargedPrice({ by: 'line', line: other, held: false }, deps)).toBeNull();
      expect(await checkLine(other, deps)).toBe('not_answered');
      expect(mock.prices.asked).toEqual([]);
      expect(await alerts(other)).toEqual([]);
    }
  });

  it('a plan whose only lines are of the other mode is sold by its lookup key', async () => {
    const p = await plan('pl', 1500);
    await p.sell({ amountMinor: 1200, livemode: true });
    expect(await salePrice(p.key, deps)).toEqual({ by: 'lookup', planKey: p.key, held: false });
  });

  it('hosted without a key all is null, nothing throws and nothing is asked', async () => {
    const { plan: p, before } = await repriced();
    const subscribed = await priceOf(before);
    hosted('');
    forget();
    const keyless: BillingDeps = { ...deps, stripe: createStripeClient() };
    expect(await salePrice(p.key, keyless)).toBeNull();
    expect(await storedPrice(p.key, before.id, keyless)).toBeNull();
    for (const price of [null, subscribed]) {
      const ask = { tenantId: newId(), planKey: p.key, subscribed: price };
      expect(await priceFor(ask, keyless)).toBeNull();
    }
    expect(asked).toEqual([]);
    expect(await shownPrice(null, keyless)).toBeNull();
    expect(await chargedPrice(null, keyless)).toBeNull();
    expect(await chargedPrice({ by: 'line', line: before, held: true }, keyless)).toBeNull();
    expect(await checkLine(before, keyless)).toBe('not_answered');
    expect(await alerts(before)).toEqual([]);
  });
});

describe('priceFor, rule 1: the price on the subscription', () => {
  it('its plan by our line: that price, also archived, and no other function is asked', async () => {
    const { plan: p, before, now } = await repriced();
    failing.add('tenant_own_plan');
    await stripe.prices.update(before.stripePriceId as string, { active: false });
    const subscribed = await priceOf(before);
    expect(subscribed.active).toBe(false);
    forget();
    const ask = { tenantId: newId(), planKey: p.key, subscribed };
    const choice = await priceFor(ask, deps);
    expect(subscription(choice)).toEqual({ price: subscribed.id, line: before.id, held: true });
    expect(asked).toEqual(['plan_price_by_stripe', 'plan_prices_in_use']);
    expect(await chargedPrice(choice, deps)).toBe(subscribed);
    expect(await shownPrice(choice, deps)).toEqual({
      unitAmount: 900,
      currency: 'eur',
      interval: 'month',
      tax: 'exclusive',
      seller: { key: 'us', name: 'Vanyre Group LLC' },
    });
    expect(await alerts(before)).toEqual([]);

    const present = await priceFor({ ...ask, subscribed: await priceOf(now) }, deps);
    expect(subscription(present)).toEqual({ price: now.stripePriceId, line: now.id, held: false });
    // Also when the plan is not sold any more.
    await p.stop(now);
    const stopped = await priceFor({ ...ask, subscribed: await priceOf(now) }, deps);
    expect(subscription(stopped)).toEqual({ price: now.stripePriceId, line: now.id, held: true });
  });

  it('its plan by the lookup key: that price, without lines and beside a line in use', async () => {
    const p = await plan('pl', 1500);
    failing.add('tenant_own_plan');
    const subscribed = (await priceObjectOf(stripe, p.key, { fresh: true })) as Stripe.Price;
    const ask = { tenantId: newId(), planKey: p.key, subscribed };
    const kept = { price: subscribed.id, line: null };
    expect(subscription(await priceFor(ask, deps))).toEqual({ ...kept, held: false });
    await p.sell({ amountMinor: 1900 });
    const choice = await priceFor(ask, deps);
    expect(subscription(choice)).toEqual({ ...kept, held: true });
    expect(await shownPrice(choice, deps)).toMatchObject({ unitAmount: 1500, seller: null });
  });

  it('a price that names no plan or another one is kept when tenant_own_plan says the plan', async () => {
    const { plan: p } = await repriced();
    const other = await repriced();
    const company = await p.trial();
    for (const subscribed of [await bare(), await priceOf(other.before)]) {
      forget();
      const ask = { tenantId: company, planKey: p.key, subscribed };
      const choice = await priceFor(ask, deps);
      expect(choice).toMatchObject({ by: 'subscription', price: { id: subscribed.id } });
      expect(choice?.held).toBe(true);
      expect(asked).toEqual(['plan_price_by_stripe', 'tenant_own_plan', 'plan_prices_in_use']);
      // Its failure is thrown: the price of now would be a wrong answer.
      failing.add('tenant_own_plan');
      await expect(priceFor(ask, deps)).rejects.toThrow('no database: tenant_own_plan');
      failing.clear();
    }
  });

  it('a price whose key went to a newer one is held, and a plan without lines says so', async () => {
    const p = await plan('pl', 1500);
    const company = await p.trial();
    const choice = await priceFor(
      { tenantId: company, planKey: p.key, subscribed: await bare() },
      deps,
    );
    expect(choice).toMatchObject({ by: 'subscription', held: true });
  });

  it('another plan: the price of now of that plan, and the line of the signup is not asked for', async () => {
    const own = await repriced();
    const wanted = await repriced();
    const company = await own.plan.trial(own.now);
    const ask = {
      tenantId: company,
      planKey: wanted.plan.key,
      subscribed: await priceOf(own.before),
    };
    forget();
    expect(lineOf(await priceFor(ask, deps))).toEqual({ line: wanted.now.id, held: false });
    expect(asked).not.toContain('tenant_held_price');
  });

  it('a failure to find the line of the price is thrown', async () => {
    const { plan: p, before } = await repriced();
    failing.add('plan_price_by_stripe');
    const ask = { tenantId: newId(), planKey: p.key, subscribed: await priceOf(before) };
    await expect(priceFor(ask, deps)).rejects.toThrow('no database: plan_price_by_stripe');
  });
});

describe('priceFor, rules 2 and 3: a company without a subscription', () => {
  it('the line of its signup, in use or not; tenant_own_plan is not asked', async () => {
    const p = await plan('pl', 1500);
    const before = await p.sell({ amountMinor: 900 });
    const ask = { tenantId: await p.trial(before), planKey: p.key, subscribed: null };
    failing.add('tenant_own_plan');
    expect(lineOf(await priceFor(ask, deps))).toEqual({ line: before.id, held: false });
    const now = await p.sell({ amountMinor: 1200 });
    forget();
    const choice = await priceFor(ask, deps);
    expect(lineOf(choice)).toEqual({ line: before.id, held: true });
    expect(asked).toEqual(['tenant_held_price', 'plan_prices_in_use']);
    expect(await shownPrice(choice, deps)).toMatchObject({ unitAmount: 900 });
    expect((await chargedPrice(choice, deps))?.id).toBe(before.stripePriceId);
    await p.stop(now);
    expect(lineOf(await priceFor(ask, deps))).toEqual({ line: before.id, held: true });
  });

  it('another plan than the one it holds, or nothing held: the price of now', async () => {
    const own = await repriced();
    const wanted = await repriced();
    const holder = await own.plan.trial(own.now);
    const ask = { tenantId: holder, planKey: wanted.plan.key, subscribed: null };
    expect(lineOf(await priceFor(ask, deps))).toEqual({ line: wanted.now.id, held: false });
    const without = { tenantId: await own.plan.trial(), planKey: own.plan.key, subscribed: null };
    expect(lineOf(await priceFor(without, deps))).toEqual({ line: own.now.id, held: false });
  });

  it('a failure to find the line held is thrown', async () => {
    const { plan: p } = await repriced();
    failing.add('tenant_held_price');
    const ask = { tenantId: newId(), planKey: p.key, subscribed: null };
    await expect(priceFor(ask, deps)).rejects.toThrow('no database: tenant_held_price');
  });
});

describe('storedPrice', () => {
  it('the line of that id, in use or not; of another plan or none: null, never the price of now', async () => {
    const { plan: p, before, now } = await repriced();
    const other = await repriced();
    expect(lineOf(await storedPrice(p.key, before.id, deps))).toEqual({
      line: before.id,
      held: true,
    });
    expect(lineOf(await storedPrice(p.key, now.id, deps))).toEqual({ line: now.id, held: false });
    expect(await storedPrice(p.key, other.now.id, deps)).toBeNull();
    expect(await storedPrice(p.key, newId(), deps)).toBeNull();
    failing.add('plan_price_get');
    await expect(storedPrice(p.key, now.id, deps)).rejects.toThrow('no database');
  });
});

describe('chargedPrice: the payment service compared with the line', () => {
  const charge = (line: PlanPrice) => chargedPrice({ by: 'line', line, held: false }, deps);

  it('the same: the price, read afresh each time, and no alert', async () => {
    const line = await (await plan()).sell({ amountMinor: 1234, tax: 'inclusive' });
    forget();
    expect(await charge(line)).toMatchObject({ id: line.stripePriceId, unit_amount: 1234 });
    expect(await charge(line)).toMatchObject({ id: line.stripePriceId });
    expect(mock.prices.asked).toHaveLength(2);
    expect(await checkLine(line, deps)).toBe('ok');
    expect(await alerts(line)).toEqual([]);
  });

  it.each([
    ['archived', { active: false }, 'archived'],
    ['another amount, by one', { unit_amount: 901 }, 'differs'],
    ['no amount', { unit_amount: null }, 'differs'],
    ['another currency', { currency: 'usd' }, 'differs'],
    [
      'a second currency beside its own',
      { currency_options: { usd: { unit_amount: 1100 } } },
      'differs',
    ],
    ['another interval', { recurring: { interval: 'year' } }, 'differs'],
    ['every second month', { recurring: { interval_count: 2 } }, 'differs'],
    ['by use', { recurring: { usage_type: 'metered' } }, 'differs'],
    ['paid once', { recurring: null, type: 'one_time' }, 'differs'],
    ['for ten users', { transform_quantity: { divide_by: 10, round: 'up' } }, 'differs'],
    ['tax in the price', { tax_behavior: 'inclusive' }, 'differs'],
    ['tax not set', { tax_behavior: 'unspecified' }, 'differs'],
    ['of the other mode', { livemode: true }, 'differs'],
  ])('%s: refused, with one alert that stays open', async (_what, change, reason) => {
    const line = await (await plan()).sell({ amountMinor: 900 });
    Object.assign(mock.state.prices.get(line.stripePriceId) as object, {
      ...change,
      ...(change.recurring
        ? { recurring: { ...(await priceOf(line)).recurring, ...change.recurring } }
        : {}),
    });
    expect(await checkLine(line, deps)).toBe(reason);
    // The check of a page raises nothing.
    expect(await alerts(line)).toEqual([]);
    expect(await charge(line)).toBeNull();
    expect(await charge(line)).toBeNull();
    expect(await alerts(line)).toEqual([{ reason, resolved_at: null }]);
  });

  it('its own currency among the currencies Stripe lists of a price is no difference', async () => {
    const line = await (await plan()).sell({ amountMinor: 900 });
    Object.assign(mock.state.prices.get(line.stripePriceId) as object, {
      currency_options: { eur: { unit_amount: 900 } },
    });
    expect(await checkLine(line, deps)).toBe('ok');
    expect(await charge(line)).toMatchObject({
      id: line.stripePriceId,
      currency_options: { eur: { unit_amount: 900 } },
    });
    expect(await alerts(line)).toEqual([]);
  });

  it('missing at Stripe, or never finished: refused with an alert', async () => {
    const p = await plan();
    const gone = await p.sell();
    mock.state.prices.delete(gone.stripePriceId);
    const unfinished = await p.draft();
    for (const line of [gone, unfinished]) {
      expect(await checkLine(line, deps)).toBe('missing');
      expect(await charge(line)).toBeNull();
      expect(await charge(line)).toBeNull();
      expect(await alerts(line)).toEqual([{ reason: 'missing', resolved_at: null }]);
    }
  });

  it('a service that does not answer: the error, no alert, and it is not called a difference', async () => {
    const line = await (await plan()).sell();
    mock.prices.fail('price.read', 'before', 2);
    await expect(charge(line)).rejects.toMatchObject({ type: 'StripeAPIError' });
    expect(await checkLine(line, deps)).toBe('not_answered');

    const closed = await startStripeMock({ port: 0 });
    await closed.close();
    const silent = { ...deps, stripe: createStripeClient({ mockUrl: closed.url }) };
    await expect(chargedPrice({ by: 'line', line, held: false }, silent)).rejects.toMatchObject({
      type: 'StripeConnectionError',
    });
    expect(await checkLine(line, silent)).toBe('not_answered');
    expect(await alerts(line)).toEqual([]);
    expect(await charge(line)).toMatchObject({ id: line.stripePriceId });
  });

  it('the price of a lookup key is asked for afresh, whatever was kept', async () => {
    const key = await testPlan({ mock }, 'pl', { unitAmount: 1500 });
    const choice: PriceChoice = { by: 'lookup', planKey: key, held: false };
    const old = await chargedPrice(choice, deps);
    expect(await shownPrice(choice, deps)).toMatchObject({ unitAmount: 1500 });
    Object.assign(mock.state.prices.get(old?.id as string) as object, { lookup_key: null });
    const newer = mock.addPrice({ lookup_key: key, unit_amount: 1700, tax_behavior: 'inclusive' });
    expect((await chargedPrice(choice, deps))?.id).toBe(newer.id);
    expect(await shownPrice(choice, deps)).toMatchObject({ unitAmount: 1700, tax: 'inclusive' });
  });
});

describe('currencies whose minor units are not hundredths', () => {
  // Forint have no minor unit with us and two digits at Stripe; yen none on both sides; dinar three.
  it.each([
    ['HUF', 3990, 399_000],
    ['JPY', 1500, 1500],
    ['KWD', 4125, 4125],
  ])('%s: compared in Stripe’s units and shown in ours', async (currency, ours, theirs) => {
    const p = await plan();
    const line = await p.sell({ currency, amountMinor: ours });
    const choice = await salePrice(p.key, deps);
    expect(lineOf(choice)).toEqual({ line: line.id, held: false });
    expect(await chargedPrice(choice, deps)).toMatchObject({ unit_amount: theirs });
    expect(await shownPrice(choice, deps)).toMatchObject({
      unitAmount: ours,
      currency: currency.toLowerCase(),
    });
    // What is on a subscription is shown with the same amount.
    const ask = { tenantId: newId(), planKey: p.key, subscribed: await priceOf(line) };
    expect(await shownPrice(await priceFor(ask, deps), deps)).toMatchObject({ unitAmount: ours });
    // One unit of Stripe's more is a difference, not a rounding.
    Object.assign(mock.state.prices.get(line.stripePriceId) as object, { unit_amount: theirs + 1 });
    expect(await checkLine(line, deps)).toBe('differs');
  });

  it('a currency Stripe does not have is refused', async () => {
    const line = await (await plan()).sell();
    const dinar: PlanPrice = { ...line, currency: 'IQD' };
    Object.assign(mock.state.prices.get(line.stripePriceId) as object, { currency: 'iqd' });
    expect(await checkLine(dinar, deps)).toBe('differs');
  });
});
