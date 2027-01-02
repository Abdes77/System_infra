// `tenants.price.get` and `tenants.price.give` (TOF3S06, Q42.304): which price a company holds and where it
// comes from, another one given with a reason, each refusal, one taken back, who is second, the log, and who
// may. On the real functions of 4220, 4240 and 4245 and the stand-in of tools/stripe-mock. The plans are
// those of `linedPlan`, retired at the end.
import type { TenantPrice } from '@erp/api-contract-admin';
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { priceFor, stripeClient } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  type LinedPlan,
  linedPlan,
  retirePlans,
} from '../../../server/test/billing/price-lines.ts';
import {
  type AdminCallResult,
  adminTestApp,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import { issuesOf, removeOffers, sql, staffAuditRows, unique } from '../trials/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const DAY = 86_400_000;
const staff = staffApp();
const offers: string[] = [];
let mock: StripeMock;
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  stripeClient();
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
}, 30_000);
beforeEach(() => {
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await removeOffers(offers);
  await retirePlans();
  await mock.close();
  await closeConnections();
  vi.resetModules();
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);
const answer = (res: AdminCallResult): TenantPrice => {
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as TenantPrice;
};
const read = async (tenantId: string, as = owner) =>
  answer(await call('tenants.price.get', { tenantId }, as));
interface Ask {
  reason?: string;
  version?: string;
}
/** The call of `give` on what the company holds now. */
const ask = async (tenantId: string, priceId: string | null, a: Ask = {}) =>
  call('tenants.price.give', {
    tenantId,
    priceId,
    reason: a.reason ?? 'A promise of ours',
    expectedVersion: a.version ?? (await read(tenantId)).version,
  });
const give = async (tenantId: string, line: PlanPrice, a?: Ask) =>
  answer(await ask(tenantId, line.id, a));
const PRICE = (...codes: string[]) => codes.map((code) => ({ path: 'priceId', code }));
const reasonOf = (res: AdminCallResult) =>
  [res.status, (res.data as { data?: { reason?: string } }).data?.reason] as const;

const plan = () => linedPlan({ mock, stripe: stripeClient() }, 'tp');
/** A plan sold at 9.00 with a lower and a higher line, neither ever in use. */
async function priced() {
  const p = await plan();
  const now = await p.sell({ amountMinor: 900 });
  const low = await p.ready({ amountMinor: 500 });
  const high = await p.ready({ amountMinor: 1200 });
  return { p, now, low, high };
}
const said = (line: PlanPrice, inUse = line.inUse) => ({
  id: line.id,
  amountMinor: line.amountMinor,
  currency: line.currency,
  interval: line.interval,
  tax: line.tax,
  inUse,
});
/** The company buys at this Stripe price, and the platform hears of it; answers the subscription. */
async function buys(tenantId: string, stripePriceId: string, note: string | null) {
  const stripe = stripeClient();
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: stripePriceId, quantity: 2 }],
    customer_email: `${unique('pay')}@example.test`,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
    metadata: { tenantId },
    subscription_data: { metadata: { tenantId } },
  });
  await mock.pay(session.id);
  const id = (await stripe.checkout.sessions.retrieve(session.id)).subscription as string;
  const { customer } = await stripe.subscriptions.retrieve(id);
  await subscriptionRow(tenantId, id, String(customer));
  await platformApi().tenant_price_note(tenantId, note);
  return id;
}
const subscriptionRow = (tenantId: string, id: string, customer = `cus_${newId()}`) =>
  sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats, period_start)
     values ($1::uuid, 'tp', $2::uuid, $3, $4, 'active', 2, now())`,
    [newId(), tenantId, customer, id],
  );
const over = (id: string) =>
  sql(`update auth.subscription set status = 'canceled' where stripe_subscription_id = $1`, [id]);
/** A company that pays this line. */
async function payer(p: LinedPlan, line: PlanPrice) {
  const tenantId = await p.trial();
  return { tenantId, subscription: await buys(tenantId, String(line.stripePriceId), line.id) };
}
const rows = (tenantId: string) =>
  sql<{ price: string; why: string | null; open: boolean }>(
    `select price_id::text as price, ended_why as why, ended_at is null and applied_at is null as open
       from platform.tenant_prices where tenant_id = $1::uuid order by given_at, id`,
    [tenantId],
  );
/** The details of the staff's log about the company, the first first. */
const logOf = async (tenantId: string) =>
  (await staffAuditRows(owner.staffId, `tenant:${tenantId}`))
    .filter((r) => r.action === 'tenants.price.give')
    .map((r) => JSON.parse(String(r.detail)) as Record<string, unknown>);
const daysTo = (at: string | null | undefined) =>
  at ? Math.round((new Date(at).getTime() - Date.now()) / DAY) : null;

describe('what a company holds', () => {
  it('says the price and where it comes from, in each of the five cases, as priceFor answers it', async () => {
    const { p, now, low, high } = await priced();
    const fresh = await p.trial();
    expect(await read(fresh)).toMatchObject({
      plan: p.key,
      mode: { livemode: false, source: 'standin' },
      held: said(now),
      heldBy: 'in_use',
      unread: false,
      open: null,
      past: [],
    });
    const signup = await p.trial(now);
    expect(await read(signup)).toMatchObject({ held: said(now), heldBy: 'signup' });

    const offered = await p.trial(now);
    const offer = newId();
    offers.push(offer);
    await sql(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, price_id, created_by)
       values ($1::uuid, 'campaign', $2, $3, 14, false, $4::uuid, $1::uuid)`,
      [offer, unique('tp-'), p.key, high.id],
    );
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_offer_id, offer_taken_at)
       values ($1::uuid, $2::uuid, now())
       on conflict (tenant_id) do update
         set trial_offer_id = excluded.trial_offer_id, offer_taken_at = excluded.offer_taken_at`,
      [offered, offer],
    );
    expect(await read(offered)).toMatchObject({ held: said(high), heldBy: 'offer' });

    expect(await give(signup, low)).toMatchObject({ held: said(low), heldBy: 'given' });

    const { tenantId } = await payer(p, now);
    // What the plan is sold at since does not touch it.
    const next = await p.sell({ amountMinor: 1500 });
    expect(await read(tenantId)).toMatchObject({
      held: { ...said(now), inUse: false },
      heldBy: 'subscription',
    });
    for (const [id, line] of [
      [fresh, next],
      [offered, high],
      [signup, low],
    ] as const) {
      const choice = await priceFor({ tenantId: id, planKey: p.key, subscribed: null });
      expect(choice?.by === 'line' && choice.line.id).toBe(line.id);
      expect((await read(id)).held?.id).toBe(line.id);
    }
  });

  it('a price at Stripe that is no line of ours: its amount and no id; another one can be given', async () => {
    const p = await plan();
    const tenantId = await p.trial();
    const keyed = mock.addPrice({ lookup_key: p.key, unit_amount: 700, tax_behavior: 'exclusive' });
    expect(await read(tenantId)).toMatchObject({
      held: { id: null, amountMinor: 700, currency: 'EUR', inUse: true },
      heldBy: 'in_use',
      choices: [],
    });
    await buys(tenantId, (keyed as { id: string }).id, null);
    await p.sell({ amountMinor: 900 });
    const low = await p.ready({ amountMinor: 500 });
    expect(await read(tenantId)).toMatchObject({
      held: { id: null, amountMinor: 700, currency: 'EUR', interval: 'month', inUse: false },
      heldBy: 'subscription',
    });
    const given = await give(tenantId, low);
    expect(given).toMatchObject({ held: { id: null }, open: { line: said(low), notBefore: null } });
  });

  it('an amount that can only be said rounded up: the same one given is higher than what is paid', async () => {
    const p = await plan();
    const tenantId = await p.trial();
    const keyed = mock.addPrice({
      lookup_key: p.key,
      unit_amount: 299_050,
      tax_behavior: 'exclusive',
    }) as { id: string };
    Object.assign(mock.state.prices.get(keyed.id) as object, { currency: 'huf' });
    await buys(tenantId, keyed.id, null);
    const line = await p.sell({ amountMinor: 2991, currency: 'HUF' });
    expect((await read(tenantId)).held).toMatchObject({ amountMinor: 2991, rounded: true });
    expect(daysTo((await give(tenantId, line)).open?.notBefore)).toBe(14);
  });

  it('a silent Stripe: said, never the price of now, and nothing can be given', async () => {
    const { p, now, low } = await priced();
    const { tenantId } = await payer(p, now);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(stripeClient().subscriptions, 'list').mockRejectedValue(
      new (stripeClient().errors.StripeConnectionError)({ message: 'silent', type: 'api_error' }),
    );
    const silent = await read(tenantId);
    expect(silent).toMatchObject({
      held: null,
      heldBy: 'subscription',
      unread: true,
      choices: [],
    });
    expect(issuesOf(await ask(tenantId, low.id))).toEqual(PRICE('not_answered'));
    vi.restoreAllMocks();
    // What was decided without knowing the price is `stale` once it is known.
    expect(reasonOf(await ask(tenantId, low.id, { version: silent.version }))).toEqual([
      409,
      'stale',
    ]);
    expect(await rows(tenantId)).toEqual([]);
  });

  it('what can be given: finished prices of the plan in this mode, of the currency and interval of its subscription', async () => {
    const { p, now, low, high } = await priced();
    const year = await p.ready({ amountMinor: 9000, interval: 'year' });
    const dollar = await p.ready({ amountMinor: 1000, currency: 'USD' });
    await p.ready({ amountMinor: 100, livemode: true });
    await p.draft({ amountMinor: 200 });
    const ids = (t: TenantPrice) => t.choices.map((c) => c.id).sort();
    const trial = await p.trial();
    expect(ids(await read(trial))).toEqual([low.id, high.id, year.id, dollar.id].sort());
    const { tenantId } = await payer(p, now);
    expect(ids(await read(tenantId))).toEqual([low.id, high.id].sort());
    // While one is open the price it holds is there too: that takes the open one back.
    expect(ids(await give(tenantId, high))).toEqual([now.id, low.id, high.id].sort());
  });
});

describe('another price given', () => {
  it('without a subscription: the company holds it from that moment, and the log has who, why and both prices', async () => {
    const { p, now, high } = await priced();
    const tenantId = await p.trial(now);
    const given = await give(tenantId, high, { reason: '  Two more modules  ' });
    expect(given).toMatchObject({
      held: said(high),
      heldBy: 'given',
      open: {
        line: said(high),
        planKey: p.key,
        forSubscription: false,
        reason: 'Two more modules',
        by: owner.staffId,
        notBefore: null,
        toldAt: null,
        appliedAt: null,
        endedAt: null,
        endedWhy: null,
      },
      past: [],
    });
    expect(given.open?.byName).toBeTruthy();
    expect((await platformApi().tenant_held_price(tenantId, false))?.id).toBe(high.id);
    const [log, ...more] = await logOf(tenantId);
    expect(more).toEqual([]);
    expect(log).toMatchObject({
      reason: 'Two more modules',
      given: given.open?.id,
      before: { id: now.id, amountMinor: 900, currency: 'EUR' },
      after: { id: high.id, amountMinor: 1200, currency: 'EUR' },
      notBefore: null,
      forSubscription: false,
    });
    const [stored] = await sql(
      'select was_price_id::text as was from platform.tenant_prices where tenant_id = $1::uuid',
      [tenantId],
    );
    expect(stored?.was).toBe(now.id);
  });

  it('with a subscription: kept, with the day from which it may count; what it holds stays', async () => {
    const { p, now, low, high } = await priced();
    const { tenantId, subscription } = await payer(p, now);
    const before = structuredClone(mock.state.subscriptions.get(subscription));
    const higher = await give(tenantId, high);
    expect(higher).toMatchObject({
      held: said(now),
      heldBy: 'subscription',
      open: { line: said(high), forSubscription: true, toldAt: null, appliedAt: null },
    });
    expect(daysTo(higher.open?.notBefore)).toBe(14);
    const lower = await give(tenantId, low);
    expect(lower.open).toMatchObject({ line: said(low), notBefore: null });
    expect(lower.held?.id).toBe(now.id);
    expect(mock.state.subscriptions.get(subscription)).toEqual(before);
    const log = await logOf(tenantId);
    expect(log[0]).toMatchObject({ notBefore: higher.open?.notBefore, forSubscription: true });
    expect(log[1]).toMatchObject({
      before: { id: now.id },
      after: { id: low.id },
      replaced: higher.open?.id,
      notBefore: null,
    });
  });

  it('says the day a higher one given now could count from: the one a mail sent now would name', async () => {
    const { p, now, high } = await priced();
    const { tenantId, subscription } = await payer(p, now);
    const { higherFrom } = await read(tenantId);
    expect(higherFrom).toMatch(/T00:00:00\.000Z$/);
    const open = (await give(tenantId, high)).open;
    const told = await platformApi().tenant_price_telling(
      tenantId,
      String(open?.id),
      subscription,
      now,
    );
    // (Asked again, so that a midnight between the two calls is no difference.)
    expect([higherFrom, (await read(tenantId)).higherFrom]).toContain(
      told?.notBefore?.toISOString(),
    );
  });

  it('the one before ends as replaced; the price it holds already takes the open one back; without one it is refused', async () => {
    const { p, now, low, high } = await priced();
    const { tenantId } = await payer(p, now);
    expect(issuesOf(await ask(tenantId, now.id))).toEqual(PRICE('same_price'));
    await give(tenantId, high);
    await give(tenantId, low);
    const back = await give(tenantId, now, { reason: 'They changed their mind' });
    expect(back).toMatchObject({ held: said(now), open: null });
    expect(back.past.map((g) => [g.line.id, g.endedWhy])).toEqual([
      [low.id, 'taken_back'],
      [high.id, 'replaced'],
    ]);
    expect((await logOf(tenantId)).at(-1)).toMatchObject({
      reason: 'They changed their mind',
      takenBack: back.past[0]?.id,
      before: { id: low.id },
      after: { id: now.id },
    });
    expect(issuesOf(await ask(tenantId, now.id))).toEqual(PRICE('same_price'));
    expect(await rows(tenantId)).toHaveLength(2);
  });

  describe('a price that was told and is on the subscription by now, which nobody noted', () => {
    /** Pays 9.00, was told of another price, and that one is on its subscription. */
    async function unnoted() {
      const { p, now, low, high } = await priced();
      const { tenantId, subscription } = await payer(p, now);
      const id = (await give(tenantId, high)).open?.id as string;
      await platformApi().tenant_price_told(tenantId, id, subscription);
      const put = async (line: PlanPrice) => {
        const stripe = stripeClient();
        const [item] = (await stripe.subscriptions.retrieve(subscription)).items.data;
        await stripe.subscriptions.update(subscription, {
          items: [{ id: item?.id as string, price: String(line.stripePriceId), quantity: 2 }],
          proration_behavior: 'none',
        });
      };
      await put(high);
      return { tenantId, id, now, low, high, put };
    }
    const settled = async (id: string) =>
      (
        await sql<{ settled: boolean }>(
          'select back_told_at is not null as settled from platform.tenant_prices where id = $1::uuid',
          [id],
        )
      )[0]?.settled;

    it('named as the price held: it stays, so nothing is to be put back and nobody to be told', async () => {
      const { tenantId, id, high } = await unnoted();
      const back = await give(tenantId, high);
      expect(back).toMatchObject({ held: { id: high.id }, open: null });
      expect(back.past.map((g) => g.endedWhy)).toEqual(['taken_back']);
      expect(await settled(id)).toBe(true);
    });

    it('another one is given in its place, and taken back: the same', async () => {
      const { tenantId, id, low, high } = await unnoted();
      await give(tenantId, low);
      expect(await settled(id)).toBe(true);
      expect(await give(tenantId, high)).toMatchObject({ held: { id: high.id }, open: null });
    });

    it('it came after another one had taken its place: the same once staff see it as the price held', async () => {
      const { tenantId, id, now, low, high, put } = await unnoted();
      await put(now);
      await give(tenantId, low);
      expect(await settled(id)).toBe(false);
      await put(high);
      await give(tenantId, high);
      expect(await settled(id)).toBe(true);
    });

    it('not when the price held is another one, nor of a company without a subscription: it is still to be told', async () => {
      const { tenantId, id, now, put } = await unnoted();
      await put(now);
      await give(tenantId, now);
      expect(await settled(id)).toBe(false);
      const { p, low } = await priced();
      const trial = await p.trial();
      const given = (await give(trial, low)).open?.id as string;
      await platformApi().tenant_price_told(trial, given, null);
      await give(trial, low);
      expect(await settled(given)).toBe(false);
    });
  });

  describe('a lower price that was told "from your next bill", and the bill came at the one of before', () => {
    /** Pays 9.00, was told of another price, and that one is not on its subscription. */
    async function told(to: 'low' | 'high' | 'mid' = 'low') {
      const { p, now, low, high } = await priced();
      const mid = await p.ready({ amountMinor: 700 });
      const { tenantId, subscription } = await payer(p, now);
      const id = (await give(tenantId, { low, high, mid }[to])).open?.id as string;
      await platformApi().tenant_price_told(tenantId, id, subscription);
      return { tenantId, subscription, id, now, low, high, mid };
    }
    /** The next period begins and is paid, later than all that was before (the stand-in counts in seconds). */
    async function bill(subscription: string) {
      await new Promise((done) => setTimeout(done, 1_100));
      expect(await mock.renew(subscription, 'paid')).toMatchObject({ amount_paid: 1800 });
    }
    const alerts = (id: string) =>
      sql<{ key: string; code: string; open: boolean; mailed: boolean }>(
        `select key, params ->> 'code' as code, resolved_at is null as open, notified_at is not null as mailed
           from platform.alerts where key like 'billing_price_%:' || $1 order by first_seen_at`,
        [id],
      );
    const billed = (id: string) => [
      {
        key: `billing_price_refused:billed_before:${id}`,
        code: 'billed_before',
        open: true,
        mailed: false,
      },
    ];

    it.each(['taken back', 'replaced'])(
      '%s before the sweep saw it: staff hear of it, once, in the transaction of the change',
      async (how) => {
        const { tenantId, subscription, id, now, mid } = await told();
        await bill(subscription);
        const before = structuredClone(mock.state.subscriptions.get(subscription));
        const { version } = await read(tenantId);
        expect(issuesOf(await ask(tenantId, newId(), { version }))).toEqual(PRICE('unknown_price'));
        expect(await alerts(id)).toEqual([]);
        const given = await give(tenantId, how === 'replaced' ? mid : now, { version });
        expect(given.past.map((g) => g.endedWhy)).toEqual([
          how === 'replaced' ? 'replaced' : 'taken_back',
        ]);
        expect(await alerts(id)).toEqual(billed(id));
        if (given.open) {
          // The newer one was not told before that bill.
          const next = given.open.id;
          await platformApi().tenant_price_told(tenantId, next, subscription);
          await give(tenantId, now);
          expect(await alerts(next)).toEqual([]);
        }
        expect(await alerts(id)).toEqual(billed(id));
        expect(mock.state.subscriptions.get(subscription)).toEqual(before);
      },
    );

    it('the sweep said it and a person closed it: it is not said again', async () => {
      const { tenantId, subscription, id, now } = await told();
      await bill(subscription);
      await platformApi().tenant_price_missed(tenantId, id, 'billed_before');
      await sql(
        `update platform.alerts set resolved_at = now(), params = params || '{"resolvedBy":"staff"}'
          where key = 'billing_price_refused:billed_before:' || $1`,
        [id],
      );
      await give(tenantId, now);
      expect((await alerts(id)).map((a) => a.open)).toEqual([false]);
    });

    it('nothing was billed since the mail, also when a user was paid for in between', async () => {
      const { tenantId, subscription, id, now } = await told();
      await new Promise((done) => setTimeout(done, 1_100));
      const stripe = stripeClient();
      const [item] = (await stripe.subscriptions.retrieve(subscription)).items.data;
      await stripe.subscriptions.update(subscription, {
        items: [{ id: item?.id as string, quantity: 3 }],
        proration_behavior: 'always_invoice',
      });
      await give(tenantId, now);
      expect(await alerts(id)).toEqual([]);
    });

    it('nobody had told it yet, or it was told of a higher price: nothing was billed against the mail', async () => {
      const higher = await told('high');
      await bill(higher.subscription);
      await give(higher.tenantId, higher.now);
      expect(await alerts(higher.id)).toEqual([]);
      const { p, now, low } = await priced();
      const { tenantId, subscription } = await payer(p, now);
      const id = (await give(tenantId, low)).open?.id as string;
      await bill(subscription);
      await give(tenantId, now);
      expect(await alerts(id)).toEqual([]);
    });

    it('it was over before that bill: of the one that was replaced nobody hears', async () => {
      const { tenantId, subscription, id, now, mid } = await told();
      const next = (await give(tenantId, mid)).open?.id as string;
      await platformApi().tenant_price_told(tenantId, next, subscription);
      await bill(subscription);
      await give(tenantId, now);
      expect(await alerts(id)).toEqual([]);
      expect(await alerts(next)).toEqual(billed(next));
    });
  });

  it('without a subscription the price given is the one it holds: to give it again takes it back', async () => {
    const { p, now, low } = await priced();
    const tenantId = await p.trial(now);
    await give(tenantId, low);
    const back = await give(tenantId, low);
    expect(back).toMatchObject({ held: said(now), heldBy: 'signup', open: null });
    expect((await logOf(tenantId)).at(-1)).toMatchObject({
      before: { id: low.id },
      after: { id: now.id },
    });
    expect(await rows(tenantId)).toEqual([{ price: low.id, why: 'taken_back', open: false }]);
  });

  it('one whose subscription is over is over: said so before anybody noted it, and the next one does not replace it', async () => {
    const { p, now, low, high } = await priced();
    const { tenantId, subscription } = await payer(p, now);
    await give(tenantId, low);
    await over(subscription);
    const left = await read(tenantId);
    expect(left).toMatchObject({
      held: said(now),
      heldBy: 'in_use',
      open: null,
      past: [{ line: said(low), endedAt: null, endedWhy: 'subscription_over' }],
    });
    // Nothing is open, so the price it would pay anyway is no news.
    expect(issuesOf(await ask(tenantId, now.id))).toEqual(PRICE('same_price'));
    // A former customer holds what is given now.
    expect(await give(tenantId, high)).toMatchObject({ held: said(high), heldBy: 'given' });
    expect(await rows(tenantId)).toEqual([
      { price: low.id, why: 'subscription_over', open: false },
      { price: high.id, why: null, open: true },
    ]);
  });

  it('another plan, given by staff: the open one is over at once, and does not come back with the plan', async () => {
    const [one, two] = [await priced(), await priced()];
    const tenantId = await one.p.trial();
    await give(tenantId, one.low);
    const setPlan = async (planKey: string) =>
      expect((await call('overrides.setPlan', { tenantId, planKey })).status).toBe(200);
    await setPlan(two.p.key);
    expect(await read(tenantId)).toMatchObject({
      plan: two.p.key,
      held: said(two.now),
      heldBy: 'in_use',
      open: null,
      past: [{ planKey: one.p.key, endedWhy: 'plan_changed' }],
    });
    expect(issuesOf(await ask(tenantId, one.high.id))).toEqual(PRICE('other_plan'));
    expect(await give(tenantId, two.low)).toMatchObject({ held: said(two.low), heldBy: 'given' });
    await setPlan(one.p.key);
    expect(await read(tenantId)).toMatchObject({ held: said(one.now), heldBy: 'in_use' });
    expect(await rows(tenantId)).toEqual([
      { price: one.low.id, why: 'plan_changed', open: false },
      { price: two.low.id, why: 'plan_changed', open: false },
    ]);
  });

  it('a price it pays that is no line of ours: the open one is taken back by giving no line', async () => {
    const p = await plan();
    const tenantId = await p.trial();
    const keyed = mock.addPrice({ lookup_key: p.key, unit_amount: 700, tax_behavior: 'exclusive' });
    await buys(tenantId, (keyed as { id: string }).id, null);
    await p.sell({ amountMinor: 900 });
    expect(issuesOf(await ask(tenantId, null))).toEqual(PRICE('same_price'));
    await give(tenantId, await p.ready({ amountMinor: 500 }));
    const { version } = await read(tenantId);
    const back = answer(await ask(tenantId, null, { version, reason: 'Given by mistake' }));
    expect(back).toMatchObject({
      held: { id: null, amountMinor: 700 },
      heldBy: 'subscription',
      open: null,
      past: [{ endedWhy: 'taken_back' }],
    });
    expect((await logOf(tenantId)).at(-1)).toMatchObject({
      reason: 'Given by mistake',
      takenBack: back.past[0]?.id,
      before: { amountMinor: 500 },
      after: { id: null, amountMinor: 700 },
    });
    expect(reasonOf(await ask(tenantId, null, { version }))).toEqual([409, 'stale']);
    // Who pays a line of ours names it.
    const other = await payer(p, await p.sell({ amountMinor: 950 }));
    expect(issuesOf(await ask(other.tenantId, null))).toEqual(PRICE('unknown_price'));
  });

  it('a price it holds that is archived at Stripe: the open one is taken back all the same, and it is given to nobody else', async () => {
    const { p, now, low } = await priced();
    const { tenantId } = await payer(p, now);
    await give(tenantId, low);
    const trial = await p.trial(now);
    await give(trial, low);
    const free = await p.trial();
    for (const line of [now, low]) {
      await stripeClient().prices.update(String(line.stripePriceId), { active: false });
    }
    expect(await give(tenantId, now)).toMatchObject({ held: said(now), open: null });
    // Without a subscription the one given is the one held.
    expect(await give(trial, low)).toMatchObject({ held: said(now), heldBy: 'signup', open: null });
    expect(issuesOf(await ask(free, low.id))).toEqual(PRICE('price_differs'));
  });

  it('a price it pays of the plan it was on before staff moved it: named, it takes the open one back and is never given', async () => {
    const [one, two] = [await priced(), await priced()];
    const { tenantId } = await payer(one.p, one.now);
    expect((await call('overrides.setPlan', { tenantId, planKey: two.p.key })).status).toBe(200);
    expect(await read(tenantId)).toMatchObject({ plan: two.p.key, held: { id: one.now.id } });
    expect(issuesOf(await ask(tenantId, one.now.id))).toEqual(PRICE('same_price'));
    expect(issuesOf(await ask(tenantId, one.low.id))).toEqual(PRICE('other_plan'));
    await give(tenantId, two.low);
    expect(await give(tenantId, one.now)).toMatchObject({ held: { id: one.now.id }, open: null });
    expect(await rows(tenantId)).toEqual([{ price: two.low.id, why: 'taken_back', open: false }]);
  });
});

describe('what is refused', () => {
  it('each at its field, and nothing is written', async () => {
    const { p, now } = await priced();
    const foreign = (await priced()).low;
    const live = await p.ready({ amountMinor: 500, livemode: true });
    const draft = await p.draft({ amountMinor: 500 });
    const unlike = await p.ready({ amountMinor: 500, unlike: { unit_amount: 501 } });
    const tenantId = await p.trial(now);
    for (const [priceId, code] of [
      ['500', 'invalid_id'],
      [newId(), 'unknown_price'],
      [foreign.id, 'other_plan'],
      [live.id, 'other_mode'],
      [draft.id, 'not_ready'],
      [unlike.id, 'price_differs'],
      [now.id, 'same_price'],
    ] as const) {
      expect(issuesOf(await ask(tenantId, priceId)), code).toEqual(PRICE(code));
    }
    for (const [reason, code] of [
      ['  ', 'required'],
      ['x'.repeat(501), 'too_long'],
    ] as const) {
      expect(issuesOf(await ask(tenantId, now.id, { reason }))).toEqual([{ path: 'reason', code }]);
    }
    expect(issuesOf(await ask('nobody', now.id, { version: 'x' }))).toEqual([
      { path: 'tenantId', code: 'invalid_id' },
    ]);
    expect(issuesOf(await call('tenants.price.get', { tenantId: 'nobody' }))).toEqual([
      { path: 'tenantId', code: 'invalid_id' },
    ]);
    vi.stubEnv('APP_ENV', 'staging');
    expect(issuesOf(await ask(tenantId, now.id))).toEqual(PRICE('payments_not_set_up'));
    expect(await rows(tenantId)).toEqual([]);
    expect(await logOf(tenantId)).toEqual([]);
  });

  it('another currency or interval than that of its subscription; without one both may be given', async () => {
    const { p, now } = await priced();
    const year = await p.ready({ amountMinor: 9000, interval: 'year' });
    const dollar = await p.ready({ amountMinor: 1000, currency: 'USD' });
    const both = await p.ready({ amountMinor: 1000, currency: 'USD', interval: 'year' });
    const { tenantId } = await payer(p, now);
    expect(issuesOf(await ask(tenantId, year.id))).toEqual(PRICE('other_interval'));
    expect(issuesOf(await ask(tenantId, dollar.id))).toEqual(PRICE('other_currency'));
    expect(issuesOf(await ask(tenantId, both.id))).toEqual(
      PRICE('other_currency', 'other_interval'),
    );
    expect(await rows(tenantId)).toEqual([]);
    expect(await give(await p.trial(), dollar)).toMatchObject({ held: said(dollar) });
  });

  it('a plan that is still sold by its lookup key: that price is taken over first', async () => {
    const p = await plan();
    const own = await p.ready({ amountMinor: 500 });
    mock.addPrice({ lookup_key: p.key, unit_amount: 900, tax_behavior: 'exclusive' });
    expect(issuesOf(await ask(await p.trial(), own.id))).toEqual(PRICE('take_over_first'));
  });

  it('a closed company and one that is not there', async () => {
    const { p, now, low } = await priced();
    const tenantId = await p.trial(now);
    const { version } = await read(tenantId);
    await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [tenantId]);
    expect((await ask(tenantId, low.id, { version })).status).toBe(404);
    expect((await ask(newId(), low.id, { version })).status).toBe(404);
    expect((await call('tenants.price.get', { tenantId: newId() })).status).toBe(404);
    // What it held is still said.
    expect(await read(tenantId)).toMatchObject({ held: said(now), choices: [] });
  });
});

describe('two at once', () => {
  it('of two on one version one is stale, whatever both give', async () => {
    const { p, now, low, high } = await priced();
    const tenantId = await p.trial(now);
    const { version } = await read(tenantId);
    const both = await Promise.all([
      ask(tenantId, low.id, { version }),
      ask(tenantId, high.id, { version }),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    const lost = both.find((res) => res.status === 409) as AdminCallResult;
    expect(reasonOf(lost)).toEqual([409, 'stale']);
    expect(await rows(tenantId)).toHaveLength(1);
    // The same again after it is no second one, and takes nothing back.
    expect(reasonOf(await ask(tenantId, low.id, { version }))).toEqual([409, 'stale']);
    expect((await rows(tenantId)).filter((r) => r.open)).toHaveLength(1);
  });

  it('the same of a company that pays, whose price stays the same by the first', async () => {
    const { p, now, low, high } = await priced();
    const { tenantId } = await payer(p, now);
    const { version } = await read(tenantId);
    const both = await Promise.all([
      ask(tenantId, low.id, { version }),
      ask(tenantId, high.id, { version }),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await rows(tenantId)).toHaveLength(1);
  });

  it('a change of the price in use, of the plan or of what was told since: stale', async () => {
    const { p, low, high } = await priced();
    const other = await plan();
    const tenantId = await p.trial();
    const first = await read(tenantId);
    await p.sell({ amountMinor: 950 });
    expect(reasonOf(await ask(tenantId, low.id, { version: first.version }))).toEqual([
      409,
      'stale',
    ]);
    const { version } = await give(tenantId, high);
    await sql('update platform.tenant_prices set told_at = now() where tenant_id = $1::uuid', [
      tenantId,
    ]);
    expect(reasonOf(await ask(tenantId, low.id, { version }))).toEqual([409, 'stale']);
    const told = (await read(tenantId)).version;
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      tenantId,
      other.key,
    ]);
    const line = await other.sell({ amountMinor: 900 });
    expect(reasonOf(await ask(tenantId, line.id, { version: told }))).toEqual([409, 'stale']);
  });

  /** Runs `change` while Stripe is asked about the price; the company is not locked then. */
  function whileAsked(tenantId: string, change: () => Promise<unknown>) {
    const stripe = stripeClient();
    const real = stripe.prices.retrieve.bind(stripe.prices);
    return vi.spyOn(stripe.prices, 'retrieve').mockImplementationOnce((async (...args: never[]) => {
      await sql('select 1 from platform.tenants where id = $1::uuid for update nowait', [tenantId]);
      await change();
      return (real as (...a: never[]) => unknown)(...args);
    }) as never);
  }

  it('the company buys, its subscription ends, or it is closed while Stripe is asked', async () => {
    const { p, now, low } = await priced();
    const trial = await p.trial(now);
    const bought = async () => {
      await subscriptionRow(trial, `sub_${newId()}`);
      await platformApi().tenant_price_note(trial, now.id);
    };
    const asked = whileAsked(trial, bought);
    expect(reasonOf(await ask(trial, low.id))).toEqual([409, 'stale']);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await rows(trial)).toEqual([]);

    const { tenantId, subscription } = await payer(p, now);
    whileAsked(tenantId, () => over(subscription));
    expect(issuesOf(await ask(tenantId, low.id))).toEqual(PRICE('not_answered'));
    expect(await rows(tenantId)).toEqual([]);

    const closing = await p.trial(now);
    whileAsked(closing, () =>
      sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [closing]),
    );
    expect((await ask(closing, low.id)).status).toBe(404);
    expect(await rows(closing)).toEqual([]);
  });
});

describe('who may', () => {
  it('a role with `tenants.read` alone reads and may not give; nobody reads without it', async () => {
    const { p, now, low } = await priced();
    const tenantId = await p.trial(now);
    const as = (permissions: string[]) =>
      adminTestApp({
        session: { staffId: owner.staffId, roleKey: 'reader', secondFactor: true },
        rolePermissions: () => permissions,
      });
    const reader = as(['tenants.read', 'plans.write', 'tenants.write']);
    const { version } = answer(await reader.call('tenants.price.get', { tenantId }));
    const input = { tenantId, priceId: low.id, reason: 'x', expectedVersion: version };
    expect((await reader.call('tenants.price.give', input)).status).toBe(403);
    expect(await rows(tenantId)).toEqual([]);
    const without = as(['plans.write']);
    expect((await without.call('tenants.price.get', { tenantId })).status).toBe(403);
    // Each of the two rights alone gives nothing.
    const half = await as(['tenants.read', 'billing.override']).call('tenants.price.give', input);
    expect(half.status).toBe(403);
    expect(await rows(tenantId)).toEqual([]);
    const giver = as(['billing.override', 'plans.write']);
    expect(answer(await giver.call('tenants.price.give', input)).held?.id).toBe(low.id);
  });

  it('support reads the same answer and may not give', async () => {
    const { p, now, low } = await priced();
    const tenantId = await p.trial(now);
    const seen = await read(tenantId, support);
    expect(seen).toEqual(await read(tenantId));
    const input = { tenantId, priceId: low.id, reason: 'x', expectedVersion: seen.version };
    expect((await call('tenants.price.give', input, support)).status).toBe(403);
    expect(await rows(tenantId)).toEqual([]);
  });
});
