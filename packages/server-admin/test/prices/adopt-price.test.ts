// Taking over the price a plan is sold at today (TOF2S03b; docs/design/part-42.md 3.3), on the real
// functions of migration 4220 and the stand-in of tools/stripe-mock.
import { type AuthDb, type PlanPrice, platformApi, platformApiIn } from '@erp/db';
import { newId } from '@erp/db/id';
import { newTenantId, withConn } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { chargedPrice, priceObjectOf, salePrice } from '@erp/server';
import { findOrCreateUser } from '@erp/server/auth';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { linedPlan } from '../../../server/test/billing/price-lines.ts';
import { adoptPrice, makePrice } from '../../src/prices/index.ts';
import { sql, unique } from '../plans/support.ts';
import { linesOf, refused, STAFF, type Stand, stand, toMake, writer } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let at: Stand;

beforeAll(async () => {
  at = await stand();
});
beforeEach(() => {
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  at.mock.prices.asked.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  expect(at.within.splice(0), 'no transaction is open while Stripe is asked').toEqual([]);
});
afterAll(async () => {
  await at.close();
  vi.resetModules();
});

const SEEN = { amountMinor: 900, currency: 'EUR', interval: 'month' } as const;
const adopt = (key: string, seen: Parameters<typeof adoptPrice>[3] = SEEN, by = writer().by) =>
  adoptPrice(at.db, at.stripe, key, seen, by);
/** The plan's price at the stand-in, as it is there. */
const soldAt = (key: string) =>
  [...at.mock.state.prices.values()].find((p) => p.lookup_key === key) as Record<string, unknown>;
const use = (id: string) => at.db.query('select platform_api.plan_price_use($1::uuid)', [id]);
const held = async (tenantId: string) => platformApi().tenant_held_price(tenantId, false);
/** The line a signup has; null without one. */
async function lineOfSignup(id: string): Promise<string | null | undefined> {
  const rows = await sql<{ price_id: string | null }>(
    'select price_id from platform.signups where id = $1',
    [id],
  );
  return rows[0]?.price_id;
}

/**
 * A signup of the plan without a price, as the product writes it, in a transaction that stays open
 * until `commit` is called: nobody else sees it before.
 */
async function openSignup(planKey: string): Promise<{ id: string; commit(): Promise<void> }> {
  const email = `${unique('owner')}@example.test`;
  const userId = await findOrCreateUser(email);
  let written!: (id: string) => void;
  const isWritten = new Promise<string>((resolve) => {
    written = resolve;
  });
  let go!: () => void;
  const told = new Promise<void>((resolve) => {
    go = resolve;
  });
  const done = withConn('client', 'platform', async (c) => {
    await c.query('begin');
    try {
      const signup = await platformApiIn(c).signup_create({
        id: newId(),
        email,
        userId,
        companyName: `Company ${unique('c')}`,
        subdomain: unique('s'),
        planKey,
        seats: 1,
      });
      written(signup.id);
      await told;
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
  const failed = done.then(() => {
    throw new Error('the signup ended before it was written');
  });
  const id = await Promise.race([isWritten, failed]);
  return {
    id,
    commit: async () => {
      go();
      await done;
    },
  };
}

/**
 * The staff's database, with something that happens after the takeover's transaction and before the
 * look for signups that follows it, which is the second transaction of a takeover.
 */
function secondLook(before: () => Promise<unknown>): AuthDb {
  let count = 0;
  return {
    query: (text, params) => at.db.query(text, params),
    transaction: async (fn) => {
      count += 1;
      if (count === 2) await before();
      return at.db.transaction(fn);
    },
  };
}

/** The lock `provision_tenant` takes between the signup's row and the company's (migration 3111). */
const HOSTNAME_LOCK = "pg_catalog.hashtextextended('platform.hostname:' || $1::text, 0)";

/**
 * A paid signup of the plan whose `provision_tenant` has locked the signup's row and not yet written
 * the company: it stands at the lock on its hostname until `end` is called.
 */
async function provisioning(planKey: string) {
  const api = platformApi();
  const email = `${unique('owner')}@example.test`;
  const userId = await findOrCreateUser(email);
  const subdomain = unique('s');
  const signup = await api.signup_create({
    id: newId(),
    email,
    userId,
    companyName: `Company ${unique('c')}`,
    subdomain,
    planKey,
    seats: 1,
  });
  await api.signup_mark_paid(signup.id);
  // Under the domain of every other workspace: the company stays in the database of the run, and the domain
  // of a workspace is closed to the portal names of all (`portal_domain_request`).
  const host = `${subdomain}.${process.env.APP_DOMAIN ?? 'erp.test'}`;
  let go!: () => void;
  const told = new Promise<void>((resolve) => {
    go = resolve;
  });
  let isHeld!: () => void;
  const heldNow = new Promise<void>((resolve) => {
    isHeld = resolve;
  });
  const holder = withConn('migrator', 'platform', async (c) => {
    await c.query(`select pg_catalog.pg_advisory_lock(${HOSTNAME_LOCK})`, [host]);
    isHeld();
    await told;
    await c.query(`select pg_catalog.pg_advisory_unlock(${HOSTNAME_LOCK})`, [host]);
  });
  await Promise.race([heldNow, holder]);
  let pid = 0;
  const done = withConn('client', 'platform', async (c) => {
    const [me] = await c.query<{ pid: number }>('select pg_catalog.pg_backend_pid() as pid');
    pid = me?.pid ?? 0;
    return platformApiIn(c).provision_tenant(signup.id, newTenantId(), userId, host);
  }).then(
    (tenantId) => ({ tenantId, error: null }),
    (error: unknown) => ({ tenantId: null, error }),
  );
  const count = async (text: string) => Number((await sql<{ n: string }>(text, [pid]))[0]?.n);
  await vi.waitFor(
    async () =>
      expect(
        await count(
          `select count(*) as n from pg_catalog.pg_locks
            where pid = $1::int4 and locktype = 'advisory' and not granted`,
        ),
        'the signup is at the lock on its hostname',
      ).toBe(1),
    { timeout: 20_000 },
  );
  return {
    signupId: signup.id,
    /** How many sessions wait for something this one holds. */
    waiting: () =>
      count(
        `select count(distinct l.pid) as n from pg_catalog.pg_locks l
          where not l.granted and $1::int4 = any (pg_catalog.pg_blocking_pids(l.pid))`,
      ),
    /** Lets it go on, and answers how it ended. */
    async end() {
      go();
      await holder;
      return done;
    },
  };
}

describe('taken over', () => {
  it('with the amount seen: the first line, in use, without a creator; nothing is written at Stripe', async () => {
    const key = await at.plan({});
    const before = structuredClone(soldAt(key));
    const { by, told } = writer();
    const line = await adopt(key, SEEN, by);
    expect(line).toMatchObject({
      planKey: key,
      seller: 'us',
      livemode: false,
      currency: 'EUR',
      amountMinor: 900,
      interval: 'month',
      tax: 'exclusive',
      stripePriceId: before.id,
      inUse: true,
      usedFrom: expect.any(Date),
    });
    expect(told).toEqual([{ line, repeated: false }]);
    expect(await linesOf(key)).toEqual([
      { id: line.id, stripe_price_id: before.id, in_use: true, created_by: null },
    ]);
    expect(at.mock.prices.asked.length).toBeGreaterThan(0);
    expect(at.mock.prices.asked.filter((r) => !r.startsWith('GET '))).toEqual([]);
    expect(soldAt(key)).toEqual(before);
  });

  it.each([
    ['EUR', 990, 'month', 990],
    ['HUF', 3500, 'year', 350_000],
    ['KWD', 2500, 'month', 2500],
  ] as const)(
    'the next customer pays what the last one did: %s %i by the %s',
    async (currency, amountMinor, interval, amount) => {
      const key = await at.plan({ amount, currency: currency.toLowerCase() });
      (soldAt(key).recurring as { interval: string }).interval = interval;
      const deps = { stripe: at.stripe };
      const before = await priceObjectOf(at.stripe, key, { fresh: true });
      expect(await salePrice(key, deps)).toMatchObject({ by: 'lookup' });
      // As a page sends what it was shown, in small letters.
      const line = await adopt(key, { amountMinor, currency: currency.toLowerCase(), interval });
      const now = await salePrice(key, deps);
      expect(now).toEqual({ by: 'line', line, held: false });
      const charged = await chargedPrice(now, deps);
      expect(charged?.id).toBe(before?.id);
      expect(charged?.unit_amount).toBe(amount);
    },
  );

  it('beside a draft, which stays a draft and can be finished', async () => {
    const key = await at.plan({});
    const draft = toMake(key, { amountMinor: 1200 });
    at.mock.prices.fail('price.make', 'before');
    await expect(
      makePrice(at.db, at.stripe, draft, { staffId: STAFF }),
      'the draft stops before its price',
    ).rejects.toThrow();
    const line = await adopt(key);
    expect(await linesOf(key)).toEqual([
      { id: draft.id, stripe_price_id: null, in_use: false, created_by: STAFF },
      { id: line.id, stripe_price_id: line.stripePriceId, in_use: true, created_by: null },
    ]);
  });

  it('a trial begun before holds the line, still after two more price changes', async () => {
    const plan = await linedPlan({ mock: at.mock, stripe: at.stripe }, 'ad', { unitAmount: 900 });
    Object.assign(soldAt(plan.key), { tax_behavior: 'exclusive' });
    const tenantId = await plan.trial();
    expect(await held(tenantId)).toBeNull();
    const line = await adopt(plan.key);
    expect(await held(tenantId)).toEqual(line);
    for (const amountMinor of [1200, 1500]) {
      const next = await makePrice(at.db, at.stripe, toMake(plan.key, { amountMinor }), {
        staffId: STAFF,
      });
      await use(next.id);
      const now = (await salePrice(plan.key, { stripe: at.stripe })) as { line: PlanPrice };
      expect(now.line.amountMinor).toBe(amountMinor);
      expect(await held(tenantId)).toMatchObject({ id: line.id, amountMinor: 900, inUse: false });
    }
  });

  it('what `written` throws undoes all of it', async () => {
    const plan = await linedPlan({ mock: at.mock, stripe: at.stripe }, 'ad', { unitAmount: 900 });
    Object.assign(soldAt(plan.key), { tax_behavior: 'exclusive' });
    const tenantId = await plan.trial();
    const failing = async () => {
      throw new Error('no log');
    };
    await expect(adopt(plan.key, SEEN, { staffId: STAFF, written: failing })).rejects.toThrow(
      'no log',
    );
    expect(await linesOf(plan.key)).toEqual([]);
    expect(await held(tenantId)).toBeNull();
    await adopt(plan.key);
  });
});

describe('two at once, and again', () => {
  it('one line; the other is taken_over', async () => {
    const key = await at.plan({});
    const { by, told } = writer();
    const both = await Promise.allSettled([adopt(key, SEEN, by), adopt(key, SEEN, by)]);
    const lost = both.filter((r) => r.status === 'rejected');
    expect(lost).toHaveLength(1);
    await refused(Promise.reject(lost[0]?.reason), 'taken_over');
    expect(told).toHaveLength(1);
    expect(await linesOf(key)).toHaveLength(1);
  });

  it('the second waits for the lock on the plan, and then sees the line of the first', async () => {
    const key = await at.plan({});
    let second: Promise<unknown> | undefined;
    await adopt(key, SEEN, {
      staffId: STAFF,
      // The first has not committed: the second finds no line, asks Stripe and comes to the lock.
      written: async () => {
        const requests = at.mock.prices.asked.length;
        second = adopt(key).catch((e) => e);
        await vi.waitFor(() => expect(at.mock.prices.asked.length).toBe(requests + 2));
        // These were begun from in here by the test, not by the first call.
        at.within.length = 0;
      },
    });
    expect(await second).toMatchObject({ code: 'taken_over' });
    expect(await linesOf(key)).toHaveLength(1);
  });

  it('a line that was once in use and is not now: taken_over, without asking Stripe', async () => {
    const key = await at.plan({});
    const line = await adopt(key);
    await at.db.query('select platform_api.plan_price_stop($1::uuid)', [line.id]);
    at.mock.prices.asked.length = 0;
    await refused(adopt(key), 'taken_over');
    expect(at.mock.prices.asked).toEqual([]);
  });
});

describe('signups written while the plan is taken over', () => {
  it('one whose transaction was open across the takeover, and ended before its commit, gets the line', async () => {
    const key = await at.plan({});
    const signup = await openSignup(key);
    const { by, told } = writer();
    const line = await adopt(key, SEEN, {
      staffId: STAFF,
      // The takeover has given its line to the signups it saw. This one it did not see.
      written: async (...args) => {
        await by.written?.(...args);
        await signup.commit();
        expect(await lineOfSignup(signup.id)).toBeNull();
      },
    });
    expect(await lineOfSignup(signup.id)).toBe(line.id);
    expect(told).toEqual([{ line, repeated: false }]);
  });

  it('one that is committed only after the second look has no line: the price is asked for again for it', async () => {
    const key = await at.plan({});
    const signup = await openSignup(key);
    const line = await adopt(key);
    await signup.commit();
    expect(await lineOfSignup(signup.id)).toBeNull();
    // What whoever wrote it finds when they ask after their commit (S06).
    expect(await salePrice(key, { stripe: at.stripe })).toEqual({ by: 'line', line, held: false });
  });

  /** Error reporting is on, and what is sent there is kept. */
  function reports(): string[] {
    vi.stubEnv('SENTRY_DSN', 'https://key@reports.example.test/1');
    const real = globalThis.fetch;
    const sent: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (!String(input).startsWith('https://reports.example.test/')) return real(input, init);
      sent.push(String(init?.body));
      return new Response(null, { status: 200 });
    });
    return sent;
  }

  it('a second look that fails: the takeover stands and the line is answered; it is logged and reported', async () => {
    const plan = await linedPlan({ mock: at.mock, stripe: at.stripe }, 'ad', { unitAmount: 900 });
    Object.assign(soldAt(plan.key), { tax_behavior: 'exclusive' });
    const tenantId = await plan.trial();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reported = reports();
    const failing = secondLook(async () => {
      throw new Error('the database is away, at 10.0.0.7');
    });
    const { by, told } = writer();
    const line = await adoptPrice(failing, at.stripe, plan.key, SEEN, by);
    await settleReports();
    expect(line).toMatchObject({ planKey: plan.key, inUse: true, amountMinor: 900 });
    expect(told).toEqual([{ line, repeated: false }]);
    expect(await linesOf(plan.key)).toEqual([
      { id: line.id, stripe_price_id: line.stripePriceId, in_use: true, created_by: null },
    ]);
    // What the takeover's own transaction gave stays given.
    expect(await held(tenantId)).toEqual(line);
    await refused(adopt(plan.key), 'taken_over');
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0]?.[0])).toContain(`${plan.key} was taken over`);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain(line.id);
    // The report holds what the code wrote, never the text of the failure.
    expect(reported[0]).not.toContain('10.0.0.7');
  });

  it('a line taken out of use before the second look: nothing to do; one line in the log, and nothing to report', async () => {
    const key = await at.plan({});
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reported = reports();
    const stopping = secondLook(async () => {
      const [taken] = await linesOf(key);
      await at.db.query('select platform_api.plan_price_stop($1::uuid)', [taken?.id]);
    });
    const line = await adoptPrice(stopping, at.stripe, key, SEEN, writer().by);
    expect(line).toMatchObject({ planKey: key, inUse: true });
    expect(await linesOf(key)).toMatchObject([{ id: line.id, in_use: false }]);
    await settleReports();
    expect(logged.mock.calls).toEqual([
      [
        `prices: the plan ${key} was taken over, and its line ${line.id} was not given to signups written meanwhile: it is no longer in use`,
      ],
    ]);
    expect(reported).toEqual([]);
  });

  it('another line put in use before the second look: the signup may have been shown that one, and is given none; the log says so', async () => {
    const key = await at.plan({});
    const yearly = await makePrice(
      at.db,
      at.stripe,
      toMake(key, { interval: 'year', amountMinor: 9000 }),
      { staffId: STAFF },
    );
    const signup = await openSignup(key);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reported = reports();
    const since = secondLook(async () => {
      await use(yearly.id);
      await signup.commit();
    });
    const line = await adoptPrice(since, at.stripe, key, SEEN, writer().by);
    // Both are in use, each for its interval: the line taken over did not go out of use.
    expect(await linesOf(key)).toMatchObject([
      { id: yearly.id, in_use: true },
      { id: line.id, in_use: true },
    ]);
    expect(await lineOfSignup(signup.id)).toBeNull();
    await settleReports();
    expect(logged.mock.calls).toEqual([
      [
        `prices: the plan ${key} was taken over, and its line ${line.id} was not given to signups written meanwhile: another line of the plan was put in use since`,
      ],
    ]);
    expect(reported).toEqual([]);
  });
});

describe('the order of locks', () => {
  // The plan's row is held `for no key update`. With `for update` the two below would wait for each
  // other: the signup's row is locked before the company is written, whose foreign key wants the plan.
  it('a signup that is made a company while the plan is taken over: both end, and the company holds the line', async () => {
    const key = await at.plan({});
    const company = await provisioning(key);
    const taken = adopt(key).then(
      (line) => ({ line, error: null }),
      (error: unknown) => ({ line: null, error }),
    );
    // The takeover holds the plan and waits for the signup's row.
    await vi.waitFor(async () => expect(await company.waiting()).toBe(1), { timeout: 20_000 });
    const { tenantId, error } = await company.end();
    expect(error).toBeNull();
    const { line, error: refusedWith } = await taken;
    expect(refusedWith).toBeNull();
    expect(line).toMatchObject({ planKey: key, inUse: true });
    expect(await lineOfSignup(company.signupId)).toBe(line?.id);
    expect(await held(tenantId as string)).toEqual(line);
  }, 30_000);

  it('a signup that is written while the takeover holds the plan does not wait for it, and gets the line', async () => {
    const key = await at.plan({});
    let signupId = '';
    const line = await adopt(key, SEEN, {
      staffId: STAFF,
      // The takeover holds the plan's row here: the signup's foreign key passes it.
      written: async () => {
        const pending = openSignup(key);
        const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000));
        const signup = await Promise.race([pending, late]);
        if (!signup) {
          // It ends once this takeover is undone.
          void pending.then((s) => s.commit());
          throw new Error('the signup waited for the takeover');
        }
        await signup.commit();
        signupId = signup.id;
      },
    });
    expect(await lineOfSignup(signupId)).toBe(line.id);
  });
});

describe('what is refused, without a line', () => {
  it('another amount, currency or interval than was seen: seen_differs', async () => {
    const key = await at.plan({});
    await refused(adopt(key, { ...SEEN, amountMinor: 901 }), 'seen_differs');
    await refused(adopt(key, { ...SEEN, currency: 'USD' }), 'seen_differs');
    await refused(adopt(key, { ...SEEN, interval: 'year' }), 'seen_differs');
    expect(await linesOf(key)).toEqual([]);
  });

  it('the price is asked for afresh: one that changed since it was last read is seen_differs', async () => {
    const key = await at.plan({});
    await priceObjectOf(at.stripe, key);
    soldAt(key).unit_amount = 1000;
    await refused(adopt(key), 'seen_differs');
  });

  it('no price, one that is archived, of nothing, or that cannot be shown: no_price', async () => {
    await refused(adopt(await at.plan()), 'no_price');
    await refused(adopt(await at.plan({ active: false })), 'no_price');
    await refused(adopt(await at.plan({ amount: 0 }), { ...SEEN, amountMinor: 0 }), 'no_price');
    await refused(adopt(await at.plan({ unit_amount: null })), 'no_price');
    await refused(adopt(await at.plan({ currency: 'syp' })), 'no_price');
    // One that divides the number of users has no true amount per user (TOF2S08a).
    const divided = await at.plan({ transform_quantity: { divide_by: 10, round: 'up' } });
    await refused(adopt(divided), 'no_price');
    expect(await linesOf(divided)).toEqual([]);
  });

  it('a price whose tax nobody set: tax_unspecified', async () => {
    for (const tax_behavior of ['unspecified', undefined]) {
      const key = await at.plan({ tax_behavior });
      await refused(adopt(key), 'tax_unspecified');
      expect(await linesOf(key)).toEqual([]);
    }
  });

  it('a price a line cannot say in full: price_differs', async () => {
    const odd: [Record<string, unknown>, number?][] = [
      [{ currency_options: { usd: { unit_amount: 1100 } } }],
      // 10.45 forints are shown as 11, and 11 are not what Stripe charges.
      [{ amount: 1045, currency: 'huf' }, 11],
    ];
    for (const [fields, amountMinor = 900] of odd) {
      const key = await at.plan(fields);
      const currency = (fields.currency as string | undefined) ?? 'EUR';
      await refused(adopt(key, { ...SEEN, amountMinor, currency }), 'price_differs');
      expect(await linesOf(key)).toEqual([]);
    }
  });

  it('a price that carries the id of a line of ours is that line’s: price_exists', async () => {
    const key = await at.plan({ metadata: { planPriceId: crypto.randomUUID() } });
    await refused(adopt(key), 'price_exists');
    expect(await linesOf(key)).toEqual([]);
  });

  it('the Stripe price of another plan’s line: price_exists', async () => {
    const key = await at.plan({});
    await adopt(key);
    const other = await at.plan();
    soldAt(key).lookup_key = other;
    await refused(adopt(other), 'price_exists');
    expect(await linesOf(other)).toEqual([]);
  });

  it('a plan that is not there, a server without a key, and a Stripe that fails', async () => {
    await refused(adopt('no-such-plan'), 'unknown_plan');
    const key = await at.plan({});
    at.mock.prices.fail('price.read');
    await expect(adopt(key)).rejects.toThrow('a failure that was asked for');
    vi.stubEnv('APP_ENV', 'production');
    await refused(adopt(key), 'payments_not_set_up');
    expect(await linesOf(key)).toEqual([]);
  });
});
