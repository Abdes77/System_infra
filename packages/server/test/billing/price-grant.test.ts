// TOF3S07 (Q42.304): a price staff gave one company, from the mail to the bill. The company is told first; then
// its subscription is changed so that the next period is billed at the price, once, with nothing charged or
// credited for the present one, whatever stops the sweep and whatever the company does in the same moment.
// Every amount is the one the stand-in bills. Days pass by moving back every time known of the company
// (`grant-support.ts`); the sweep is narrowed to the companies of a case, and no live call is made.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { billingAdvanceMemory, runBillingAdvance } from '../../src/billing/advance-job.ts';
import {
  applyPlanChange,
  checkPlanChange,
  PlanChangeError,
  subscriptionFields,
  updateSubscription,
} from '../../src/billing/index.ts';
import { noteBilledBefore, PRICE_QUESTIONS } from '../../src/billing/price-grant.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { adminTenant, FULL_BUDGET, platformSql } from './advance-support.ts';
import { atStripe, DAY } from './ended-support.ts';
import {
  alertsOfGrant,
  buys,
  freeCompany,
  giveLine,
  grantOf,
  HOUR,
  hourPasses,
  loggedOf,
  mailsSince,
  moneyOf,
  nextBill,
  type Payer,
  paysAt,
  periodLeft,
  pricesOf,
  type SweepHow,
  stateOfGrant,
  stepsOf,
  sweepGrants,
  takeBack,
  timePasses,
  untilEndIn,
} from './grant-support.ts';
import { type LinedPlan, type LineInput, linedPlan, retirePlans } from './price-lines.ts';
import { type BillingRig, billingRig, ensureStandardPlan } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-price-grant-'));
delete process.env.RESEND_API_KEY;

let rig: BillingRig;
const all: string[] = [];
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await platformSql('delete from platform.alerts where subject_id = any($1::text[])', [all]);
  await closeJobsHarness();
  resetJobs();
  await retirePlans();
  vi.unstubAllEnvs();
  await rig?.close();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, 30_000);

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
const sweep = (c: { tenantId: string }, how?: SweepHow) => sweepGrants(rig, [c.tenantId], how);
/** An hour later a row may be handed out again. */
const again = async (c: { tenantId: string }, how?: SweepHow) => {
  await hourPasses(c.tenantId);
  return sweep(c, how);
};

interface Case {
  c: Payer;
  plan: LinedPlan;
  /** What it pays. */
  mid: PlanPrice;
  /** What it was given. */
  given: PlanPrice;
  id: string;
  since: number;
  mails(): ReturnType<typeof mailsSince>;
}
interface How {
  /** The price it pays and the one it is given, per user. */
  from?: number;
  to?: number;
  line?: LineInput;
  seats?: number;
  trialDays?: number;
  /** The present period ends in so many days. */
  ends?: number;
}
/** A company that pays for two users and is given another price for its subscription. */
async function payer(how: How = {}): Promise<Case> {
  const plan = await linedPlan(rig, 'pg');
  const mid = await plan.sell({ amountMinor: how.from ?? 900, ...how.line });
  const given = await plan.ready({ amountMinor: how.to ?? 1200, ...how.line });
  const free = await freeCompany(rig, plan, null);
  all.push(free.tenantId);
  const c = await buys(rig, free, mid, {
    ...(how.seats ? { seats: how.seats } : {}),
    ...(how.trialDays ? { trialDays: how.trialDays } : {}),
  });
  if (how.ends !== undefined) await untilEndIn(rig, c, how.ends * DAY);
  const since = Date.now();
  const id = await giveLine(c.tenantId, given, { subscription: c.id, was: mid });
  return { c, plan, mid, given, id, since, mails: () => mailsSince(c.email, since) };
}
/** The company was told of a higher price, and its period is in its last 47 hours, 14 days and more later. */
async function inTheWindow(how: How = {}): Promise<Case> {
  const p = await payer({ ends: 20, ...how });
  await sweep(p.c);
  expect(await stateOfGrant(p.id)).toBe('told');
  await untilEndIn(rig, p.c, 47 * HOUR);
  return p;
}
/** The present period began after the mail: the stand-in begins one in the very second, and `told_at` stays when days pass. */
async function beganLater(c: Payer) {
  await new Promise((done) => setTimeout(done, 1_100));
  const start = Math.floor(Date.now() / 1000);
  for (const item of atStripe(rig, c.id).items.data) item.current_period_start = start;
}
const deps = () => ({ stripe: rig.stripe });
/** The company itself changes its plan or its number of users, as `billing.change` does. */
async function changes(c: Payer, planKey: string, seats: number) {
  const change = await checkPlanChange(
    { tenantId: c.tenantId, planKey, seats, seatsInUse: async () => 1 },
    deps(),
  );
  return applyPlanChange(c.tenantId, planKey, change, Math.floor(Date.now() / 1000), deps());
}

type Update = Parameters<Stripe['subscriptions']['update']>;
const isOurs = ([, params]: Update) =>
  params?.proration_behavior === 'none' && params.items !== undefined;
/** Runs `first` when the next change of a price by the sweep (`ours`) or of the company itself is on its way. */
function onItsWay(ours: boolean, first: () => Promise<unknown>) {
  const { subscriptions } = rig.stripe;
  const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
  let done = false;
  return vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
    if (!done && isOurs(args as unknown as Update) === ours) {
      done = true;
      await first();
    }
    return real(...args);
  }) as never);
}
/** How often the sweep changed a price at Stripe; an answer that was given before is no change. */
function countChanges() {
  const { subscriptions } = rig.stripe;
  const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
  const made: unknown[] = [];
  vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
    const answer = (await real(...args)) as Stripe.Response<Stripe.Subscription>;
    const replayed = answer.lastResponse?.headers['idempotent-replayed'] === 'true';
    if (isOurs(args as unknown as Update) && !replayed) made.push(args[1]);
    return answer;
  }) as never);
  return made;
}

describe('a higher price', () => {
  it('told first; the period that runs is not touched; the next one 14 days or more after the mail is billed at it, and every one after', async () => {
    const p = await payer({ ends: 20 });
    const before = moneyOf(rig, p.c.id);
    await sweep(p.c);
    const [mail] = await p.mails();
    expect(mail?.text).toContain('Now: €9.00 per user and month.');
    expect(mail?.text).toContain('New: €12.00 per user and month.');
    expect(mail?.text).toContain('For your 2 users that is €24.00 per month.');
    const { notBefore } = await grantOf(p.id);
    expect(mail?.text).toContain(`on or after ${notBefore?.toISOString().slice(0, 10)} (UTC)`);
    expect(mail?.text).not.toContain('Only staff read this');
    expect(await stateOfGrant(p.id)).toBe('told');
    for (const left of [10 * DAY, 49 * HOUR]) {
      await untilEndIn(rig, p.c, left);
      await sweep(p.c);
      expect(paysAt(rig, p.c.id), `${left / HOUR} h`).toEqual([900, 2]);
    }
    await untilEndIn(rig, p.c, 47 * HOUR);
    expect(await sweep(p.c)).toMatchObject({ changed: 1, failed: 0 });
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(moneyOf(rig, p.c.id)).toEqual(before);
    for (let period = 0; period < 2; period += 1) {
      expect(await nextBill(rig, p.c)).toEqual({ paid: 2400, prorations: 0 });
      await again(p.c);
    }
    expect(await p.mails()).toHaveLength(1);
    // The company's own log: the price before and after and from when, never why.
    const log = (await loggedOf(p.c.tenantId)) as Record<string, unknown>[];
    expect(log).toHaveLength(2);
    for (const row of log) {
      expect(row).toMatchObject({
        grantId: p.id,
        subscriptionId: p.c.id,
        before: { amountMinor: 900, currency: 'EUR', interval: 'month', tax: 'exclusive' },
        after: { amountMinor: 1200, currency: 'EUR', interval: 'month', tax: 'exclusive' },
        from: expect.any(String),
      });
    }
    expect(JSON.stringify(log)).not.toContain('Only staff read this');
  });

  it.each([
    [13, [1800, 2400]],
    [15, [2400, 2400]],
  ] as const)('told %i days before the period ends: the next bills are %j', async (days, bills) => {
    const p = await payer({ ends: days });
    await sweep(p.c);
    for (const bill of bills) {
      await untilEndIn(rig, p.c, 47 * HOUR);
      await sweep(p.c);
      await untilEndIn(rig, p.c, HOUR);
      await sweep(p.c);
      expect((await nextBill(rig, p.c)).paid).toBe(bill);
    }
    expect(await p.mails()).toHaveLength(1);
  });

  it('by the year', async () => {
    const p = await payer({ line: { interval: 'year' }, from: 9000, to: 12_000, ends: 100 });
    await sweep(p.c);
    expect((await p.mails())[0]?.text).toContain('New: €120.00 per user and year.');
    await untilEndIn(rig, p.c, 50 * HOUR);
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([9000, 2]);
    await untilEndIn(rig, p.c, 40 * HOUR);
    await sweep(p.c);
    expect((await nextBill(rig, p.c)).paid).toBe(24_000);
  });

  it('a sweep that was down over the 48 hours: the old price for that period, the new one for the next', async () => {
    const p = await inTheWindow();
    // Nothing ran until the period was over.
    expect(await nextBill(rig, p.c)).toEqual({ paid: 1800, prorations: 0 });
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    await untilEndIn(rig, p.c, 20 * HOUR);
    await sweep(p.c);
    expect(await nextBill(rig, p.c)).toEqual({ paid: 2400, prorations: 0 });
  });

  it('not in the last minutes of a period: it could have begun by then', async () => {
    const p = await inTheWindow();
    await untilEndIn(rig, p.c, 3 * 60_000);
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    expect(await stateOfGrant(p.id)).toBe('told');
  });

  it('of a trial with a card: the first bill is at it when the trial ends late enough, else at the price of before', async () => {
    for (const [trialDays, first] of [
      [20, 2400],
      [7, 1800],
    ] as const) {
      const p = await payer({ trialDays });
      await sweep(p.c);
      await untilEndIn(rig, p.c, 30 * HOUR);
      await sweep(p.c);
      expect(moneyOf(rig, p.c.id).bills.filter((amount) => amount > 0)).toEqual([]);
      const { invoice } = (await rig.mock.endTrial(p.c.id, 'paid')) as unknown as {
        invoice: Stripe.Invoice;
      };
      expect(invoice.amount_paid, `${trialDays} days`).toBe(first);
    }
  });

  it('overdue: the open bill stays what it was, and the next period costs the new price', async () => {
    const p = await payer({ ends: 20 });
    await rig.mock.renew(p.c.id, 'failed');
    expect(atStripe(rig, p.c.id).status).toBe('past_due');
    await untilEndIn(rig, p.c, 20 * DAY);
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('told');
    await untilEndIn(rig, p.c, 47 * HOUR);
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    const { customer } = atStripe(rig, p.c.id) as { customer: unknown };
    const invoices = [...rig.mock.state.invoices.values()] as unknown as Stripe.Invoice[];
    const open = invoices.filter((i) => i.status === 'open' && i.customer === customer);
    expect(open.map((i) => i.amount_due)).toEqual([1800]);
  });

  it('beside a metered item: only the users’ price changes, whichever comes first', async () => {
    for (const itemsFirst of ['seat', 'new'] as const) {
      const p = await payer({ ends: 20 });
      rig.mock.state.itemsFirst = itemsFirst as never;
      const metered = rig.mock.addPrice({
        lookup_key: `use_${p.plan.key}`,
        unit_amount: 1,
        usage_type: 'metered',
      });
      await rig.stripe.subscriptionItems.create({ subscription: p.c.id, price: metered.id });
      await sweep(p.c);
      await untilEndIn(rig, p.c, 47 * HOUR);
      await sweep(p.c);
      const items = (atStripe(rig, p.c.id) as unknown as Stripe.Subscription).items.data;
      expect(items.map((i) => i.price.id).sort()).toEqual(
        [metered.id, String(p.given.stripePriceId)].sort(),
      );
      expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
      rig.mock.state.itemsFirst = 'seat' as never;
    }
  });
});

describe('a price that is not higher', () => {
  it.each([
    ['lower', 700, 1400],
    ['the same amount', 900, 1800],
  ])('%s: changed right after the mail, billed from the next period on', async (_, to, bill) => {
    const p = await payer({ to });
    const before = moneyOf(rig, p.c.id);
    expect(await sweep(p.c)).toMatchObject({ changed: 0 });
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    expect((await p.mails()).map((m) => m.text)).toEqual([
      expect.stringContaining('It is charged from your next bill.'),
    ]);
    expect(await sweep(p.c)).toMatchObject({ changed: 1 });
    expect(paysAt(rig, p.c.id)).toEqual([to, 2]);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(moneyOf(rig, p.c.id)).toEqual(before);
    expect(await nextBill(rig, p.c)).toEqual({ paid: bill, prorations: 0 });
    expect(await p.mails()).toHaveLength(1);
  });

  it('just before a period ends the mail waits for the next one, or "from your next bill" would not be true', async () => {
    const p = await payer({ to: 700 });
    await untilEndIn(rig, p.c, 1 * HOUR);
    await sweep(p.c);
    expect(await p.mails()).toEqual([]);
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
    await again(p.c);
    await sweep(p.c);
    expect(await p.mails()).toHaveLength(1);
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
  });

  it('the mail waits in the queue until the period is about to end: it is not sent, and the next one says it of the next bill', async () => {
    const p = await payer({ to: 700 });
    await untilEndIn(rig, p.c, 5 * HOUR);
    await sweep(p.c, { jobs: false });
    await untilEndIn(rig, p.c, 0.5 * HOUR);
    // Only the job that waited.
    await sweep(p.c, { budget: { remainingMs: () => 0, expired: () => true } });
    expect(await p.mails()).toEqual([]);
    expect(await stateOfGrant(p.id)).toBe('open');
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
    await again(p.c);
    await sweep(p.c);
    expect(await p.mails()).toHaveLength(1);
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('a bill came before it was on the subscription, against what the mail said: staff hear of it, also once it is there', async () => {
    const p = await payer({ to: 700 });
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('told');
    // No sweep, or a silent Stripe, until the period was over.
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
    await beganLater(p.c);
    await again(p.c);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await alertsOfGrant(p.id)).toEqual([
      { rule: 'billing_price_refused', code: 'billed_before', resolved: false },
    ]);
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
  });

  it('the period ends between our reading and our change: its bill came first, and staff hear of it though the price is on by then', async () => {
    const billed = [{ rule: 'billing_price_refused', code: 'billed_before', resolved: false }];
    for (const [to, alerts] of [
      [700, billed],
      [900, []],
    ] as const) {
      const p = await payer({ to });
      await sweep(p.c);
      expect(await stateOfGrant(p.id)).toBe('told');
      const change = onItsWay(true, async () => {
        expect((await nextBill(rig, p.c)).paid).toBe(1800);
        await beganLater(p.c);
      });
      await again(p.c);
      change.mockRestore();
      expect(await stateOfGrant(p.id)).toBe('applied');
      expect(paysAt(rig, p.c.id)).toEqual([to, 2]);
      expect(await alertsOfGrant(p.id)).toEqual(alerts);
    }
  });

  it('Stripe says no until a bill came: that is an alert of its own beside the one with Stripe’s code, and it stays when the price is taken back', async () => {
    quiet();
    const p = await payer({ to: 700 });
    await sweep(p.c);
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
      const [id, params, options] = args as [string, { items: object[] }, unknown];
      const items = params.items.map((i) => ({ ...i, price: 'price_gone' }));
      return real(id, { ...params, items }, options);
    }) as never);
    await sweep(p.c);
    // (The stand-in names no code of its own.)
    const refused = { rule: 'billing_price_refused', code: 'error' };
    expect(await alertsOfGrant(p.id)).toEqual([{ ...refused, resolved: false }]);
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
    await beganLater(p.c);
    await again(p.c);
    await again(p.c);
    const billed = { rule: 'billing_price_refused', code: 'billed_before', resolved: false };
    expect(await alertsOfGrant(p.id)).toEqual([{ ...refused, resolved: false }, billed]);
    await takeBack(p.id);
    expect(await alertsOfGrant(p.id)).toEqual([{ ...refused, resolved: true }, billed]);
  });

  it('the same amount billed before it was on the subscription: nothing was wrong, staff hear nothing', async () => {
    const p = await payer({ to: 900 });
    await sweep(p.c);
    await nextBill(rig, p.c);
    await beganLater(p.c);
    await again(p.c);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('a higher price that missed its period: the company paid less than it was told, staff hear nothing', async () => {
    const p = await inTheWindow();
    await nextBill(rig, p.c);
    await untilEndIn(rig, p.c, 47 * HOUR);
    await beganLater(p.c);
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('told as one that is not higher, and then something cheaper is on the subscription: it is not charged, and staff hear of it', async () => {
    quiet();
    const p = await payer({ to: 900 });
    await sweep(p.c);
    const cheap = await p.plan.ready({ amountMinor: 500 });
    await updateSubscription(
      {
        subscriptionId: p.c.id,
        itemId: atStripe(rig, p.c.id).items.data[0]?.id as string,
        priceId: String(cheap.stripePriceId),
        quantity: 2,
        prorationBehavior: 'none',
      },
      deps(),
    );
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([500, 2]);
    expect(await alertsOfGrant(p.id)).toEqual([
      { rule: 'billing_price_refused', code: 'price_moved', resolved: false },
    ]);
    // Given anew, it is told as what it is.
    const next = await giveLine(p.c.tenantId, p.given, { subscription: p.c.id, was: cheap });
    expect((await alertsOfGrant(p.id)).map((a) => a.resolved)).toEqual([true]);
    await sweep(p.c);
    expect((await grantOf(next)).notBefore).not.toBeNull();
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([500, 2]);
  });
});

describe('a bill at the price of before, and then the price does not come or is not looked at any more', () => {
  const BILLED = { rule: 'billing_price_refused', code: 'billed_before', resolved: false };
  /** Told of 7.00 "from your next bill" while it pays 9.00. */
  async function told(how: How = {}): Promise<Case> {
    const p = await payer({ to: 700, ...how });
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('told');
    return p;
  }
  /** The next period begins, later than the mail and than whatever ended the row before it. */
  async function bill(p: Case, paid = 1800) {
    expect((await nextBill(rig, p.c)).paid).toBe(paid);
    await beganLater(p.c);
  }
  /** The sweeps of the next hours; the mails and the price on the subscription stay as they are. */
  async function hears(p: Case, alerts: unknown[]) {
    const pays = paysAt(rig, p.c.id);
    for (let hour = 0; hour < 3; hour += 1) await again(p.c);
    expect(await alertsOfGrant(p.id)).toEqual(alerts);
    expect(paysAt(rig, p.c.id)).toEqual(pays);
    expect(await p.mails()).toHaveLength(1);
    // Looked at, so nothing is asked any more.
    expect(await again(p.c)).toMatchObject({ handed: 0, asked: 0, failed: 0 });
  }
  const otherPlan = async () => {
    const plan = await linedPlan(rig, 'pg');
    await plan.sell({ amountMinor: 2000 });
    return plan;
  };
  /** Staff put the company on another plan, as `overrides.setPlan` writes it. */
  const staffMove = async (p: Case, planKey: string) => {
    await platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      p.c.tenantId,
      planKey,
    ]);
    expect(await stateOfGrant(p.id)).toBe('plan_changed');
  };

  it.each([true, false])(
    'the company cancels to the end of that period (we have heard it: %s): staff hear of the bill at once, once',
    async (heard) => {
      const p = await told();
      await bill(p);
      const cancels = () => rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: true });
      if (heard) {
        await cancels();
        await hears(p, [BILLED]);
      } else {
        await rig.hold(cancels);
        await again(p.c);
        expect(await alertsOfGrant(p.id)).toEqual([BILLED]);
      }
      expect(await stateOfGrant(p.id)).toBe('told');
      await rig.mock.endPeriod(p.c.id);
      await hears(p, [BILLED]);
      expect(await stateOfGrant(p.id)).toBe('subscription_over');
    },
  );

  it('the subscription is ended at once: staff hear of it, also when Stripe was silent at the first look', async () => {
    quiet();
    const p = await told();
    await bill(p);
    await rig.stripe.subscriptions.cancel(p.c.id);
    const silent = vi.spyOn(rig.stripe.subscriptions, 'retrieve').mockImplementation((async () => {
      throw new rig.stripe.errors.StripeConnectionError({
        message: 'no answer',
        type: 'api_error',
      } as never);
    }) as never);
    await again(p.c);
    await again(p.c);
    expect(await stateOfGrant(p.id)).toBe('subscription_over');
    expect(await alertsOfGrant(p.id)).toEqual([]);
    silent.mockRestore();
    await hears(p, [BILLED]);
  });

  it('staff put the company on another plan: they hear of it', async () => {
    const p = await told();
    await bill(p);
    await staffMove(p, (await otherPlan()).key);
    await hears(p, [BILLED]);
  });

  it('the company changes its plan: Stripe gives back what the rest of the period cost, as it was paid, and staff hear nothing', async () => {
    const p = await told();
    await bill(p);
    await changes(p.c, (await otherPlan()).key, 2);
    expect(await stateOfGrant(p.id)).toBe('plan_changed');
    await hears(p, []);
  });

  it('the row was over before that bill: nothing was promised of it any more', async () => {
    const [moved, ended] = [await told(), await told()];
    await staffMove(moved, (await otherPlan()).key);
    await bill(moved);
    await hears(moved, []);
    await rig.stripe.subscriptions.cancel(ended.c.id);
    await hears(ended, []);
    expect(await stateOfGrant(ended.id)).toBe('subscription_over');
  });

  it('taken back, and the bill came between what staff had read and what they wrote: the sweep that tells the company says it', async () => {
    const [late, before] = [await told(), await told()];
    await takeBack(before.id);
    for (const p of [late, before]) await bill(p);
    await takeBack(late.id);
    for (const [p, alerts] of [
      [late, [BILLED]],
      [before, []],
    ] as const) {
      const { tenantId, id: subscriptionId } = p.c;
      const due = [{ tenantId, id: p.id, todo: 'back' as const, subscriptionId }];
      await sweep(p.c, { platform: { tenant_prices_due: async () => due.splice(0) } });
      expect(await alertsOfGrant(p.id)).toEqual(alerts);
    }
  });

  it('a period in which it pays nothing, because staff gave it a trial: no bill, no alert', async () => {
    const p = await told();
    await beganLater(p.c);
    const sub = atStripe(rig, p.c.id) as unknown as Stripe.Subscription;
    const item = sub.items.data[0] as Stripe.SubscriptionItem;
    Object.assign(sub, {
      status: 'trialing',
      trial_start: item.current_period_start,
      trial_end: item.current_period_end,
    });
    await again(p.c);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('made with a key of the other mode: the key can say nothing of it, so nothing is asked or said', async () => {
    const p = await told();
    await bill(p);
    await staffMove(p, (await otherPlan()).key);
    const real = platformApi();
    const platform = {
      plan_price_get: async (id: string) => {
        const line = await real.plan_price_get(id);
        return line && { ...line, livemode: true };
      },
    };
    expect(await again(p.c, { platform })).toMatchObject({ handed: 1, asked: 0 });
    expect(await alertsOfGrant(p.id)).toEqual([]);
    await hears(p, [BILLED]);
  });

  it('told of a higher price from a later day, and something dearer still is on the subscription by then: nothing was said of this bill', async () => {
    const p = await payer({ to: 1200, ends: 20 });
    await sweep(p.c);
    expect((await grantOf(p.id)).notBefore).not.toBeNull();
    const dear = await p.plan.ready({ amountMinor: 1500 });
    await updateSubscription(
      {
        subscriptionId: p.c.id,
        itemId: atStripe(rig, p.c.id).items.data[0]?.id as string,
        priceId: String(dear.stripePriceId),
        quantity: 2,
        prorationBehavior: 'none',
      },
      deps(),
    );
    await bill(p, 3000);
    const sub = atStripe(rig, p.c.id) as unknown as Stripe.Subscription;
    await noteBilledBefore(platformApi(), deps(), p.c.tenantId, p.id, sub);
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('goes by what is paid on that very subscription now, and only where it can be compared and is more', async () => {
    const p = await told();
    await bill(p);
    const now = atStripe(rig, p.c.id) as unknown as Stripe.Subscription;
    const other = (await otherPlan()).key;
    const note = async (price: object, more: object = {}) => {
      const sub = { ...structuredClone(now), ...more } as Stripe.Subscription;
      const item = sub.items.data[0] as Stripe.SubscriptionItem;
      Object.assign(item, { price: { ...item.price, id: 'price_unknown', ...price } });
      await noteBilledBefore(platformApi(), deps(), p.c.tenantId, p.id, sub);
      return (await alertsOfGrant(p.id)).length;
    };
    const amount = (unit_amount: number, more: object = {}) => ({
      unit_amount,
      unit_amount_decimal: String(unit_amount),
      ...more,
    });
    const recurring = now.items.data[0]?.price.recurring;
    for (const [what, price, more] of [
      ['the same', amount(700)],
      ['less', amount(600)],
      ['tax in the price', { tax_behavior: 'inclusive' }],
      ['another currency', { currency: 'usd' }],
      ['by the year', { recurring: { ...recurring, interval: 'year' } }],
      ['every three months', { recurring: { ...recurring, interval_count: 3 } }],
      ['no amount', { unit_amount: null, unit_amount_decimal: null }],
      ['another plan', { lookup_key: other }],
      ['another subscription', {}, { id: 'sub_other' }],
    ] as [string, object, object?][]) {
      expect(await note(price, more), what).toBe(0);
    }
    expect(await note(amount(701))).toBe(1);
    expect(await note({})).toBe(1);
  });
});

describe('a company without a subscription', () => {
  async function free(how: { held?: number; to?: number } = {}) {
    const plan = await linedPlan(rig, 'pf');
    const mid = await plan.sell({ amountMinor: how.held ?? 900 });
    const given = await plan.ready({ amountMinor: how.to ?? 1200 });
    const c = await freeCompany(rig, plan, mid);
    all.push(c.tenantId);
    const since = Date.now();
    const id = await giveLine(c.tenantId, given, { was: mid });
    return { c, plan, mid, given, id, mails: () => mailsSince(c.email, since) };
  }

  it('is told once that it counts from the day it buys; nothing is asked of Stripe', async () => {
    const p = await free();
    const requests = vi.spyOn(rig.stripe.subscriptions, 'retrieve');
    expect(await sweep(p.c)).toMatchObject({ handed: 1, asked: 0, changed: 0 });
    const [mail] = await p.mails();
    expect(mail?.text).toContain(
      'This change charges you nothing. The new price counts from the day you buy.',
    );
    expect(mail?.text).toContain('Now: €9.00 per user and month.');
    await again(p.c);
    expect(requests).not.toHaveBeenCalled();
    expect(await p.mails()).toHaveLength(1);
    expect(await stateOfGrant(p.id)).toBe('told');
  });

  it('buys at the price given: it is applied once the subscription was read, and nobody writes again', async () => {
    const p = await free();
    await sweep(p.c);
    const c = await buys(rig, p.c, p.given);
    expect(await grantOf(p.id)).toMatchObject({ subscription: c.id, applied: false });
    await sweep(c);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await p.mails()).toHaveLength(1);
    expect((await nextBill(rig, c)).paid).toBe(2400);
    // It bought at it: nothing was changed, so the log of the company says no change.
    expect(await stepsOf(c.tenantId)).toEqual(['told']);
  });

  it('buys at the price of an older page: told again, of that subscription, and charged 14 days after that mail', async () => {
    const p = await free();
    await sweep(p.c);
    const c = await buys(rig, p.c, p.mid);
    await sweep(c);
    const mails = await p.mails();
    expect(mails.map((m) => m.text)).toEqual([
      expect.stringContaining('from the day you buy'),
      expect.stringContaining('the first billing period that begins on or after'),
    ]);
    await untilEndIn(rig, c, 47 * HOUR);
    await sweep(c);
    expect((await nextBill(rig, c)).paid).toBe(2400);
    expect(await p.mails()).toHaveLength(2);
  });

  it('a subscription nobody noted is found: the company is not told that it has none', async () => {
    const p = await free();
    const since = Date.now();
    let bought: Payer | undefined;
    // Its events are lost; only our row says that it runs.
    await rig.hold(async () => {
      bought = await buys(rig, p.c, p.mid).catch(() => undefined);
    });
    const sub = [...rig.mock.state.subscriptions.values()].find(
      (s) => (s as unknown as Stripe.Subscription).metadata.tenantId === p.c.tenantId,
    ) as unknown as Stripe.Subscription;
    expect(bought).toBeUndefined();
    await saveSubscription(p.c.tenantId, p.plan.key, subscriptionFields(sub));
    expect((await grantOf(p.id)).subscription).toBeNull();
    await sweep(p.c);
    expect((await grantOf(p.id)).subscription).toBe(sub.id);
    expect((await mailsSince(p.c.email, since)).map((m) => m.text)).toEqual([
      expect.stringContaining('the first billing period that begins on or after'),
    ]);
  });

  it('buys in another currency: it stays as it is, nobody is written to, staff hear of it', async () => {
    quiet();
    const plan = await linedPlan(rig, 'pf');
    await plan.sell({ amountMinor: 900 });
    const [dollar, yearly] = [
      await plan.ready({ amountMinor: 1000, currency: 'USD' }),
      await plan.ready({ amountMinor: 9000, interval: 'year' }),
    ];
    const given = await plan.ready({ amountMinor: 700 });
    for (const other of [dollar, yearly]) {
      const c = await freeCompany(rig, plan, null);
      all.push(c.tenantId);
      const since = Date.now();
      const id = await giveLine(c.tenantId, given);
      const payerNow = await buys(rig, c, other);
      const update = vi.spyOn(rig.stripe.subscriptions, 'update');
      await sweep(payerNow);
      await again(payerNow);
      expect(update).not.toHaveBeenCalled();
      expect(paysAt(rig, payerNow.id)).toEqual([other.amountMinor, 2]);
      expect(await mailsSince(c.email, since)).toEqual([]);
      expect(await stateOfGrant(id)).toBe('open');
      expect(await alertsOfGrant(id)).toEqual([
        { rule: 'billing_price_refused', code: 'other_terms', resolved: false },
      ]);
      update.mockRestore();
    }
  });
});

describe('a price that cannot be compared or sold here', () => {
  it('what is paid cannot be said exactly: the new one counts as higher, though it looks the same', async () => {
    const plan = await linedPlan(rig, 'pf');
    // 900.50 in a currency without decimals, which a page shows as 901.
    const product = (await rig.stripe.products.create({ name: 'Odd' })).id;
    const odd = await rig.stripe.prices.create({
      currency: 'isk',
      product,
      unit_amount: 90_050,
      recurring: { interval: 'month' },
      tax_behavior: 'exclusive',
    });
    const given = await plan.ready({ amountMinor: 901, currency: 'ISK' });
    const free = await freeCompany(rig, plan, null);
    all.push(free.tenantId);
    const c = await buys(rig, free, { ...given, stripePriceId: odd.id });
    const since = Date.now();
    const id = await giveLine(c.tenantId, given, { subscription: c.id });
    await sweep(c);
    expect((await grantOf(id)).notBefore).not.toBeNull();
    const [mail] = await mailsSince(c.email, since);
    expect(mail?.text).toContain('the first billing period that begins on or after');
    expect(mail?.text).not.toContain('Now:');
    await again(c);
    expect(paysAt(rig, c.id)).toEqual([90_050, 2]);
  });

  it('a price of 0 is on the subscription: Stripe would begin a period and charge at once, so nothing is told or changed, and staff hear of it', async () => {
    for (const amountMinor of [700, 1200]) {
      const plan = await linedPlan(rig, 'pf');
      const given = await plan.ready({ amountMinor });
      const nothing = await rig.stripe.prices.create({
        currency: 'eur',
        product: `erp_plan_${plan.key}`,
        unit_amount: 0,
        recurring: { interval: 'month' },
        tax_behavior: 'exclusive',
      });
      const free = await freeCompany(rig, plan, null);
      all.push(free.tenantId);
      const c = await buys(rig, free, { ...given, stripePriceId: nothing.id });
      const since = Date.now();
      const id = await giveLine(c.tenantId, given, { subscription: c.id });
      const update = vi.spyOn(rig.stripe.subscriptions, 'update');
      for (let sweeps = 0; sweeps < 2; sweeps += 1) await again(c);
      await untilEndIn(rig, c, 20 * HOUR);
      await again(c);
      expect(update).not.toHaveBeenCalled();
      expect(await mailsSince(c.email, since)).toEqual([]);
      expect(await alertsOfGrant(id)).toEqual([
        { rule: 'billing_price_refused', code: 'free_now', resolved: false },
      ]);
      update.mockRestore();
    }
  });

  it('a price in steps is on the subscription, which can be 0 for its users: nothing is told or changed, and staff hear of it', async () => {
    const plan = await linedPlan(rig, 'pf');
    const [steps, given] = [
      await plan.ready({ amountMinor: 900 }),
      await plan.ready({ amountMinor: 1200 }),
    ];
    const free = await freeCompany(rig, plan, null);
    all.push(free.tenantId);
    const c = await buys(rig, free, steps);
    // As Stripe answers one: the amounts are in `tiers`, which it sends only when asked.
    for (const item of atStripe(rig, c.id).items.data) {
      const inSteps = { unit_amount: null, unit_amount_decimal: null, billing_scheme: 'tiered' };
      item.price = { ...item.price, ...inSteps } as never;
    }
    const since = Date.now();
    const id = await giveLine(c.tenantId, given, { subscription: c.id });
    const update = vi.spyOn(rig.stripe.subscriptions, 'update');
    await sweep(c);
    await untilEndIn(rig, c, 20 * HOUR);
    await again(c);
    expect(update).not.toHaveBeenCalled();
    expect(await mailsSince(c.email, since)).toEqual([]);
    expect(await alertsOfGrant(id)).toEqual([
      { rule: 'billing_price_refused', code: 'free_now', resolved: false },
    ]);
  });

  it('made with a key of the other mode: nobody is told, staff hear of it', async () => {
    const plan = await linedPlan(rig, 'pf');
    const c = await freeCompany(rig, plan, null);
    all.push(c.tenantId);
    const since = Date.now();
    const id = await giveLine(c.tenantId, await plan.ready({ amountMinor: 700, livemode: true }));
    await sweep(c);
    expect(await mailsSince(c.email, since)).toEqual([]);
    expect(await alertsOfGrant(id)).toEqual([
      { rule: 'billing_price_refused', code: 'other_mode', resolved: false },
    ]);
  });
});

describe('a company that goes on with an offer after its plan ended (6190)', () => {
  // What it was told of the old subscription is never told again or put on it. A price given now is shown, told
  // once, and paid when it buys.
  const over = ['canceled', 'unpaid', 'paused'] as const;
  it.each(over)('its old subscription is %s', async (status) => {
    const p = await inTheWindow();
    const offer = newId();
    const own = await p.plan.ready({ amountMinor: 800 });
    await platformSql(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, limits, price_id, created_by)
       values ($1::uuid, 'campaign', $2, $3, null, false, '{}', $4::uuid, $1::uuid)`,
      [offer, `pg-${offer.slice(-12)}`, p.plan.key, own.id],
    );
    await platformSql('update platform.plans set next_family = $2::uuid where key = $1', [
      p.plan.key,
      offer,
    ]);
    await rig.hold(() => rig.mock.cancel(p.c.id));
    Object.assign(atStripe(rig, p.c.id), { status });
    await platformSql(
      `update auth.subscription
          set status = $2, cancel_at_period_end = $2 = 'canceled',
              ended_at = case when $2 = 'canceled' then now() end
        where stripe_subscription_id = $1`,
      [p.c.id, status],
    );
    if (status !== 'canceled') {
      // (One that is cancelled beside it, so that an end is known.)
      await platformSql(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_subscription_id, status, period_end, cancel_at_period_end, ended_at)
         values ($1::uuid, $2, $3::uuid, $4, 'canceled', now(), true, now())`,
        [newId(), p.plan.key, p.c.tenantId, `sub_before_${newId()}`],
      );
    }
    await timePasses(rig, p.c, 80 * DAY);
    const api = platformApi();
    expect(await api.tenant_take_offer(p.c.tenantId, offer)).toMatchObject({ taken: true });
    const shown = async () => (await api.tenant_held_price(p.c.tenantId, false))?.amountMinor;
    expect(await shown()).toBe(800);
    const quietly = await again(p.c);
    expect(quietly).toMatchObject({ asked: 0, changed: 0 });
    expect(await p.mails()).toHaveLength(1);
    expect(await stateOfGrant(p.id)).toBe(status === 'canceled' ? 'subscription_over' : 'told');

    const given = await p.plan.ready({ amountMinor: 700 });
    const id = await giveLine(p.c.tenantId, given, { was: own });
    expect(await shown()).toBe(700);
    for (let sweeps = 0; sweeps < 3; sweeps += 1) {
      expect(await again(p.c)).toMatchObject({ asked: 0, changed: 0 });
    }
    const mails = await p.mails();
    expect(mails).toHaveLength(2);
    expect(mails[1]?.text).toContain('Now: €8.00 per user and month. New: €7.00');
    expect(mails[1]?.text).toContain('The new price counts from the day you buy.');
    const now = await buys(rig, p.c, given);
    await again(now);
    expect(await grantOf(id)).toMatchObject({ subscription: now.id, applied: true, why: null });
    expect(await nextBill(rig, now)).toEqual({ paid: 1400, prorations: 0 });
    expect(await p.mails()).toHaveLength(2);
    expect(await alertsOfGrant(id)).toEqual([]);
  });
});

describe('two subscriptions side by side', () => {
  it('a price seen on the other one is not taken for this one: it still comes', async () => {
    const p = await payer({ ends: 20 });
    await sweep(p.c);
    // Staff made a second one at Stripe, which has the price that was given, and it is noted.
    const beside = structuredClone(atStripe(rig, p.c.id)) as unknown as Stripe.Subscription;
    beside.id = `${p.c.id}_b`;
    const [item] = beside.items.data;
    Object.assign(item ?? {}, {
      id: `si_${beside.id}`,
      price: structuredClone(rig.mock.state.prices.get(String(p.given.stripePriceId))),
    });
    rig.mock.state.subscriptions.set(beside.id, beside as never);
    await saveSubscription(p.c.tenantId, p.plan.key, subscriptionFields(beside));
    await platformApi().tenant_price_note(p.c.tenantId, p.given.id);
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('told');
    await untilEndIn(rig, p.c, 47 * HOUR);
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    expect((await nextBill(rig, p.c)).paid).toBe(2400);
  });
});

describe('what happens between the mail and the change', () => {
  it('a cancellation: nothing is changed, and the price ends with the subscription', async () => {
    const p = await inTheWindow();
    await rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: true });
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    await rig.mock.endPeriod(p.c.id);
    await again(p.c);
    expect(await stateOfGrant(p.id)).toBe('subscription_over');
    expect(moneyOf(rig, p.c.id).bills).toEqual([1800]);
  });

  it('a cancellation that is taken back: the price comes', async () => {
    const p = await inTheWindow();
    await rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: true });
    await sweep(p.c);
    await rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: false });
    await sweep(p.c);
    expect((await nextBill(rig, p.c)).paid).toBe(2400);
  });

  it('a cancellation at Stripe that we have not heard of: nothing is told or changed', async () => {
    const [told, untold] = [await inTheWindow(), await payer({ to: 700 })];
    await rig.hold(async () => {
      for (const { c } of [told, untold]) {
        await rig.stripe.subscriptions.update(c.id, { cancel_at_period_end: true });
      }
    });
    await sweep(told.c);
    await sweep(untold.c);
    expect(paysAt(rig, told.c.id)).toEqual([900, 2]);
    expect(await untold.mails()).toEqual([]);
  });

  it('a cancellation in the same second is not undone', async () => {
    const p = await inTheWindow();
    onItsWay(true, () => rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: true }));
    await sweep(p.c);
    expect(atStripe(rig, p.c.id)).toMatchObject({ cancel_at_period_end: true });
  });

  it('cancelled before it was told: no mail; told once that is taken back', async () => {
    const p = await payer({ to: 700 });
    await rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: true });
    await sweep(p.c);
    expect(await p.mails()).toEqual([]);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    await rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: false });
    await again(p.c);
    expect(await p.mails()).toHaveLength(1);
  });

  it('cancelled while the mail waits to be sent: it is not sent', async () => {
    const p = await payer({ to: 700 });
    await sweep(p.c, { jobs: false });
    await rig.stripe.subscriptions.update(p.c.id, { cancel_at_period_end: true });
    await sweep(p.c);
    expect(await p.mails()).toEqual([]);
    expect(await stateOfGrant(p.id)).toBe('open');
  });

  it('taken back, or told already, while the mail waits to be sent: it is not sent', async () => {
    const [back, told] = [await payer({ to: 700 }), await payer({ to: 700 })];
    for (const { c } of [back, told]) await sweep(c, { jobs: false });
    await takeBack(back.id);
    await platformApi().tenant_price_told(told.c.tenantId, told.id, told.c.id);
    for (const { c, mails } of [back, told]) {
      await sweep(c, { budget: { remainingMs: () => 0, expired: () => true } });
      expect(await mails()).toEqual([]);
    }
  });

  it('cancelled to a day of a later period: that period is billed, so the price comes', async () => {
    const p = await payer({ to: 700 });
    await rig.stripe.subscriptions.update(p.c.id, {
      cancel_at: Math.floor(Date.now() / 1000) + 45 * 86_400,
    });
    await sweep(p.c);
    await sweep(p.c);
    expect(await p.mails()).toHaveLength(1);
    expect(paysAt(rig, p.c.id)).toEqual([700, 2]);
  });

  it('given up by Stripe, which we have not heard: nothing is changed or told', async () => {
    const p = await payer({ to: 700 });
    (atStripe(rig, p.c.id) as { status: string }).status = 'unpaid';
    await sweep(p.c);
    await again(p.c);
    expect(await p.mails()).toEqual([]);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
  });

  it('a change of plan ends it', async () => {
    const p = await inTheWindow();
    const other = await linedPlan(rig, 'pg');
    await other.sell({ amountMinor: 2000 });
    await changes(p.c, other.key, 2);
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('plan_changed');
    expect(paysAt(rig, p.c.id)).toEqual([2000, 2]);
  });

  it('a change of plan at Stripe that we have not heard of: the price of the plan it left is not put over it', async () => {
    const p = await inTheWindow();
    const other = await linedPlan(rig, 'pg');
    const line = await other.sell({ amountMinor: 2000 });
    await rig.hold(() =>
      updateSubscription(
        {
          subscriptionId: p.c.id,
          itemId: atStripe(rig, p.c.id).items.data[0]?.id as string,
          priceId: String(line.stripePriceId),
          quantity: 2,
          prorationBehavior: 'always_invoice',
        },
        deps(),
      ),
    );
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([2000, 2]);
    expect(await stateOfGrant(p.id)).toBe('plan_changed');
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('a change of plan in the same second: the company’s is made, ours is not, and staff hear nothing', async () => {
    const p = await inTheWindow();
    const other = await linedPlan(rig, 'pg');
    await other.sell({ amountMinor: 2000 });
    onItsWay(true, () => changes(p.c, other.key, 2));
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([2000, 2]);
    expect(await stateOfGrant(p.id)).toBe('plan_changed');
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('a user added in the same second, before our change: the users paid for stay, and the price follows', async () => {
    const p = await inTheWindow();
    onItsWay(true, () => changes(p.c, p.plan.key, 3));
    expect(await sweep(p.c)).toMatchObject({ changed: 0, failed: 0 });
    expect(paysAt(rig, p.c.id)).toEqual([900, 3]);
    expect(await stateOfGrant(p.id)).toBe('told');
    expect(await alertsOfGrant(p.id)).toEqual([]);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 3]);
    expect((await nextBill(rig, p.c)).paid).toBe(3600);
  });

  it('a user taken away before it, whose credit waits for the next bill: the credit stays as it was, and that bill has it and the new price', async () => {
    const p = await payer({ ends: 20, seats: 3 });
    await sweep(p.c);
    await changes(p.c, p.plan.key, 2);
    const waiting = () =>
      (rig.mock.state.pending.get(p.c.id) ?? []).map((l) => (l as { amount: number }).amount);
    const credit = waiting();
    const sum = credit.reduce((all, amount) => all + amount, 0);
    expect(sum).toBeLessThan(0);
    await untilEndIn(rig, p.c, 47 * HOUR);
    expect(await sweep(p.c)).toMatchObject({ changed: 1 });
    expect(waiting()).toEqual(credit);
    expect((await nextBill(rig, p.c)).paid).toBe(2400 + sum);
    expect(waiting()).toEqual([]);
    expect((await nextBill(rig, p.c)).paid).toBe(2400);
  });

  it('a user added in the same second, after our change: refused, and right at the second try', async () => {
    const p = await payer({ to: 700 });
    await sweep(p.c);
    onItsWay(false, () => sweep(p.c, { jobs: false }));
    await expect(changes(p.c, p.plan.key, 3)).rejects.toBeInstanceOf(PlanChangeError);
    expect(paysAt(rig, p.c.id)).toEqual([700, 2]);
    await changes(p.c, p.plan.key, 3);
    expect(paysAt(rig, p.c.id)).toEqual([700, 3]);
    expect(await stateOfGrant(p.id)).toBe('applied');
  });

  it('something is written between our reading and our change: nothing is sent', async () => {
    const p = await inTheWindow();
    const real = platformApi();
    const made = countChanges();
    await sweep(p.c, {
      platform: {
        tenant_price_may_change: async (...args) => {
          const may = await real.tenant_price_may_change(...args);
          await rig.mock.setQuantity(p.c.id, 5);
          return may;
        },
      },
    });
    expect(made).toEqual([]);
    expect(paysAt(rig, p.c.id)).toEqual([900, 5]);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 5]);
  });

  it('another price, before it came: told of that one instead, and only that one is charged', async () => {
    const p = await inTheWindow();
    const second = await p.plan.ready({ amountMinor: 1000 });
    const id = await giveLine(p.c.tenantId, second, { subscription: p.c.id, was: p.mid });
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    const mails = await p.mails();
    expect(mails).toHaveLength(2);
    expect(mails[1]?.text).toContain('New: €10.00 per user and month.');
    expect(mails[1]?.text).toContain('This replaces what we wrote to you on');
    // Counted from its own mail: not for the period that begins in two days.
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
    await untilEndIn(rig, p.c, 40 * HOUR);
    await sweep(p.c);
    expect((await nextBill(rig, p.c)).paid).toBe(2000);
    expect([await stateOfGrant(p.id), await stateOfGrant(id)]).toEqual(['replaced', 'applied']);
    await again(p.c);
    expect(await p.mails()).toHaveLength(2);
  });

  it('taken back after the mail: never charged, and one more mail says what holds', async () => {
    const p = await inTheWindow();
    await takeBack(p.id, 10);
    await again(p.c);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    const mails = await p.mails();
    expect(mails).toHaveLength(2);
    expect(mails[1]?.text).toContain(
      'That price does not come. Your price is €9.00 per user and month.',
    );
    expect(await grantOf(p.id)).toMatchObject({ why: 'taken_back', backTold: true });
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
  });

  it('another price is given while the mail that the first does not come waits to be sent: only the newer one is told', async () => {
    const p = await inTheWindow();
    await takeBack(p.id, 10);
    await again(p.c, { jobs: false });
    const second = await p.plan.ready({ amountMinor: 1000 });
    await giveLine(p.c.tenantId, second, { subscription: p.c.id, was: p.mid });
    // Only the job that waited.
    await sweep(p.c, { budget: { remainingMs: () => 0, expired: () => true } });
    expect(await p.mails()).toHaveLength(1);
    await sweep(p.c);
    const mails = await p.mails();
    expect(mails).toHaveLength(2);
    expect(mails[1]?.text).toContain('New: €10.00 per user and month.');
  });

  it('taken back before the mail: nobody is written to', async () => {
    const p = await payer();
    await takeBack(p.id, 10);
    await sweep(p.c);
    expect(await p.mails()).toEqual([]);
    expect(await grantOf(p.id)).toMatchObject({ told: false, backTold: false });
  });

  it('taken back in the same second: the price of before is put back, and the mail says it', async () => {
    const p = await inTheWindow();
    onItsWay(true, () => takeBack(p.id, 10));
    await sweep(p.c);
    // At once: the period may end before the next sweep.
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    expect((await p.mails()).at(-1)?.text).toContain('Your price is €9.00 per user and month.');
    expect(await nextBill(rig, p.c)).toEqual({ paid: 1800, prorations: 0 });
    expect(await alertsOfGrant(p.id)).toEqual([]);
  });

  it('taken back in the same second, and then the process died: put back by the next sweep', async () => {
    quiet();
    const p = await inTheWindow();
    onItsWay(true, () => takeBack(p.id, 10));
    const died = async () => {
      throw new Error('the process died');
    };
    await rig.hold(() => sweep(p.c, { platform: { billing_subscription_save: died } }));
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
  });

  it('taken back in the same second, and Stripe does not put the price of before back: nobody is told that it holds, staff hear of it, and it is tried again', async () => {
    quiet();
    const p = await inTheWindow();
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    let calls = 0;
    vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === 1) await takeBack(p.id, 10);
      // The one that puts back is for a price Stripe does not have any more.
      if (calls === 1 || calls > 3) return real(...args);
      const [id, params, options] = args as [string, { items: object[] }, unknown];
      const items = params.items.map((i) => ({ ...i, price: 'price_gone' }));
      return real(id, { ...params, items }, options);
    }) as never);
    await sweep(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    expect(await p.mails()).toHaveLength(1);
    expect((await alertsOfGrant(p.id)).map((a) => a.resolved)).toEqual([false]);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    expect((await p.mails()).at(-1)?.text).toContain('Your price is €9.00 per user and month.');
    expect((await alertsOfGrant(p.id)).map((a) => a.resolved)).toEqual([true]);
  });

  it('a lower one taken back in the same second stays: nobody pays more without 14 days; staff hear of it', async () => {
    quiet();
    const p = await payer({ to: 700 });
    await sweep(p.c);
    onItsWay(true, () => takeBack(p.id, 10));
    await sweep(p.c);
    await again(p.c);
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([700, 2]);
    // What it was told holds: a mail that says "that price does not come" would not be true.
    expect(await p.mails()).toHaveLength(1);
    expect(await grantOf(p.id)).toMatchObject({ why: 'taken_back', backTold: true });
    expect(await alertsOfGrant(p.id)).toEqual([
      { rule: 'billing_price_refused', code: 'taken_back_late', resolved: false },
    ]);
  });

  it.each([1200, 700])(
    'taken back before the sweep put it on, and then the company gets that price (%i) another way: it stays, and nobody hears of it',
    async (to) => {
      const p = await payer({ to, ends: 20 });
      await sweep(p.c);
      expect(await stateOfGrant(p.id)).toBe('told');
      await takeBack(p.id, 10);
      await updateSubscription(
        {
          subscriptionId: p.c.id,
          itemId: atStripe(rig, p.c.id).items.data[0]?.id as string,
          priceId: String(p.given.stripePriceId),
          quantity: 2,
          prorationBehavior: 'none',
        },
        deps(),
      );
      await again(p.c);
      await again(p.c);
      expect(paysAt(rig, p.c.id)).toEqual([to, 2]);
      expect(await p.mails()).toHaveLength(1);
      expect(await alertsOfGrant(p.id)).toEqual([]);
      expect(await grantOf(p.id)).toMatchObject({ why: 'taken_back', backTold: true });
    },
  );

  it('staff saw it as the price held and took it back in the same second: it stays', async () => {
    const p = await inTheWindow();
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    const update = vi.spyOn(subscriptions, 'update').mockImplementation((async (
      ...args: unknown[]
    ) => {
      const answer = await real(...args);
      // What `tenants.price.give` of staff writes when the price named is the one on the subscription.
      await takeBack(p.id);
      await platformApi().tenant_price_back_told(p.c.tenantId, p.id);
      return answer;
    }) as never);
    await sweep(p.c);
    await again(p.c);
    expect(update).toHaveBeenCalledTimes(1);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    expect(await p.mails()).toHaveLength(1);
  });

  it('taken back from a company without a subscription: told what it would pay', async () => {
    const plan = await linedPlan(rig, 'pf');
    const mid = await plan.sell({ amountMinor: 900 });
    const c = await freeCompany(rig, plan, mid);
    all.push(c.tenantId);
    const since = Date.now();
    const id = await giveLine(c.tenantId, await plan.ready({ amountMinor: 700 }), { was: mid });
    await sweep(c);
    await takeBack(id, 10);
    await again(c);
    await again(c);
    const mails = await mailsSince(c.email, since);
    expect(mails).toHaveLength(2);
    expect(mails[1]?.text).toContain('Your price is €9.00 per user and month.');
  });
});

describe('stopped at any point and run again', () => {
  const gone = async () => {
    throw new Error('the process died');
  };
  type Api = ReturnType<typeof platformApi>;
  /** `after`: the function did its work, and its answer was lost. */
  const dies = (name: keyof Api, after: boolean): SweepHow => ({
    platform: {
      [name]: async (...args: never[]) => {
        if (after) await (platformApi()[name] as (...a: never[]) => Promise<unknown>)(...args);
        return gone();
      },
    },
  });

  it.each([
    ['tenant_price_get', false],
    ['tenant_price_telling', false],
    ['tenant_price_telling', true],
  ] as const)('while it is told: at %s (after it: %s)', async (name, after) => {
    quiet();
    const p = await payer({ to: 700 });
    await sweep(p.c, dies(name, after));
    await again(p.c);
    await again(p.c);
    expect(await p.mails()).toHaveLength(1);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
    expect(await stepsOf(p.c.tenantId)).toEqual(['changed', 'told']);
  });

  it('the job never ran, or died after the mail and before it was noted: one mail, one change', async () => {
    quiet();
    const p = await payer({ to: 700 });
    await sweep(p.c, { jobs: false });
    expect(await p.mails()).toEqual([]);
    await hourPasses(p.c.tenantId);
    // This time the sweep mails itself, and dies with the mail sent.
    await sweep(p.c, { ...dies('tenant_price_told', false), jobs: false });
    expect(await p.mails()).toHaveLength(1);
    expect(await stateOfGrant(p.id)).toBe('open');
    const made = countChanges();
    await again(p.c);
    await again(p.c);
    expect(await p.mails()).toHaveLength(1);
    expect(made).toHaveLength(1);
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
  });

  it.each([
    ['tenant_price_may_change', true],
    ['billing_subscription_save', false],
    ['billing_subscription_save', true],
    ['tenant_price_applied', false],
    ['tenant_price_applied', true],
  ] as const)('while it is changed: at %s (after it: %s)', async (name, after) => {
    quiet();
    const p = await inTheWindow();
    const before = moneyOf(rig, p.c.id);
    const made = countChanges();
    await rig.hold(() => sweep(p.c, dies(name, after)));
    await again(p.c);
    await again(p.c);
    expect(made).toHaveLength(1);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 2]);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(moneyOf(rig, p.c.id)).toEqual(before);
    expect(await nextBill(rig, p.c)).toEqual({ paid: 2400, prorations: 0 });
    expect(await p.mails()).toHaveLength(1);
  });

  it.each([
    [true, 'did it'],
    [false, 'did not do it'],
  ])('Stripe’s answer is lost, and it %s (%s): one change, and it is billed', async (did) => {
    quiet();
    const p = await inTheWindow();
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    const lost = vi.spyOn(subscriptions, 'update').mockImplementationOnce((async (
      ...args: unknown[]
    ) => {
      if (did) await rig.hold(() => real(...args));
      throw new rig.stripe.errors.StripeConnectionError({
        message: 'no answer',
        type: 'api_error',
      } as never);
    }) as never);
    await sweep(p.c);
    expect(await stateOfGrant(p.id)).toBe('told');
    lost.mockRestore();
    const made = countChanges();
    await again(p.c);
    expect(made).toHaveLength(did ? 0 : 1);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await nextBill(rig, p.c)).toEqual({ paid: 2400, prorations: 0 });
  });

  it('two at once, handed the same row: one mail, one change', async () => {
    const p = await payer({ to: 700 });
    /** Hands both of two sweeps the same row, once each. */
    const twice = async () => {
      const [due] = await pricesOf([p.c.tenantId]).tenant_prices_due('eu', 1);
      expect(due).toBeDefined();
      const one = (): SweepHow => {
        let handed = false;
        return {
          platform: {
            tenant_prices_due: async () => {
              if (handed || !due) return [];
              handed = true;
              return [due];
            },
          },
        };
      };
      await Promise.all([sweep(p.c, one()), sweep(p.c, one())]);
    };
    await twice();
    expect(await p.mails()).toHaveLength(1);
    const made = countChanges();
    await twice();
    expect(made).toHaveLength(1);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
    expect(await stepsOf(p.c.tenantId)).toEqual(['changed', 'told']);
  });

  it('an answer that was given before is an older one: what Stripe has now is saved', async () => {
    const p = await payer({ to: 700 });
    await sweep(p.c);
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(subscriptions, 'update').mockImplementationOnce((async (...args: unknown[]) => {
      // Another sweep had made the very same change, and a user was added since. Of neither we have heard.
      await rig.hold(async () => {
        await real(...args);
        await rig.mock.setQuantity(p.c.id, 5);
      });
      return real(...args);
    }) as never);
    await sweep(p.c);
    const [row] = await platformSql(
      'select seats from auth.subscription where stripe_subscription_id = $1',
      [p.c.id],
    );
    expect(row?.seats).toBe(5);
    expect(await stateOfGrant(p.id)).toBe('applied');
  });
});

describe('nobody can be told, or Stripe does not do it', () => {
  it('nobody has a mail address: nothing changes at Stripe, one alert, told once somebody is there', async () => {
    quiet();
    const p = await payer({ to: 700 });
    await platformSql(
      'update platform.tenant_billing set billing_user_id = null where tenant_id = $1::uuid',
      [p.c.tenantId],
    );
    for (let hour = 0; hour < 3; hour += 1) await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    expect(await stateOfGrant(p.id)).toBe('open');
    expect(await alertsOfGrant(p.id)).toEqual([
      { rule: 'billing_price_untold', code: 'nobody', resolved: false },
    ]);
    // The log of the company says it once, however often it was tried.
    expect(await stepsOf(p.c.tenantId)).toEqual(['told']);
    await platformSql(
      'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
      [p.c.tenantId, p.c.userId],
    );
    await again(p.c);
    expect((await alertsOfGrant(p.id)).map((a) => a.resolved)).toEqual([true]);
    await sweep(p.c);
    expect((await nextBill(rig, p.c)).paid).toBe(1400);
  });

  it('a mail that fails: nothing changes at Stripe, one alert, and the 14 days count from the mail that went out', async () => {
    quiet();
    const p = await payer({ ends: 20 });
    const inbox = process.env.FAKE_INBOX_DIR;
    process.env.FAKE_INBOX_DIR = '/dev/null/no-inbox';
    try {
      await sweep(p.c);
      await timePasses(rig, p.c, 2 * DAY);
      await sweep(p.c);
    } finally {
      process.env.FAKE_INBOX_DIR = inbox;
    }
    expect(await stateOfGrant(p.id)).toBe('open');
    expect(await alertsOfGrant(p.id)).toEqual([
      { rule: 'billing_price_untold', code: 'mail_failed', resolved: false },
    ]);
    await timePasses(rig, p.c, 5 * DAY);
    await sweep(p.c);
    expect(await p.mails()).toHaveLength(1);
    // 13 days were left by then.
    await untilEndIn(rig, p.c, 47 * HOUR);
    await sweep(p.c);
    expect((await nextBill(rig, p.c)).paid).toBe(1800);
  });

  it('without a person responsible for payment each administrator is told, nobody else', async () => {
    const plan = await linedPlan(rig, 'pf');
    await plan.sell({ amountMinor: 900 });
    const t = await adminTenant('pga', 2);
    all.push(t.tenantId);
    await platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      t.tenantId,
      plan.key,
    ]);
    const since = Date.now();
    const id = await giveLine(t.tenantId, await plan.ready({ amountMinor: 700 }));
    await sweep(t);
    const got = await Promise.all(t.emails.map(async (e) => (await mailsSince(e, since)).length));
    expect(got).toEqual([1, 1, 0]);
    expect(await stateOfGrant(id)).toBe('told');
  }, 30_000);

  it('Stripe says no: one alert with its code, asked once an hour; the company can change its users meanwhile; it closes when it is done', async () => {
    quiet();
    const p = await inTheWindow();
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    let says = true;
    const keys = new Set<unknown>();
    const update = vi.spyOn(subscriptions, 'update').mockImplementation((async (
      ...args: unknown[]
    ) => {
      keys.add((args[2] as { idempotencyKey?: string } | undefined)?.idempotencyKey);
      if (says && isOurs(args as unknown as Update)) {
        const [id, params, options] = args as [string, { items: { price: string }[] }, unknown];
        const items = params.items.map((i) => ({ ...i, price: 'price_gone' }));
        return real(id, { ...params, items }, options);
      }
      return real(...args);
    }) as never);
    await sweep(p.c);
    await sweep(p.c);
    expect(update).toHaveBeenCalledTimes(1);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
    const [alert] = await alertsOfGrant(p.id);
    expect(alert).toMatchObject({ rule: 'billing_price_refused', resolved: false });
    // Stripe keeps its "no" for the key of that state, so what comes next has another one.
    await again(p.c);
    await changes(p.c, p.plan.key, 3);
    await again(p.c);
    expect(update).toHaveBeenCalledTimes(4);
    expect(keys.size).toBe(4);
    expect(await alertsOfGrant(p.id)).toHaveLength(1);
    says = false;
    await again(p.c);
    expect(paysAt(rig, p.c.id)).toEqual([1200, 3]);
    expect((await alertsOfGrant(p.id)).map((a) => a.resolved)).toEqual([true]);
  });

  it.each([
    ['did it', true],
    ['did not do it', false],
  ])('Stripe answers 500 and %s: the next try has another key', async (_, did) => {
    // (Stripe keeps that answer for the key. And the run goes on with the next company.)
    quiet();
    const [p, next] = [await inTheWindow(), await payer({ to: 700 })];
    await sweep(next.c);
    // (That sweep was handed the row of the other company too, and left it: `pricesOf`.)
    await hourPasses(p.c.tenantId);
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    const failed = new Set<unknown>();
    vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
      const key = (args[2] as { idempotencyKey?: string } | undefined)?.idempotencyKey;
      if (args[0] !== p.c.id) return real(...args);
      if (failed.size === 0) {
        failed.add(key);
        if (did) await rig.hold(() => real(...args));
      }
      if (!failed.has(key)) return real(...args);
      throw new rig.stripe.errors.StripeAPIError({
        message: 'An unknown error occurred',
        type: 'api_error',
        statusCode: 500,
      } as never);
    }) as never);
    const own = [p.c.tenantId, next.c.tenantId];
    await sweepGrants(rig, own);
    expect(await stateOfGrant(p.id)).toBe(did ? 'applied' : 'told');
    expect(await stateOfGrant(next.id)).toBe('applied');
    await again(p.c);
    expect(failed.size).toBe(1);
    expect(await stateOfGrant(p.id)).toBe('applied');
    expect(await nextBill(rig, p.c)).toEqual({ paid: 2400, prorations: 0 });
  });

  it('Stripe says no while staff have put the company on another plan: that plan stays, and so does the price', async () => {
    quiet();
    const p = await payer({ ends: 20 });
    const other = await linedPlan(rig, 'pg');
    await platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      p.c.tenantId,
      other.key,
    ]);
    const given = await other.ready({ amountMinor: 700 });
    const id = await giveLine(p.c.tenantId, given, { subscription: p.c.id, was: p.mid });
    await sweep(p.c);
    const { subscriptions } = rig.stripe;
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    const keys = new Set<unknown>();
    const update = vi.spyOn(subscriptions, 'update').mockImplementation((async (
      ...args: unknown[]
    ) => {
      const [sub, params, options] = args as [string, { items: object[] }, object];
      keys.add((options as { idempotencyKey?: string }).idempotencyKey);
      return real(
        sub,
        { ...params, items: params.items.map((i) => ({ ...i, price: 'price_gone' })) },
        options,
      );
    }) as never);
    const planOf = async () =>
      (
        await platformSql('select plan_key from platform.tenants where id = $1::uuid', [
          p.c.tenantId,
        ])
      )[0]?.plan_key;
    await sweep(p.c);
    expect(await planOf()).toBe(other.key);
    expect(await stateOfGrant(id)).toBe('told');
    await again(p.c);
    // Each with a key of its own, as Stripe keeps its "no".
    expect([update.mock.calls.length, keys.size]).toEqual([2, 2]);
    update.mockRestore();
    await again(p.c);
    expect(await stateOfGrant(id)).toBe('applied');
    expect(await planOf()).toBe(other.key);
    expect(paysAt(rig, p.c.id)).toEqual([700, 2]);
  });

  it('Stripe is silent: nothing changes, staff hear nothing, and the first question is the last of the run', async () => {
    quiet();
    const [one, two] = [await payer({ to: 700 }), await payer({ to: 700 })];
    const silent = vi.spyOn(rig.stripe.subscriptions, 'retrieve').mockImplementation((async () => {
      throw new rig.stripe.errors.StripeConnectionError({
        message: 'no answer',
        type: 'api_error',
      } as never);
    }) as never);
    const own = [one.c.tenantId, two.c.tenantId];
    expect(await sweepGrants(rig, own)).toMatchObject({ asked: 1, failed: 1, changed: 0 });
    expect(await alertsOfGrant(one.id)).toEqual([]);
    expect([await stateOfGrant(one.id), await stateOfGrant(two.id)]).toEqual(['open', 'open']);
    silent.mockRestore();
    for (const c of [one.c, two.c]) await hourPasses(c.tenantId);
    await sweepGrants(rig, own);
    expect([await stateOfGrant(one.id), await stateOfGrant(two.id)]).toEqual(['told', 'told']);
  });
});

describe('within the sweep', () => {
  it('asks Stripe at most 20 questions in a run, and none without the time for an answer', async () => {
    const p = await payer({ ends: 20 });
    await sweep(p.c);
    const due = { tenantId: p.c.tenantId, id: p.id, todo: 'look' as const, subscriptionId: p.c.id };
    const platform = { tenant_prices_due: async () => [due] };
    const { asked, handed } = await sweep(p.c, { platform });
    expect(PRICE_QUESTIONS).toBe(20);
    expect(asked).toBeGreaterThan(10);
    expect(asked).toBeLessThanOrEqual(PRICE_QUESTIONS);
    // No row is taken that could not be dealt with.
    expect(handed).toBe(asked);
    const short = { remainingMs: () => 7_000, expired: () => false };
    expect(await sweep(p.c, { platform, budget: short })).toMatchObject({ handed: 0, asked: 0 });
  });

  it('nor more than 20 where one row takes many: a price to be put back whose key is taken each time', async () => {
    const p = await inTheWindow();
    onItsWay(true, () => takeBack(p.id, 10));
    await rig.hold(() =>
      sweep(p.c, {
        platform: {
          billing_subscription_save: async () => {
            throw new Error('the process died');
          },
        },
      }).catch(() => {}),
    );
    vi.restoreAllMocks();
    vi.spyOn(rig.stripe.subscriptions, 'update').mockImplementation((async () => {
      throw new rig.stripe.errors.StripeIdempotencyError({
        message: 'used',
        type: 'idempotency_error',
      } as never);
    }) as never);
    const due = { tenantId: p.c.tenantId, id: p.id, todo: 'back' as const, subscriptionId: p.c.id };
    const swept = await sweep(p.c, { platform: { tenant_prices_due: async () => [due] } });
    expect(swept.asked).toBe(PRICE_QUESTIONS);
    // Nobody is told that the price of before holds while it does not.
    expect(await p.mails()).toHaveLength(1);
  });

  it('is the last part of `billing-advance`: one run tells, the next changes', async () => {
    const p = await payer({ to: 700 });
    const prices = pricesOf([p.c.tenantId]);
    const order: string[] = [];
    /** The other parts find nothing to do, so that no other file's rows and no cursor are touched. */
    const nothing = (part: string) => async () => {
      order.push(part);
      return [];
    };
    const platform = {
      ...prices,
      job_cursor_get: async () => null,
      job_cursor_set: async () => {},
      billing_advance: nothing('states'),
      billing_notices_claim_region: nothing('notices'),
      billing_ends_to_check: nothing('ends'),
      billing_end_wishes_take: nothing('wishes'),
      tenant_prices_due: async (...args: Parameters<typeof prices.tenant_prices_due>) => {
        order.push('prices');
        return prices.tenant_prices_due(...args);
      },
    };
    const run = async () => {
      const memory = billingAdvanceMemory();
      const result = await runBillingAdvance(FULL_BUDGET, { platform, memory, stripe: rig.stripe });
      // Only the jobs it started.
      await sweep(p.c, { budget: { remainingMs: () => 0, expired: () => true } });
      return result?.prices;
    };
    expect(await run()).toMatchObject({ handed: 1, changed: 0, failed: 0 });
    expect(order).toEqual(['states', 'notices', 'ends', 'wishes', 'prices', 'prices']);
    expect(await p.mails()).toHaveLength(1);
    expect(await run()).toMatchObject({ handed: 1, changed: 1, failed: 0 });
    expect(paysAt(rig, p.c.id)).toEqual([700, 2]);
  });

  it('the period of the company is the one Stripe has, not the one of our row', async () => {
    const p = await inTheWindow();
    await platformSql(
      `update auth.subscription set period_end = now() + interval '30 hours' where stripe_subscription_id = $1`,
      [p.c.id],
    );
    const item = atStripe(rig, p.c.id).items.data[0];
    if (item) item.current_period_end += 30 * 86_400;
    await sweep(p.c);
    expect(periodLeft(rig, p.c.id)).toBeGreaterThan(20 * DAY);
    expect(paysAt(rig, p.c.id)).toEqual([900, 2]);
  });
});
