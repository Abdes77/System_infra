// An offer with a price of its own (TOF3S04, Q42.303): whoever comes by it is shown, stores and pays that
// price, at once or after a trial of any length, and nobody else does. On the real functions of 4240, the
// real provisioning and the stand-in of tools/stripe-mock. Every plan and offer is this file's own.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as db from '@erp/db';
import { type PlanPrice, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { checkoutParams, createCheckout } from '../../src/billing/index.ts';
import { stripeClient } from '../../src/billing/stripe.ts';
import {
  OFFER_TRIES_PER_MINUTE,
  TERMS_PER_MINUTE,
  TOO_MANY_TRIES,
} from '../../src/procedures/signup.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type LinedPlan, linedPlan, retirePlans } from '../billing/price-lines.ts';
import { type BillingRig, billingRig, ensureStandardPlan } from '../billing/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { clientAddresses } from '../support/client-address.ts';
import { DOMAIN, ensureCrmTemplate, funnelOf, payCheckout } from './support.ts';

// `platformApi()` with functions replaced by a test: what happens between two parts of a signup.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});

let rig: BillingRig;
const savedInbox = process.env.FAKE_INBOX_DIR;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-offer-price-'));
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  over.api = {};
  vi.restoreAllMocks();
});
afterAll(async () => {
  await retirePlans();
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  await rig?.close();
});

interface Visitor {
  email: string;
  session: TestSession;
  ip: string;
}
const freshAddress = clientAddresses('others');
async function visitor(): Promise<Visitor> {
  const email = `${unique('offerprice')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST), ip: freshAddress() };
}
type Input = Record<string, unknown>;
type Answer = Promise<{ status: number; data: unknown }>;
async function call(who: Visitor, procedure: string, input: unknown) {
  const res = await testApp().fetch(
    new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${APP_HOST}`,
        cookie: who.session.cookie,
        'content-type': 'application/json',
        'x-forwarded-for': who.ip,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text).json : undefined) as unknown };
}
const ok = async <T>(res: Answer): Promise<T> => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const refusedWith = async (res: Answer) => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(422);
  return (data as { data?: { issues?: unknown[] } }).data?.issues;
};
const CHANGED = [{ path: 'seen', code: 'terms_changed' }];
const UNKNOWN = [{ path: 'planKey', code: 'unknown' }];
const NO_PRICE = [{ path: 'planKey', code: 'no_price' }];

interface Terms {
  offer: { id: string; days: number } | null;
  price: { amount: number; currency: string; interval: string; tax: string } | null;
  total: number | null;
}
const seenOf = (t: Terms) => ({
  offerId: t.offer?.id ?? null,
  days: t.offer?.days ?? null,
  amount: t.price?.amount ?? null,
  currency: t.price?.currency ?? null,
  interval: t.price?.interval ?? null,
  tax: t.price?.tax ?? null,
});
interface Started {
  signupId: string;
  checkoutUrl?: string;
  verify?: boolean;
}

interface Offer {
  scope?: 'campaign' | 'plan' | 'prospect';
  email?: string;
  card?: boolean;
  price?: PlanPrice | null;
  family?: string;
  nextFamily?: string;
  maxUses?: number;
}
/** Stores a version; answers its id and what a visitor sends to get it. */
async function offer(planKey: string, o: Offer = {}) {
  const id = newId();
  const scope = o.scope ?? 'campaign';
  const code = scope === 'campaign' ? unique('offerprice') : null;
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, email, plan_key, days, card_required, price_id, family, next_family, max_uses, created_by)
     values ($1::uuid, $2, $3, $4, $5, 14, $6, $7::uuid, $8::uuid, $9::uuid, $10::int, $1::uuid)`,
    [
      id,
      scope,
      code,
      scope === 'prospect' ? (o.email as string).toLowerCase() : null,
      planKey,
      o.card ?? false,
      o.price?.id ?? null,
      o.family ?? '00000000-0000-0000-0000-000000000000',
      o.nextFamily ?? null,
      o.maxUses ?? null,
    ],
  );
  return { id, ask: { planKey, ...(code ? { offer: code } : {}) } };
}
/** A plan sold at 9.00 that also has a line of 5.00, never in use. */
async function priced(): Promise<{ p: LinedPlan; now: PlanPrice; own: PlanPrice }> {
  const p = await linedPlan(rig, 'op');
  return {
    p,
    now: await p.sell({ amountMinor: 900 }),
    own: await p.ready({ amountMinor: 500 }),
  };
}

const terms = (who: Visitor, ask: Input) =>
  ok<Terms>(call(who, 'signup.terms', { ...ask, seats: 2 }));
const start = (who: Visitor, ask: Input, more: Input = {}) =>
  call(who, 'signup.start', {
    workspaceName: 'Offer Ltd',
    subdomain: unique('op'),
    seats: 2,
    ...ask,
    ...more,
  });
const storedOf = async (signupId: string) => (await platformApi().signup_get(signupId))?.priceId;
function pageOf(url: string | undefined): { amount: number; seats: number } {
  const session = rig.mock.state.sessions.get(url?.split('/').at(-1) as string) as unknown as {
    _line_items: { price: string; quantity: number }[];
  };
  const [item] = session._line_items;
  const price = rig.mock.state.prices.get(item?.price as string);
  return { amount: price?.unit_amount as number, seats: item?.quantity as number };
}
const sessionsOf = (signupId: string) =>
  [...rig.mock.state.sessions.values()].filter((s) => s.client_reference_id === signupId);
async function verify(who: Visitor, signupId: string, since: number): Promise<void> {
  const mail = (await readFakeInboxSince(who.email, since)).at(-1);
  const code = mail?.subject.match(/\b(\d{6})\b/)?.[1] as string;
  expect(await ok(call(who, 'signup.verify', { signupId, code }))).toEqual({ ok: true });
}
/** A company that signed up on the offer without a card, as its owner. */
async function company(who: Visitor, ask: Input) {
  const seen = seenOf(await terms(who, ask));
  const since = Date.now();
  const subdomain = unique('op');
  const out = await ok<Started>(start(who, ask, { seen, subdomain }));
  await verify(who, out.signupId, since);
  const tenantId = (await platformApi().signup_get(out.signupId))?.tenantId as string;
  const host = `${subdomain}.${DOMAIN}`;
  const owner = async () => testApp().as(await signInAs(who.email, host), host);
  return { tenantId, signupId: out.signupId, owner };
}
const pays = async (c: Awaited<ReturnType<typeof company>>, planKey: string) => {
  const { url } = await ok<{ url: string }>(
    (await c.owner()).call('billing.checkout', { planKey, seats: 3 }),
  );
  return pageOf(url);
};

describe('shown, compared, stored and charged', () => {
  const LINES = {
    'never in use': async () => priced(),
    'in use': async () => {
      const made = await priced();
      return { ...made, own: made.now };
    },
    'stopped since': async () => {
      const p = await linedPlan(rig, 'op');
      const own = await p.sell({ amountMinor: 700 });
      return { p, own, now: await p.sell({ amountMinor: 900 }) };
    },
  };
  it.each(
    Object.keys(LINES).flatMap((name) =>
      (['campaign', 'plan', 'prospect'] as const).map((scope) => [name, scope] as const),
    ),
  )('with a card, a line %s, a %s offer', async (name, scope) => {
    const { p, own } = await LINES[name as keyof typeof LINES]();
    const who = await visitor();
    const { ask } = await offer(p.key, { card: true, scope, price: own, email: who.email });
    const said = await terms(who, ask);
    expect(said).toMatchObject({ price: { amount: own.amountMinor }, total: own.amountMinor * 2 });
    const wrong = { ...seenOf(said), amount: own.amountMinor + 1 };
    expect(await refusedWith(start(who, ask, { seen: wrong }))).toEqual(CHANGED);
    const out = await ok<Started>(start(who, ask, { seen: seenOf(said) }));
    expect(await storedOf(out.signupId)).toBe(own.id);
    expect(pageOf(out.checkoutUrl)).toEqual({ amount: own.amountMinor, seats: 2 });
    await payCheckout(rig.mock, out.checkoutUrl as string);
    const [subscription] = [...rig.mock.state.subscriptions.values()].filter(
      (s) => s.metadata.signupId === out.signupId,
    );
    expect(subscription?.items.data[0]?.price.id).toBe(own.stripePriceId);
  });

  it("whoever comes without the offer is shown and pays the plan's price", async () => {
    const { p, now, own } = await priced();
    const { ask } = await offer(p.key, { card: true, price: own });
    const who = await visitor();
    for (const other of [{ planKey: p.key }, { planKey: p.key, offer: 'no-such-code' }]) {
      const said = await terms(who, other);
      expect(said).toMatchObject({ offer: null, price: { amount: 900 } });
      const out = await ok<Started>(start(who, other, { seen: seenOf(said) }));
      expect(await storedOf(out.signupId)).toBe(now.id);
      expect(pageOf(out.checkoutUrl).amount).toBe(900);
    }
    // What was seen with the offer does not hold without it.
    const seen = seenOf(await terms(who, ask));
    expect(await refusedWith(start(who, { planKey: p.key }, { seen }))).toEqual(CHANGED);
  });

  it('a client that sends nothing it saw gets the price of the offer too, with and without a card', async () => {
    const { p, own } = await priced();
    for (const card of [true, false]) {
      const { ask } = await offer(p.key, { card, price: own });
      const out = await ok<Started>(start(await visitor(), ask));
      expect(await storedOf(out.signupId)).toBe(own.id);
      if (card) expect(pageOf(out.checkoutUrl).amount).toBe(500);
      else expect(out.checkoutUrl).toBeUndefined();
    }
  });
});

describe('after a trial without a card', () => {
  it("the company pays the offer's price, though the plan's changed twice and the offer has a new version", async () => {
    const { p, own } = await priced();
    const first = await offer(p.key, { price: own });
    const who = await visitor();
    const c = await company(who, first.ask);
    await p.sell({ amountMinor: 1200 });
    await p.sell({ amountMinor: 1500 });
    await sql('update platform.trial_offers set offered = false where id = $1::uuid', [first.id]);
    await offer(p.key, { price: await p.ready({ amountMinor: 600 }), family: first.id });
    await sql(
      `update platform.tenant_billing set trial_ends_at = now() - interval '1 hour' where tenant_id = $1::uuid`,
      [c.tenantId],
    );
    const status = await ok<{ toPay?: { unitAmount: number } }>(
      (await c.owner()).call('billing.status'),
    );
    expect(status.toPay).toMatchObject({ unitAmount: 500 });
    expect(await pays(c, p.key)).toEqual({ amount: 500, seats: 3 });
  });

  it('a company that goes on: with the price of the offer it takes; else the price of the plan now, or its own of the plan', async () => {
    const { p, own } = await priced();
    const plain = await offer(p.key);
    const dear = await p.ready({ amountMinor: 800 });
    const withPrice = await offer(p.key, { price: dear });
    const go = async (from: Offer, to: string) => {
      const came = await offer(p.key, { ...from, nextFamily: to });
      const c = await company(await visitor(), came.ask);
      await platformApi().tenant_take_offer(c.tenantId, to);
      return c;
    };
    const left = await go({ price: own }, plain.id);
    const kept = await go({}, plain.id);
    const taken = await go({ price: own }, withPrice.id);
    await p.sell({ amountMinor: 1200 });
    expect((await pays(left, p.key)).amount).toBe(1200);
    expect((await pays(kept, p.key)).amount).toBe(900);
    expect((await pays(taken, p.key)).amount).toBe(800);
  });
});

describe('the price goes with the offer', () => {
  it.each([true, false])(
    'the offer is lost after its price was stored (card: %s): terms_changed, no code, no page, nothing goes on',
    async (card) => {
      const { p, own } = await priced();
      const { id, ask } = await offer(p.key, { card, price: own });
      const who = await visitor();
      const seen = seenOf(await terms(who, ask));
      const since = Date.now();
      const made: string[] = [];
      for (const more of [{ seen }, {}]) {
        over.api = {
          signup_take_place: async (signupId: string) => {
            made.push(signupId);
            throw new PlatformApiError('OFFER_NOT_VALID');
          },
        };
        expect(await refusedWith(start(who, ask, more))).toEqual(CHANGED);
      }
      over.api = {};
      expect(made).toHaveLength(2);
      for (const signupId of made) {
        expect(await funnelOf(signupId)).toEqual({});
        expect(sessionsOf(signupId)).toEqual([]);
        expect(await ok(call(who, 'signup.status', { signupId }))).toMatchObject({
          status: 'started',
          handoffUrl: null,
        });
        expect(sessionsOf(signupId)).toEqual([]);
      }
      expect(await readFakeInboxSince(who.email, since)).toEqual([]);
      const [row] = await sql('select uses from platform.trial_offers where id = $1::uuid', [id]);
      expect(row?.uses).toBe(0);
    },
  );

  it('a version that ends before its price is stored: terms_changed', async () => {
    const { p, own } = await priced();
    const { id, ask } = await offer(p.key, { card: true, price: own });
    const who = await visitor();
    const seen = seenOf(await terms(who, ask));
    const api = platformApi();
    over.api = {
      signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
        const made = await api.signup_create(input);
        await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [id]);
        return made;
      },
    };
    expect(await refusedWith(start(who, ask, { seen }))).toEqual(CHANGED);
  });

  it("the signup got the plan's price in the meantime: terms_changed, and no page at another price than shown", async () => {
    const { p, now, own } = await priced();
    const { ask } = await offer(p.key, { card: true, price: own });
    const who = await visitor();
    const api = platformApi();
    const made: string[] = [];
    over.api = {
      signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
        const signup = await api.signup_create(input);
        made.push(signup.id);
        // As `plan_price_hold_started` does when staff take the plan's price over.
        expect(await api.signup_set_price(signup.id, now.id)).toBe(true);
        return signup;
      },
    };
    const seen = seenOf(await terms(who, ask));
    for (const more of [{ seen }, {}]) {
      expect(await refusedWith(start(who, ask, more))).toEqual(CHANGED);
    }
    expect(made).toHaveLength(2);
    for (const signupId of made) expect(sessionsOf(signupId)).toEqual([]);
  });

  it('a page left open while the offer got a new version with another price: terms_changed, then the new one', async () => {
    const { p, own } = await priced();
    const first = await offer(p.key, { card: true, scope: 'plan', price: own });
    const who = await visitor();
    const seen = seenOf(await terms(who, first.ask));
    await sql('update platform.trial_offers set offered = false where id = $1::uuid', [first.id]);
    const dearer = await p.ready({ amountMinor: 600 });
    await offer(p.key, { card: true, scope: 'plan', price: dearer, family: first.id });
    expect(await refusedWith(start(who, first.ask, { seen }))).toEqual(CHANGED);
    const now = seenOf(await terms(who, first.ask));
    const out = await ok<Started>(start(who, first.ask, { seen: now }));
    expect(await storedOf(out.signupId)).toBe(dearer.id);
    expect(pageOf(out.checkoutUrl).amount).toBe(600);
  });

  it('no payment page is made at a price only an offer gives for a signup without that offer', async () => {
    const { p, own } = await priced();
    const { id } = await offer(p.key, { card: true, price: own });
    const who = await visitor();
    const api = platformApi();
    const { id: signupId } = await api.signup_create({
      id: newId(),
      email: who.email,
      userId: await findOrCreateUser(who.email),
      companyName: 'Offer Ltd',
      subdomain: unique('op'),
      planKey: p.key,
      seats: 2,
    });
    expect(await api.signup_set_offer_price(signupId, id, own.id)).toBe(true);
    const page = () =>
      createCheckout({
        signupId,
        seats: 2,
        successUrl: 'https://app.test/done',
        cancelUrl: 'https://app.test/',
      });
    await expect(page()).rejects.toMatchObject({ reason: 'no_price' });
    expect(sessionsOf(signupId)).toEqual([]);
    // With another offer, which names none, it is the same.
    await api.signup_set_offer(signupId, (await offer(p.key, { card: true })).id);
    await expect(page()).rejects.toMatchObject({ reason: 'no_price' });
    await api.signup_set_offer(signupId, id);
    expect(pageOf((await page()).url).amount).toBe(500);
  });

  it("two people at the last place: only the one with the place has the offer's price", async () => {
    const { p, now, own } = await priced();
    const { ask } = await offer(p.key, { card: true, price: own, maxUses: 1 });
    const people = [await visitor(), await visitor()];
    const seen = seenOf(await terms(people[0] as Visitor, ask));
    const both = await Promise.all(people.map((who) => start(who, ask, { seen })));
    expect(both.map((res) => res.status).sort()).toEqual([200, 422]);
    const loser = people[both.findIndex((res) => res.status === 422)] as Visitor;
    const winner = both.find((res) => res.status === 200)?.data as Started;
    expect(pageOf(winner.checkoutUrl).amount).toBe(500);
    const said = await terms(loser, ask);
    expect(said).toMatchObject({ offer: null, price: { amount: 900 } });
    const out = await ok<Started>(start(loser, ask, { seen: seenOf(said) }));
    expect(await storedOf(out.signupId)).toBe(now.id);
  });
});

describe('a payment at a price the signup did not store', () => {
  it.each([
    ["the plan's price on a signup of the offer", true],
    ["the offer's price on a signup without it", false],
  ])('%s: not taken for it, and staff are told', async (_, byOffer) => {
    const { p, now, own } = await priced();
    const { ask } = await offer(p.key, { card: true, price: own });
    const who = await visitor();
    const { signupId } = await ok<Started>(start(who, byOffer ? ask : { planKey: p.key }));
    const wrong = byOffer ? now : own;
    const page = await rig.stripe.checkout.sessions.create(
      checkoutParams({
        signupId,
        seats: 2,
        email: who.email,
        priceId: wrong.stripePriceId as string,
        successUrl: 'https://app.test/done',
        cancelUrl: 'https://app.test/',
      }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await payCheckout(rig.mock, page.url as string);
    expect((await platformApi().signup_get(signupId))?.status).toBe('started');
    const key = `billing_unmatched:${page.id}`;
    const alerts = await sql(
      `select params ->> 'reason' as reason from platform.alerts where key = $1`,
      [key],
    );
    expect(alerts).toHaveLength(1);
    await sql('delete from platform.alerts where key = $1', [key]);
  });
});

describe('a trial that is refused after its code', () => {
  /** An address that had its trial already, refused on an offer without a card. */
  async function refused(ask: Input) {
    const who = await visitor();
    const other = await offer((await priced()).p.key);
    await company(who, other.ask);
    const since = Date.now();
    const subdomain = unique('op');
    const out = await ok<Started>(
      start(who, ask, { seen: seenOf(await terms(who, ask)), subdomain }),
    );
    await verify(who, out.signupId, since);
    return { who, subdomain, signupId: out.signupId };
  }

  it("no page at the offer's price; without the offer the visitor goes on at the plan's", async () => {
    const { p, now, own } = await priced();
    const { ask } = await offer(p.key, { price: own });
    const { who, subdomain, signupId } = await refused(ask);
    for (let i = 0; i < 2; i++) {
      expect(await refusedWith(call(who, 'signup.status', { signupId }))).toEqual(CHANGED);
    }
    expect(sessionsOf(signupId)).toEqual([]);
    // The same offer would be shown again: so the page asks without it.
    expect((await terms(who, ask)).offer).not.toBeNull();
    const without = { ...ask, withoutOffer: true };
    const said = await terms(who, without);
    expect(said).toMatchObject({ offer: null, price: { amount: 900 } });
    // The address of the workspace is still theirs to choose.
    const out = await ok<Started>(start(who, without, { seen: seenOf(said), subdomain }));
    expect(out.verify).toBeUndefined();
    expect(await storedOf(out.signupId)).toBe(now.id);
    expect(pageOf(out.checkoutUrl)).toEqual({ amount: 900, seats: 2 });
  });

  it("a signup that stored the plan's price, as a server of before does, goes on at that one", async () => {
    const { p, now, own } = await priced();
    const { ask } = await offer(p.key, { price: own });
    over.api = {
      signup_set_offer_price: (signupId: string) =>
        platformApi().signup_set_price(signupId, now.id),
    };
    const { who, signupId } = await refused(ask);
    over.api = {};
    const back = await ok<Started>(call(who, 'signup.status', { signupId }));
    expect(pageOf(back.checkoutUrl).amount).toBe(900);
  });

  it('of an offer without a price it goes on as before', async () => {
    const { p } = await priced();
    const { ask } = await offer(p.key);
    const { who, signupId } = await refused(ask);
    const back = await ok<Started>(call(who, 'signup.status', { signupId }));
    expect(pageOf(back.checkoutUrl).amount).toBe(900);
  });

  it('withoutOffer opens no plan that is not public and takes no offer of the plan or the address', async () => {
    const hidden = await priced();
    await sql('update platform.plans set public = false where key = $1', [hidden.p.key]);
    const { ask } = await offer(hidden.p.key, { card: true, price: hidden.own });
    const who = await visitor();
    expect((await terms(who, ask)).price?.amount).toBe(500);
    for (const procedure of ['signup.terms', 'signup.start'] as const) {
      const more = { workspaceName: 'X', subdomain: unique('op'), seats: 2 };
      const input = { ...ask, ...(procedure === 'signup.start' ? more : {}), withoutOffer: true };
      expect(await refusedWith(call(who, procedure, input))).toEqual(UNKNOWN);
    }
    // An offer for the address opens it no more than a code does.
    await offer(hidden.p.key, { scope: 'prospect', email: who.email, price: hidden.own });
    expect((await terms(who, { planKey: hidden.p.key })).offer).not.toBeNull();
    const again = { planKey: hidden.p.key, withoutOffer: true };
    expect(await refusedWith(call(who, 'signup.terms', again))).toEqual(UNKNOWN);
    expect(await refusedWith(start(who, again))).toEqual(UNKNOWN);
    // Refused before the first write.
    expect(await sql('select 1 from platform.signups where email = $1', [who.email])).toEqual([]);
    const open = await priced();
    await offer(open.p.key, { scope: 'plan', price: open.own });
    await offer(open.p.key, { scope: 'prospect', email: who.email, price: open.own });
    const said = await terms(who, { planKey: open.p.key, withoutOffer: true });
    expect(said).toMatchObject({ offer: null, price: { amount: 900 } });
  });
});

describe('withoutOffer and the limits on tries', () => {
  it('a code is not read and is no try; the calls of the user are counted all the same', async () => {
    const { p, own } = await priced();
    const { ask } = await offer(p.key, { card: true, price: own });
    const who = await visitor();
    for (let i = 0; i < OFFER_TRIES_PER_MINUTE; i++) await terms(who, ask);
    expect(await refusedWith(call(who, 'signup.terms', ask))).toEqual([TOO_MANY_TRIES]);
    expect(await refusedWith(start(who, ask))).toEqual([TOO_MANY_TRIES]);
    const without = { ...ask, withoutOffer: true };
    const said = await terms(who, without);
    expect(said).toMatchObject({ offer: null, price: { amount: 900 } });
    await ok(start(who, without, { seen: seenOf(said) }));
    for (let i = OFFER_TRIES_PER_MINUTE + 2; i < TERMS_PER_MINUTE; i++) await terms(who, without);
    expect(await refusedWith(call(who, 'signup.terms', without))).toEqual([TOO_MANY_TRIES]);
  });
});

describe("a price that cannot be sold is never replaced by the plan's", () => {
  it.each([true, false])(
    'of the other mode (card: %s): no price is told and nothing starts',
    async (card) => {
      const { p } = await priced();
      const live = await p.ready({ amountMinor: 500, livemode: true });
      const { ask } = await offer(p.key, { card, price: live });
      const who = await visitor();
      const said = await terms(who, ask);
      // `unsold`: the page knows before the button that `start` refuses.
      expect(said).toMatchObject({ price: null, total: null, unsold: true });
      for (const more of [{ seen: seenOf(said) }, {}]) {
        expect(await refusedWith(start(who, ask, more))).toEqual(NO_PRICE);
      }
    },
  );

  it('an offer without a price of its own on a plan without one is not said to be unsold: it starts', async () => {
    const p = await linedPlan(rig, 'op');
    const { ask } = await offer(p.key);
    const who = await visitor();
    const said = await terms(who, ask);
    expect(said).toMatchObject({ offer: { days: 14 }, price: null });
    expect(said).not.toHaveProperty('unsold');
    await ok(start(who, ask, { seen: seenOf(said) }));
  });

  it('archived or different at Stripe: nothing starts, and staff get the alert', async () => {
    const { p } = await priced();
    const unlike = await p.ready({ amountMinor: 500, unlike: { unit_amount: 501 } });
    const { ask } = await offer(p.key, { card: true, price: unlike });
    const who = await visitor();
    const said = await terms(who, ask);
    expect(said.price).toBeNull();
    expect(await refusedWith(start(who, ask, { seen: seenOf(said) }))).toEqual(NO_PRICE);
    const alerts = await sql('select code from platform.alerts where key = $1', [
      `billing_price_differs:${unlike.id}`,
    ]);
    expect(alerts).toHaveLength(1);
    await sql('delete from platform.alerts where key = $1', [`billing_price_differs:${unlike.id}`]);
  });

  it.each(['archived', 'different'])(
    '%s at Stripe: no trial without a card starts either, with what was seen or without',
    async (how) => {
      const { p, own } = await priced();
      const line =
        how === 'archived'
          ? own
          : await p.ready({ amountMinor: 500, unlike: { unit_amount: 501 } });
      if (how === 'archived') {
        const price = rig.mock.state.prices.get(line.stripePriceId as string) as {
          active: boolean;
        };
        price.active = false;
      }
      const { ask } = await offer(p.key, { price: line });
      const who = await visitor();
      const said = await terms(who, ask);
      expect(said).toMatchObject({ offer: { days: 14 }, price: null, total: null, unsold: true });
      for (const more of [{ seen: seenOf(said) }, {}]) {
        expect(await refusedWith(start(who, ask, more))).toEqual(NO_PRICE);
      }
      expect(await sql('select 1 from platform.signups where email = $1', [who.email])).toEqual([]);
      const key = `billing_price_differs:${line.id}`;
      expect(await sql('select 1 from platform.alerts where key = $1', [key])).toHaveLength(1);
      await sql('delete from platform.alerts where key = $1', [key]);
    },
  );

  it("Stripe does not answer: without a card it goes on at the offer's price, and one of the other mode is refused", async () => {
    const { p, own } = await priced();
    const good = await offer(p.key, { price: own });
    const live = await p.ready({ amountMinor: 500, livemode: true });
    const bad = await offer(p.key, { price: live });
    const card = await offer(p.key, { card: true, price: own });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const service = stripeClient();
    vi.spyOn(service.prices, 'retrieve').mockRejectedValue(
      new service.errors.StripeConnectionError({ message: 'no answer', type: 'api_error' }),
    );
    const who = await visitor();
    const said = await terms(who, good.ask);
    expect(said).toMatchObject({ price: { amount: 500 }, total: 1000 });
    expect(said).not.toHaveProperty('priceUnknown');
    expect(said).not.toHaveProperty('unsold');
    for (const more of [{ seen: seenOf(said) }, {}]) {
      const out = await ok<Started>(start(who, good.ask, more));
      expect(out).toMatchObject({ verify: true });
      expect(await storedOf(out.signupId)).toBe(own.id);
    }
    const none = await terms(who, bad.ask);
    expect(none).toMatchObject({ price: null, total: null });
    for (const more of [{ seen: seenOf(none) }, {}]) {
      expect(await refusedWith(start(who, bad.ask, more))).toEqual(NO_PRICE);
    }
    expect((await start(who, card.ask)).status).toBeGreaterThanOrEqual(500);
  });
});
