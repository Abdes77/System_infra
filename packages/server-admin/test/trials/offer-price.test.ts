// `trials.offers.save` with a price (TOF3S04c, Q42.303): which price of the plan an offer may name, that
// another price is another version, what is refused and when nothing is asked, an offer opened or offered
// again (`reoffer`), the log, and two at once. On the real functions of 4220 and 4240 and the stand-in of
// tools/stripe-mock. The plans are those of `linedPlan`, retired at the end; the offers are removed.
import type { TrialOffer } from '@erp/api-contract-admin';
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { stripeClient } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  type LinedPlan,
  linedPlan,
  retirePlans,
} from '../../../server/test/billing/price-lines.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { issuesOf, removeOffers, sql, staffAuditRows, testKey } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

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
  mock.prices.asked.length = 0;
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

const save = (input: unknown, as = owner) => staff.call('trials.offers.save', input, as.cookie);
async function saved(input: unknown): Promise<TrialOffer> {
  const res = await save(input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const offer = res.data as TrialOffer;
  offers.push(offer.id);
  return offer;
}
const refusedFor = async (input: unknown) => issuesOf(await save(input));
const PRICE = (code: string) => [{ path: 'priceId', code }];
const reasonOf = (res: { status: number; data: unknown }) =>
  [res.status, (res.data as { data?: { reason?: string } }).data?.reason] as const;

const plan = () => linedPlan({ mock, stripe: stripeClient() }, 'op');
const campaign = (planKey: string, over: Record<string, unknown> = {}) => ({
  scope: 'campaign',
  code: testKey('price'),
  planKey,
  days: 14,
  cardRequired: true,
  ...over,
});
/** The input that saves an offer as it is, with what is to change. */
const again = (o: TrialOffer, over: Record<string, unknown> = {}) => ({
  id: o.id,
  scope: o.scope,
  code: o.code,
  planKey: o.planKey,
  days: o.days ?? null,
  cardRequired: o.cardRequired,
  maxUses: o.maxUses,
  validUntil: o.validUntil,
  expectedVersion: o.version,
  ...over,
});
/** A plan sold at 9.00 that also has a line of 5.00, never in use. */
async function priced(): Promise<{ p: LinedPlan; now: PlanPrice; own: PlanPrice }> {
  const p = await plan();
  return { p, now: await p.sell({ amountMinor: 900 }), own: await p.ready({ amountMinor: 500 }) };
}
const versionsOf = async (family: string) =>
  sql<{ id: string; price: string | null; offered: boolean }>(
    `select id::text as id, price_id::text as price, offered from platform.trial_offers
      where family = $1::uuid order by created_at, id`,
    [family],
  );
/** Archives the price of a line at the stand-in, or activates it again. */
const atStripe = (line: PlanPrice, active: boolean) =>
  Object.assign(mock.state.prices.get(String(line.stripePriceId)) as object, { active });
const reoffer = (id: string) => staff.call('trials.offers.reoffer', { id }, owner.cookie);
const end = (id: string) => staff.call('trials.offers.end', { id }, owner.cookie);
/** The detail of the last row of the staff's log about an offer. */
const detailOf = async (id: string) =>
  JSON.parse(
    String((await staffAuditRows(owner.staffId, `trial_offer:${id}`)).at(-1)?.detail),
  ) as Record<string, unknown>;
const said = (line: PlanPrice) => ({
  id: line.id,
  amountMinor: line.amountMinor,
  currency: line.currency,
  interval: line.interval,
  tax: line.tax,
  inUse: line.inUse,
});

describe('the price of an offer', () => {
  it('a line of the plan, never in use, in use or stopped: stored, answered and listed', async () => {
    const { p, now, own } = await priced();
    const stopped = await p.stop(await p.sell({ amountMinor: 1500, interval: 'year' }));
    for (const line of [own, now, stopped]) {
      const offer = await saved(campaign(p.key, { priceId: line.id.toUpperCase() }));
      expect(offer).toMatchObject({ priceId: line.id, price: said(line) });
      expect((await platformApi().offer_price(offer.id))?.id).toBe(line.id);
    }
    const bare = await saved(campaign(p.key));
    expect(bare).toMatchObject({ priceId: null, price: null });
    const list = await staff.call('trials.offers.list', { planKey: p.key }, support.cookie);
    const byId = new Map(
      (list.data as { offers: TrialOffer[] }).offers.map((o) => [o.id, o.price?.amountMinor]),
    );
    expect(byId.size).toBe(4);
    expect(byId.get(bare.id)).toBeUndefined();
    expect([...byId.values()].filter(Boolean).sort()).toEqual([1500, 500, 900]);
  });

  it('another price is another version, none is one too; left out it stays; the log has both', async () => {
    const { p, now, own } = await priced();
    const first = await saved(campaign(p.key, { priceId: own.id }));
    const kept = await saved(again(first, { maxUses: 9 }));
    expect(kept).toMatchObject({ id: first.id, priceId: own.id, maxUses: 9 });
    const second = await saved(again(kept, { priceId: now.id }));
    expect(second.id).not.toBe(first.id);
    expect(second).toMatchObject({ family: first.id, priceId: now.id });
    const longer = await saved(again(second, { days: 30 }));
    expect(longer).toMatchObject({ priceId: now.id, days: 30 });
    const none = await saved(again(longer, { priceId: null }));
    expect(none.priceId).toBeNull();
    expect(await versionsOf(first.id)).toEqual([
      { id: first.id, price: own.id, offered: false },
      { id: second.id, price: now.id, offered: false },
      { id: longer.id, price: now.id, offered: false },
      { id: none.id, price: null, offered: true },
    ]);
    expect(await detailOf(second.id)).toMatchObject({
      changed: { priceId: { from: own.id, to: now.id } },
      price: { from: { amountMinor: 500 }, to: { amountMinor: 900 } },
    });
    expect(await detailOf(none.id)).toMatchObject({
      price: { from: { amountMinor: 900 }, to: null },
    });
    expect(await detailOf(longer.id)).not.toHaveProperty('price');
  });

  it('a draft is changed in place, and published with its price', async () => {
    const { p, now, own } = await priced();
    const draft = await saved(campaign(p.key, { status: 'draft', priceId: own.id }));
    const other = await saved(again(draft, { priceId: now.id }));
    expect(other).toMatchObject({ id: draft.id, status: 'draft', priceId: now.id });
    const back = await saved(again(other, { priceId: own.id, status: 'active' }));
    expect(back).toMatchObject({ id: draft.id, status: 'active', priceId: own.id });
    expect((await platformApi().offer_price(draft.id))?.id).toBe(own.id);
  });

  it('a draft that moves to another plan brings a price of that plan, or none', async () => {
    const [one, two] = [await priced(), await priced()];
    const draft = await saved(campaign(one.p.key, { status: 'draft', priceId: one.own.id }));
    const moved = { planKey: two.p.key };
    expect(await refusedFor(again(draft, moved))).toEqual(PRICE('other_plan'));
    const ok = await saved(again(draft, { ...moved, priceId: two.own.id }));
    expect(ok).toMatchObject({ id: draft.id, planKey: two.p.key, priceId: two.own.id });
  });
});

describe('a price that an offer may not name', () => {
  it('each refusal at the field, and nothing is written', async () => {
    const { p } = await priced();
    const foreign = (await priced()).own;
    const live = await p.ready({ amountMinor: 500, livemode: true });
    const draft = await p.draft({ amountMinor: 500 });
    const unlike = await p.ready({ amountMinor: 500, unlike: { unit_amount: 501 } });
    const archived = await p.ready({ amountMinor: 510 });
    atStripe(archived, false);
    for (const [priceId, code] of [
      ['500', 'invalid_id'],
      [newId(), 'unknown_price'],
      [foreign.id, 'other_plan'],
      [live.id, 'other_mode'],
      [draft.id, 'not_ready'],
      [unlike.id, 'price_differs'],
      [archived.id, 'price_differs'],
    ] as const) {
      expect(await refusedFor(campaign(p.key, { priceId })), code).toEqual(PRICE(code));
    }
    expect(await sql('select 1 from platform.trial_offers where plan_key = $1', [p.key])).toEqual(
      [],
    );
  });

  it('a plan that is still sold by its lookup key: that price is taken over first', async () => {
    const p = await plan();
    const own = await p.ready({ amountMinor: 500 });
    mock.addPrice({ lookup_key: p.key, unit_amount: 900, tax_behavior: 'exclusive' });
    expect(await refusedFor(campaign(p.key, { priceId: own.id }))).toEqual(
      PRICE('take_over_first'),
    );
    // Once a line was in use the key says nothing any more, though Stripe still has it.
    const sold = await p.sell({ amountMinor: 900 });
    await saved(campaign(p.key, { priceId: own.id }));
    // Nor when that line is out of use again and none is in.
    await p.stop(sold);
    await saved(campaign(p.key, { priceId: own.id }));
    // A plan that is sold at nothing so far has nothing to take over.
    const bare = await plan();
    const only = await bare.ready({ amountMinor: 500 });
    await saved(campaign(bare.key, { priceId: only.id }));
  });

  it('the price with the lookup key is read at this moment; a Stripe that is silent about it refuses', async () => {
    const p = await plan();
    const own = await p.ready({ amountMinor: 500 });
    mock.addPrice({ lookup_key: p.key, unit_amount: 900, tax_behavior: 'exclusive' });
    const input = campaign(p.key, { priceId: own.id });
    expect(await refusedFor(input)).toEqual(PRICE('take_over_first'));
    for (const price of mock.state.prices.values()) {
      if (price.lookup_key === p.key) Object.assign(price, { active: false });
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(stripeClient().prices, 'list').mockRejectedValueOnce(
      new (stripeClient().errors.StripeConnectionError)({ message: 'silent', type: 'api_error' }),
    );
    expect(await refusedFor(input)).toEqual(PRICE('not_answered'));
    await saved(input);
  });

  it('without a key of Stripe where one is needed: said, and nothing is written', async () => {
    const { p, own } = await priced();
    vi.stubEnv('APP_ENV', 'staging');
    expect(await refusedFor(campaign(p.key, { priceId: own.id }))).toEqual(
      PRICE('payments_not_set_up'),
    );
  });

  it('a silent Stripe refuses a price, and not a save that names none', async () => {
    const { p, own } = await priced();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(stripeClient().prices, 'retrieve').mockRejectedValue(
      new (stripeClient().errors.StripeConnectionError)({ message: 'silent', type: 'api_error' }),
    );
    expect(await refusedFor(campaign(p.key, { priceId: own.id }))).toEqual(PRICE('not_answered'));
    await saved(campaign(p.key));
  });

  it('a published version that gives what it gave is saved and ended whatever became of its price', async () => {
    const { p, own } = await priced();
    const offer = await saved(campaign(p.key, { priceId: own.id }));
    atStripe(own, false);
    mock.prices.asked.length = 0;
    const more = await saved(again(offer, { maxUses: 5 }));
    expect(more).toMatchObject({ id: offer.id, maxUses: 5, priceId: own.id });
    expect(await saved(again(more, { priceId: own.id }))).toEqual(more);
    // Nothing was asked, so a Stripe that is slow or silent does not hold it up.
    expect(mock.prices.asked).toEqual([]);
    // A new version would sell nothing.
    expect(await refusedFor(again(more, { days: 7 }))).toEqual(PRICE('price_differs'));
    expect((await end(offer.id)).data).toMatchObject({ status: 'ended', priceId: own.id });
  });

  it('an offer that ended, or a draft that did, is opened again only at a price that can be sold', async () => {
    const { p, own } = await priced();
    for (const status of ['active', 'draft']) {
      const offer = await saved(campaign(p.key, { status, priceId: own.id }));
      const ended = (await end(offer.id)).data as TrialOffer;
      atStripe(own, false);
      const open = again(ended, { status: 'active' });
      for (const input of [open, { ...open, priceId: own.id }]) {
        expect(await refusedFor(input), status).toEqual(PRICE('price_differs'));
      }
      // Its numbers stay open to staff while it is ended.
      const numbers = await saved(again(ended, { maxUses: 4 }));
      expect(numbers).toMatchObject({ id: offer.id, status: 'ended', maxUses: 4 });
      atStripe(own, true);
      const opened = await saved(again(numbers, { status: 'active' }));
      expect(opened).toMatchObject({ id: offer.id, status: 'active', priceId: own.id });
    }
  });

  it('an earlier version is offered again only at a price that can be sold; the log has both prices', async () => {
    const { p, now, own } = await priced();
    const first = await saved(campaign(p.key, { priceId: own.id }));
    const second = await saved(again(first, { priceId: now.id }));
    atStripe(own, false);
    expect(issuesOf(await reoffer(first.id))).toEqual([{ path: 'id', code: 'price_differs' }]);
    expect((await versionsOf(first.id)).map((v) => v.offered)).toEqual([false, true]);
    atStripe(own, true);
    expect((await reoffer(first.id)).data).toEqual(first);
    expect(await detailOf(first.id)).toMatchObject({
      version: { from: second.id, to: first.id },
      changed: { priceId: { from: now.id, to: own.id } },
      price: { from: { amountMinor: 900 }, to: { amountMinor: 500 } },
    });
    // For the one that is offered nothing changes, and nothing is asked.
    atStripe(own, false);
    mock.prices.asked.length = 0;
    expect((await reoffer(first.id)).data).toEqual(first);
    expect(mock.prices.asked).toEqual([]);
  });
});

describe('two at once', () => {
  it('of two that name another price on one version the second is stale', async () => {
    const { p, now, own } = await priced();
    const offer = await saved(campaign(p.key));
    const both = await Promise.all([
      save(again(offer, { priceId: own.id })),
      save(again(offer, { priceId: now.id })),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    const lost = both.find((res) => res.status === 409) as (typeof both)[number];
    expect(reasonOf(lost)).toEqual([409, 'stale']);
    expect(await versionsOf(offer.id)).toHaveLength(2);
  });

  /** Runs `change` while Stripe is asked about a price; that the plan can be locked then shows that no save holds it. */
  function whileAsked(planKey: string, change: () => Promise<unknown>) {
    const stripe = stripeClient();
    const real = stripe.prices.retrieve.bind(stripe.prices);
    return vi.spyOn(stripe.prices, 'retrieve').mockImplementationOnce((async (...args: never[]) => {
      await sql('select 1 from platform.plans where key = $1 for update nowait', [planKey]);
      await change();
      return (real as (...a: never[]) => unknown)(...args);
    }) as never);
  }
  const setPrice = (id: string, priceId: string | null) =>
    sql('update platform.trial_offers set price_id = $2::uuid where id = $1::uuid', [id, priceId]);

  it('the price of a draft changes while a save that leaves it out asks Stripe about the one before: stale', async () => {
    const { p, now, own } = await priced();
    const draft = await saved(campaign(p.key, { status: 'draft', priceId: own.id }));
    const asked = whileAsked(p.key, () => setPrice(draft.id, now.id));
    const input = again(draft, { days: 7, expectedVersion: undefined });
    expect(reasonOf(await save(input))).toEqual([409, 'stale']);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await versionsOf(draft.id)).toMatchObject([{ id: draft.id, price: now.id }]);
  });

  it('the price of a draft is taken away meanwhile, or the save names one: what is stored or named holds', async () => {
    const { p, now, own } = await priced();
    const draft = await saved(campaign(p.key, { status: 'draft', priceId: own.id }));
    whileAsked(p.key, () => setPrice(draft.id, null));
    const input = again(draft, { days: 7, expectedVersion: undefined });
    expect(await saved(input)).toMatchObject({ id: draft.id, days: 7, priceId: null });
    whileAsked(p.key, () => setPrice(draft.id, now.id));
    expect(await saved({ ...input, priceId: own.id })).toMatchObject({ priceId: own.id });
  });

  it('an offer ends while a save of its numbers waits: it is not opened at a price nobody asked about', async () => {
    const { p, own } = await priced();
    const offer = await saved(campaign(p.key, { priceId: own.id }));
    const input = again(offer, { status: 'active', maxUses: 3, expectedVersion: undefined });
    const res = await withConn('migrator', 'platform', async (c) => {
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query('begin');
      try {
        await c.query(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [
          offer.id,
        ]);
        const waiting = save(input);
        waiting.catch(() => {});
        await vi.waitFor(
          async () =>
            expect(
              await sql(
                `select 1 from pg_locks
                  where not granted and locktype <> 'virtualxid'
                    and $1::int = any(pg_blocking_pids(pid))`,
                [me?.pid],
              ),
            ).toHaveLength(1),
          { timeout: 4_000, interval: 20 },
        );
        await c.query('commit');
        return await waiting;
      } catch (error) {
        await c.query('rollback');
        throw error;
      }
    });
    expect(reasonOf(res)).toEqual([409, 'stale']);
    expect(
      await sql('select status from platform.trial_offers where id = $1::uuid', [offer.id]),
    ).toEqual([{ status: 'ended' }]);
  });
});

it('support reads the price of an offer and may not set one', async () => {
  const { p, own } = await priced();
  expect((await save(campaign(p.key, { priceId: own.id }), support)).status).toBe(403);
});
