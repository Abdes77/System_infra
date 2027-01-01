// `trials.offers.save` with a price (TOF3S04c, Q42.303): which price of the plan an offer may name, that
// another price is another version, what is refused and when nothing is asked, the log, and two at once. On
// the real functions of 4220 and 4240 and the stand-in of tools/stripe-mock. The plans are those of
// `linedPlan`, retired at the end; the offers are removed.
import type { TrialOffer } from '@erp/api-contract-admin';
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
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
    const detailOf = async (id: string) =>
      JSON.parse(
        String((await staffAuditRows(owner.staffId, `trial_offer:${id}`)).at(-1)?.detail),
      ) as Record<string, unknown>;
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
    Object.assign(mock.state.prices.get(String(archived.stripePriceId)) as object, {
      active: false,
    });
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
    await p.sell({ amountMinor: 900 });
    await saved(campaign(p.key, { priceId: own.id }));
    // A plan that is sold at nothing so far has nothing to take over.
    const bare = await plan();
    const only = await bare.ready({ amountMinor: 500 });
    await saved(campaign(bare.key, { priceId: only.id }));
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
    Object.assign(mock.state.prices.get(String(own.stripePriceId)) as object, { active: false });
    const more = await saved(again(offer, { maxUses: 5 }));
    expect(more).toMatchObject({ id: offer.id, maxUses: 5, priceId: own.id });
    // A new version would sell nothing.
    expect(await refusedFor(again(more, { days: 7 }))).toEqual(PRICE('price_differs'));
    const end = await staff.call('trials.offers.end', { id: offer.id }, owner.cookie);
    expect(end.data).toMatchObject({ status: 'ended', priceId: own.id });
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

  it('the price of a draft changes while a save that leaves it out asks Stripe about the one before: stale', async () => {
    const { p, now, own } = await priced();
    const draft = await saved(campaign(p.key, { status: 'draft', priceId: own.id }));
    const stripe = stripeClient();
    const real = stripe.prices.retrieve.bind(stripe.prices);
    vi.spyOn(stripe.prices, 'retrieve').mockImplementationOnce((async (...args: never[]) => {
      await sql('update platform.trial_offers set price_id = $2::uuid where id = $1::uuid', [
        draft.id,
        now.id,
      ]);
      return (real as (...a: never[]) => unknown)(...args);
    }) as never);
    const { expectedVersion: _, ...input } = again(draft, { days: 7 });
    expect(reasonOf(await save(input))).toEqual([409, 'stale']);
  });
});

it('support reads the price of an offer and may not set one', async () => {
  const { p, own } = await priced();
  expect((await save(campaign(p.key, { priceId: own.id }), support)).status).toBe(403);
});
