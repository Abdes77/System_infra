// The stand-in's products and prices made through the API (TOF2S03a, ../prices.mjs), through the
// product's own Stripe client: made once per idempotency key, listed page by page, archived; and the
// failures and wrong answers a test can order.
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

let mock: Awaited<ReturnType<typeof startStripeMock>>;
let stripe: Stripe;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});

const product = async (id?: string) =>
  (await stripe.products.create({ name: 'Plan', ...(id ? { id } : {}) })).id;
const params = (
  of: string,
  more: Partial<Stripe.PriceCreateParams> = {},
): Stripe.PriceCreateParams => ({
  currency: 'eur',
  product: of,
  unit_amount: 900,
  recurring: { interval: 'month' },
  ...more,
});
const pricesOf = async (id: string) => {
  const found: Stripe.Price[] = [];
  for await (const price of stripe.prices.list({ product: id, limit: 100 })) found.push(price);
  return found;
};

describe('products', () => {
  it('are made, with an id of the caller or one of its own, and read', async () => {
    const made = await stripe.products.create({
      id: 'erp_plan_one',
      name: 'Plan one',
      metadata: { plan: 'one' },
    });
    expect(made).toMatchObject({
      id: 'erp_plan_one',
      object: 'product',
      active: true,
      livemode: false,
      metadata: { plan: 'one' },
      name: 'Plan one',
      type: 'service',
    });
    expect(await stripe.products.retrieve('erp_plan_one')).toMatchObject({ name: 'Plan one' });
    const own = await stripe.products.create({ name: 'Plan two' });
    expect(own.id).toMatch(/^prod_mock/);
  });

  it('an id that is there is refused, an unknown one and an unknown parameter too', async () => {
    const id = await product('erp_plan_twice');
    await expect(stripe.products.create({ id, name: 'Again' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'resource_already_exists',
    });
    await expect(stripe.products.retrieve('prod_none')).rejects.toMatchObject({
      statusCode: 404,
      code: 'resource_missing',
    });
    await expect(
      stripe.products.create({ name: 'Plan', unit_label: 'user' }),
    ).rejects.toMatchObject({ statusCode: 400, param: 'unit_label' });
  });

  it('the product of a price of the control route, and of `standard`, can be read', async () => {
    const added = mock.addPrice({ lookup_key: 'readable', unit_amount: 1000 });
    for (const id of [added.product, 'prod_mock_standard']) {
      expect(await stripe.products.retrieve(id)).toMatchObject({ id, object: 'product' });
    }
    await expect(
      stripe.products.create({ id: added.product, name: 'Again' }),
    ).rejects.toMatchObject({ code: 'resource_already_exists' });
  });
});

describe('prices', () => {
  it('are made with their tax and metadata, read, archived and taken back', async () => {
    const made = await stripe.prices.create(
      params(await product(), {
        tax_behavior: 'inclusive',
        metadata: { planPriceId: 'line-1' },
        recurring: { interval: 'year' },
      }),
    );
    expect(made).toMatchObject({
      object: 'price',
      active: true,
      billing_scheme: 'per_unit',
      currency: 'eur',
      livemode: false,
      lookup_key: null,
      metadata: { planPriceId: 'line-1' },
      recurring: { interval: 'year', interval_count: 1, usage_type: 'licensed' },
      tax_behavior: 'inclusive',
      type: 'recurring',
      unit_amount: 900,
    });
    expect(await stripe.prices.retrieve(made.id)).toMatchObject({ id: made.id, unit_amount: 900 });
    for (const active of [false, true]) {
      expect((await stripe.prices.update(made.id, { active })).active).toBe(active);
      expect((await stripe.prices.retrieve(made.id)).active).toBe(active);
    }
  });

  it('the amounts in other currencies of a price come only when they are asked for, as at Stripe', async () => {
    const made = await stripe.prices.create(params(await product()));
    expect(await stripe.prices.retrieve(made.id, { expand: ['currency_options'] })).toEqual(made);
    const options = { usd: { unit_amount: 1100 } };
    Object.assign(mock.state.prices.get(made.id) as object, { currency_options: options });
    expect(await stripe.prices.retrieve(made.id)).toEqual(made);
    expect(await stripe.prices.retrieve(made.id, { expand: ['currency_options'] })).toEqual({
      ...made,
      currency_options: options,
    });
  });

  it('the answer to a price that is made has them only when they are asked for, too', async () => {
    const options = { usd: { unit_amount: 1100 } };
    mock.prices.makeUnlike({ currency_options: options });
    const plain = await stripe.prices.create(params(await product()));
    expect(plain).not.toHaveProperty('currency_options');
    mock.prices.makeUnlike({ currency_options: options });
    const whole = await stripe.prices.create({
      ...params(await product()),
      expand: ['currency_options'],
    });
    expect(whole.currency_options).toEqual(options);
  });

  it('without a tax behaviour it is unspecified; the control route leaves it out unless it is given', async () => {
    const made = await stripe.prices.create(params(await product()));
    expect(made.tax_behavior).toBe('unspecified');
    expect(mock.addPrice({ lookup_key: 'tax-none', unit_amount: 1 })).not.toHaveProperty(
      'tax_behavior',
    );
    const res = await fetch(`${mock.url}/mock/prices`, {
      method: 'POST',
      body: JSON.stringify({ lookup_key: 'tax-in', unit_amount: 1, tax_behavior: 'inclusive' }),
    });
    expect(await res.json()).toMatchObject({ tax_behavior: 'inclusive' });
    expect(() =>
      mock.addPrice({ lookup_key: 'tax-odd', unit_amount: 1, tax_behavior: 'some' }),
    ).toThrow('Invalid tax_behavior');
  });

  it('what cannot be made is refused', async () => {
    const id = await product();
    const refused: [Stripe.PriceCreateParams, string][] = [
      [params('prod_none'), 'product'],
      [params(id, { currency: 'euro' }), 'currency'],
      [params(id, { unit_amount: 1.5 }), 'unit_amount'],
      [params(id, { recurring: undefined }), 'recurring'],
      [params(id, { recurring: { interval: 'decade' } }), 'recurring[interval]'],
      [
        params(id, { recurring: { interval: 'month', interval_count: 0 } }),
        'recurring[interval_count]',
      ],
      [
        params(id, { recurring: { interval: 'month', usage_type: 'metered' } }),
        'recurring[usage_type]',
      ],
      [params(id, { tax_behavior: 'some' }), 'tax_behavior'],
      [params(id, { lookup_key: 'standard' }), 'lookup_key'],
      [params(id, { billing_scheme: 'tiered' }), 'billing_scheme'],
    ];
    for (const [input, param] of refused) {
      await expect(stripe.prices.create(input), param).rejects.toMatchObject({
        statusCode: 400,
        type: 'StripeInvalidRequestError',
        param,
      });
    }
    expect(await pricesOf(id)).toEqual([]);
    const missing = { statusCode: 404, code: 'resource_missing' };
    await expect(stripe.prices.retrieve('price_none')).rejects.toMatchObject(missing);
    await expect(stripe.prices.update('price_none', { active: false })).rejects.toMatchObject(
      missing,
    );
    await expect(stripe.prices.list({ product: 'prod_none' })).rejects.toMatchObject(missing);
  });

  it('one idempotency key makes one price; other parameters are refused; a forgotten key makes another', async () => {
    const id = await product();
    const idempotencyKey = 'price:line-2';
    const first = await stripe.prices.create(params(id), { idempotencyKey });
    const again = await stripe.prices.create(params(id), { idempotencyKey });
    expect(again.id).toBe(first.id);
    await expect(
      stripe.prices.create(params(id, { unit_amount: 901 }), { idempotencyKey }),
    ).rejects.toMatchObject({ type: 'StripeIdempotencyError' });
    expect(await pricesOf(id)).toHaveLength(1);
    mock.state.idempotency.clear();
    await stripe.prices.create(params(id), { idempotencyKey });
    expect(await pricesOf(id)).toHaveLength(2);
  });

  it('the prices of a product are listed page by page, archived ones too', async () => {
    const id = await product();
    const other = await stripe.prices.create(params(await product()));
    const made: string[] = [];
    for (let i = 0; i < 5; i++) made.push((await stripe.prices.create(params(id))).id);
    await stripe.prices.update(made[2] as string, { active: false });

    const newest = [...made].reverse();
    const page = await stripe.prices.list({ product: id, limit: 2 });
    expect(page.data.map((price) => price.id)).toEqual(newest.slice(0, 2));
    expect(page.has_more).toBe(true);
    const last = await stripe.prices.list({
      product: id,
      limit: 2,
      starting_after: newest[3] as string,
    });
    expect(last.data.map((price) => price.id)).toEqual(newest.slice(4));
    expect(last.has_more).toBe(false);
    const walked: string[] = [];
    for await (const price of stripe.prices.list({ product: id, limit: 2 })) walked.push(price.id);
    expect(walked).toEqual(newest);
    expect(walked).not.toContain(other.id);
    const active = await stripe.prices.list({ product: id, active: true });
    expect(active.data.map((price) => price.id)).not.toContain(made[2]);
    expect(active.data).toHaveLength(4);
  });
});

describe('what a test can order', () => {
  it('a part fails before it is done: nothing is made, and its key is unused', async () => {
    const id = await product();
    mock.prices.fail('price.make');
    const options = { idempotencyKey: 'price:before' };
    await expect(stripe.prices.create(params(id), options)).rejects.toMatchObject({
      statusCode: 500,
      type: 'StripeAPIError',
    });
    expect(await pricesOf(id)).toEqual([]);
    await stripe.prices.create(params(id), options);
    expect(await pricesOf(id)).toHaveLength(1);
  });

  it('a part fails after it is done: made, and the key answers it', async () => {
    const id = await product();
    mock.prices.fail('price.make', 'after');
    const options = { idempotencyKey: 'price:after' };
    await expect(stripe.prices.create(params(id), options)).rejects.toMatchObject({
      statusCode: 500,
    });
    const [lost] = await pricesOf(id);
    expect((await stripe.prices.create(params(id), options)).id).toBe(lost?.id);

    mock.prices.fail('product.make', 'after');
    await expect(product('erp_plan_lost')).rejects.toMatchObject({ statusCode: 500 });
    expect((await stripe.products.retrieve('erp_plan_lost')).id).toBe('erp_plan_lost');
  });

  it('only the part named fails, as often as asked; an unknown part is refused', async () => {
    const id = await product();
    const { id: price } = await stripe.prices.create(params(id));
    const calls: [string, () => Promise<unknown>][] = [
      ['product.read', () => stripe.products.retrieve(id)],
      ['price.read', () => stripe.prices.retrieve(price)],
      ['price.list', () => stripe.prices.list({ product: id })],
      ['price.change', () => stripe.prices.update(price, { active: true })],
    ];
    for (const [part, call] of calls) {
      mock.prices.fail(part, 'before', 2);
      for (const [name, each] of calls) {
        if (name !== part) await each();
      }
      await expect(call(), part).rejects.toMatchObject({ statusCode: 500 });
      await expect(call(), part).rejects.toMatchObject({ statusCode: 500 });
      await call();
    }
    expect(() => mock.prices.fail('price')).toThrow('no such part');
  });

  it('another amount in the answer than asked: the price itself has the one asked', async () => {
    const id = await product();
    mock.prices.answerAmount(950);
    const answered = await stripe.prices.create(params(id));
    expect(answered.unit_amount).toBe(950);
    expect((await stripe.prices.retrieve(answered.id)).unit_amount).toBe(900);
    expect((await stripe.prices.create(params(id))).unit_amount).toBe(900);
  });

  it('a price unlike what was asked, once', async () => {
    const id = await product();
    mock.prices.makeUnlike({ unit_amount: 950, recurring: { interval: 'year' } });
    const made = await stripe.prices.create(params(id));
    const odd = { unit_amount: 950, recurring: { interval: 'year', interval_count: 1 } };
    expect(made).toMatchObject(odd);
    expect(await stripe.prices.retrieve(made.id)).toMatchObject(odd);
    expect(await stripe.prices.create(params(id))).toMatchObject({
      unit_amount: 900,
      recurring: { interval: 'month' },
    });
  });

  it('what was asked is listed', async () => {
    mock.prices.asked.length = 0;
    const id = await product();
    await stripe.prices.list({ product: id });
    await stripe.customers.create({ email: 'owner@example.test' });
    expect(mock.prices.asked).toEqual(['POST /v1/products', 'GET /v1/prices']);
  });
});
