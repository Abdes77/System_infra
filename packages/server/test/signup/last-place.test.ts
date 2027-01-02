// The last place of an offer goes to one person (TOF3S03b, Q42.305): whoever has a payment page with the offer
// open has its place, the next one is told before any page, and whoever starts again takes over their own. On
// the real functions of 4242 and 4243, the real provisioning and the stand-in of tools/stripe-mock. What the
// counts do under twenty callers at once is packages/db/test/platform/offer-places.test.ts.
import type * as db from '@erp/db';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { PAGE_LIFE_SECONDS, PAGE_STEP_SECONDS } from '../../src/billing/open-checkout.ts';
import { stripeClient } from '../../src/billing/stripe.ts';
import { TOO_MANY_PLACES } from '../../src/procedures/signup.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type OnceRig, onceRig } from '../billing/once-support.ts';
import { linedPlan, retirePlans } from '../billing/price-lines.ts';
import { ensureStandardPlan } from '../billing/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { clientAddresses } from '../support/client-address.ts';
import { ensureCrmTemplate, payCheckout } from './support.ts';

// `platformApi()` with functions replaced by a test: what happens between two parts of a start.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});

let rig: OnceRig;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  rig = await onceRig();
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
  const email = `${unique('lastplace')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST), ip: freshAddress() };
}
type Input = Record<string, unknown>;
interface Answer {
  status: number;
  data: unknown;
}
async function call(who: Visitor, procedure: string, input: unknown): Promise<Answer> {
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
const okOf = <T>({ status, data }: Answer): T => {
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const issuesOf = ({ status, data }: Answer) => {
  expect(status, JSON.stringify(data)).toBe(422);
  return (data as { data?: { issues?: unknown[] } }).data?.issues;
};
const CHANGED = [{ path: 'seen', code: 'terms_changed' }];
const UNKNOWN = [{ path: 'planKey', code: 'unknown' }];

interface Terms {
  offer: { id: string; days: number } | null;
  price: { amount: number; currency: string; interval: string; tax: string } | null;
}
interface Started {
  signupId: string;
  checkoutUrl?: string;
  trial?: { days: number };
}
const terms = (who: Visitor, ask: Input) => call(who, 'signup.terms', { ...ask, seats: 2 });
const seenOf = (t: Terms) => ({
  offerId: t.offer?.id ?? null,
  days: t.offer?.days ?? null,
  amount: t.price?.amount ?? null,
  currency: t.price?.currency ?? null,
  interval: t.price?.interval ?? null,
  tax: t.price?.tax ?? null,
});
const seenBy = async (who: Visitor, ask: Input) => seenOf(okOf<Terms>(await terms(who, ask)));
const start = (who: Visitor, ask: Input, more: Input = {}) =>
  call(who, 'signup.start', {
    workspaceName: 'Place Ltd',
    subdomain: unique('lp'),
    seats: 2,
    ...ask,
    ...more,
  });

/** An offer of a plan of its own, sold at 9.00; `ask` is what a visitor sends to get it. */
async function offer(o: { maxUses?: number; card?: boolean; open?: boolean; plan?: string } = {}) {
  let planKey = o.plan;
  if (!planKey) {
    const plan = await linedPlan(rig, 'lp');
    await plan.sell({ amountMinor: 900 });
    planKey = plan.key;
  }
  if (o.open === false) {
    await sql('update platform.plans set public = false where key = $1', [planKey]);
  }
  const id = newId();
  const code = unique('lastplace');
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, max_uses, created_by)
     values ($1::uuid, 'campaign', $2, $3, 14, $4, $5::int, $1::uuid)`,
    [id, code, planKey, o.card ?? true, o.maxUses ?? 1],
  );
  return { id, planKey, ask: { planKey, offer: code } };
}
const left = async (offerId: string) =>
  (await sql('select platform.offer_places_left($1::uuid, null, null)::int as n', [offerId]))[0]?.n;
const runsOut = (signupId: string) =>
  sql(
    `update platform.signups set offer_held_until = now() - interval '1 second' where id = $1::uuid`,
    [signupId],
  );
const idOf = (url: string | undefined) => url?.split('/').at(-1) as string;
const sessionsOf = (email: string) =>
  [...rig.mock.state.sessions.values()].filter(
    (s) => (s as { customer_email?: string | null }).customer_email === email,
  );
const open = (email: string) => sessionsOf(email).filter((s) => s.status === 'open');
/** The pages of this person somebody was sent to and can pay. */
const payable = (email: string, answers: Answer[]) => {
  const urls = answers.map((a) => idOf((a.data as Started | undefined)?.checkoutUrl));
  return open(email).filter((s) => urls.includes(s.id as string));
};

it('a place is held for as long as a page can be paid, and 30 minutes more', async () => {
  const [row] = await sql('select extract(epoch from platform.offer_hold_time())::int as n');
  expect(row?.n).toBe(PAGE_LIFE_SECONDS + PAGE_STEP_SECONDS + 30 * 60);
});

describe('two people and one place', () => {
  it('one gets the page with the trial, the other is told before any page; the place comes back and is counted once', async () => {
    const o = await offer();
    const [a, b] = [await visitor(), await visitor()];
    const [seenA, seenB] = [await seenBy(a, o.ask), await seenBy(b, o.ask)];
    expect([seenA.offerId, seenB.offerId]).toEqual([o.id, o.id]);

    const first = okOf<Started>(await start(a, o.ask, { seen: seenA }));
    expect(first.trial).toEqual({ days: 14, cardRequired: true });
    expect(await left(o.id)).toBe(0);
    expect(issuesOf(await start(b, o.ask, { seen: seenB }))).toEqual(CHANGED);
    expect(sessionsOf(b.email)).toEqual([]);
    expect(okOf<Terms>(await terms(b, o.ask)).offer).toBeNull();
    // Whoever holds it still finds it.
    expect(okOf<Terms>(await terms(a, o.ask)).offer?.id).toBe(o.id);

    await runsOut(first.signupId);
    const again = await seenBy(b, o.ask);
    expect(again.offerId).toBe(o.id);
    const second = okOf<Started>(await start(b, o.ask, { seen: again }));
    await payCheckout(rig.mock, second.checkoutUrl as string);
    expect((await platformApi().signup_get(second.signupId))?.status).toBe('provisioned');
    expect((await sql('select uses from platform.trial_offers where id = $1', [o.id]))[0]).toEqual({
      uses: 1,
    });
    expect(await left(o.id)).toBe(0);
  });

  it('the place goes between the comparison and the storing: nobody who was shown the trial is charged at once', async () => {
    const o = await offer();
    const [a, b] = [await visitor(), await visitor()];
    const seen = await seenBy(b, o.ask);
    const create = platformApi().signup_create;
    const between = () => {
      over.api = {
        signup_create: async (input: Parameters<typeof create>[0]) => {
          over.api = {};
          okOf(await start(a, o.ask));
          return create(input);
        },
      };
    };
    between();
    expect(issuesOf(await start(b, o.ask, { seen }))).toEqual(CHANGED);
    expect(sessionsOf(b.email)).toEqual([]);

    // A page of before, which sends nothing it saw, goes on at the plan's price, and its page says so.
    const other = await offer();
    const c = await visitor();
    over.api = {
      signup_create: async (input: Parameters<typeof create>[0]) => {
        over.api = {};
        okOf(await start(a, other.ask));
        return create(input);
      },
    };
    const late = okOf<Started>(await start(c, other.ask));
    expect(late.trial).toBeUndefined();
    expect(open(c.email)).toHaveLength(1);
  });

  it('a plan that is not public, every place held: unknown, as with a code that is none', async () => {
    const o = await offer({ open: false });
    const [a, b] = [await visitor(), await visitor()];
    const seen = await seenBy(b, o.ask);
    okOf(await start(a, o.ask));
    const wrong = { planKey: o.planKey, offer: unique('nocode') };
    for (const ask of [o.ask, wrong]) {
      expect(issuesOf(await terms(b, ask))).toEqual(UNKNOWN);
      expect(issuesOf(await start(b, ask, { seen }))).toEqual(UNKNOWN);
      expect(issuesOf(await start(b, ask))).toEqual(UNKNOWN);
    }
    expect(sessionsOf(b.email)).toEqual([]);
  });

  it('a plan that is not public, every place held: unknown with any number of users', async () => {
    const o = await offer({ open: false });
    await sql('update platform.plans set seat_min = 3 where key = $1', [o.planKey]);
    const [a, b] = [await visitor(), await visitor()];
    const TOO_FEW = [{ path: 'seats', code: 'too_few', message: '3' }];
    expect(issuesOf(await terms(b, o.ask))).toEqual(TOO_FEW);
    okOf(await start(a, o.ask, { seats: 3 }));
    for (const ask of [o.ask, { planKey: o.planKey, offer: unique('nocode') }]) {
      expect(issuesOf(await terms(b, ask))).toEqual(UNKNOWN);
      expect(issuesOf(await start(b, ask))).toEqual(UNKNOWN);
    }
  });

  it.each([true, false])(
    'a plan that is not public, every place held, beside an offer for the whole plan (card: %s): unknown',
    async (card) => {
      const o = await offer({ open: false });
      await sql(
        `insert into platform.trial_offers
           (id, scope, plan_key, days, card_required, created_by)
         values ($1::uuid, 'plan', $2, 7, $3, $1::uuid)`,
        [newId(), o.planKey, card],
      );
      const [a, b] = [await visitor(), await visitor()];
      const first = await seenBy(b, o.ask);
      expect(first.offerId).toBe(o.id);
      okOf(await start(a, o.ask));
      expect(issuesOf(await terms(b, o.ask))).toEqual(UNKNOWN);
      expect(issuesOf(await start(b, o.ask))).toEqual(UNKNOWN);
      // Whoever holds the place still finds the offer that opens the plan.
      expect((await seenBy(a, o.ask)).offerId).toBe(o.id);
    },
  );
});

describe('one person starts again', () => {
  it.each([1, 5])('%i places: the page before is ended, one place is held', async (maxUses) => {
    const o = await offer({ maxUses });
    const a = await visitor();
    const seen = await seenBy(a, o.ask);
    const first = okOf<Started>(await start(a, o.ask, { seen }));
    const second = okOf<Started>(await start(a, o.ask, { seen, seats: 3 }));
    expect(second.trial).toEqual({ days: 14, cardRequired: true });
    expect(open(a.email).map((s) => s.id)).toEqual([idOf(second.checkoutUrl)]);
    expect(rig.mock.state.sessions.get(idOf(first.checkoutUrl))?.status).toBe('expired');
    expect(await left(o.id)).toBe(maxUses - 1);
  });

  it('twice at once, five rounds: one page somebody can pay, one place', async () => {
    const o = await offer({ maxUses: 50 });
    for (let round = 1; round <= 5; round += 1) {
      const a = await visitor();
      const answers = await Promise.all([start(a, o.ask), start(a, o.ask, { seats: 3 })]);
      for (const answer of answers) {
        if (answer.status !== 200) expect(issuesOf(answer)).toEqual(CHANGED);
      }
      expect(payable(a.email, answers)).toHaveLength(1);
      expect(open(a.email)).toHaveLength(1);
      expect(await left(o.id)).toBe(50 - round);
    }
  });

  // The first start stands still at each point of making its page while the second one goes all the way.
  const POINTS = [
    'before the look at the place',
    'after the look at the place',
    'after the page was made',
    'after the page was stored',
  ] as const;
  it.each(POINTS)(
    'a page in the making, held up %s: never handed out beside the new one',
    async (at) => {
      const o = await offer({ maxUses: 2 });
      const a = await visitor();
      const answers: Answer[] = [];
      let ran = false;
      const meanwhile = async () => {
        if (ran) return;
        ran = true;
        answers.push(await start(a, o.ask, { seats: 3 }));
      };
      const real = platformApi();
      const { sessions } = stripeClient().checkout;
      const create = sessions.create.bind(sessions);
      if (at === 'after the page was made') {
        vi.spyOn(sessions, 'create').mockImplementation((async (...args: unknown[]) => {
          const made = await (create as (...a: unknown[]) => Promise<Stripe.Checkout.Session>)(
            ...args,
          );
          await meanwhile();
          return made;
        }) as never);
      } else if (at === 'after the page was stored') {
        over.api = {
          signup_checkout_store: async (...args: Parameters<typeof real.signup_checkout_store>) => {
            const stored = await real.signup_checkout_store(...args);
            if (args[2]) await meanwhile();
            return stored;
          },
        };
      } else {
        over.api = {
          signup_place_lost: async (id: string) => {
            if (at === 'before the look at the place') await meanwhile();
            const lost = await real.signup_place_lost(id);
            if (at === 'after the look at the place') await meanwhile();
            return lost;
          },
        };
      }
      const held = await start(a, o.ask);
      expect(ran).toBe(true);
      okOf<Started>(answers[0] as Answer);
      answers.push(held);
      // Stored before it was taken over, it is answered, and the payment service says that it has ended.
      if (at !== 'after the page was stored') expect(issuesOf(held)).toEqual(CHANGED);
      expect(open(a.email)).toHaveLength(1);
      expect(payable(a.email, answers)).toHaveLength(1);
      expect(await left(o.id)).toBe(1);
    },
  );

  // The first start waits before its look at the place; the second one has ended the first one's page, of which
  // there is none yet, and is about to give the place back: now the first one goes on.
  const atTheHandOver = (a: Visitor, ask: Input) => {
    const real = platformApi();
    const arrived = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    let looks = 0;
    let handed = false;
    over.api = {
      signup_place_lost: async (id: string) => {
        looks += 1;
        if (looks === 1) {
          arrived.resolve();
          await go.promise;
        }
        return real.signup_place_lost(id);
      },
      // Called by the second one; the first one, refused, gives its place back too.
      signup_offer_release: async (id: string) => {
        if (!handed) {
          handed = true;
          go.resolve();
          await first;
        }
        return real.signup_offer_release(id);
      },
    };
    const first = start(a, ask);
    return { first, arrived: arrived.promise };
  };

  it('a page that is to be made between the ending and the giving back is not made', async () => {
    const o = await offer({ maxUses: 2 });
    const a = await visitor();
    const { first, arrived } = atTheHandOver(a, o.ask);
    await arrived;
    const second = okOf<Started>(await start(a, o.ask, { seats: 3 }));
    expect(issuesOf(await first)).toEqual(CHANGED);
    expect(sessionsOf(a.email).map((s) => s.id)).toEqual([idOf(second.checkoutUrl)]);
    expect(open(a.email)).toHaveLength(1);
    expect(await left(o.id)).toBe(1);
  });

  it('the payment service falls silent in the middle: never more pages that can be paid than places held', async () => {
    const o = await offer();
    const a = await visitor();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { first, arrived } = atTheHandOver(a, o.ask);
    await arrived;
    vi.spyOn(stripeClient().checkout.sessions, 'expire').mockRejectedValue(
      new (stripeClient().errors.StripeAPIError)({ type: 'api_error', message: 'failed' } as never),
    );
    await start(a, o.ask, { seats: 3 });
    await first;
    expect(open(a.email)).toHaveLength(1 - ((await left(o.id)) as number));
  });

  it('the page before cannot be ended: it can still be paid, with its place, and the next try goes on', async () => {
    const o = await offer();
    const a = await visitor();
    const first = okOf<Started>(await start(a, o.ask));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const silent = vi.spyOn(stripeClient().checkout.sessions, 'expire').mockRejectedValue(
      new (stripeClient().errors.StripeAPIError)({
        type: 'api_error',
        message: 'failed',
      } as never),
    );
    expect((await start(a, o.ask)).status).toBeGreaterThanOrEqual(500);
    expect(open(a.email).map((s) => s.id)).toEqual([idOf(first.checkoutUrl)]);
    expect(await left(o.id)).toBe(0);
    silent.mockRestore();
    const second = okOf<Started>(await start(a, o.ask));
    expect(open(a.email).map((s) => s.id)).toEqual([idOf(second.checkoutUrl)]);
    expect(await left(o.id)).toBe(0);
  });

  it('the server stops before the place is given back: nobody else gets it, and the next try goes on', async () => {
    const o = await offer();
    const a = await visitor();
    okOf<Started>(await start(a, o.ask));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    over.api = {
      signup_offer_release: async () => {
        over.api = {};
        throw new Error('stopped');
      },
    };
    expect((await start(a, o.ask)).status).toBeGreaterThanOrEqual(500);
    expect(open(a.email)).toEqual([]);
    expect(await left(o.id)).toBe(0);
    okOf<Started>(await start(a, o.ask));
    expect(open(a.email)).toHaveLength(1);
    expect(await left(o.id)).toBe(0);
  });

  it('the page before is paid, and its company made, while it is being ended: said, and what was paid is kept', async () => {
    const o = await offer({ maxUses: 2 });
    const a = await visitor();
    const first = okOf<Started>(await start(a, o.ask));
    const real = platformApi();
    over.api = {
      signup_checkout_session: async (id: string) => {
        over.api = {};
        await payCheckout(rig.mock, first.checkoutUrl as string);
        return real.signup_checkout_session(id);
      },
    };
    expect(issuesOf(await start(a, o.ask))).toEqual([{ path: 'planKey', code: 'already_paid' }]);
    expect((await real.signup_get(first.signupId))?.status).toBe('provisioned');
    expect((await real.signup_checkout_session(first.signupId)).sessionId).toBe(
      idOf(first.checkoutUrl),
    );
    expect(open(a.email)).toEqual([]);
    expect(await left(o.id)).toBe(1);
  });

  it.each(['unknown to the payment service', 'run out'])(
    'the page before is %s: a new one, with the one place',
    async (what) => {
      const o = await offer({ maxUses: 2 });
      const a = await visitor();
      const first = idOf(okOf<Started>(await start(a, o.ask)).checkoutUrl);
      if (what === 'run out') await stripeClient().checkout.sessions.expire(first);
      else rig.mock.state.sessions.delete(first);
      const second = okOf<Started>(await start(a, o.ask));
      expect(open(a.email).map((s) => s.id)).toEqual([idOf(second.checkoutUrl)]);
      expect(await left(o.id)).toBe(1);
    },
  );

  it('the page before is complete and names no subscription: no second page, and the place stays', async () => {
    const o = await offer({ maxUses: 2 });
    const a = await visitor();
    const first = idOf(okOf<Started>(await start(a, o.ask)).checkoutUrl);
    Object.assign(rig.mock.state.sessions.get(first) as object, { status: 'complete' });
    expect(issuesOf(await start(a, o.ask))).toEqual([
      { path: 'planKey', code: 'payment_processing' },
    ]);
    expect(open(a.email)).toEqual([]);
    expect(await left(o.id)).toBe(1);
  });

  it('the page before is paid in the moment it is to be ended: said, and no second page', async () => {
    const o = await offer({ maxUses: 2 });
    const a = await visitor();
    const first = okOf<Started>(await start(a, o.ask));
    const { sessions } = stripeClient().checkout;
    const expire = sessions.expire.bind(sessions);
    vi.spyOn(sessions, 'expire').mockImplementation((async (id: string) => {
      await rig.hold(() => payCheckout(rig.mock, first.checkoutUrl as string));
      return expire(id);
    }) as never);
    expect(issuesOf(await start(a, o.ask))).toEqual([
      { path: 'planKey', code: 'payment_processing' },
    ]);
    expect(open(a.email)).toEqual([]);
    expect(await left(o.id)).toBe(1);
  });

  it('the page before was paid and its event is not here: no second page, and the place stays', async () => {
    const o = await offer({ maxUses: 2 });
    const a = await visitor();
    const first = okOf<Started>(await start(a, o.ask));
    const events = await rig.hold(() => payCheckout(rig.mock, first.checkoutUrl as string));
    expect(issuesOf(await start(a, o.ask))).toEqual([
      { path: 'planKey', code: 'payment_processing' },
    ]);
    expect(open(a.email)).toEqual([]);
    expect(await left(o.id)).toBe(1);
    for (const event of events) expect(await rig.post(event)).toBe(200);
    expect((await platformApi().signup_get(first.signupId))?.status).toBe('provisioned');
    expect(await left(o.id)).toBe(1);
  });
});

it.each([
  ['the offer is ended', `update platform.trial_offers set status = 'ended' where id = $1::uuid`],
  [
    'the plan is retired',
    `update platform.plans set status = 'retired'
      where key = (select plan_key from platform.trial_offers where id = $1::uuid)`,
  ],
])('%s while a page is open: it can still be paid, with what was shown', async (_name, change) => {
  const o = await offer();
  const a = await visitor();
  const started = okOf<Started>(await start(a, o.ask, { seen: await seenBy(a, o.ask) }));
  await sql(change, [o.id]);
  await payCheckout(rig.mock, started.checkoutUrl as string);
  expect((await platformApi().signup_get(started.signupId))?.status).toBe('provisioned');
  const [subscription] = [...rig.mock.state.subscriptions.values()].filter(
    (s) => s.metadata.signupId === started.signupId,
  );
  expect(subscription).toMatchObject({ status: 'trialing' });
  expect(subscription?.items.data[0]?.price.unit_amount).toBe(900);
});

it('a page that could not be made leaves no place held, and the next try finds it', async () => {
  const o = await offer();
  const a = await visitor();
  const { sessions } = stripeClient().checkout;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(sessions, 'create').mockRejectedValueOnce(
    new (stripeClient().errors.StripeAPIError)({ type: 'api_error', message: 'failed' } as never),
  );
  expect((await start(a, o.ask)).status).toBeGreaterThanOrEqual(500);
  expect(await left(o.id)).toBe(1);
  okOf(await start(await visitor(), o.ask));
  expect(await left(o.id)).toBe(0);
  // Seven tries while the payment service fails are not seven places of a day.
  const late = await offer({ maxUses: 5 });
  const b = await visitor();
  for (let n = 0; n < 7; n += 1) {
    vi.spyOn(sessions, 'create').mockRejectedValueOnce(
      new (stripeClient().errors.StripeAPIError)({ type: 'api_error', message: 'failed' } as never),
    );
    expect((await start(b, late.ask)).status).toBeGreaterThanOrEqual(500);
  }
  okOf(await start(b, late.ask));
});

it('a place that a payment page holds counts when a trial without a card is proven', async () => {
  const o = await offer({ card: false });
  const a = await visitor();
  const started = okOf<Started>(await start(a, o.ask));
  // Another version of the same offer that needs a card: its page takes the one place.
  const card = newId();
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, max_uses, created_by, family, offered)
     select $1::uuid, scope, code, plan_key, days, true, max_uses, created_by, family, false
       from platform.trial_offers where id = $2::uuid`,
    [card, o.id],
  );
  await sql('update platform.trial_offers set offered = (id = $1::uuid) where family = $2::uuid', [
    card,
    o.id,
  ]);
  okOf(await start(await visitor(), o.ask));
  expect(await left(o.id)).toBe(0);
  expect(await platformApi().signup_mark_trial(started.signupId, 'a'.repeat(64))).toBe(false);
});

it('starting again more often than one may in a day: said, and the page of the last time can still be paid', async () => {
  const o = await offer({ maxUses: 2 });
  const a = await visitor();
  let last: Started | undefined;
  for (let n = 1; n <= 6; n += 1) last = okOf<Started>(await start(a, o.ask, { seats: n }));
  const seen = await seenBy(a, o.ask);
  expect(issuesOf(await start(a, o.ask, { seats: 7, seen }))).toEqual([TOO_MANY_PLACES]);
  expect(open(a.email).map((s) => s.id)).toEqual([idOf(last?.checkoutUrl)]);
  expect(await left(o.id)).toBe(1);
  await payCheckout(rig.mock, last?.checkoutUrl as string);
  expect((await platformApi().signup_get(last?.signupId as string))?.status).toBe('provisioned');
  expect(await left(o.id)).toBe(1);
});

it('one person with as many unfinished signups as one may have: said, no page, and another person is free', async () => {
  const a = await visitor();
  for (let n = 0; n < 3; n += 1) okOf(await start(a, (await offer({ maxUses: 5 })).ask));
  const o = await offer({ maxUses: 5 });
  const pages = sessionsOf(a.email).length;
  expect(issuesOf(await start(a, o.ask, { seen: await seenBy(a, o.ask) }))).toEqual([
    TOO_MANY_PLACES,
  ]);
  expect(sessionsOf(a.email)).toHaveLength(pages);
  expect(await left(o.id)).toBe(5);
  const b = await visitor();
  const mine = okOf<Started>(await start(b, o.ask));
  const theirs = okOf<Started>(await start(await visitor(), o.ask));
  const ips = await sql(
    'select offer_held_ip as ip from platform.signups where id = any($1::uuid[])',
    [[mine.signupId, theirs.signupId]],
  );
  expect(new Set(ips.map((r) => r.ip)).size).toBe(2);
  expect(ips.every((r) => /^[0-9a-f]{64}$/.test(String(r.ip)))).toBe(true);
});
