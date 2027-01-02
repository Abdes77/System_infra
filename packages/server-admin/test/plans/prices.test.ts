// `plans.prices` and `plans.price*` of the staff API (TOF2S04; docs/design/part-42.md 3.3, Q42.212), on
// the real functions of migration 4220 and the stand-in of tools/stripe-mock: what staff see of a plan's
// prices, each write with its answer, its refusals, what Stripe was asked and its row in the log, and who
// is second. The plans are those of `linedPlan`, which are retired at the end: one with lines stays.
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
import { staffAudit } from '../../src/audit.ts';
import { pricesVersion } from '../../src/row-version.ts';
import {
  type AdminCallResult,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import { removeOffers } from '../trials/support.ts';
import { issuesOf, sql, testKey } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

interface Line {
  id: string;
  seller: { key: string; name: string };
  livemode: boolean;
  currency: string;
  amountMinor: number;
  interval: string;
  tax: string;
  state: string;
  createdAt: string;
  usedFrom: string | null;
  usedUntil: string | null;
  tenantCount: number;
  offers: number;
  check: string | null;
}
interface Prices {
  key: string;
  mode: { livemode: boolean; source: string } | null;
  saleCurrency: string | null;
  version: string;
  today: { amountMinor: number; currency: string; interval: string; tax: string } | null;
  todayProblem: string | null;
  unnoted: number;
  lines: Line[];
}

const staff = staffApp();
let mock: StripeMock;
let owner: StaffTestSession;
let colleague: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  // Made here, for the whole file: no key a test sets later ever reaches a client.
  stripeClient();
  [owner, colleague, support] = await Promise.all([
    signInStaff('owner'),
    signInStaff('owner'),
    signInStaff('support'),
  ]);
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
  await retirePlans();
  await mock.close();
  await closeConnections();
  vi.resetModules();
});

// ---- what the tests share ----

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);
const answer = (res: AdminCallResult): Prices => {
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Prices;
};
const read = async (key: string, as = owner) => answer(await call('plans.prices', { key }, as));
const versionOf = async (key: string) => (await read(key)).version;
const lineIn = (prices: Prices, id: string) => prices.lines.find((l) => l.id === id) as Line;

const plan = () => linedPlan({ mock, stripe: stripeClient() }, 'pr');
/** Gives the plan the price it is sold at by its lookup key. */
const soldAt = (key: string, unit_amount = 900, tax_behavior = 'exclusive') =>
  mock.addPrice({ lookup_key: key, unit_amount, tax_behavior });
const changeAtStripe = (line: PlanPrice, fields: Record<string, unknown>) =>
  Object.assign(mock.state.prices.get(String(line.stripePriceId)) as object, fields);

const TERMS = { currency: 'EUR', amountMinor: 1200, interval: 'month', tax: 'exclusive' };
const SEEN = { amountMinor: 900, currency: 'EUR', interval: 'month' };
/** The input of `priceMake`, on the prices as they are now. */
const toMake = async (key: string, over: Record<string, unknown> = {}) => ({
  key,
  id: newId(),
  ...TERMS,
  expectedVersion: await versionOf(key),
  ...over,
});
const move = (
  name: 'priceUse' | 'priceStop',
  line: { id: string },
  key: string,
  expectedVersion: string,
  as = owner,
) => call(`plans.${name}`, { key, id: line.id, expectedVersion }, as);

/** The rows of the log about the plan, the first first. */
const logOf = (key: string) =>
  sql<{ staff: string; action: string; detail: Record<string, unknown> }>(
    `select staff_id::text as staff, action, detail from platform.staff_audit
      where target = $1 order by at, id`,
    [`plan:${key}`],
  );
const usedNow = async (key: string) =>
  (
    await sql<{ id: string }>(
      'select id::text as id from platform.plan_prices where plan_key = $1 and in_use',
      [key],
    )
  ).map((row) => row.id);

const reasonOf = (res: AdminCallResult) => {
  const body = res.data as { code?: string; data?: { reason?: string } };
  return [res.status, body.code, body.data?.reason];
};
const CONFLICT = (reason: string) => [409, 'CONFLICT', reason];
/** The write is refused so, and the plan's lines and log are as before. */
async function refused(work: () => Promise<AdminCallResult>, key: string, reason: string) {
  const before = [await sql('select * from platform.plan_prices where plan_key = $1', [key])];
  const log = await logOf(key);
  expect(reasonOf(await work())).toEqual(CONFLICT(reason));
  expect([await sql('select * from platform.plan_prices where plan_key = $1', [key])]).toEqual(
    before,
  );
  expect(await logOf(key)).toEqual(log);
}

/** Runs `call` while the plan's row is held, and changes the plan before it is let go. */
async function whileHeld<T>(key: string, work: () => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (holder) => {
    const [me] = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
    await holder.query('begin');
    await holder.query('select 1 from platform.plans where key = $1 for update', [key]);
    const running = work();
    try {
      await expect
        .poll(
          async () =>
            (
              await sql<{ n: number }>(
                `select count(*)::int as n from pg_stat_activity a
                  where a.datname = current_database() and $1::int = any(pg_blocking_pids(a.pid))`,
                [me?.pid],
              )
            )[0]?.n,
          { timeout: 8_000, interval: 20 },
        )
        .toBe(1);
      await holder.query(`update platform.plans set name = name || ' new' where key = $1`, [key]);
    } finally {
      await holder.query('commit');
    }
    return running;
  });
}

describe('plans.prices', () => {
  it('a plan without a price: nothing is listed and nothing is sold', async () => {
    const { key } = await plan();
    expect(await read(key)).toEqual({
      key,
      mode: { livemode: false, source: 'standin' },
      saleCurrency: null,
      version: expect.stringMatching(/^\S{8,}$/),
      today: null,
      todayProblem: null,
      unnoted: 0,
      lines: [],
    });
  });

  it('today: the price by lookup key, with its tax or none said, drafts or not, until a line was in use', async () => {
    const p = await plan();
    const price = soldAt(p.key, 1500, 'unspecified');
    const today = { amountMinor: 1500, currency: 'EUR', interval: 'month', tax: 'unspecified' };
    expect(await read(p.key)).toMatchObject({ today, todayProblem: null });
    Object.assign(price, { tax_behavior: 'inclusive', unit_amount: 1700 });
    mock.state.prices.set(price.id, price);
    await p.draft();
    const line = await p.ready();
    // A line of the other mode that was in use says nothing about this one.
    await p.sell({ livemode: true });
    // Read afresh, never from the five minutes the customer's page keeps it.
    expect(await read(p.key)).toMatchObject({
      today: { ...today, amountMinor: 1700, tax: 'inclusive' },
    });
    await p.use(line);
    mock.prices.asked.length = 0;
    expect(await read(p.key)).toMatchObject({ today: null, todayProblem: null });
    await p.stop(line);
    expect(await read(p.key)).toMatchObject({ today: null, todayProblem: null });
    expect(mock.prices.asked).not.toContain('GET /v1/prices');
  });

  it('a price by lookup key that cannot be shown is not "no price"', async () => {
    const p = await plan();
    const price = soldAt(p.key);
    Object.assign(mock.state.prices.get(price.id) as object, { unit_amount: null });
    expect(await read(p.key)).toMatchObject({ today: null, todayProblem: 'not_readable' });
  });

  it('a line says all that is needed to judge it; the newest is first', async () => {
    const p = await plan();
    const first = await p.sell({ amountMinor: 900, currency: 'HUF', interval: 'year' });
    const second = await p.ready({ amountMinor: 1000, tax: 'inclusive' });
    const prices = await read(p.key);
    expect(prices.saleCurrency).toBe('HUF');
    expect(prices.lines).toEqual([
      {
        id: second.id,
        seller: { key: 'us', name: 'Vanyre Group LLC' },
        livemode: false,
        currency: 'EUR',
        amountMinor: 1000,
        interval: 'month',
        tax: 'inclusive',
        state: 'ready',
        createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
        usedFrom: null,
        usedUntil: null,
        tenantCount: 0,
        offers: 0,
        check: 'ok',
      },
      expect.objectContaining({
        id: first.id,
        currency: 'HUF',
        interval: 'year',
        state: 'in_use',
        usedFrom: first.usedFrom?.toISOString(),
        usedUntil: null,
        check: 'ok',
      }),
    ]);
  });

  it('states and checks: making, ready, in use, stopped; archived, differs, missing; the other mode is not asked about', async () => {
    const p = await plan();
    const making = await p.draft();
    const stopped = await p.sell();
    const inUse = await p.sell();
    const [archived, differs, missing] = [await p.ready(), await p.ready(), await p.ready()];
    const live = await p.sell({ livemode: true });
    changeAtStripe(archived, { active: false });
    changeAtStripe(differs, { unit_amount: 901 });
    mock.state.prices.delete(String(missing.stripePriceId));
    mock.prices.asked.length = 0;
    const prices = await read(p.key);
    const said = (line: PlanPrice) => {
      const { state, check } = lineIn(prices, line.id);
      return [state, check];
    };
    expect(said(making)).toEqual(['making', null]);
    expect(said(stopped)).toEqual(['stopped', 'ok']);
    expect(said(inUse)).toEqual(['in_use', 'ok']);
    expect(said(archived)).toEqual(['ready', 'archived']);
    expect(said(differs)).toEqual(['ready', 'differs']);
    expect(said(missing)).toEqual(['ready', 'missing']);
    expect(said(live)).toEqual(['in_use', null]);
    expect(lineIn(prices, live.id).livemode).toBe(true);
    expect(lineIn(prices, stopped.id).usedUntil).not.toBeNull();
    expect(mock.prices.asked).toHaveLength(5);
    // Only staff look here: no alert.
    expect(
      await sql(`select 1 from platform.alerts where params ->> 'planKey' = $1`, [p.key]),
    ).toEqual([]);
  });

  it('a Stripe that fails says nothing about a price, and the lines are listed', async () => {
    const p = await plan();
    soldAt(p.key);
    const line = await p.ready();
    mock.prices.fail('price.read');
    mock.prices.fail('price.list');
    const prices = await read(p.key);
    expect(prices).toMatchObject({ today: null, todayProblem: 'not_answered' });
    expect(lineIn(prices, line.id).check).toBe('not_answered');
  });

  it('a Stripe that is slow is not waited for longer than some seconds', async () => {
    const p = await plan();
    soldAt(p.key);
    const [slow, quick] = [await p.ready(), await p.ready()];
    const { retrieve } = stripeClient().prices;
    vi.spyOn(stripeClient().prices, 'retrieve').mockImplementation(((id: string, ...rest: []) =>
      id === slow.stripePriceId
        ? new Promise(() => {})
        : retrieve.call(stripeClient().prices, id, ...rest)) as never);
    vi.spyOn(stripeClient().prices, 'list').mockImplementation(
      (() => new Promise(() => {})) as never,
    );
    const began = Date.now();
    const prices = await read(p.key);
    expect(Date.now() - began).toBeLessThan(9_000);
    expect(prices.todayProblem).toBe('not_answered');
    expect(lineIn(prices, slow.id).check).toBe('not_answered');
    expect(lineIn(prices, quick.id).check).toBe('ok');
  }, 20_000);

  it('under the other key the lines of now are the other ones', async () => {
    const p = await plan();
    const test = await p.sell();
    const live = await p.sell({ livemode: true });
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_made_up');
    const prices = await read(p.key);
    expect(prices.mode).toEqual({ livemode: true, source: 'stripe' });
    expect(lineIn(prices, test.id).check).toBeNull();
    expect(lineIn(prices, live.id).check).not.toBeNull();
  });

  it('support reads; an unknown or malformed plan is refused; a read leaves no row in the log', async () => {
    const { key } = await plan();
    expect((await read(key, support)).key).toBe(key);
    expect(issuesOf(await call('plans.prices', { key: 'no-such-plan' }))).toEqual([
      { path: 'key', code: 'unknown_plan' },
    ]);
    expect(issuesOf(await call('plans.prices', { key: 'No Key' }))).toEqual([
      { path: 'key', code: 'invalid_key' },
    ]);
    expect(await logOf(key)).toEqual([]);
  });
});

describe('the version of the prices', () => {
  it('changes with the plan, a line that is made, finished, used and stopped; not by a read', async () => {
    const p = await plan();
    const seen = [await versionOf(p.key)];
    expect(await versionOf(p.key)).toBe(seen[0]);
    const line = await p.ready();
    seen.push(await versionOf(p.key));
    await p.use(line);
    seen.push(await versionOf(p.key));
    await p.stop(line);
    // Put back as it was: the same content has the same version, as for a plan.
    expect(await versionOf(p.key)).toBe(seen[1]);
    await p.draft();
    seen.push(await versionOf(p.key));
    await sql('update platform.plans set sort = 77 where key = $1', [p.key]);
    seen.push(await versionOf(p.key));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('is of the lines, in any order, and of nothing else of them', () => {
    const [a, b] = [
      { id: 'a', stripePriceId: null, inUse: false },
      { id: 'b', stripePriceId: 'price_b', inUse: true },
    ] as const;
    const version = pricesVersion('v', [a, b]);
    expect(pricesVersion('v', [b, { ...a, amountMinor: 5 } as typeof a])).toBe(version);
    for (const other of [
      pricesVersion('w', [a, b]),
      pricesVersion('v', [a]),
      pricesVersion('v', [{ ...a, stripePriceId: 'price_a' }, b]),
      pricesVersion('v', [a, { ...b, inUse: false }]),
    ]) {
      expect(other).not.toBe(version);
    }
  });
});

describe('plans.priceMake', () => {
  it('makes the price, puts nothing in use, and is in the log with the line in use before and after', async () => {
    const p = await plan();
    const old = await p.sell();
    const input = await toMake(p.key);
    mock.prices.asked.length = 0;
    const prices = answer(await call('plans.priceMake', input));
    expect(prices.version).not.toBe(input.expectedVersion);
    expect(lineIn(prices, input.id)).toMatchObject({ ...TERMS, state: 'ready', check: 'ok' });
    expect(await usedNow(p.key)).toEqual([old.id]);
    expect(mock.prices.asked.filter((r) => r.startsWith('POST'))).toEqual(['POST /v1/prices']);
    const made = [...mock.state.prices.values()].filter(
      (x) => x.metadata?.planPriceId === input.id,
    );
    expect(made).toMatchObject([{ unit_amount: 1200, currency: 'eur', tax_behavior: 'exclusive' }]);
    const beside = { lineId: old.id, amountMinor: 900, tax: 'exclusive' };
    expect(await logOf(p.key)).toEqual([
      {
        staff: owner.staffId,
        action: 'plans.priceMake',
        detail: {
          input: { ...input },
          requestId: expect.any(String),
          lineId: input.id,
          ...TERMS,
          livemode: false,
          before: beside,
          after: beside,
        },
      },
    ]);
  });

  it('the same again, by a colleague too: one line, one price, and a second row that says repeated', async () => {
    const { key } = await plan();
    const input = await toMake(key);
    const first = answer(await call('plans.priceMake', input));
    // The version the form was opened with is an old one by now.
    const again = answer(await call('plans.priceMake', input, colleague));
    expect(again).toEqual(first);
    expect(again.lines).toHaveLength(1);
    expect(mock.prices.asked.filter((r) => r === 'POST /v1/prices')).toHaveLength(1);
    const rows = await logOf(key);
    expect(rows.map((r) => [r.staff, r.action, r.detail.repeated])).toEqual([
      [owner.staffId, 'plans.priceMake', undefined],
      [colleague.staffId, 'plans.priceMake', true],
    ]);
  });

  it('an id in capitals is the same id', async () => {
    const { key } = await plan();
    const input = await toMake(key);
    answer(await call('plans.priceMake', input));
    const again = await call('plans.priceMake', { ...input, id: input.id.toUpperCase() });
    expect(answer(again).lines).toHaveLength(1);
  });

  it('cut short by Stripe: not_answered, the line is there without a row, and is finished later', async () => {
    const { key } = await plan();
    const input = await toMake(key);
    mock.prices.fail('price.make', 'after');
    expect(reasonOf(await call('plans.priceMake', input))).toEqual(CONFLICT('not_answered'));
    expect((await read(key)).lines).toMatchObject([{ id: input.id, state: 'making', check: null }]);
    expect(await logOf(key)).toEqual([]);
    // Somebody changed the plan since; "Finish" is not about the version.
    await sql(`update platform.plans set name = name || ' new' where key = $1`, [key]);
    const done = answer(await call('plans.priceMake', input, colleague));
    expect(done.lines).toMatchObject([{ id: input.id, state: 'ready', check: 'ok' }]);
    expect(
      [...mock.state.prices.values()].filter((x) => x.metadata?.planPriceId === input.id),
    ).toHaveLength(1);
    expect((await logOf(key)).map((r) => [r.staff, r.detail.repeated])).toEqual([
      [colleague.staffId, undefined],
    ]);
  });

  it('a price Stripe refuses is stripe_refused, so that nobody tries for ever', async () => {
    const { key } = await plan();
    const { StripeInvalidRequestError } = stripeClient().errors;
    vi.spyOn(stripeClient().prices, 'create').mockRejectedValue(
      new StripeInvalidRequestError({ message: 'Invalid currency', type: 'invalid_request_error' }),
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call('plans.priceMake', await toMake(key));
    expect(reasonOf(res)).toEqual(CONFLICT('stripe_refused'));
    expect(JSON.stringify(res.data)).not.toContain('Invalid currency');
    expect(log).toHaveBeenCalled();
    expect(await logOf(key)).toEqual([]);
  });

  it('a price Stripe has with another amount is price_differs, and has no row', async () => {
    const { key } = await plan();
    const input = await toMake(key);
    mock.prices.makeUnlike({ unit_amount: 1201 });
    expect(reasonOf(await call('plans.priceMake', input))).toEqual(CONFLICT('price_differs'));
    expect((await read(key)).lines).toMatchObject([{ state: 'making' }]);
    expect(await logOf(key)).toEqual([]);
  });

  it('the input is checked before anything is written or asked', async () => {
    const { key } = await plan();
    const input = await toMake(key);
    mock.prices.asked.length = 0;
    for (const [over, path, code] of [
      [{ key: 'No Key' }, 'key', 'invalid_key'],
      [{ key: 'no-such-plan' }, 'key', 'unknown_plan'],
      [{ id: 'x' }, 'id', 'invalid_id'],
      [{ currency: 'eur' }, 'currency', 'unknown_currency'],
      [{ currency: 'EURO' }, 'currency', 'unknown_currency'],
      [{ currency: 'ZZZ' }, 'currency', 'unknown_currency'],
      // Ours, but Stripe does not say what its amounts mean.
      [{ currency: 'IQD' }, 'currency', 'currency_not_supported'],
      [{ amountMinor: 0 }, 'amountMinor', 'out_of_range'],
      [{ amountMinor: -5 }, 'amountMinor', 'out_of_range'],
    ] as const) {
      const res = await call('plans.priceMake', { ...input, ...over });
      expect(issuesOf(res), JSON.stringify(over)).toEqual([{ path, code }]);
    }
    for (const over of [
      { amountMinor: 9.5 },
      { amountMinor: 2 ** 60 },
      { interval: 'week' },
      { tax: 'unspecified' },
      { expectedVersion: undefined },
    ]) {
      const res = await call('plans.priceMake', { ...input, ...over });
      expect(res.status, JSON.stringify(over)).toBe(400);
    }
    expect((await read(key)).lines).toEqual([]);
    expect(mock.prices.asked.filter((r) => r.startsWith('POST'))).toEqual([]);
    expect(await logOf(key)).toEqual([]);
  });

  it('an id that is there with other content, or of another plan, is price_exists', async () => {
    const [p, other] = [await plan(), await plan()];
    const line = await p.ready({ amountMinor: 1200 });
    const input = await toMake(p.key, { id: line.id, amountMinor: 1300 });
    await refused(() => call('plans.priceMake', input), p.key, 'price_exists');
    const there = await toMake(other.key, { id: line.id });
    await refused(() => call('plans.priceMake', there), other.key, 'price_exists');
  });

  it('two prices on one version, one after the other and at once: the second is stale, before Stripe is asked', async () => {
    const { key } = await plan();
    const [first, second] = [await toMake(key), await toMake(key, { amountMinor: 1300 })];
    answer(await call('plans.priceMake', first));
    await refused(() => call('plans.priceMake', second, colleague), key, 'stale');
    const both = [
      await toMake(key, { amountMinor: 1400 }),
      await toMake(key, { amountMinor: 1500 }),
    ];
    mock.prices.asked.length = 0;
    const answers = await Promise.all([
      call('plans.priceMake', both[0]),
      call('plans.priceMake', both[1], colleague),
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(reasonOf(answers.find((r) => r.status === 409) as AdminCallResult)).toEqual(
      CONFLICT('stale'),
    );
    expect(mock.prices.asked.filter((r) => r === 'POST /v1/prices')).toHaveLength(1);
    expect((await read(key)).lines).toHaveLength(2);
    expect(await logOf(key)).toHaveLength(2);
  });
});

describe('plans.priceAdopt', () => {
  it('takes today`s price over as the line in use, changes nothing at Stripe, and has its row', async () => {
    const p = await plan();
    const price = soldAt(p.key);
    const draft = await p.draft({ amountMinor: 1200 });
    const trial = await p.trial();
    const expectedVersion = await versionOf(p.key);
    const input = { key: p.key, seen: SEEN, expectedVersion };
    mock.prices.asked.length = 0;
    const prices = answer(await call('plans.priceAdopt', input));
    expect(mock.prices.asked.every((r) => r.startsWith('GET'))).toBe(true);
    const [lineId] = await usedNow(p.key);
    expect(prices.today).toBeNull();
    expect(prices.saleCurrency).toBe('EUR');
    expect(prices.lines).toHaveLength(2);
    expect(lineIn(prices, String(lineId))).toMatchObject({
      ...SEEN,
      state: 'in_use',
      check: 'ok',
      tenantCount: 1,
    });
    expect(lineIn(prices, draft.id).state).toBe('making');
    expect((await platformApi().tenant_held_price(trial, false))?.stripePriceId).toBe(price.id);
    expect(await logOf(p.key)).toEqual([
      {
        staff: owner.staffId,
        action: 'plans.priceAdopt',
        detail: {
          input: expect.objectContaining({ key: p.key, expectedVersion }),
          requestId: expect.any(String),
          lineId,
          ...SEEN,
          tax: 'exclusive',
          livemode: false,
          before: null,
          after: { lineId, amountMinor: 900, tax: 'exclusive' },
        },
      },
    ]);
  });

  it('each refusal leaves no line and no row', async () => {
    const { key } = await plan();
    const adopt = async (seen: object = SEEN, expectedVersion?: string) =>
      call('plans.priceAdopt', {
        key,
        seen,
        expectedVersion: expectedVersion ?? (await versionOf(key)),
      });
    await refused(() => adopt(), key, 'no_price');
    const price = soldAt(key, 900, 'unspecified');
    await refused(() => adopt(), key, 'tax_unspecified');
    Object.assign(mock.state.prices.get(price.id) as object, { tax_behavior: 'exclusive' });
    for (const seen of [
      { ...SEEN, amountMinor: 901 },
      { ...SEEN, currency: 'USD' },
      { ...SEEN, interval: 'year' },
    ]) {
      await refused(() => adopt(seen), key, 'seen_differs');
    }
    await refused(() => adopt(SEEN, 'of-before'), key, 'stale');
    const version = await versionOf(key);
    mock.prices.fail('price.list');
    await refused(() => adopt(SEEN, version), key, 'not_answered');
    expect(
      issuesOf(
        await call('plans.priceAdopt', { key: 'no-such-plan', seen: SEEN, expectedVersion: 'x' }),
      ),
    ).toEqual([{ path: 'key', code: 'unknown_plan' }]);
    answer(await adopt());
    // On the prices as they are now it is no longer a matter of who was first.
    await refused(() => adopt(), key, 'taken_over');
  });

  it('two takeovers on one version, one after the other and at once: the second is stale', async () => {
    for (const atOnce of [false, true]) {
      const { key } = await plan();
      soldAt(key);
      const input = { key, seen: SEEN, expectedVersion: await versionOf(key) };
      const first = call('plans.priceAdopt', input);
      if (!atOnce) await first;
      const answers = await Promise.all([first, call('plans.priceAdopt', input, colleague)]);
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(reasonOf(answers.find((r) => r.status === 409) as AdminCallResult)).toEqual(
        CONFLICT('stale'),
      );
      expect((await read(key)).lines).toHaveLength(1);
      expect(await logOf(key)).toHaveLength(1);
    }
  });
});

describe('plans.priceUse', () => {
  it('puts the line in use in place of the other, with both in the log; what is not in its place stays', async () => {
    const p = await plan();
    const old = await p.sell();
    const yearly = await p.sell({ interval: 'year', amountMinor: 9000 });
    const next = await p.ready({ amountMinor: 1200 });
    const expectedVersion = await versionOf(p.key);
    mock.prices.asked.length = 0;
    const prices = answer(await move('priceUse', next, p.key, expectedVersion));
    expect(lineIn(prices, next.id)).toMatchObject({ state: 'in_use', check: 'ok' });
    expect(lineIn(prices, old.id)).toMatchObject({ state: 'stopped' });
    expect(lineIn(prices, yearly.id)).toMatchObject({ state: 'in_use' });
    expect(mock.prices.asked.every((r) => r.startsWith('GET'))).toBe(true);
    expect(await logOf(p.key)).toEqual([
      {
        staff: owner.staffId,
        action: 'plans.priceUse',
        detail: {
          input: { key: p.key, id: next.id, expectedVersion },
          requestId: expect.any(String),
          lineId: next.id,
          ...TERMS,
          livemode: false,
          before: { lineId: old.id, amountMinor: 900, tax: 'exclusive' },
          after: { lineId: next.id, amountMinor: 1200, tax: 'exclusive' },
        },
      },
    ]);
  });

  it('a line in use already stays so, and the row says that nothing changed', async () => {
    const p = await plan();
    const line = await p.sell();
    const prices = answer(await move('priceUse', line, p.key, await versionOf(p.key)));
    expect(lineIn(prices, line.id).usedFrom).toBe(line.usedFrom?.toISOString());
    const beside = { lineId: line.id, amountMinor: 900, tax: 'exclusive' };
    expect((await logOf(p.key)).map((r) => r.detail)).toMatchObject([
      { before: beside, after: beside, changed: false },
    ]);
  });

  it('a plan without any price: at once', async () => {
    const p = await plan();
    const line = await p.ready();
    const prices = answer(await move('priceUse', line, p.key, await versionOf(p.key)));
    expect(lineIn(prices, line.id).state).toBe('in_use');
    expect((await logOf(p.key)).map((r) => r.detail.before)).toEqual([null]);
  });

  it.each(['exclusive', 'unspecified'])(
    'a plan sold by its lookup key, tax %s: take_over_first, and after the takeover it goes through',
    async (tax) => {
      const p = await plan();
      const price = soldAt(p.key, 900, tax);
      const next = await p.ready({ amountMinor: 1200 });
      // One of live mode that was in use is no takeover in this one.
      await p.sell({ livemode: true });
      const version = await versionOf(p.key);
      await refused(() => move('priceUse', next, p.key, version), p.key, 'take_over_first');
      if (tax === 'unspecified') {
        const input = { key: p.key, seen: SEEN, expectedVersion: version };
        await refused(() => call('plans.priceAdopt', input), p.key, 'tax_unspecified');
        // As staff set it at Stripe.
        Object.assign(mock.state.prices.get(price.id) as object, { tax_behavior: 'exclusive' });
      }
      const taken = answer(
        await call('plans.priceAdopt', { key: p.key, seen: SEEN, expectedVersion: version }),
      );
      const prices = answer(await move('priceUse', next, p.key, taken.version));
      expect(lineIn(prices, next.id).state).toBe('in_use');
    },
  );

  it('Stripe does not say whether the plan is sold by its lookup key: not_answered', async () => {
    const p = await plan();
    const line = await p.ready();
    const version = await versionOf(p.key);
    mock.prices.fail('price.list');
    await refused(() => move('priceUse', line, p.key, version), p.key, 'not_answered');
  });

  it('a line that was archived, changed or removed at Stripe, or is not answered for, is refused; the old one stays', async () => {
    const p = await plan();
    const old = await p.sell();
    for (const [fields, reason] of [
      [{ active: false }, 'price_differs'],
      [{ unit_amount: 1201 }, 'price_differs'],
      [{ tax_behavior: 'inclusive' }, 'price_differs'],
      [null, 'price_differs'],
      [undefined, 'not_answered'],
    ] as const) {
      const next = await p.ready({ amountMinor: 1200 });
      const version = await versionOf(p.key);
      if (fields) changeAtStripe(next, fields);
      else if (fields === null) mock.state.prices.delete(String(next.stripePriceId));
      else mock.prices.fail('price.read');
      await refused(() => move('priceUse', next, p.key, version), p.key, reason);
      expect(await usedNow(p.key)).toEqual([old.id]);
    }
  });

  it('not_ready, other_mode, unknown lines', async () => {
    const p = await plan();
    const draft = await p.draft();
    const live = await p.ready({ livemode: true });
    const elsewhere = await (await plan()).ready();
    const version = await versionOf(p.key);
    mock.prices.asked.length = 0;
    await refused(() => move('priceUse', draft, p.key, version), p.key, 'not_ready');
    await refused(() => move('priceUse', live, p.key, version), p.key, 'other_mode');
    for (const name of ['priceUse', 'priceStop'] as const) {
      for (const [id, code] of [
        [elsewhere.id, 'unknown_price'],
        [newId(), 'unknown_price'],
        ['x', 'invalid_id'],
      ] as const) {
        expect(issuesOf(await move(name, { id }, p.key, version))).toEqual([{ path: 'id', code }]);
      }
      expect(issuesOf(await move(name, draft, 'no-such-plan', version))).toEqual([
        { path: 'key', code: 'unknown_plan' },
      ]);
    }
    expect(mock.prices.asked).toEqual([]);
  });

  it('two on one version, one after the other and at once: the second is stale and the first stays', async () => {
    for (const atOnce of [false, true]) {
      const p = await plan();
      const [one, two] = [await p.ready(), await p.ready({ amountMinor: 1200 })];
      const version = await versionOf(p.key);
      const first = move('priceUse', one, p.key, version);
      if (!atOnce) await first;
      const answers = await Promise.all([first, move('priceUse', two, p.key, version, colleague)]);
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(reasonOf(answers.find((r) => r.status === 409) as AdminCallResult)).toEqual(
        CONFLICT('stale'),
      );
      expect(await usedNow(p.key)).toEqual([answers[0].status === 200 ? one.id : two.id]);
      expect(await logOf(p.key)).toHaveLength(1);
    }
  });

  it('holds no lock on the plan while Stripe is asked', async () => {
    const p = await plan();
    const line = await p.ready();
    const version = await versionOf(p.key);
    const { retrieve } = stripeClient().prices;
    let asked = 0;
    vi.spyOn(stripeClient().prices, 'retrieve').mockImplementation((async (...args: [string]) => {
      // Throws when anybody holds the row.
      await sql('select 1 from platform.plans where key = $1 for update nowait', [p.key]);
      asked += 1;
      return retrieve.apply(stripeClient().prices, args);
    }) as never);
    answer(await move('priceUse', line, p.key, version));
    expect(asked).toBeGreaterThan(0);
  });
});

describe('plans.priceStop', () => {
  it('takes the line out of use and puts none in, also while Stripe does not answer', async () => {
    const p = await plan();
    const line = await p.sell();
    await p.ready();
    const version = await versionOf(p.key);
    mock.prices.fail('price.read', 'before', 2);
    const prices = answer(await move('priceStop', line, p.key, version));
    expect(lineIn(prices, line.id)).toMatchObject({ state: 'stopped', check: 'not_answered' });
    expect(await usedNow(p.key)).toEqual([]);
    expect(await logOf(p.key)).toMatchObject([
      {
        action: 'plans.priceStop',
        detail: {
          lineId: line.id,
          amountMinor: 900,
          currency: 'EUR',
          interval: 'month',
          tax: 'exclusive',
          livemode: false,
          before: { lineId: line.id, amountMinor: 900, tax: 'exclusive' },
          after: null,
        },
      },
    ]);
  });

  it('one that was never used stays ready, and the row says that nothing changed', async () => {
    const p = await plan();
    const used = await p.sell();
    const line = await p.ready({ amountMinor: 1200 });
    const prices = answer(await move('priceStop', line, p.key, await versionOf(p.key)));
    expect(lineIn(prices, line.id).state).toBe('ready');
    expect(await usedNow(p.key)).toEqual([used.id]);
    const beside = { lineId: used.id, amountMinor: 900, tax: 'exclusive' };
    expect((await logOf(p.key)).map((r) => r.detail)).toMatchObject([
      { lineId: line.id, before: beside, after: beside, changed: false },
    ]);
  });

  it('a line of the other mode is only read; two on one version: the second is stale', async () => {
    const p = await plan();
    const live = await p.sell({ livemode: true });
    const [monthly, yearly] = [await p.sell(), await p.sell({ interval: 'year' })];
    const version = await versionOf(p.key);
    await refused(() => move('priceStop', live, p.key, version), p.key, 'other_mode');
    answer(await move('priceStop', monthly, p.key, version));
    await refused(() => move('priceStop', yearly, p.key, version, colleague), p.key, 'stale');
  });
});

describe('every write', () => {
  /** The four writes on a plan where each of them could go through, with one version. */
  async function four(name: string) {
    const p = await plan();
    const line = name === 'priceStop' ? await p.sell() : await p.ready();
    if (name === 'priceAdopt') soldAt(p.key);
    const expectedVersion = await versionOf(p.key);
    const more = {
      priceMake: { id: newId(), ...TERMS },
      priceAdopt: { seen: SEEN },
      priceUse: { id: line.id },
      priceStop: { id: line.id },
    }[name];
    return { key: p.key, input: { key: p.key, ...more, expectedVersion } };
  }

  describe.each(['priceMake', 'priceAdopt', 'priceUse', 'priceStop'])('%s', (name) => {
    it('the plan is changed while it waits for the lock: stale', async () => {
      const { key, input } = await four(name);
      const res = await whileHeld(key, () => call(`plans.${name}`, input));
      expect(reasonOf(res)).toEqual(CONFLICT('stale'));
      expect(await logOf(key)).toEqual([]);
      expect(await usedNow(key)).toHaveLength(name === 'priceStop' ? 1 : 0);
    });

    it('support is refused, and nothing is asked of Stripe', async () => {
      const { key, input } = await four(name);
      mock.prices.asked.length = 0;
      const res = await call(`plans.${name}`, input, support);
      expect([res.status, (res.data as { code: string }).code]).toEqual([403, 'FORBIDDEN']);
      expect(mock.prices.asked).toEqual([]);
      expect(await logOf(key)).toEqual([]);
    });

    it('a hosted server without a key: payments_not_set_up, and the lines are still listed', async () => {
      const { key, input } = await four(name);
      vi.stubEnv('APP_ENV', 'staging');
      await refused(() => call(`plans.${name}`, input), key, 'payments_not_set_up');
      const prices = await read(key);
      expect(prices).toMatchObject({ mode: null, today: null, todayProblem: null });
      expect(prices.lines).toMatchObject([{ check: null }]);
    });

    it('a row that cannot be written takes the change with it', async () => {
      const { key, input } = await four(name);
      const broken = staffApp({
        audit: async (entry, conn) => {
          await staffAudit(entry, conn);
          throw new Error('the log is not there');
        },
        reportError: () => undefined,
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await broken.call(`plans.${name}`, input, owner.cookie);
      expect(res.status).toBe(500);
      expect(await logOf(key)).toEqual([]);
      const { lines } = await read(key);
      expect(lines.filter((l) => l.state === 'in_use')).toHaveLength(name === 'priceStop' ? 1 : 0);
      // The line that was being made is the trace of the try, and is not finished.
      if (name === 'priceMake') expect(lines[0]).toMatchObject({ state: 'making' });
      else expect(lines).toHaveLength(1);
    });
  });
});

describe('the offers of a price', () => {
  const made: string[] = [];
  afterAll(() => removeOffers(made));

  it('each offer once, by the version that is offered; no draft, none that ended, no other price', async () => {
    const p = await plan();
    const [used, own] = [await p.sell(), await p.ready({ amountMinor: 500 })];
    const save = async (over: Record<string, unknown>): Promise<TrialOffer> => {
      const input = {
        scope: 'campaign',
        code: testKey('sells'),
        planKey: p.key,
        days: 14,
        cardRequired: true,
        ...over,
      };
      const res = await call('trials.offers.save', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const offer = res.data as TrialOffer;
      made.push(offer.id);
      return offer;
    };
    const counts = async () => {
      const prices = await read(p.key);
      return [lineIn(prices, own.id).offers, lineIn(prices, used.id).offers];
    };
    await save({});
    await save({ priceId: own.id, status: 'draft' });
    expect(await counts()).toEqual([0, 0]);
    const first = await save({ priceId: own.id });
    const second = await save({ priceId: own.id });
    const { version } = await read(p.key);
    expect(await counts()).toEqual([2, 0]);
    // Another version of an offer that names it is no second offer.
    const longer = await save({ id: first.id, code: first.code, days: 30, priceId: own.id });
    expect(await counts()).toEqual([2, 0]);
    // Its earlier versions name the old price for good, and sell to nobody new.
    await save({ id: longer.id, code: first.code, days: 30, priceId: used.id });
    expect(await counts()).toEqual([1, 1]);
    expect((await call('trials.offers.end', { id: second.id })).status).toBe(200);
    expect(await counts()).toEqual([0, 1]);
    // An offer is no change of the prices: what staff decided on them still holds.
    expect(await versionOf(p.key)).toBe(version);
  });
});

describe('the companies of a price', () => {
  const subscribe = (tenantId: string, status = 'active') =>
    sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
       values ($1::uuid, 'pr', $2::uuid, $3, $4, 1)`,
      [newId(), tenantId, `sub_${newId()}`, status],
    );
  const note = (tenantId: string, line: PlanPrice) =>
    platformApi().tenant_price_note(tenantId, line.id);
  /** A company of the plan that pays; with `line` its price is noted. */
  async function payer(p: LinedPlan, line?: PlanPrice, status = 'active'): Promise<string> {
    const tenantId = await p.trial();
    await subscribe(tenantId, status);
    if (line) await note(tenantId, line);
    return tenantId;
  }

  it('noted payers, unnoted ones, trials that hold it; nobody who left, stopped or is closed', async () => {
    const [p, other] = [await plan(), await plan()];
    const line = await p.sell();
    const foreign = await other.sell();
    await payer(p, line);
    await payer(p, line, 'past_due');
    await payer(p);
    // Noted for the plan it was on before: on this one nobody can say its price yet.
    await payer(p, foreign);
    await p.trial(line);
    // A trial without a stored price is on none: no payer, so not `unnoted` either.
    await p.trial();
    // It held the price from its signup, paid, and is noted: once, not twice.
    const paid = await p.trial(line);
    await subscribe(paid);
    await note(paid, line);
    // Left: to another plan, by the end of the subscription, closed.
    const moved = [await payer(p, line), await p.trial(line), await payer(p)];
    await sql('update platform.tenants set plan_key = $2 where id = any($1::uuid[])', [
      moved,
      other.key,
    ]);
    const ended = await p.trial(line);
    await subscribe(ended, 'canceled');
    await note(ended, line);
    const closed = [await p.trial(line), await payer(p)];
    await sql(`update platform.tenants set status = 'closed' where id = any($1::uuid[])`, [closed]);

    const prices = await read(p.key);
    expect(lineIn(prices, line.id).tenantCount).toBe(4);
    expect(prices.unnoted).toBe(2);
    // Who came here pays by a note of the plan they left, or by none.
    const there = await read(other.key);
    expect(lineIn(there, foreign.id).tenantCount).toBe(0);
    expect(there.unnoted).toBe(2);

    // They keep their price when another one is put in use, and the page says how many.
    const next = await p.sell({ amountMinor: 1200 });
    await p.trial(next);
    const after = await read(p.key);
    expect(lineIn(after, line.id)).toMatchObject({ state: 'stopped', tenantCount: 4 });
    expect(lineIn(after, next.id).tenantCount).toBe(1);
  }, 60_000);

  it('a price given by staff (TOF3S06): of whoever pays nothing yet, also a former customer; a payer stays on its own', async () => {
    const p = await plan();
    const line = await p.sell();
    const own = await p.ready({ amountMinor: 500 });
    const give = (tenantId: string, subscription: string | null = null) =>
      sql(
        `insert into platform.tenant_prices
           (id, tenant_id, price_id, stripe_subscription_id, reason, given_by)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'Given in a test', $1::uuid)`,
        [newId(), tenantId, own.id, subscription],
      );
    await give(await p.trial(line));
    // Without a price of its signup, and one that left.
    await give(await p.trial());
    const left = await p.trial(line);
    await subscribe(left, 'canceled');
    await give(left);
    const paying = await payer(p, line);
    const [sub] = await sql<{ id: string }>(
      'select stripe_subscription_id as id from auth.subscription where reference_id = $1::uuid',
      [paying],
    );
    await give(paying, sub?.id);
    const prices = await read(p.key);
    expect(lineIn(prices, own.id).tenantCount).toBe(3);
    expect(lineIn(prices, line.id).tenantCount).toBe(1);
    expect(prices.unnoted).toBe(0);
  });

  it('the price of an offer (TOF3S04, S09): of whoever went on with it, in its trial or after its plan, whatever its signup stored', async () => {
    const p = await plan();
    const line = await p.sell();
    const own = await p.ready({ amountMinor: 500 });
    const offer = newId();
    await sql(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, price_id, created_by)
       values ($1::uuid, 'campaign', $2, $3, null, false, $4::uuid, $1::uuid)`,
      [offer, testKey('goes-on'), p.key, own.id],
    );
    const goesOn = (tenantId: string, left: string[] | null) =>
      sql(
        `insert into platform.tenant_billing
           (tenant_id, trial_offer_id, offer_taken_at, left_subscriptions)
         values ($1::uuid, $2::uuid, now(), $3::text[])
         on conflict (tenant_id) do update
           set trial_offer_id = excluded.trial_offer_id, offer_taken_at = excluded.offer_taken_at,
               left_subscriptions = excluded.left_subscriptions`,
        [tenantId, offer, left],
      );
    try {
      for (const signup of [undefined, line]) {
        await goesOn(await p.trial(signup), null);
        const left = await p.trial(signup);
        await subscribe(left, 'canceled');
        const [sub] = await sql<{ id: string }>(
          'select id::text as id from auth.subscription where reference_id = $1::uuid',
          [left],
        );
        await goesOn(left, [String(sub?.id)]);
      }
      const prices = await read(p.key);
      expect(lineIn(prices, own.id).tenantCount).toBe(4);
      expect(lineIn(prices, line.id).tenantCount).toBe(0);
    } finally {
      await removeOffers([offer]);
    }
  });

  it('each line has its own, also one of the other mode', async () => {
    const p = await plan();
    const [test, live] = [await p.sell(), await p.sell({ livemode: true })];
    await p.trial(live);
    await p.trial(test);
    await payer(p, live);
    const prices = await read(p.key);
    expect(lineIn(prices, test.id).tenantCount).toBe(1);
    expect(lineIn(prices, live.id).tenantCount).toBe(2);
  });
});
