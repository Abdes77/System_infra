// Making a price: our line and the price at Stripe (TOF2S03b; Q42.204, Q42.205; O6 of
// docs/design/part-43.md 10.2), on the real functions of migration 4220 and the stand-in of
// tools/stripe-mock. What is proved is a count: wherever a try stopped, one line and one Stripe price.
import { type AuthDb, authDb } from '@erp/db';
import type { StripeClient } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adoptPrice, makePrice, type PriceToMake } from '../../src/prices/index.ts';
import {
  crowd,
  DIED,
  dying,
  linesOf,
  refused,
  STAFF,
  type Stand,
  stand,
  stripePricesOf,
  toMake,
  writer,
} from './support.ts';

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
  expect(at.within.splice(0), 'no transaction is open while Stripe is asked').toEqual([]);
});
afterAll(async () => {
  await at.close();
  vi.resetModules();
});

const make = (price: PriceToMake, by = writer().by) => makePrice(at.db, at.stripe, price, by);
const asked = (request: string) => at.mock.prices.asked.filter((r) => r === request).length;
/** As if a day had passed at Stripe. */
const forgetKeys = () => at.mock.state.idempotency.clear();
const use = (id: string) => at.db.query('select platform_api.plan_price_use($1::uuid)', [id]);

/** One line of the plan, finished, and one Stripe price, which is the line's. */
async function expectOne(price: PriceToMake): Promise<void> {
  const made = stripePricesOf(at.mock, price.id);
  expect(made).toHaveLength(1);
  expect(await linesOf(price.planKey)).toEqual([
    { id: price.id, stripe_price_id: made[0]?.id, in_use: false, created_by: STAFF },
  ]);
}

describe('a price that is made', () => {
  it('is a line that is ready and not in use, and a Stripe price that says the same', async () => {
    const price = toMake(await at.plan());
    const { by, told } = writer();
    const line = await make(price, by);
    expect(line).toEqual({
      ...price,
      seller: 'us',
      sellerName: 'Vanyre Group LLC',
      livemode: false,
      stripePriceId: expect.stringMatching(/^price_/),
      inUse: false,
      usedFrom: null,
    });
    expect(told).toEqual([{ line, repeated: false }]);
    await expectOne(price);
    const [stripePrice] = stripePricesOf(at.mock, price.id);
    expect(stripePrice).toMatchObject({
      currency: 'eur',
      unit_amount: 900,
      tax_behavior: 'exclusive',
      product: `erp_plan_${price.planKey}`,
      lookup_key: null,
      metadata: { planPriceId: price.id },
      recurring: { interval: 'month', interval_count: 1 },
    });
    expect((await at.stripe.products.retrieve(`erp_plan_${price.planKey}`)).name).toBe(
      `Plan ${price.planKey}`,
    );
    expect(at.mock.state.idempotency.has(`price:${price.id}`)).toBe(true);
  });

  it('is sold by the one active seller of the database, never by one named in the code', async () => {
    const price = toMake(await at.plan());
    // All on one connection in a transaction that is undone: no other test sees the other seller.
    const undone = new Error('undone');
    const done = authDb('migrator').transaction(async (tx) => {
      await tx.query(`update platform.sellers set active = false`);
      await tx.query(
        `insert into platform.sellers (key, name, country) values ('next', 'Next GmbH', 'DE')`,
      );
      const db: AuthDb = {
        query: (text, params) => tx.query(text, params),
        transaction: (fn) => fn(tx),
      };
      const line = await makePrice(db, at.stripe, price, writer().by);
      expect([line.seller, line.sellerName]).toEqual(['next', 'Next GmbH']);
      // With two active ones there is no choosing: nothing is written for a new price.
      await tx.query(`update platform.sellers set active = true`);
      const second = toMake(price.planKey, { amountMinor: 1200 });
      await expect(makePrice(db, at.stripe, second, writer().by)).rejects.toThrow(
        'not exactly one active seller',
      );
      // A line that is there keeps its seller, and is finished or answered all the same.
      expect((await makePrice(db, at.stripe, price, writer().by)).seller).toBe('next');
      throw undone;
    });
    await expect(done).rejects.toBe(undone);
    expect(await linesOf(price.planKey)).toEqual([]);
  });

  it('a second one of the plan is on the same product; two plans never share one', async () => {
    const [one, other] = [await at.plan(), await at.plan()];
    const prices = [
      toMake(one),
      toMake(one, { amountMinor: 9000, interval: 'year', tax: 'inclusive' }),
      toMake(other),
    ];
    for (const price of prices) await make(price);
    expect(prices.map((p) => stripePricesOf(at.mock, p.id)[0]?.product)).toEqual([
      `erp_plan_${one}`,
      `erp_plan_${one}`,
      `erp_plan_${other}`,
    ]);
    expect(asked('POST /v1/products')).toBe(2);
  });

  it('the next one is on the product of the newest line, also after a takeover', async () => {
    const key = await at.plan({});
    const sold = [...at.mock.state.prices.values()].find((p) => p.lookup_key === key);
    const seen = { amountMinor: 900, currency: 'EUR', interval: 'month' } as const;
    await adoptPrice(at.db, at.stripe, key, seen, writer().by);
    const next = toMake(key, { amountMinor: 1200 });
    await make(next);
    expect(stripePricesOf(at.mock, next.id)[0]?.product).toBe(sold?.product);
    expect(asked('POST /v1/products')).toBe(0);
  });

  it('amounts go to Stripe in its own units; what has no exact form there is refused before a line', async () => {
    const key = await at.plan();
    for (const [currency, amountMinor, atStripe] of [
      ['HUF', 3500, 350_000],
      ['JPY', 1500, 1500],
      ['KWD', 2500, 2500],
    ] as const) {
      const price = toMake(key, { currency, amountMinor });
      expect((await make(price)).amountMinor).toBe(amountMinor);
      expect(stripePricesOf(at.mock, price.id)[0]?.unit_amount).toBe(atStripe);
    }
    const lines = await linesOf(key);
    await refused(make(toMake(key, { currency: 'SYP' })), 'currency_not_supported');
    const tooLarge = toMake(key, { currency: 'HUF', amountMinor: Number.MAX_SAFE_INTEGER });
    await refused(make(tooLarge), 'currency_not_supported');
    expect(await linesOf(key)).toEqual(lines);
  });
});

/** Where the first try stops. The second argument says whether the plan's product is there by then. */
const STOPS: [string, boolean, (price: PriceToMake) => Promise<unknown>][] = [
  ['the line', false, (p) => makePrice(dying(at.db, 1, 'after'), at.stripe, p, { staffId: STAFF })],
  [
    'the product, its answer lost',
    true,
    (p) => {
      at.mock.prices.fail('product.make', 'after');
      return make(p);
    },
  ],
  [
    'the product, the price refused',
    true,
    (p) => {
      at.mock.prices.fail('price.make', 'before');
      return make(p);
    },
  ],
  [
    'the Stripe price, its answer lost',
    true,
    (p) => {
      at.mock.prices.fail('price.make', 'after');
      return make(p);
    },
  ],
  [
    'the comparison, before the line is ready',
    true,
    (p) => makePrice(dying(at.db, 2, 'before'), at.stripe, p, { staffId: STAFF }),
  ],
  [
    'the Stripe id, in its transaction',
    true,
    (p) =>
      make(p, {
        staffId: STAFF,
        written: async () => {
          throw new Error(DIED);
        },
      }),
  ],
];

describe('stopped after a part and called again (Q42.204)', () => {
  describe.each(STOPS)('after %s', (_name, hasProduct, stop) => {
    it.each(['known', 'forgotten, and more than one page of prices on the product'])(
      'one line, one product, one Stripe price: the key is %s',
      async (key) => {
        const price = toMake(await at.plan());
        const product = `erp_plan_${price.planKey}`;
        await expect(stop(price)).rejects.toThrow();
        expect(await linesOf(price.planKey)).toMatchObject([
          { id: price.id, stripe_price_id: null },
        ]);
        await expect(use(price.id)).rejects.toThrow('PRICE_NOT_READY');
        if (key !== 'known') {
          if (hasProduct) crowd(at.mock, product);
          forgetKeys();
        }
        const { by, told } = writer();
        const line = await make(price, by);
        expect(told).toEqual([{ line, repeated: false }]);
        await expectOne(price);
        expect(asked('POST /v1/products')).toBe(1);
        expect(stripePricesOf(at.mock, price.id)[0]?.product).toBe(product);
      },
    );
  });

  it('after everything, its answer lost: the finished line, told as repeated, without a request', async () => {
    const price = toMake(await at.plan());
    const dead = makePrice(dying(at.db, 2, 'after'), at.stripe, price, { staffId: STAFF });
    await expect(dead).rejects.toThrow(DIED);
    at.mock.prices.asked.length = 0;
    const { by, told } = writer();
    const line = await make(price, by);
    expect(told).toEqual([{ line, repeated: true }]);
    expect(at.mock.prices.asked).toEqual([]);
    await expectOne(price);
  });

  it.each(['known', 'forgotten'])(
    'a draft whose answer was lost, then a takeover with another product, then again: one, with the key %s',
    async (key) => {
      const planKey = await at.plan({});
      const draft = toMake(planKey, { amountMinor: 1200 });
      at.mock.prices.fail('price.make', 'after');
      await expect(make(draft)).rejects.toThrow();
      const seen = { amountMinor: 900, currency: 'EUR', interval: 'month' } as const;
      const first = await adoptPrice(at.db, at.stripe, planKey, seen, writer().by);
      if (key === 'forgotten') forgetKeys();
      const line = await make(draft);
      const made = stripePricesOf(at.mock, draft.id);
      expect(made).toHaveLength(1);
      expect(line.stripePriceId).toBe(made[0]?.id);
      expect(made[0]?.product).toBe(`erp_plan_${planKey}`);
      expect(asked('POST /v1/prices')).toBe(1);
      expect(await linesOf(planKey)).toEqual([
        { id: draft.id, stripe_price_id: made[0]?.id, in_use: false, created_by: STAFF },
        { id: first.id, stripe_price_id: first.stripePriceId, in_use: true, created_by: null },
      ]);
    },
  );

  it('a draft made on the product of an older line is found after the newest line has another', async () => {
    const planKey = await at.plan({});
    const seen = { amountMinor: 900, currency: 'EUR', interval: 'month' } as const;
    await adoptPrice(at.db, at.stripe, planKey, seen, writer().by);
    const draft = toMake(planKey, { amountMinor: 1200 });
    at.mock.prices.fail('price.make', 'after');
    await expect(make(draft)).rejects.toThrow();
    const newest = toMake(planKey, { amountMinor: 1500 });
    await make(newest);
    const moved = stripePricesOf(at.mock, newest.id)[0] as { product: string };
    moved.product = (await at.stripe.products.create({ name: 'Another product' })).id;
    forgetKeys();
    await make(draft);
    expect(stripePricesOf(at.mock, draft.id)).toHaveLength(1);
  });

  it('a failure while it looks for the price made before is thrown, and no price is made', async () => {
    const price = toMake(await at.plan());
    at.mock.prices.fail('price.make', 'after');
    await expect(make(price)).rejects.toThrow();
    forgetKeys();
    at.mock.prices.fail('price.list');
    await expect(make(price)).rejects.toThrow();
    expect(asked('POST /v1/prices')).toBe(1);
    await make(price);
    await expectOne(price);
  });
});

describe('twice and at once', () => {
  it('O6: one function makes a new price, and doing it twice makes one', async () => {
    const price = toMake(await at.plan());
    const { by, told } = writer();
    const first = await make(price, by);
    expect(await make(price, by)).toEqual(first);
    expect(told.map((t) => t.repeated)).toEqual([false, true]);
    await expectOne(price);
  });

  it('O6: ten at once with one id make one line and one Stripe price, and answer the same', async () => {
    const price = toMake(await at.plan());
    const { by, told } = writer();
    const lines = await Promise.all(Array.from({ length: 10 }, () => make(price, by)));
    for (const line of lines) expect(line).toEqual(lines[0]);
    expect(told.map((t) => t.repeated).sort()).toEqual([false, ...Array(9).fill(true)]);
    await expectOne(price);
  });

  it('one that had looked before a takeover and asks for its price after it makes no second one', async () => {
    const planKey = await at.plan({});
    const draft = toMake(planKey, { amountMinor: 1200 });
    const seen = { amountMinor: 900, currency: 'EUR', interval: 'month' } as const;
    const prices: StripeClient['prices'] = Object.create(at.stripe.prices, {
      create: {
        // Between its look and its request the plan is taken over and another request ends the draft.
        value: async (...args: Parameters<StripeClient['prices']['create']>) => {
          await adoptPrice(at.db, at.stripe, planKey, seen, writer().by);
          await make(draft);
          return at.stripe.prices.create(...args);
        },
      },
    });
    const slow: StripeClient = Object.create(at.stripe, { prices: { value: prices } });
    // The same key with another product: Stripe refuses it.
    await expect(makePrice(at.db, slow, draft, writer().by)).rejects.toMatchObject({
      type: 'StripeIdempotencyError',
    });
    const made = stripePricesOf(at.mock, draft.id);
    expect(made).toHaveLength(1);
    expect((await make(draft)).stripePriceId).toBe(made[0]?.id);
  });

  it('two prices of a new plan at once share its product', async () => {
    const key = await at.plan();
    const prices = [toMake(key), toMake(key, { interval: 'year', amountMinor: 9000 })];
    await Promise.all(prices.map((p) => make(p)));
    const products = prices.map((p) => stripePricesOf(at.mock, p.id).map((s) => s.product));
    expect(products).toEqual([[`erp_plan_${key}`], [`erp_plan_${key}`]]);
  });

  it('a colleague finishes it; who began it stays', async () => {
    const price = toMake(await at.plan());
    at.mock.prices.fail('price.make', 'after');
    await expect(make(price)).rejects.toThrow();
    await make(price, { staffId: crypto.randomUUID() });
    await expectOne(price);
  });
});

describe('what is refused', () => {
  it('the same id with other content: price_exists', async () => {
    const price = toMake(await at.plan());
    await make(price);
    const others: Partial<PriceToMake>[] = [
      { planKey: await at.plan() },
      { currency: 'USD' },
      { amountMinor: 901 },
      { interval: 'year' },
      { tax: 'inclusive' },
    ];
    for (const other of others) await refused(make({ ...price, ...other }), 'price_exists');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_made_up');
    await refused(make(price), 'price_exists');
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    await expectOne(price);
  });

  it('a plan that is not there, and a server without a key; neither asks Stripe', async () => {
    await refused(make(toMake('no-such-plan')), 'unknown_plan');
    const price = toMake(await at.plan());
    vi.stubEnv('APP_ENV', 'production');
    await refused(make(price), 'payments_not_set_up');
    expect(await linesOf(price.planKey)).toEqual([]);
    expect(at.mock.prices.asked).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['amount', { unit_amount: 901 }],
    ['currency', { currency: 'usd' }],
    ['interval', { recurring: { interval: 'year' } }],
    ['tax', { tax_behavior: 'inclusive' }],
    ['second currency', { currency_options: { usd: { unit_amount: 1100 } } }],
  ])(
    'a Stripe price with another %s: price_differs, never usable, never made again (Q42.205)',
    async (_what, fields) => {
      const price = toMake(await at.plan());
      const { by, told } = writer();
      at.mock.prices.makeUnlike(fields);
      await refused(make(price, by), 'price_differs');
      // Again, with the key known and forgotten: it is found, and still another one.
      await refused(make(price, by), 'price_differs');
      forgetKeys();
      await refused(make(price, by), 'price_differs');
      expect(asked('POST /v1/prices')).toBe(1);
      expect(told).toEqual([]);
      expect(await linesOf(price.planKey)).toMatchObject([{ stripe_price_id: null }]);
      await expect(use(price.id)).rejects.toThrow('PRICE_NOT_READY');
    },
  );

  it('an answer with another amount than Stripe has: price_differs; the next try reads it', async () => {
    const price = toMake(await at.plan());
    at.mock.prices.answerAmount(901);
    await refused(make(price), 'price_differs');
    await expect(use(price.id)).rejects.toThrow('PRICE_NOT_READY');
    await make(price);
    await expectOne(price);
  });

  it('a price that was archived before the line was ready is found, and not made a second time', async () => {
    const price = toMake(await at.plan());
    at.mock.prices.fail('price.make', 'after');
    await expect(make(price)).rejects.toThrow();
    const [made] = stripePricesOf(at.mock, price.id);
    await at.stripe.prices.update(made?.id as string, { active: false });
    forgetKeys();
    await refused(make(price), 'price_differs');
    expect(stripePricesOf(at.mock, price.id)).toHaveLength(1);
    expect(await linesOf(price.planKey)).toMatchObject([{ stripe_price_id: null }]);
  });
});
