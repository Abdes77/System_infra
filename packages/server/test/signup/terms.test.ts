// `signup.terms` and `seen` of `signup.start` (step TOF1S01; Q42.101 to Q42.103): what a signup is told
// before it confirms, that asking teaches nobody which plans or codes exist, that a try with a code is
// a try wherever it is made, and that a signup whose terms changed leaves nothing. Stripe is the
// stand-in, behind a relay that can go away and that counts what is asked. Plans, offers and prices
// are this file's own.
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as db from '@erp/db';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { memoryRateStore } from '../../src/limits/rate.ts';
import {
  OFFER_TRIES_PER_ADDRESS,
  OFFER_TRIES_PER_MINUTE,
  TERMS_PER_MINUTE,
} from '../../src/procedures/signup.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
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
let relay: Server;
/** What the client asked the payment service, and whether it is away. */
const service = { asked: [] as string[], away: null as null | 'gone' | 'failing' };
const savedInbox = process.env.FAKE_INBOX_DIR;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Passes every request on to the stand-in, unless it is away. */
async function startRelay(target: string): Promise<string> {
  relay = createServer(async (req, res) => {
    service.asked.push(`${req.method} ${req.url?.split('?')[0]}`);
    if (service.away === 'gone') return void req.socket.destroy();
    if (service.away === 'failing') {
      res.writeHead(500, { 'content-type': 'application/json' });
      return void res.end('{"error":{"type":"api_error","message":"away"}}');
    }
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const headers: Record<string, string> = {};
    for (const name of ['authorization', 'content-type', 'idempotency-key', 'stripe-version']) {
      const value = req.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    const answer = await fetch(`${target}${req.url}`, {
      method: req.method ?? 'GET',
      headers,
      ...(parts.length > 0 ? { body: Buffer.concat(parts).toString() } : {}),
    });
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(await answer.text());
  });
  await new Promise<void>((done) => relay.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(relay.address() as AddressInfo).port}`;
}

const plan = async (options: TestPlanOptions & { limits?: Record<string, number> } = {}) => {
  const { limits, ...rest } = options;
  const key = await testPlan(rig, 'terms', { unitAmount: 1000, ...rest });
  if (limits) {
    await sql('update platform.plans set limits = $2::text::jsonb where key = $1', [
      key,
      JSON.stringify(limits),
    ]);
  }
  return key;
};
const priceless = (options: TestPlanOptions = {}) => testPlan(rig, 'terms', options);
/** The active price of a plan at the stand-in. */
const priceObject = (planKey: string) => {
  const found = [...rig.mock.state.prices.values()].find(
    (p) => p.lookup_key === planKey && p.active,
  );
  if (!found) throw new Error(`no price of ${planKey}`);
  return found as {
    id: string;
    unit_amount: number;
    active: boolean;
    tax_behavior?: string | null;
  };
};

interface OfferInput {
  plan: string;
  scope?: 'campaign' | 'plan' | 'prospect';
  email?: string;
  /** Null: no end. */
  days?: number | null;
  card?: boolean;
  featuresOff?: string[];
  limits?: Record<string, number>;
  maxUses?: number;
  uses?: number;
  validUntil?: string;
  status?: 'active' | 'ended';
}
/** An offer as staff make it; answers its code (campaign) and id. */
async function offer(o: OfferInput): Promise<{ id: string; code: string }> {
  const id = newId();
  const code = `terms-${id.slice(-12)}`;
  const scope = o.scope ?? 'campaign';
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, email, days, card_required, features_off, limits, max_uses, uses,
        valid_until, status, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6, $7,
             array(select jsonb_array_elements_text($8::text::jsonb)), $9::text::jsonb, $10, $11,
             $12::timestamptz, $13, gen_random_uuid())`,
    [
      id,
      scope,
      scope === 'campaign' ? code : null,
      o.plan,
      o.email ?? null,
      o.days === undefined ? 21 : o.days,
      o.card ?? false,
      JSON.stringify(o.featuresOff ?? []),
      JSON.stringify(o.limits ?? {}),
      o.maxUses ?? null,
      o.uses ?? 0,
      o.validUntil ?? null,
      o.status ?? 'active',
    ],
  );
  return { id, code };
}
const setOffer = (id: string, set: string) =>
  sql(`update platform.trial_offers set ${set} where id = $1::uuid`, [id]);

interface Visitor {
  email: string;
  session: TestSession;
}
async function visitor(email = `${unique('terms')}@example.test`): Promise<Visitor> {
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST) };
}
type Input = Record<string, unknown>;
const call = (who: Visitor, procedure: string, input: unknown, app = testApp()) =>
  app.as(who.session, APP_HOST).call(procedure, input);
const startInput = (input: Input): Input => ({
  workspaceName: 'Terms Ltd',
  subdomain: unique('t'),
  seats: 2,
  ...input,
});
const start = (who: Visitor, input: Input, app = testApp()) =>
  call(who, 'signup.start', startInput(input), app);

interface Terms {
  plan: { key: string; name: string; description: Record<string, string> };
  offer: {
    id: string;
    days: number | null;
    cardRequired: boolean;
    featuresOff: string[];
    limits: { seats: number | null; records: number | null };
  } | null;
  price: { amount: number; currency: string; interval: string; tax: string } | null;
  seats: number;
  total: number | null;
  priceUnknown?: true;
  after: { kind: string } | null;
}
type Answer = Promise<{ status: number; data: unknown }>;
const ok = async <T>(res: Answer): Promise<T> => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const terms = (who: Visitor, input: Input, app = testApp()) =>
  ok<Terms>(call(who, 'signup.terms', input, app));
const started = (res: Answer) =>
  ok<{ signupId: string; checkoutUrl?: string; verify?: boolean; trial?: unknown }>(res);
const refusedWith = async (res: Answer) => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(422);
  return (data as { data?: { issues?: unknown[] } }).data?.issues;
};
/** What a page sends back of the terms it showed. */
const seenOf = (t: Terms) => ({
  offerId: t.offer?.id ?? null,
  days: t.offer?.days ?? null,
  amount: t.price?.amount ?? null,
  currency: t.price?.currency ?? null,
  interval: t.price?.interval ?? null,
  tax: t.price?.tax ?? null,
});

/** The answer as it goes over the wire: status and bytes. */
async function wire(
  who: Visitor,
  procedure: 'terms' | 'start',
  input: Input,
  app = testApp(),
  ip?: string,
) {
  const res = await app.fetch(
    new Request(`https://${APP_HOST}/api/rpc/signup/${procedure}`, {
      method: 'POST',
      headers: {
        origin: `https://${APP_HOST}`,
        cookie: who.session.cookie,
        'content-type': 'application/json',
        ...(ip ? { 'x-forwarded-for': ip } : {}),
      },
      body: JSON.stringify({ json: procedure === 'start' ? startInput(input) : input }),
    }),
  );
  return { status: res.status, body: await res.text() };
}
const issuesIn = (answer: { status: number; body: string }) =>
  answer.status === 200 ? 'ok' : JSON.parse(answer.body).json.data.issues;

/** Everything a signup of the visitor could leave. */
async function leftBy(who: Visitor, since: number) {
  const [rows] = await sql(
    `select (select count(*)::int from platform.signups where email = $1) as signups,
            (select count(*)::int from platform.funnel_events f join platform.signups s
                on s.id = f.signup_id where s.email = $1) as events`,
    [who.email],
  );
  return {
    ...rows,
    sessions: rig.mock.state.sessions.size,
    customers: rig.mock.state.customers.size,
    mails: (await readFakeInboxSince(who.email, since)).length,
  };
}
const sessionsOf = (signupId: string) =>
  [...rig.mock.state.sessions.values()].filter((s) => s.client_reference_id === signupId);
const priceIn = (session: unknown) =>
  (session as { _line_items: { price: string; quantity: number }[] })._line_items[0];

const UNKNOWN = [{ path: 'planKey', code: 'unknown' }];
const TOO_MANY = [{ path: 'signup', code: 'too_many_tries' }];
const CHANGED = [{ path: 'seen', code: 'terms_changed' }];
const OUT_OF_RANGE = [{ path: 'seats', code: 'out_of_range' }];

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-terms-'));
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', await startRelay(rig.mock.url));
  await ensureStandardPlan();
}, 60_000);
afterEach(() => {
  over.api = {};
  service.away = null;
  service.asked.length = 0;
});
afterAll(async () => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  relay?.closeAllConnections();
  relay?.close();
  await rig?.close();
});

describe('signup.terms', () => {
  it('without an offer: the plan, its price and the total for the seats; nothing follows', async () => {
    const planKey = await plan();
    priceObject(planKey).tax_behavior = 'exclusive';
    expect(await terms(await visitor(), { planKey, seats: 7 })).toEqual({
      plan: { key: planKey, name: `Plan ${planKey}`, description: { en: `The plan ${planKey}` } },
      offer: null,
      price: { amount: 1000, currency: 'eur', interval: 'month', tax: 'exclusive' },
      seats: 7,
      total: 7000,
      after: null,
    });
  });

  it('no plan and no seats named: the standard plan for one user, as start takes it', async () => {
    const said = await terms(await visitor(), {});
    expect(said).toMatchObject({ plan: { key: 'standard' }, seats: 1 });
    expect(said.total).toBe(said.price?.amount);
  });

  it('the offer of a plan, without a card: days, what is left out of the plan, and read-only after it', async () => {
    const planKey = await plan({
      features: ['core', 'builder', 'domains.custom', 'signin.network'],
      interval: 'year',
    });
    const { id } = await offer({
      plan: planKey,
      scope: 'plan',
      days: 9,
      // `ai.chat` is not in the plan, and `signin.network` is never taken away by an offer.
      featuresOff: ['domains.custom', 'ai.chat', 'builder', 'signin.network'],
    });
    const said = await terms(await visitor(), { planKey, seats: 3 });
    expect(said.offer).toEqual({
      id,
      days: 9,
      cardRequired: false,
      featuresOff: ['builder', 'domains.custom'],
      limits: { seats: null, records: null },
    });
    expect(said).toMatchObject({ price: { interval: 'year' }, total: 3000 });
    expect(said.after).toEqual({ kind: 'read_only' });
    expect(said).not.toHaveProperty('priceUnknown');
  });

  it('an offer without an end is given: no days, nothing that follows, and start says so', async () => {
    const planKey = await plan();
    const { id } = await offer({ plan: planKey, scope: 'plan', days: null });
    const who = await visitor();
    const said = await terms(who, { planKey });
    expect(said).toMatchObject({ offer: { id, days: null, cardRequired: false }, after: null });
    const made = await started(start(who, { planKey, seen: seenOf(said) }));
    expect(made).toEqual({
      signupId: made.signupId,
      trial: { cardRequired: false },
      verify: true,
    });
  });

  it('the order of the offers is that of start: the code, the address, the plan', async () => {
    const planKey = await plan();
    const who = await visitor();
    const own = await visitor();
    const forAll = await offer({ plan: planKey, scope: 'plan', days: 5 });
    const forOne = await offer({ plan: planKey, scope: 'prospect', email: own.email, days: 40 });
    const byCode = await offer({ plan: planKey, days: 30, card: true });
    const idFor = async (v: Visitor, input: Input = {}) =>
      (await terms(v, { planKey, ...input })).offer?.id;
    expect(await idFor(who)).toBe(forAll.id);
    expect(await idFor(own)).toBe(forOne.id);
    const typed = { offer: ` ${byCode.code.toUpperCase()} ` };
    expect(await idFor(own, typed)).toBe(byCode.id);
    const said = await terms(who, { planKey, ...typed });
    expect(said.offer).toMatchObject({ days: 30, cardRequired: true });
    expect(said.after).toEqual({ kind: 'charged' });
  });

  it('a private plan is told of only with the code or to the address that opens it', async () => {
    const planKey = await plan({ public: false });
    const { id, code } = await offer({ plan: planKey });
    const said = await terms(await visitor(), { planKey, offer: code });
    expect(said.plan).toEqual({
      key: planKey,
      name: `Plan ${planKey}`,
      description: { en: `The plan ${planKey}` },
    });
    expect(said.offer?.id).toBe(id);
    const guest = await visitor();
    expect(await refusedWith(call(guest, 'signup.terms', { planKey }))).toEqual(UNKNOWN);
    const mine = await offer({ plan: planKey, scope: 'prospect', email: guest.email });
    expect((await terms(guest, { planKey })).offer?.id).toBe(mine.id);
  });

  it('no price: null, for a plan with and without an offer; never told as unknown', async () => {
    const who = await visitor();
    const planKey = await priceless();
    const none = { price: null, total: null, seats: 2 };
    const bare = await terms(who, { planKey, seats: 2 });
    expect(bare).toMatchObject({ ...none, offer: null, after: null });
    await offer({ plan: planKey, scope: 'plan' });
    const offered = await terms(who, { planKey, seats: 2 });
    expect(offered).toMatchObject({ ...none, after: { kind: 'read_only' } });
    for (const said of [bare, offered]) expect(said).not.toHaveProperty('priceUnknown');
  });

  it('says of the tax what the price says', async () => {
    const planKey = await plan();
    const who = await visitor();
    const price = priceObject(planKey);
    const said: unknown[] = [];
    for (const behavior of ['exclusive', 'inclusive', 'unspecified', null, undefined]) {
      if (behavior === undefined) delete price.tax_behavior;
      else price.tax_behavior = behavior;
      said.push((await terms(who, { planKey })).price?.tax);
    }
    expect(said).toEqual(['exclusive', 'inclusive', 'unspecified', 'unspecified', 'unspecified']);
  });

  it('an amount we can only say rounded up: told per user, without a total, and it is sold', async () => {
    const planKey = await plan({ unitAmount: 299_050 });
    Object.assign(priceObject(planKey), { currency: 'huf' });
    const who = await visitor();
    const said = await terms(who, { planKey, seats: 3 });
    expect(said.price).toEqual({
      amount: 2991,
      currency: 'huf',
      interval: 'month',
      tax: 'unspecified',
    });
    expect(said.total).toBeNull();
    const out = await started(start(who, { planKey, seats: 3, seen: seenOf(said) }));
    expect(out.checkoutUrl).toBeTruthy();
    priceObject(planKey).unit_amount = 299_000;
    expect(await terms(who, { planKey, seats: 3 })).toMatchObject({
      price: { amount: 2990 },
      total: 8970,
    });
  });

  it('a price that divides the number of users: no amount per user is true, so none is told or sold', async () => {
    const planKey = await plan();
    Object.assign(priceObject(planKey), { transform_quantity: { divide_by: 10, round: 'up' } });
    const who = await visitor();
    const said = await terms(who, { planKey, seats: 3 });
    expect(said).toMatchObject({ price: null, total: null });
    expect(await refusedWith(start(who, { planKey, seen: seenOf(said) }))).toEqual([
      { path: 'planKey', code: 'no_price' },
    ]);
  });

  it('the price is asked again each time: a new one is told at once', async () => {
    const planKey = await plan();
    const who = await visitor();
    expect((await terms(who, { planKey })).price?.amount).toBe(1000);
    priceObject(planKey).unit_amount = 1300;
    expect((await terms(who, { planKey, seats: 2 })).total).toBe(2600);
  });

  it.each<[string, OfferInput['limits'], boolean, number, [number | null, number | null]]>([
    [
      "the offer's own over the plan's",
      { seats: 10, 'records.count': 10_000 },
      false,
      2,
      [10, 10_000],
    ],
    ["the plan's own where the offer says nothing", { 'rate.key': 60 }, false, 2, [50, 90_000]],
    ['one of each', { 'records.count': 700 }, false, 2, [50, 700]],
    ['with a card: the seats bought, fewer than the plan holds', {}, true, 4, [4, 90_000]],
    ['with a card: never more than the plan holds', {}, true, 60, [50, 90_000]],
    ['with a card: the seats the offer allows, all bought', { seats: 10 }, true, 10, [10, 90_000]],
    ["with a card: the offer's number, fewer than bought", { seats: 3 }, true, 4, [3, 90_000]],
  ])('limits in force: %s', async (_, limits, card, seats, [users, records]) => {
    const planKey = await plan({ limits: { seats: 50, 'records.count': 90_000, 'ai.ask': 1 } });
    const { code } = await offer({ plan: planKey, card, limits: limits ?? {} });
    const said = await terms(await visitor(), { planKey, offer: code, seats });
    expect(said.offer?.limits).toEqual({ seats: users, records });
  });

  it('seats 0 and one too many are out of range, a fraction is refused, the bounds of the plan are those of start', async () => {
    const who = await visitor();
    const planKey = await plan({ seatMin: 3, seatMax: 9 });
    for (const seats of [0, -1, 100_001]) {
      const answers = [
        await wire(who, 'terms', { planKey, seats }),
        await wire(who, 'start', { planKey, seats }),
      ];
      expect(issuesIn(answers[0] as never)).toEqual(OUT_OF_RANGE);
      expect(answers[1]).toEqual(answers[0]);
    }
    const fraction = await call(who, 'signup.terms', { planKey, seats: 2.5 });
    expect(fraction.status).toBeGreaterThanOrEqual(400);
    expect(fraction.status).toBeLessThan(500);
    for (const [seats, issue] of [
      [2, { path: 'seats', code: 'too_few', message: '3' }],
      [10, { path: 'seats', code: 'too_many', message: '9' }],
    ] as const) {
      expect(await refusedWith(call(who, 'signup.terms', { planKey, seats }))).toEqual([issue]);
    }
  });

  // Where nobody signs up by themselves: ../tenant-domain/deploy-mode.test.ts.
  it('only for somebody who is signed in', async () => {
    expect((await testApp().as(null, APP_HOST).call('signup.terms', {})).status).toBe(401);
  });

  it('writes nothing: no signup, no funnel event, no mail, nothing at the payment service', async () => {
    const planKey = await plan();
    const { code } = await offer({ plan: planKey });
    const who = await visitor();
    const since = Date.now();
    const before = await leftBy(who, since);
    const written = vi.fn();
    over.api = {
      signup_create: written,
      signup_set_offer: written,
      signup_take_place: written,
      signup_mark_trial: written,
      funnel_track: written,
    };
    await terms(who, { planKey, offer: code });
    await terms(who, { planKey });
    expect(written).not.toHaveBeenCalled();
    expect(await leftBy(who, since)).toEqual(before);
    expect(new Set(service.asked)).toEqual(new Set(['GET /v1/prices']));
  });

  it('the offer ends between two looks: as without it, and a plan it had opened is unknown', async () => {
    const who = await visitor();
    over.api = { offer_get: async () => null };
    const open = await plan();
    await offer({ plan: open, scope: 'plan' });
    expect(await terms(who, { planKey: open })).toMatchObject({ offer: null, after: null });
    const closed = await plan({ public: false });
    const { code } = await offer({ plan: closed });
    const res = call(who, 'signup.terms', { planKey: closed, offer: code });
    expect(await refusedWith(res)).toEqual(UNKNOWN);
  });
});

describe('asking teaches nobody anything', () => {
  /** Codes that give nothing, each for another reason. */
  const deadCodes = async (planKey: string) => [
    'no-such-code',
    (await offer({ plan: planKey, validUntil: '2026-01-01T00:00:00Z' })).code,
    (await offer({ plan: planKey, maxUses: 1, uses: 1 })).code,
    (await offer({ plan: planKey, status: 'ended' })).code,
    (await offer({ plan: await plan() })).code,
  ];

  it('a plan that is unknown, retired or not public: the same bytes, and those of start', async () => {
    const who = await visitor();
    const hidden = await plan({ public: false, seatMin: 50 });
    const answers = [
      await wire(who, 'terms', { planKey: unique('nosuch') }),
      await wire(who, 'terms', { planKey: await plan({ status: 'retired' }) }),
      await wire(who, 'terms', { planKey: hidden }),
      await wire(who, 'start', { planKey: hidden }),
    ];
    for (const code of await deadCodes(hidden)) {
      answers.push(await wire(who, 'terms', { planKey: hidden, offer: code }));
    }
    expect(issuesIn(answers[0] as never)).toEqual(UNKNOWN);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it('a wrong, ended, late or used-up code of a public plan: the same bytes, what applies without a code, and no word in the log', async () => {
    const who = await visitor();
    const planKey = await plan();
    await offer({ plan: planKey, scope: 'plan', limits: { seats: 5 } });
    const codes = await deadCodes(planKey);
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const without = await wire(who, 'terms', { planKey });
    const lines = () => logs.flatMap((log) => log.mock.calls).map((args) => JSON.stringify(args));
    const said = [];
    for (const code of codes) said.push(await wire(who, 'terms', { planKey, offer: code }));
    const logged = lines();
    for (const log of logs) log.mockRestore();
    expect(without.status).toBe(200);
    // Beside that, one word: the code was not applied, the same for every reason (TOF1S09a).
    const told = (answer: { body: string }) => JSON.parse(answer.body).json;
    for (const answer of said) {
      expect(answer).toEqual(said[0]);
      expect(told(answer)).toEqual({ ...told(without), codeUnused: true });
    }
    for (const code of codes) expect(logged.join('\n')).not.toContain(code);
    expect(logged.join('\n')).not.toMatch(/offer|expired|used up/i);
  });

  it('a try with a code counts for the user wherever it is made, and above the limit nothing is looked at', async () => {
    const hidden = await plan({ public: false });
    const { code } = await offer({ plan: hidden });
    for (const [first, second] of [
      ['terms', 'start'],
      ['start', 'terms'],
    ] as const) {
      const app = testApp({ rateStore: memoryRateStore() });
      const who = await visitor();
      const wrong = { planKey: hidden, offer: 'wrong-code' };
      for (let i = 0; i < OFFER_TRIES_PER_MINUTE; i += 1) {
        const by = i < OFFER_TRIES_PER_MINUTE - 5 ? first : second;
        expect(issuesIn(await wire(who, by, wrong, app))).toEqual(UNKNOWN);
      }
      const looked = vi.fn();
      over.api = { plans_public: looked, plan_by_offer: looked, trial_offer_resolve: looked };
      const right = { planKey: hidden, offer: code };
      const over1 = await wire(who, first, right, app);
      expect(issuesIn(over1)).toEqual(TOO_MANY);
      expect(await wire(who, second, right, app)).toEqual(over1);
      expect(looked).not.toHaveBeenCalled();
      over.api = {};
      // Without a code the same person goes on, and somebody else with the right one.
      expect(issuesIn(await wire(who, 'terms', {}, app))).toBe('ok');
      expect(issuesIn(await wire(await visitor(), 'terms', right, app))).toBe('ok');
    }
  }, 60_000);

  it('and for the client address, whoever is signed in', async () => {
    const hidden = await plan({ public: false });
    const { code } = await offer({ plan: hidden });
    const app = testApp({ rateStore: memoryRateStore() });
    const here = '198.51.100.21';
    const users = OFFER_TRIES_PER_ADDRESS / OFFER_TRIES_PER_MINUTE;
    for (let n = 0; n < users; n += 1) {
      const who = await visitor();
      for (let i = 0; i < OFFER_TRIES_PER_MINUTE; i += 1) {
        const by = i % 2 === 0 ? 'terms' : 'start';
        const tried = await wire(who, by, { planKey: hidden, offer: 'wrong-code' }, app, here);
        expect(issuesIn(tried)).toEqual(UNKNOWN);
      }
    }
    const next = await visitor();
    const right = { planKey: hidden, offer: code };
    expect(issuesIn(await wire(next, 'terms', right, app, here))).toEqual(TOO_MANY);
    expect(issuesIn(await wire(next, 'start', right, app, here))).toEqual(TOO_MANY);
    expect(issuesIn(await wire(next, 'terms', {}, app, here))).toBe('ok');
    expect(issuesIn(await wire(next, 'terms', right, app, '198.51.100.22'))).toBe('ok');
  }, 60_000);

  it('the 61st question in a minute is refused; a start is not one of them', async () => {
    const app = testApp({ rateStore: memoryRateStore() });
    const who = await visitor();
    expect(TERMS_PER_MINUTE).toBe(60);
    // Refused questions count as well.
    for (let i = 0; i < TERMS_PER_MINUTE; i += 1) {
      const asked = call(who, 'signup.terms', { seats: 0 }, app);
      expect(await refusedWith(asked)).toEqual(OUT_OF_RANGE);
    }
    expect(await refusedWith(call(who, 'signup.terms', {}, app))).toEqual(TOO_MANY);
    await started(start(who, {}, app));
    await terms(await visitor(), {}, app);
  }, 30_000);

  it('one signup with a code and three changes of the seats stays inside every limit', async () => {
    const hits: Record<string, number> = {};
    const counts = memoryRateStore();
    const app = testApp({
      rateStore: {
        hit: (key, limit) => {
          const bucket = key.split(':')[0] as string;
          hits[bucket] = (hits[bucket] ?? 0) + 1;
          return counts.hit(key, limit);
        },
        peek: counts.peek,
      },
    });
    const planKey = await plan({ public: false });
    const { code } = await offer({ plan: planKey });
    const who = await visitor();
    const ip = '198.51.100.23';
    for (const seats of [1, 2, 3, 4]) {
      const said = await wire(who, 'terms', { planKey, offer: code, seats }, app, ip);
      expect(issuesIn(said)).toBe('ok');
    }
    expect(issuesIn(await wire(who, 'start', { planKey, offer: code, seats: 4 }, app, ip))).toBe(
      'ok',
    );
    expect(hits).toEqual({
      'signup.terms': 4,
      'signup.start': 1,
      'signup.offer': 5,
      'signup.address': 5,
    });
  });
});

describe('seen of signup.start', () => {
  const wrong: [string, unknown][] = [
    ['offerId', newId()],
    ['offerId', null],
    ['days', 22],
    ['days', null],
    ['amount', 999],
    ['amount', null],
    ['currency', 'usd'],
    ['currency', 'EUR'],
    ['currency', null],
    ['interval', 'year'],
    ['interval', null],
    // The price of the test says nothing of the tax.
    ['tax', 'exclusive'],
    ['tax', 'inclusive'],
    ['tax', null],
  ];

  it.each([true, false])(
    'any one field wrong, with an offer (card: %s): terms_changed, and nothing is left',
    async (card) => {
      const planKey = await plan();
      const { code } = await offer({ plan: planKey, card });
      const who = await visitor();
      const seen = seenOf(await terms(who, { planKey, offer: code }));
      const since = Date.now();
      const before = await leftBy(who, since);
      expect(before).toMatchObject({ signups: 0, events: 0, mails: 0 });
      for (const [field, value] of wrong) {
        const res = start(who, { planKey, offer: code, seen: { ...seen, [field]: value } });
        expect(await refusedWith(res), `${field} ${value}`).toEqual(CHANGED);
      }
      expect(await leftBy(who, since)).toEqual(before);
      expect(service.asked.filter((asked) => asked !== 'GET /v1/prices')).toEqual([]);
    },
  );

  it('without an offer: a plan that got one, or another price, is a difference', async () => {
    const planKey = await plan();
    const who = await visitor();
    const seen = seenOf(await terms(who, { planKey }));
    expect(seen).toEqual({
      offerId: null,
      days: null,
      amount: 1000,
      currency: 'eur',
      interval: 'month',
      tax: 'unspecified',
    });
    const { id } = await offer({ plan: planKey, scope: 'plan', card: true });
    expect(await refusedWith(start(who, { planKey, seen }))).toEqual(CHANGED);
    await setOffer(id, `status = 'ended'`);
    priceObject(planKey).unit_amount = 1100;
    expect(await refusedWith(start(who, { planKey, seen }))).toEqual(CHANGED);
    priceObject(planKey).unit_amount = 1000;
    expect((await started(start(who, { planKey, seen }))).checkoutUrl).toBeTruthy();
  });

  it('the tax: a price that says something else of it is a difference; not sent, it is not compared', async () => {
    const planKey = await plan();
    const price = priceObject(planKey);
    price.tax_behavior = 'exclusive';
    const who = await visitor();
    const seen = seenOf(await terms(who, { planKey }));
    expect(seen.tax).toBe('exclusive');
    const { tax: _, ...without } = seen;
    const since = Date.now();
    const before = await leftBy(who, since);
    for (const behavior of ['inclusive', 'unspecified', null]) {
      price.tax_behavior = behavior;
      expect(await refusedWith(start(who, { planKey, seen })), `${behavior}`).toEqual(CHANGED);
    }
    // No word for a tax: refused by the contract, before anything is compared.
    const other = await start(who, { planKey, seen: { ...seen, tax: 'none' } });
    expect(other.status).toBeGreaterThanOrEqual(400);
    expect(other.status).toBeLessThan(500);
    expect(await leftBy(who, since)).toEqual(before);
    // An older page, which sends the other five: they hold, and they alone are compared.
    expect((await started(start(who, { planKey, seen: without }))).checkoutUrl).toBeTruthy();
    const dearer = { ...without, amount: 1001 };
    expect(await refusedWith(start(who, { planKey, seen: dearer }))).toEqual(CHANGED);
    price.tax_behavior = 'exclusive';
    expect((await started(start(who, { planKey, seen }))).checkoutUrl).toBeTruthy();
  });

  it('all right goes on, and absent goes on, with a card and without', async () => {
    for (const card of [true, false]) {
      const planKey = await plan();
      const { code } = await offer({ plan: planKey, card });
      const who = await visitor();
      const seen = seenOf(await terms(who, { planKey, offer: code }));
      for (const more of [{ seen }, {}]) {
        const out = await started(start(who, { planKey, offer: code, ...more }));
        expect(out).toMatchObject({ trial: { days: 21, cardRequired: card }, verify: !card });
      }
    }
  });

  it('a plan without a price: what was seen of it holds, and it is refused as without `seen`', async () => {
    const planKey = await priceless();
    const who = await visitor();
    const seen = seenOf(await terms(who, { planKey }));
    const noPrice = [{ path: 'planKey', code: 'no_price' }];
    expect(await refusedWith(start(who, { planKey, seen }))).toEqual(noPrice);
    expect(await refusedWith(start(who, { planKey }))).toEqual(noPrice);
    const before = { ...seen, amount: 1000, currency: 'eur', interval: 'month' };
    expect(await refusedWith(start(who, { planKey, seen: before }))).toEqual(CHANGED);
    const taxed = { ...seen, tax: 'unspecified' };
    expect(await refusedWith(start(who, { planKey, seen: taxed }))).toEqual(CHANGED);
    await offer({ plan: planKey, scope: 'plan' });
    const offered = seenOf(await terms(who, { planKey }));
    expect(await started(start(who, { planKey, seen: offered }))).toMatchObject({ verify: true });
  });

  it('is compared and never used: what is paid is the price of the payment service', async () => {
    const planKey = await plan();
    const who = await visitor();
    // Written by the visitor, equal to the real one.
    const seen = {
      offerId: null,
      days: null,
      amount: 1000,
      currency: 'eur',
      interval: 'month',
      tax: 'unspecified',
    };
    const paid = async (more: Input) => {
      const { signupId } = await started(start(who, { planKey, seats: 3, ...more }));
      const [session] = sessionsOf(signupId);
      return { ...priceIn(session), total: (session as { amount_total?: number }).amount_total };
    };
    const real = await paid({});
    expect(real).toMatchObject({ price: priceObject(planKey).id, quantity: 3 });
    expect(await paid({ seen })).toEqual(real);
    // The price changes right after the comparison: the payment page has the new one, not the seen one.
    const api = platformApi();
    over.api = {
      signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
        expect(Object.keys(input)).not.toContain('seen');
        const made = await api.signup_create(input);
        priceObject(planKey).active = false;
        await fetch(`${rig.mock.url}/mock/prices`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ lookup_key: planKey, unit_amount: 1900 }),
        });
        return made;
      },
    };
    const later = await paid({ seen });
    expect(later).toMatchObject({ price: priceObject(planKey).id, quantity: 3 });
    expect(later).not.toEqual(real);
  });

  it('the price is asked once before the first write; without `seen` as often as before', async () => {
    const paid = await plan();
    const free = await plan();
    await offer({ plan: free, scope: 'plan' });
    const who = await visitor();
    const asks = async (planKey: string, withSeen: boolean) => {
      const seen = withSeen ? { seen: seenOf(await terms(who, { planKey })) } : {};
      service.asked.length = 0;
      let first = -1;
      const api = platformApi();
      over.api = {
        signup_create: (input: Parameters<typeof api.signup_create>[0]) => {
          first = service.asked.length;
          return api.signup_create(input);
        },
      };
      await started(start(who, { planKey, ...seen }));
      over.api = {};
      return [first, service.asked.filter((asked) => asked === 'GET /v1/prices').length];
    };
    // Before the write, and in all: the payment page asks for itself.
    expect(await asks(paid, false)).toEqual([1, 2]);
    expect(await asks(paid, true)).toEqual([1, 2]);
    expect(await asks(free, false)).toEqual([0, 0]);
    expect(await asks(free, true)).toEqual([1, 1]);
  });
});

describe('the payment service is away', () => {
  it.each(['gone', 'failing'] as const)(
    '%s, and no card is needed: the terms say so, and the signup goes on',
    async (away) => {
      const planKey = await plan();
      const { id, code } = await offer({ plan: planKey });
      const who = await visitor();
      const known = seenOf(await terms(who, { planKey, offer: code }));
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        service.away = away;
        const said = await terms(who, { planKey, offer: code, seats: 4 });
        expect(said).toMatchObject({
          offer: { id, days: 21 },
          price: null,
          total: null,
          priceUnknown: true,
          after: { kind: 'read_only' },
        });
        const seen = seenOf(said);
        const since = Date.now();
        const before = await leftBy(who, since);
        for (const changed of [{ days: 22 }, { offerId: newId() }, { offerId: null }]) {
          const res = start(who, { planKey, offer: code, seen: { ...seen, ...changed } });
          expect(await refusedWith(res)).toEqual(CHANGED);
        }
        expect(await leftBy(who, since)).toEqual(before);
        // With the price known from before, without one, and with one that cannot be checked now.
        const unchecked = { ...known, amount: 1, currency: 'usd', interval: 'year', tax: null };
        for (const held of [known, seen, unchecked]) {
          const out = await started(start(who, { planKey, offer: code, seen: held }));
          expect(out).toMatchObject({ verify: true });
        }
        // It is back, with an amount nobody saw.
        service.away = null;
        const res = start(who, { planKey, offer: code, seen });
        expect(await refusedWith(res)).toEqual(CHANGED);
      } finally {
        log.mockRestore();
      }
    },
    30_000,
  );

  it.each(['gone', 'failing'] as const)(
    '%s, with a card and without an offer: the error stays, and nothing is written',
    async (away) => {
      const bare = await plan();
      const carded = await plan();
      await offer({ plan: carded, scope: 'plan', card: true });
      const who = await visitor();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        for (const planKey of [bare, carded]) {
          const seen = seenOf(await terms(who, { planKey }));
          const since = Date.now();
          const before = await leftBy(who, since);
          service.away = away;
          for (const res of [
            await call(who, 'signup.terms', { planKey }),
            await start(who, { planKey, seen }),
            await start(who, { planKey }),
          ]) {
            expect(res.status).toBeGreaterThanOrEqual(500);
            expect(JSON.stringify(res.data)).not.toMatch(/no_price|priceUnknown|terms_changed/);
          }
          service.away = null;
          expect(await leftBy(who, since)).toEqual(before);
        }
      } finally {
        log.mockRestore();
      }
    },
    30_000,
  );
});
