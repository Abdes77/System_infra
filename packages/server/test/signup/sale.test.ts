// Which plan, with how many seats, a signup may take (TUI08S14; src/billing/sale.ts): one rule for
// `signup.start`, `billing.checkout` and `billing.change`, where a workspace also keeps the plan it is on
// (migration 5988); a plan that is not public only by a valid offer for it
// (migration 5986); a refused signup leaves nothing; the price is the plan's of now. Stripe is the
// stand-in. Plans, offers and prices are this file's own; `standard` is never changed in the
// database, only in what `plans_public` answers.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as db from '@erp/db';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser, noteTrialRefused } from '../../src/auth/index.ts';
import {
  checkPlanChange,
  createTenantCheckout,
  PlanChangeError,
  TenantCheckoutError,
} from '../../src/billing/index.ts';
import { memoryRateStore } from '../../src/limits/rate.ts';
import {
  OFFER_TRIES_PER_ADDRESS,
  OFFER_TRIES_PER_MINUTE,
  STARTS_PER_MINUTE,
} from '../../src/procedures/signup.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  paidTenant,
  type TestPlanOptions,
  testPlan,
} from '../billing/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

// `platformApi()` with functions replaced by a test: a state of the platform between two calls.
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

const plan = (options: TestPlanOptions = {}) =>
  testPlan(rig, 'sale', { unitAmount: 1000, ...options });
const setPlan = (key: string, set: string) =>
  sql(`update platform.plans set ${set} where key = $1`, [key]);

/** A new price of the plan, the one before archived, as staff do it in Stripe. */
async function newPrice(key: string, amount: number): Promise<string> {
  for (const price of rig.mock.state.prices.values()) {
    if (price.lookup_key === key) price.active = false;
  }
  const res = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: key, unit_amount: amount }),
  });
  return ((await res.json()) as { id: string }).id;
}

interface OfferInput {
  plan: string;
  scope?: 'campaign' | 'plan' | 'prospect';
  email?: string;
  card?: boolean;
  maxUses?: number;
  uses?: number;
  validUntil?: string;
  status?: 'active' | 'ended';
}
/** An offer as staff make it; answers its code (campaign) and id. */
async function offer(o: OfferInput): Promise<{ id: string; code: string }> {
  const id = newId();
  const code = `sale-${id.slice(-12)}`;
  const scope = o.scope ?? 'campaign';
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, email, days, card_required, max_uses, uses, valid_until, status,
        created_by)
     values ($1::uuid, $2, $3, $4, $5, 14, $6, $7, $8, $9::timestamptz, $10, gen_random_uuid())`,
    [
      id,
      scope,
      scope === 'campaign' ? code : null,
      o.plan,
      o.email ?? null,
      o.card ?? true,
      o.maxUses ?? null,
      o.uses ?? 0,
      o.validUntil ?? null,
      o.status ?? 'active',
    ],
  );
  return { id, code };
}

interface Visitor {
  email: string;
  session: TestSession;
}
async function visitor(email = `${unique('sale')}@example.test`): Promise<Visitor> {
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST) };
}
const call = (who: Visitor, procedure: string, input: unknown, app = testApp()) =>
  app.as(who.session, APP_HOST).call(procedure, input);
const start = (who: Visitor, input: Record<string, unknown>, app = testApp()) =>
  call(
    who,
    'signup.start',
    { workspaceName: 'Sale Ltd', subdomain: unique('s'), seats: 2, ...input },
    app,
  );
const issuesOf = (data: unknown) => (data as { data?: { issues?: unknown[] } }).data?.issues;
const refusedWith = async (res: Promise<{ status: number; data: unknown }>) => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(422);
  return issuesOf(data);
};
const started = async (res: Promise<{ status: number; data: unknown }>) => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as { signupId: string; checkoutUrl?: string; verify?: boolean };
};
const sessionsOf = (signupId: string) =>
  [...rig.mock.state.sessions.values()].filter((s) => s.client_reference_id === signupId);
const priceIn = (session: unknown): string | undefined =>
  (session as { _line_items: { price: string }[] })._line_items[0]?.price;

/** Everything a signup of the visitor could leave. */
async function leftBy(who: Visitor, since: number) {
  const [rows] = await sql(
    `select (select count(*)::int from platform.signups where email = $1) as signups,
            (select count(*)::int from platform.funnel_events f join platform.signups s
                on s.id = f.signup_id where s.email = $1) as events,
            (select count(*)::int from auth.member m join auth."user" u on u.id = m.user_id
              where u.email = $1) as members`,
    [who.email],
  );
  return {
    ...rows,
    sessions: rig.mock.state.sessions.size,
    customers: rig.mock.state.customers.size,
    mails: (await readFakeInboxSince(who.email, since)).length,
  };
}
const usesOf = async (id: string) =>
  (await sql('select uses from platform.trial_offers where id = $1::uuid', [id]))[0]?.uses;

const UNKNOWN = [{ path: 'planKey', code: 'unknown' }];
const TOO_MANY = [{ path: 'signup', code: 'too_many_tries' }];

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-sale-'));
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
afterEach(() => {
  over.api = {};
});
afterAll(async () => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  await rig?.close();
});

/** The outcome of `billing.checkout` for a workspace: `sold`, or the refusal. */
async function byWorkspace(tenantId: string, planKey: string, seats: number): Promise<string> {
  try {
    await createTenantCheckout(
      {
        tenantId,
        planKey,
        seats,
        email: 'sale@example.test',
        successUrl: 'https://app.erp.test/done',
        cancelUrl: 'https://app.erp.test/no',
        seatsInUse: async () => 0,
      },
      { stripe: rig.stripe },
    );
    return 'sold';
  } catch (error) {
    if (!(error instanceof TenantCheckoutError)) throw error;
    const { refusal } = error;
    return refusal.kind === 'validation' ? `${refusal.path}:${refusal.code}` : refusal.kind;
  }
}
/** As `byWorkspace`, for `billing.preview` and `billing.change` of one with a subscription. */
async function byChange(tenantId: string, planKey: string, seats: number): Promise<string> {
  try {
    const request = { tenantId, planKey, seats, seatsInUse: async () => 0 };
    await checkPlanChange(request, { stripe: rig.stripe });
    return 'sold';
  } catch (error) {
    if (!(error instanceof PlanChangeError)) throw error;
    const { refusal } = error;
    return refusal.kind === 'validation' ? `${refusal.path}:${refusal.code}` : refusal.kind;
  }
}

describe('one rule for signup.start, billing.checkout and billing.change', () => {
  it('the same plans and seats have the same outcome at the three doors', async () => {
    const plans = {
      bounded: await plan({ seatMin: 2, seatMax: 5 }),
      open: await plan({ seatMin: 2 }),
      private: await plan({ public: false, seatMin: 2, seatMax: 5 }),
      retired: await plan({ status: 'retired' }),
      retiredPrivate: await plan({ status: 'retired', public: false }),
      priceless: await testPlan(rig, 'sale'),
      unknown: unique('nosuch'),
    };
    const { tenantId } = await createTestTenant();
    const subscribed = (await paidTenant(rig, 1)).tenantId;
    // The words of the signup beside those of `billing.checkout`.
    const SAME: Record<string, string> = {
      'planKey:unknown': 'planKey:plan_not_available',
      'planKey:no_price': 'planKey:no_price',
      'seats:too_few': 'seats:seats_out_of_range',
      'seats:too_many': 'seats:seats_out_of_range',
    };
    const who = await visitor();
    const bySignup = async (planKey: string, seats: number): Promise<string> => {
      const res = await start(who, { planKey, seats });
      if (res.status === 200) return 'sold';
      const [issue] = issuesOf(res.data) as { path: string; code: string }[];
      const said = `${issue?.path}:${issue?.code}`;
      return SAME[said] ?? said;
    };
    const outcome: Record<string, string> = {};
    for (const [name, key] of Object.entries(plans)) {
      for (const seats of [1, 2, 3, 5, 6, 100_000]) {
        const said = await bySignup(key, seats);
        expect(said, `${name} with ${seats} seats`).toBe(await byWorkspace(tenantId, key, seats));
        expect(await byChange(subscribed, key, seats), `${name} with ${seats} seats`).toBe(said);
        outcome[`${name} ${seats}`] = said;
      }
    }
    const range = 'seats:seats_out_of_range';
    const none = 'planKey:plan_not_available';
    const all = (name: string, said: string) =>
      Object.fromEntries([1, 2, 3, 5, 6, 100_000].map((n) => [`${name} ${n}`, said]));
    expect(outcome).toEqual({
      ...all('bounded', 'sold'),
      'bounded 1': range,
      'bounded 6': range,
      'bounded 100000': range,
      ...all('open', 'sold'),
      'open 1': range,
      ...all('private', none),
      ...all('retired', none),
      ...all('retiredPrivate', none),
      ...all('priceless', 'planKey:no_price'),
      ...all('unknown', none),
    });
  }, 60_000);

  it("the workspace's own plan is open to it alone; retired, only to the subscription that runs on it", async () => {
    const none = 'planKey:plan_not_available';
    const range = 'seats:seats_out_of_range';
    const own = await plan({ public: false, seatMin: 2, seatMax: 5 });
    const other = await plan({ public: false });
    const [{ tenantId }, stranger, running, elsewhere] = await Promise.all([
      createTestTenant(),
      createTestTenant(),
      paidTenant(rig, 1),
      paidTenant(rig, 1),
    ]);
    const put = (id: string) =>
      sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [id, own]);
    await Promise.all([put(tenantId), put(running.tenantId), put(elsewhere.tenantId)]);
    const doors = [
      (key: string, seats: number) => byWorkspace(tenantId, key, seats),
      (key: string, seats: number) => byChange(running.tenantId, key, seats),
    ];
    for (const door of doors) {
      expect(await door(own, 2)).toBe('sold');
      expect(await door(own, 1)).toBe(range);
      expect(await door(own, 6)).toBe(range);
      // Every other plan that is not public stays as an unknown one.
      expect(await door(other, 2)).toBe(none);
      expect(await door(unique('nosuch'), 2)).toBe(none);
    }
    expect(await byWorkspace(stranger.tenantId, own, 2)).toBe(none);
    expect(await refusedWith(start(await visitor(), { planKey: own }))).toEqual(UNKNOWN);

    // Retired. The subscription of `running` is on the plan, that of `elsewhere` on `standard`.
    const item = () => {
      const sub = rig.mock.state.subscriptions.get(running.subscriptionId) as unknown as {
        items: { data: { price: { lookup_key: string | null } }[] };
      };
      return sub.items.data[0] as (typeof sub.items.data)[number];
    };
    item().price = { ...item().price, lookup_key: own };
    await setPlan(own, `status = 'retired'`);
    expect(await byWorkspace(tenantId, own, 2)).toBe(none);
    expect(await byChange(running.tenantId, own, 3)).toBe('sold');
    expect(await byChange(running.tenantId, own, 6)).toBe(range);
    expect(await byChange(elsewhere.tenantId, own, 3)).toBe(none);
    // Its price gave the key to a newer one: the plan of the workspace still says which it is.
    item().price = { ...item().price, lookup_key: null };
    expect(await byChange(running.tenantId, own, 3)).toBe('sold');
  }, 60_000);

  it('unknown, retired and not public: one and the same answer; the seats say their bound', async () => {
    const who = await visitor();
    const keys = [
      unique('nosuch'),
      await plan({ status: 'retired' }),
      await plan({ public: false, seatMin: 50 }),
    ];
    const answers = [];
    for (const planKey of keys) answers.push((await start(who, { planKey })).data);
    expect(issuesOf(answers[0])).toEqual(UNKNOWN);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    const planKey = await plan({ seatMin: 3, seatMax: 9 });
    expect(await refusedWith(start(who, { planKey, seats: 2 }))).toEqual([
      { path: 'seats', code: 'too_few', message: '3' },
    ]);
    expect(await refusedWith(start(who, { planKey, seats: 10 }))).toEqual([
      { path: 'seats', code: 'too_many', message: '9' },
    ]);
  });

  it('no plan named and the standard plan is not sold: said as that, never another plan', async () => {
    const who = await visitor();
    const since = Date.now();
    const before = await leftBy(who, since);
    const listed = (await platformApi().plans_public()).filter((p) => p.key !== 'standard');
    over.api = { plans_public: async () => listed };
    expect(await refusedWith(start(who, {}))).toEqual([
      { path: 'planKey', code: 'standard_unavailable' },
    ]);
    expect(await refusedWith(start(who, { planKey: 'standard' }))).toEqual(UNKNOWN);
    expect(await leftBy(who, since)).toEqual(before);
    over.api = {};
    expect((await started(start(who, {}))).checkoutUrl).toBeTruthy();
  });
});

describe('a refused signup leaves nothing', () => {
  it.each<[string, () => Promise<Record<string, unknown>>, string]>([
    [
      'a retired plan with a running code',
      async () => {
        const planKey = await plan({ status: 'retired' });
        return { planKey, offer: (await offer({ plan: planKey, card: false })).code };
      },
      'unknown',
    ],
    ['a private plan', async () => ({ planKey: await plan({ public: false }) }), 'unknown'],
    ['too few seats', async () => ({ planKey: await plan({ seatMin: 3 }) }), 'too_few'],
    ['too many seats', async () => ({ planKey: await plan({ seatMax: 1 }) }), 'too_many'],
    ['a plan without a price', async () => ({ planKey: await testPlan(rig, 'sale') }), 'no_price'],
  ])('%s', async (_, input, code) => {
    const who = await visitor();
    const since = Date.now();
    const before = await leftBy(who, since);
    expect(before).toMatchObject({ signups: 0, events: 0, members: 0, mails: 0 });
    expect(await refusedWith(start(who, await input()))).toMatchObject([{ code }]);
    expect(await leftBy(who, since)).toEqual(before);
  });
});

describe('a plan that is not public, with an offer', () => {
  it('a code opens its own plan and no other, with the bounds of the plan', async () => {
    const a = await plan({ public: false, seatMin: 2, seatMax: 5 });
    const b = await plan({ public: false });
    const { id, code } = await offer({ plan: a });
    const who = await visitor();
    const out = await started(start(who, { planKey: a, offer: ` ${code.toUpperCase()} ` }));
    expect(sessionsOf(out.signupId)).toHaveLength(1);
    expect(await platformApi().signup_get(out.signupId)).toMatchObject({ planKey: a, seats: 2 });
    expect(await refusedWith(start(who, { planKey: b, offer: code }))).toEqual(UNKNOWN);
    expect(await refusedWith(start(who, { planKey: a, offer: code, seats: 1 }))).toEqual([
      { path: 'seats', code: 'too_few', message: '2' },
    ]);
    expect(await refusedWith(start(who, { planKey: a, offer: code, seats: 6 }))).toEqual([
      { path: 'seats', code: 'too_many', message: '5' },
    ]);
    expect(await usesOf(id)).toBe(0);
  });

  it('expired, used up, ended, wrong and no code, and an offer for the whole plan: as an unknown plan, and nothing is left', async () => {
    const planKey = await plan({ public: false });
    const who = await visitor();
    const since = Date.now();
    await offer({ plan: planKey, scope: 'plan' });
    const codes = [
      undefined,
      'no-such-code',
      (await offer({ plan: planKey, validUntil: '2026-01-01T00:00:00Z' })).code,
      (await offer({ plan: planKey, maxUses: 1, uses: 1 })).code,
      (await offer({ plan: planKey, status: 'ended' })).code,
    ];
    const before = await leftBy(who, since);
    for (const code of codes) {
      expect(await refusedWith(start(who, { planKey, ...(code ? { offer: code } : {}) }))).toEqual(
        UNKNOWN,
      );
    }
    expect(await leftBy(who, since)).toEqual(before);
  });

  it('a prospect offer opens it for the address it names, in any case, and for nobody else', async () => {
    const planKey = await plan({ public: false });
    const name = unique('Prospect');
    const who = await visitor(`${name}@Example.test`);
    const { id } = await offer({
      plan: planKey,
      scope: 'prospect',
      email: `${name}@example.test`.toLowerCase(),
      card: false,
    });
    expect(await refusedWith(start(await visitor(), { planKey }))).toEqual(UNKNOWN);
    // Without a card: a code is mailed to that address, and nothing of the plan exists before it.
    const out = await started(start(who, { planKey }));
    expect(out).toMatchObject({ verify: true });
    expect(await platformApi().signup_get(out.signupId)).toMatchObject({
      status: 'started',
      tenantId: null,
    });
    expect(await usesOf(id)).toBe(0);
    // Nobody without a session has an address to compare.
    const stranger = await testApp()
      .as(null, APP_HOST)
      .call('signup.start', { workspaceName: 'X', subdomain: unique('s'), planKey });
    expect(stranger.status).toBe(401);
  });

  it('the last place of a code, taken twice at the same moment: one starts, the other is told before any payment page', async () => {
    const planKey = await plan({ public: false });
    const { id, code } = await offer({ plan: planKey, maxUses: 1 });
    const people = [await visitor(), await visitor()];
    const both = await Promise.all(people.map((p) => start(p, { planKey, offer: code })));
    const winners = both.filter((res) => res.status === 200);
    expect(winners).toHaveLength(1);
    const loser = both.find((res) => res.status !== 200) as (typeof both)[number];
    expect(await refusedWith(Promise.resolve(loser))).toEqual(UNKNOWN);
    // Told before any payment page: of the two people's signups only the winner's has one.
    const made = await sql(
      'select id::text as id from platform.signups where email = any($1::text[])',
      [people.map((p) => p.email)],
    );
    expect(made.flatMap((s) => sessionsOf(s.id as string))).toHaveLength(1);
    // The place is held by the start and used by the payment (Q42.305, migration 4242).
    expect(await usesOf(id)).toBe(0);
    const { signupId, checkoutUrl } = await started(
      Promise.resolve(winners[0] as (typeof both)[number]),
    );
    expect(sessionsOf(signupId)).toHaveLength(1);
    expect(await refusedWith(start(await visitor(), { planKey, offer: code }))).toEqual(UNKNOWN);
    await fetch(`${checkoutUrl}/pay`, { method: 'POST', redirect: 'manual' });
    expect(await usesOf(id)).toBe(1);
    expect(await refusedWith(start(await visitor(), { planKey, offer: code }))).toEqual(UNKNOWN);
  });

  it('every try with a code counts, whatever plan it names, and the limit has one answer', async () => {
    const hidden = await plan({ public: false });
    const { code } = await offer({ plan: hidden });
    const app = testApp({ rateStore: memoryRateStore() });
    const tried = async (planKey: string) => {
      const who = await visitor();
      const answers: unknown[] = [];
      for (let i = 0; i < OFFER_TRIES_PER_MINUTE + 5; i += 1) {
        // The last one is the right code: above the limit it is not looked at either.
        const right = i === OFFER_TRIES_PER_MINUTE + 4;
        const res = await start(who, { planKey, offer: right ? code : 'wrong-code' }, app);
        answers.push(res.status === 200 ? 'started' : issuesOf(res.data));
      }
      // Without a code the same visitor goes on.
      await started(start(who, {}, app));
      return answers;
    };
    const as = (first: unknown) => [
      ...Array.from({ length: OFFER_TRIES_PER_MINUTE }, () => first),
      ...Array.from({ length: 5 }, () => TOO_MANY),
    ];
    expect(await tried(hidden)).toEqual(as(UNKNOWN));
    expect(await tried(await plan({ status: 'retired' }))).toEqual(as(UNKNOWN));
    expect(await tried(unique('nosuch'))).toEqual(as(UNKNOWN));
    // A public plan is on the price list: it starts, and its tries are counted all the same.
    expect(await tried(await plan())).toEqual(as('started'));
    // One visitor's tries are not another's.
    await started(start(await visitor(), { planKey: hidden, offer: code }, app));
  }, 60_000);

  it('tries with a code from one client address count together, whoever is signed in; signups without one do not', async () => {
    const hidden = await plan({ public: false });
    const { code } = await offer({ plan: hidden });
    const app = testApp({ rateStore: memoryRateStore() });
    let made = 0;
    const from = async (who: Visitor, ip: string, input: Record<string, unknown>) => {
      made += 1;
      const res = await app.fetch(
        new Request(`https://${APP_HOST}/api/rpc/signup/start`, {
          method: 'POST',
          headers: {
            origin: `https://${APP_HOST}`,
            cookie: who.session.cookie,
            'content-type': 'application/json',
            // The caller writes another address before the one our proxy adds: it does not count.
            'x-forwarded-for': `192.0.2.${made}, ${ip}`,
          },
          body: JSON.stringify({
            json: { workspaceName: 'Sale Ltd', subdomain: unique('s'), seats: 2, ...input },
          }),
        }),
      );
      const data = JSON.parse(await res.text()).json as unknown;
      return res.status === 200 ? 'started' : issuesOf(data);
    };
    const tries = { planKey: hidden, offer: 'wrong-code' };
    const users = OFFER_TRIES_PER_ADDRESS / OFFER_TRIES_PER_MINUTE;
    for (let n = 0; n < users; n += 1) {
      const who = await visitor();
      for (let i = 0; i < OFFER_TRIES_PER_MINUTE; i += 1) {
        expect(await from(who, '198.51.100.7', tries)).toEqual(UNKNOWN);
      }
    }
    // A new account at the same address, even with the right code: the same answer, not looked at.
    const asked = vi.fn();
    over.api = { plan_by_offer: asked, plans_public: asked };
    const next = await visitor();
    expect(await from(next, '198.51.100.7', { ...tries, offer: code })).toEqual(TOO_MANY);
    expect(asked).not.toHaveBeenCalled();
    over.api = {};
    // Somebody there without a code, and the same person elsewhere, go on.
    expect(await from(next, '198.51.100.7', {})).toBe('started');
    expect(await from(next, '198.51.100.8', { ...tries, offer: code })).toBe('started');
  }, 60_000);

  it('a try whose address the caller named himself is counted for the user, not for an address', async () => {
    const buckets: string[] = [];
    const counts = memoryRateStore();
    const app = testApp({
      rateStore: {
        hit: (key, limit) => {
          buckets.push(key.split(':')[0] ?? '');
          return counts.hit(key, limit);
        },
      },
    });
    const who = await visitor();
    const tried = async (headers: Record<string, string>) => {
      buckets.length = 0;
      const res = await app.fetch(
        new Request(`https://${APP_HOST}/api/rpc/signup/start`, {
          method: 'POST',
          headers: {
            origin: `https://${APP_HOST}`,
            cookie: who.session.cookie,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({
            json: { workspaceName: 'Sale Ltd', subdomain: '-', seats: 2, offer: 'wrong-code' },
          }),
        }),
      );
      expect(res.status).toBe(422);
      return [...buckets];
    };
    const user = ['signup.start', 'signup.offer'];
    expect(await tried({ 'x-real-ip': '9.9.9.9' })).toEqual(user);
    expect(await tried({ 'x-forwarded-for': ' , ', 'x-real-ip': '9.9.9.9' })).toEqual(user);
    expect(await tried({ 'x-forwarded-for': '198.51.100.9' })).toEqual([...user, 'signup.address']);
  });

  it('signups without a code are counted too, refused ones as well', async () => {
    const app = testApp({ rateStore: memoryRateStore() });
    const who = await visitor();
    for (let i = 0; i < STARTS_PER_MINUTE; i += 1) {
      expect(await refusedWith(start(who, { subdomain: '-' }, app))).toMatchObject([
        { path: 'subdomain' },
      ]);
    }
    expect(await refusedWith(start(who, {}, app))).toEqual(TOO_MANY);
    await started(start(await visitor(), {}, app));
  }, 30_000);
});

describe('something changes between the check and the write', () => {
  it('the plan is retired: no payment page, no mail; only the started signup stays', async () => {
    const planKey = await plan();
    const who = await visitor();
    const api = platformApi();
    over.api = {
      signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
        const made = await api.signup_create(input);
        await setPlan(planKey, `status = 'retired'`);
        return made;
      },
    };
    const before = rig.mock.state.sessions.size;
    expect(await refusedWith(start(who, { planKey }))).toEqual(UNKNOWN);
    expect(rig.mock.state.sessions.size).toBe(before);
  });

  it('the code that opened a private plan is ended: the plan is not sold without it', async () => {
    const planKey = await plan({ public: false });
    const { id, code } = await offer({ plan: planKey });
    const api = platformApi();
    over.api = {
      signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
        const made = await api.signup_create(input);
        await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [id]);
        return made;
      },
    };
    const before = rig.mock.state.sessions.size;
    expect(await refusedWith(start(await visitor(), { planKey, offer: code }))).toEqual(UNKNOWN);
    expect(rig.mock.state.sessions.size).toBe(before);
  });

  it('the plan is retired before the code of a card-less trial: no trial, and the code stays good', async () => {
    const planKey = await plan({ public: false });
    const { code } = await offer({ plan: planKey, card: false });
    const who = await visitor();
    const since = Date.now();
    const { signupId } = await started(start(who, { planKey, offer: code }));
    const mail = (await readFakeInboxSince(who.email, since)).at(-1);
    const digits = mail?.subject.match(/\b(\d{6})\b/)?.[1];
    await setPlan(planKey, `status = 'retired'`);
    expect(await refusedWith(call(who, 'signup.verify', { signupId, code: digits }))).toEqual(
      UNKNOWN,
    );
    expect((await platformApi().signup_get(signupId))?.status).toBe('started');
    await setPlan(planKey, `status = 'active'`);
    expect(await started(call(who, 'signup.verify', { signupId, code: digits }))).toEqual({
      ok: true,
    });
  });
});

describe('the price and the plan of a signup kept from before', () => {
  /** A signup whose card-less trial was refused: `signup.status` gives its payment page. */
  async function refusedTrial(planKey: string, code?: string) {
    const who = await visitor();
    const { signupId } = await started(start(who, { planKey, ...(code ? { offer: code } : {}) }));
    await noteTrialRefused(signupId);
    return { signupId, status: () => call(who, 'signup.status', { signupId }) };
  }
  const open = (signupId: string) => sessionsOf(signupId).filter((s) => s.status === 'open');

  it('a new price counts at once: for a new signup, and for the next try of one from before', async () => {
    const planKey = await plan();
    await offer({ plan: planKey, scope: 'plan', card: false });
    const { signupId, status } = await refusedTrial(planKey);
    await started(status());
    const first = open(signupId)[0];
    const price = await newPrice(planKey, 1700);
    expect(priceIn(first)).not.toBe(price);
    await started(status());
    expect(first?.status).toBe('expired');
    expect(open(signupId).map(priceIn)).toEqual([price]);
    // The process knows the old price for five minutes; a payment page is never made with it.
    await sql(`update platform.trial_offers set status = 'ended' where plan_key = $1`, [planKey]);
    const next = await newPrice(planKey, 1900);
    const again = await started(start(await visitor(), { planKey }));
    expect(open(again.signupId).map(priceIn)).toEqual([next]);
  });

  it('a plan that is retired, or other bounds: no new payment page', async () => {
    const planKey = await plan();
    await offer({ plan: planKey, scope: 'plan', card: false });
    const retired = await refusedTrial(planKey);
    await setPlan(planKey, `status = 'retired'`);
    expect(await refusedWith(retired.status())).toEqual(UNKNOWN);
    await setPlan(planKey, `status = 'active', seat_min = 4`);
    expect(await refusedWith(retired.status())).toEqual([
      { path: 'seats', code: 'too_few', message: '4' },
    ]);
    expect(sessionsOf(retired.signupId)).toEqual([]);
  });

  it('a private plan opened by a code is open to that signup only while the code is valid; a stranger gets nothing', async () => {
    const planKey = await plan({ public: false });
    const { id, code } = await offer({ plan: planKey, card: false, maxUses: 1 });
    const one = await refusedTrial(planKey, code);
    const two = await refusedTrial(planKey, code);
    await started(one.status());
    expect(open(one.signupId)).toHaveLength(1);
    // The id is asked about only once its signup is known to be the caller's own.
    const asked: string[] = [];
    const real = platformApi();
    over.api = {
      signup_plan_by_offer: async (signupId: string) => {
        asked.push(signupId);
        return real.signup_plan_by_offer(signupId);
      },
    };
    const stranger = await visitor();
    for (const [procedure, more] of [
      ['signup.status', {}],
      ['signup.verify', { code: '123456' }],
    ] as const) {
      const res = await call(stranger, procedure, { signupId: two.signupId, ...more });
      const none = await call(stranger, procedure, { signupId: newId(), ...more });
      expect(res.status).toBe(404);
      expect(res.data).toEqual(none.data);
    }
    expect(asked).toEqual([]);
    await sql('update platform.trial_offers set uses = 1 where id = $1::uuid', [id]);
    expect(await refusedWith(two.status())).toEqual(UNKNOWN);
    expect(asked).toEqual([two.signupId]);
    await sql('update platform.trial_offers set uses = 0 where id = $1::uuid', [id]);
    await setPlan(planKey, `status = 'retired'`);
    expect(await refusedWith(two.status())).toEqual(UNKNOWN);
    expect(sessionsOf(two.signupId)).toEqual([]);
  });

  it('who paid is never refused: neither for the plan nor for a price that went', async () => {
    const planKey = await plan();
    await offer({ plan: planKey, scope: 'plan', card: false });
    const { signupId, status } = await refusedTrial(planKey);
    await started(status());
    const [session] = open(signupId);
    await rig.hold(() => rig.mock.pay(session?.id));
    await setPlan(planKey, `status = 'retired'`);
    expect(await started(status())).toMatchObject({ payment: 'processing' });
    for (const price of rig.mock.state.prices.values()) {
      if (price.lookup_key === planKey) price.active = false;
    }
    const now = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + 4_000);
    expect(await started(status())).toMatchObject({ payment: 'processing' });
    clock.mockRestore();
  });
});
