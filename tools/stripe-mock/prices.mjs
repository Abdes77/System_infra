// The stand-in's products and the prices made through the API (TOF2S03a, Q42.204 and Q42.205), always
// of test mode (`livemode: false`). `server.mjs` asks `api` first and answers what it leaves
// `undefined`: the list of prices.
//
//   POST /v1/products        name, id?, active?, description?, metadata?   an id that is there: 400
//        `resource_already_exists`
//   GET  /v1/products/:id    also the product of a price that no call made one for: the prices of
//        `POST /mock/prices` and the `standard` one
//   POST /v1/prices          currency, product, unit_amount, recurring[interval],
//        recurring[interval_count]?=1, tax_behavior?='unspecified', lookup_key?, nickname?, active?,
//        metadata?, expand[]?: per seat and recurring only
//   GET  /v1/prices/:id      an unknown id: 404 `resource_missing`; the amounts in other currencies
//        (`currency_options`, which only a test puts on a price) come with `expand[]=currency_options`
//        alone, as at Stripe; the answer of `POST /v1/prices` does the same
//   POST /v1/prices/:id      active: archives a price or takes it back
//   GET  /v1/prices?product= a product that is not there: 404 `resource_missing`, as the other lists here
//        answer for an id they do not know
// An `Idempotency-Key` header works on the POST routes as on the others of `server.mjs`: the first
// answer again, and a refused request leaves its key unused. Here too a parameter the stand-in does not
// act on is refused, never ignored.
//
// For tests, on `mock.prices` (no route):
//   asked                        every request for a product or a price so far, `'POST /v1/prices'`
//   fail(part, when?, times?)    the next `times` (1) requests of the part are answered 500, 'before'
//        (the default) anything is done, or 'after' it: made, with an answer that got lost. Parts:
//        product.make, product.read, price.make, price.read, price.list, price.change
//   answerAmount(amount)         the next price made is answered with this amount; it has the one asked
//   makeUnlike(fields)           the next price made has these fields instead of what was asked, and is
//        answered so; of `recurring` only the given fields
// The fields of a product and of a price are those of the installed SDK (stripe/esm/resources/Products.d.ts
// and Prices.d.ts).

const ROUTES = [
  ['product.make', 'POST', /^\/v1\/products$/],
  ['product.read', 'GET', /^\/v1\/products\/([^/]+)$/],
  ['price.make', 'POST', /^\/v1\/prices$/],
  ['price.list', 'GET', /^\/v1\/prices$/],
  ['price.read', 'GET', /^\/v1\/prices\/([^/]+)$/],
  ['price.change', 'POST', /^\/v1\/prices\/([^/]+)$/],
];
const PARTS = ROUTES.map(([part]) => part);
const INTERVALS = ['day', 'week', 'month', 'year'];
const TAX_BEHAVIORS = ['exclusive', 'inclusive', 'unspecified'];

const refuse = (message, param, code) =>
  Object.assign(new Error(message), { status: 400, type: 'invalid_request_error', param, code });

/** Refuses what the route does not act on. */
function only(params, names, within = (name) => name) {
  for (const name of Object.keys(params)) {
    if (names.includes(name)) continue;
    const param = within(name);
    throw refuse(`The stand-in does not know the parameter: ${param}`, param, 'parameter_unknown');
  }
}
function required(value, param) {
  if (value === undefined || value === '') {
    throw refuse(`Missing required param: ${param}.`, param, 'parameter_missing');
  }
  return value;
}
/** The form encoding has text only. */
function flag(value, param, otherwise) {
  if (value === undefined) return otherwise;
  if (value !== 'true' && value !== 'false') throw refuse(`Invalid boolean: ${value}`, param);
  return value === 'true';
}
function wholeNumber(value, param, least) {
  const number = /^\d+$/.test(String(value)) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(number) || number < least) {
    throw refuse(`Invalid integer: ${value}`, param, 'parameter_invalid_integer');
  }
  return number;
}

/** A `tax_behavior` Stripe knows; another one is refused. */
export function taxBehavior(value) {
  if (TAX_BEHAVIORS.includes(value)) return value;
  throw refuse(`Invalid tax_behavior: must be one of ${TAX_BEHAVIORS.join(', ')}`, 'tax_behavior');
}

export function createPrices({ state, now, mockId, missing, idempotent }) {
  /** Products by id; that of a price nobody made one for comes here when it is first read. */
  const products = new Map();
  /** @type {string[]} */
  const asked = [];
  /** @type {{ part: string, when: 'before' | 'after', times: number }[]} */
  const failures = [];
  /** @type {number | null} */
  let amountToAnswer = null;
  /** @type {Record<string, unknown> | null} */
  let unlike = null;

  function addProduct(id, params, created = now()) {
    const product = {
      id,
      object: 'product',
      active: flag(params.active, 'active', true),
      created,
      default_price: null,
      description: params.description ?? null,
      images: [],
      livemode: false,
      marketing_features: [],
      metadata: { ...params.metadata },
      name: params.name,
      package_dimensions: null,
      shippable: null,
      statement_descriptor: null,
      tax_code: null,
      tax_details: null,
      type: 'service',
      unit_label: null,
      updated: created,
      url: null,
    };
    products.set(id, product);
    return product;
  }

  /** The product, or null. */
  function findProduct(id) {
    const known = products.get(id);
    if (known) return known;
    const price = [...state.prices.values()].find((p) => p.product === id);
    return price ? addProduct(id, { name: price.nickname ?? id }, price.created ?? 0) : null;
  }

  function productOf(id, param = 'id') {
    const product = findProduct(id);
    if (!product) throw missing(`No such product: '${id}'`, param);
    return product;
  }

  function makeProduct(params) {
    only(params, ['id', 'name', 'active', 'description', 'metadata']);
    required(params.name, 'name');
    const id = params.id ?? mockId('prod');
    if (findProduct(id)) {
      throw refuse('Product already exists.', 'id', 'resource_already_exists');
    }
    return addProduct(id, params);
  }

  function makePrice(params) {
    only(params, [
      'currency',
      'product',
      'unit_amount',
      'recurring',
      'tax_behavior',
      'lookup_key',
      'nickname',
      'active',
      'metadata',
      'expand',
    ]);
    const currency = String(required(params.currency, 'currency')).toLowerCase();
    if (!/^[a-z]{3}$/.test(currency)) throw refuse(`Invalid currency: ${currency}`, 'currency');
    const product = findProduct(required(params.product, 'product'));
    if (!product) {
      throw refuse(`No such product: '${params.product}'`, 'product', 'resource_missing');
    }
    const amount = wholeNumber(required(params.unit_amount, 'unit_amount'), 'unit_amount', 0);
    const recurring = required(params.recurring, 'recurring');
    only(recurring, ['interval', 'interval_count'], (name) => `recurring[${name}]`);
    if (!INTERVALS.includes(recurring.interval)) {
      throw refuse(`Invalid interval: ${recurring.interval}`, 'recurring[interval]');
    }
    const lookupKey = params.lookup_key ?? null;
    const taken =
      lookupKey && [...state.prices.values()].find((p) => p.lookup_key === lookupKey && p.active);
    if (taken) {
      throw refuse(`A price (\`${taken.id}\`) already uses that lookup key.`, 'lookup_key');
    }
    const price = {
      id: mockId('price'),
      object: 'price',
      active: flag(params.active, 'active', true),
      billing_scheme: 'per_unit',
      created: now(),
      currency,
      custom_unit_amount: null,
      livemode: false,
      lookup_key: lookupKey,
      metadata: { ...params.metadata },
      nickname: params.nickname ?? null,
      product: product.id,
      recurring: {
        interval: recurring.interval,
        interval_count: wholeNumber(recurring.interval_count ?? 1, 'recurring[interval_count]', 1),
        meter: null,
        trial_period_days: null,
        usage_type: 'licensed',
      },
      tax_behavior: taxBehavior(params.tax_behavior ?? 'unspecified'),
      tiers_mode: null,
      transform_quantity: null,
      type: 'recurring',
      unit_amount: amount,
      unit_amount_decimal: String(amount),
    };
    if (unlike) {
      const { recurring: other, ...fields } = unlike;
      Object.assign(price, fields);
      Object.assign(price.recurring, other);
      price.unit_amount_decimal = String(price.unit_amount);
      unlike = null;
    }
    state.prices.set(price.id, price);
    if (amountToAnswer === null) return price;
    const answer = {
      ...price,
      unit_amount: amountToAnswer,
      unit_amount_decimal: String(amountToAnswer),
    };
    amountToAnswer = null;
    return answer;
  }

  /** The price as it is answered: its amounts in other currencies only when they are asked for. */
  function answered({ currency_options: options, ...price }, expand = []) {
    const wanted = options !== undefined && expand.includes('currency_options');
    return wanted ? { ...price, currency_options: options } : price;
  }

  function priceOf(id) {
    const price = state.prices.get(id);
    if (!price) throw missing(`No such price: '${id}'`, 'price');
    return price;
  }

  function changePrice(id, params) {
    const price = priceOf(id);
    only(params, ['active']);
    price.active = flag(required(params.active, 'active'), 'active');
    return price;
  }

  /** The failure that was ordered for this part, used up by one. */
  function takeFailure(part) {
    const failure = failures.find((f) => f.part === part);
    if (!failure) return null;
    failure.times -= 1;
    if (failure.times === 0) failures.splice(failures.indexOf(failure), 1);
    return failure;
  }
  const lost = () =>
    Object.assign(new Error('stripe-mock: a failure that was asked for.'), {
      status: 500,
      type: 'api_error',
    });

  return {
    asked,
    productOf,

    /** The answer to a request of ROUTES, or `undefined` for `server.mjs` to answer. */
    async api(req, res, params, path) {
      const route = ROUTES.find(([, method, form]) => method === req.method && form.test(path));
      if (!route) return undefined;
      const [part, method, form] = route;
      asked.push(`${method} ${path}`);
      const id = path.match(form)?.[1] ?? '';
      const failure = takeFailure(part);
      // Of a read nothing is made: an answer that got lost is one that never came.
      if (failure && (failure.when === 'before' || method === 'GET')) throw lost();
      if (part === 'price.list') return undefined;
      if (part === 'product.read') return productOf(id);
      if (part === 'price.read') return answered(priceOf(id), params.expand);
      const answer = await idempotent(req, res, params, path, () => {
        if (part === 'product.make') return makeProduct(params);
        if (part === 'price.make') return answered(makePrice(params), params.expand);
        return changePrice(id, params);
      });
      if (failure) throw lost();
      return answer;
    },

    /**
     * @param {string} part
     * @param {'before' | 'after'} when
     */
    fail(part, when = 'before', times = 1) {
      if (!PARTS.includes(part)) throw new Error(`stripe-mock: no such part: ${part}`);
      if (when !== 'before' && when !== 'after') {
        throw new Error(`stripe-mock: a failure is before or after, not ${when}`);
      }
      failures.push({ part, when, times });
    },

    /** @param {number} amount */
    answerAmount(amount) {
      amountToAnswer = amount;
    },

    /** @param {Record<string, unknown>} fields */
    makeUnlike(fields) {
      unlike = fields;
    },
  };
}
