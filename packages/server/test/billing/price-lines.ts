// A plan of its own with prices as lines and their Stripe prices at the stand-in, for the tests of the
// prices (TOF2S03a; S06 to S08). Never `standard`, which other files sell by its lookup key. A line
// cannot be deleted, nor its plan then: `retirePlans()` in `afterAll` leaves the plan retired and not
// public, so that no other file is offered it.
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { toStripe } from '../../src/billing/index.ts';
import { unique } from '../request-path/support.ts';
import { type BillingRig, provisionForTest, type TestPlanOptions, testPlan } from './support.ts';

type Stand = Pick<BillingRig, 'mock' | 'stripe'>;

export interface LineInput {
  /** Three capital letters; default EUR. */
  currency?: string;
  /** In the minor units of `@erp/money`; default 900. */
  amountMinor?: number;
  interval?: 'month' | 'year';
  tax?: 'exclusive' | 'inclusive';
  /** Default false. The price at the stand-in is always one of test mode. */
  livemode?: boolean;
  /** What the price at the stand-in has instead of what the line says (`makeUnlike`). */
  unlike?: Record<string, unknown>;
}

export interface LinedPlan {
  key: string;
  /** A line that was only made: no Stripe price, never in use. */
  draft(input?: LineInput): Promise<PlanPrice>;
  /** A line with its Stripe price, not in use. */
  ready(input?: LineInput): Promise<PlanPrice>;
  /** A line with its Stripe price, put in use: the one before it, of its currency and interval, is out. */
  sell(input?: LineInput): Promise<PlanPrice>;
  use(line: PlanPrice): Promise<PlanPrice>;
  stop(line: PlanPrice): Promise<PlanPrice>;
  /** The company of a signup for this plan that never paid; with a line (in use now) the signup has it. */
  trial(line?: PlanPrice): Promise<string>;
}

const made: string[] = [];

const staff = (text: string, params: unknown[]) =>
  withConn('admin', 'platform', (c) => c.query(text, params));

async function lineOf(id: string): Promise<PlanPrice> {
  const line = await platformApi().plan_price_get(id);
  if (!line) throw new Error(`price-lines: no line ${id}`);
  return line;
}

/** The plan; with `options.unitAmount` it also has a Stripe price with its lookup key. */
export async function linedPlan(
  stand: Stand,
  prefix: string,
  options: TestPlanOptions = {},
): Promise<LinedPlan> {
  const key = await testPlan(stand, prefix, options);
  made.push(key);
  const product = `erp_plan_${key}`;

  const draft = async (input: LineInput = {}) => {
    const id = newId();
    await staff(
      `select * from platform_api.plan_price_add(
         $1::uuid, $2::text, 'us', $3::bool, $4::text, $5::int8, $6::text, $7::text, null)`,
      [
        id,
        key,
        input.livemode ?? false,
        input.currency ?? 'EUR',
        input.amountMinor ?? 900,
        input.interval ?? 'month',
        input.tax ?? 'exclusive',
      ],
    );
    return lineOf(id);
  };
  const ready = async (input: LineInput = {}) => {
    const line = await draft(input);
    const { mock, stripe } = stand;
    const known = [...mock.state.prices.values()].some((price) => price.product === product);
    if (!known) await stripe.products.create({ id: product, name: `Plan ${key}` });
    if (input.unlike) mock.prices.makeUnlike(input.unlike);
    const price = await stripe.prices.create(
      {
        currency: line.currency.toLowerCase(),
        product,
        unit_amount: toStripe(line.amountMinor, line.currency),
        recurring: { interval: line.interval },
        tax_behavior: line.tax,
        metadata: { planPriceId: line.id },
      },
      { idempotencyKey: `price:${line.id}` },
    );
    await staff('select * from platform_api.plan_price_ready($1::uuid, $2::text)', [
      line.id,
      price.id,
    ]);
    return lineOf(line.id);
  };
  const use = async (line: PlanPrice) => {
    await staff('select * from platform_api.plan_price_use($1::uuid)', [line.id]);
    return lineOf(line.id);
  };

  return {
    key,
    draft,
    ready,
    use,
    sell: async (input) => use(await ready(input)),
    stop: async (line) => {
      await staff('select * from platform_api.plan_price_stop($1::uuid)', [line.id]);
      return lineOf(line.id);
    },
    trial: async (line) => {
      const api = platformApi();
      const email = `${unique('owner')}@example.test`;
      const signup = await api.signup_create({
        id: newId(),
        email,
        userId: await findOrCreateUser(email),
        companyName: `Company ${unique('c')}`,
        subdomain: unique('s'),
        planKey: key,
        seats: 1,
      });
      if (line && !(await api.signup_set_price(signup.id, line.id))) {
        throw new Error(`price-lines: the signup did not get the line ${line.id}`);
      }
      await api.signup_mark_paid(signup.id);
      return provisionForTest(signup.id);
    },
  };
}

/** Takes every plan made here off sale; for `afterAll`. */
export async function retirePlans(): Promise<void> {
  const keys = made.splice(0);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.plans set status = 'retired', public = false where key = any($1::text[])`,
      [keys],
    ),
  );
}
