// `tenants.price.*` (TOF3S06, Q42.304; docs/design/part-42.md 3.2 and section 8): staff read which price of
// its plan a company holds and where it comes from (`tenants.read`), and give it another one with a reason
// (`billing.override` and `plans.write`, both). The rows are `platform.tenant_prices`, and what they mean
// is the head of migration 4245: without a subscription the company holds the price from that moment; with one
// nothing is charged differently here. What is put on a subscription, when, and after which mail is not
// decided in this file.
//
// What a company holds is what `priceFor` answers, the function every payment page asks, here with the
// staff's connection. It is never worked out a second time; `tenant_held_line` only says where it comes from.
// Whether a line can be sold at all is asked as an offer asks it (`offerPriceProblem`).
//
// `give`: Stripe is asked before the transaction, about the line and about the subscription. Then, under the
// lock on the company (`../tenant-lock.ts`), everything is read again and compared with the `version` the
// decision was made on, which holds the plan, the subscription, the price held and every row given: of two
// at once the second is `stale`, and so is a price given beside a purchase or a change of plan. The log:
// one row per price given or taken back, in the transaction of the change. In it also the alert that the
// company was billed more than it was told, where that is so of the price that ends (`noteBilledBefore`).
import type { TenantPrice, TenantPriceGiven, TenantPriceLine } from '@erp/api-contract-admin';
import {
  authDb,
  type PlanPrice,
  type PlatformApi,
  platformApi,
  platformApiIn,
  type SqlRunner,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  billingMode,
  currentSubscription,
  noteBilledBefore,
  type PriceChoice,
  priceFor,
  shownPrice,
  stripeClient,
} from '@erp/server';
import { scrubError } from '@erp/server/adapters';
import { hashValue } from '@erp/settings-registry';
import { staffNames } from '../auth/names.ts';
import { offerPriceProblem } from '../prices/index.ts';
import { lockTenant } from '../tenant-lock.ts';
import { impl } from './base.ts';
import { cleanReason, reasonIssues } from './overrides.ts';
import { inTime } from './plan-prices.ts';
import { conflict, type Issue, refuse } from './plans.ts';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

// ---- what is stored ----

type LineRow = {
  id: string;
  plan_key: string;
  amount_minor: string | number;
  currency: string;
  interval: TenantPriceLine['interval'];
  tax: PlanPrice['tax'];
  in_use: boolean;
};
type GivenRow = LineRow & {
  given: string;
  subscription: string | null;
  reason: string;
  given_by: string;
  given_at: Date;
  not_before: Date | null;
  told_at: Date | null;
  applied_at: Date | null;
  ended_at: Date | null;
  ended_why: TenantPriceGiven['endedWhy'];
  over: boolean;
};
type GivenStored = Omit<TenantPriceGiven, 'byName'>;

/** What the platform knows of the company; no question to Stripe. */
interface Stored {
  closed: boolean;
  planKey: string;
  /** The Stripe id of its subscription that runs; null: none. */
  subscription: string | null;
  /** The line noted for that subscription. */
  noted: string | null;
  /** The newest first. */
  given: GivenStored[];
  /** The day a mail sent now would name for a higher price. */
  higherFrom: Date;
}

const LINE =
  'l.id::text as id, l.plan_key, l.amount_minor, l.currency, l."interval", l.tax, l.in_use';
const iso = (at: Date | null): string | null => at?.toISOString() ?? null;
const said = (l: LineRow): TenantPriceLine => ({
  id: l.id,
  amountMinor: Number(l.amount_minor),
  currency: l.currency,
  interval: l.interval,
  tax: l.tax,
  inUse: l.in_use,
});

/** Neither applied nor over. */
const isOpen = (g: GivenStored): boolean => g.appliedAt === null && g.endedWhy === null;

async function stored(conn: SqlRunner, tenantId: string): Promise<Stored | null> {
  const [tenant] = await conn.query<{
    status: string;
    plan_key: string;
    subscription: string | null;
    noted: string | null;
    higher_from: Date;
  }>(
    `select t.status, t.plan_key, platform.tenant_subscription_now(t.id) as subscription,
            b.price_id::text as noted,
            platform.tenant_price_day(now() + platform.tenant_price_notice()) as higher_from
       from platform.tenants t
       left join platform.tenant_billing b on b.tenant_id = t.id
      where t.id = $1::uuid`,
    [tenantId],
  );
  if (!tenant) return null;
  const rows = await conn.query<GivenRow>(
    `select p.id::text as given, p.stripe_subscription_id as subscription, p.reason,
            p.given_by::text as given_by, p.given_at, p.not_before, p.told_at, p.applied_at, p.ended_at,
            p.ended_why, p.applied_at is null and p.ended_at is null
              and platform.tenant_price_over(p.tenant_id, p.stripe_subscription_id) as over, ${LINE}
       from platform.tenant_prices p
       join platform.plan_prices l on l.id = p.price_id
      where p.tenant_id = $1::uuid
      order by p.given_at desc, p.id desc`,
    [tenantId],
  );
  return {
    closed: tenant.status === 'closed',
    planKey: tenant.plan_key,
    subscription: tenant.subscription,
    noted: tenant.noted,
    higherFrom: tenant.higher_from,
    given: rows.map((r) => ({
      id: r.given,
      line: said(r),
      planKey: r.plan_key,
      forSubscription: r.subscription !== null,
      reason: r.reason,
      by: r.given_by,
      at: r.given_at.toISOString(),
      notBefore: iso(r.not_before),
      toldAt: iso(r.told_at),
      appliedAt: iso(r.applied_at),
      endedAt: iso(r.ended_at),
      endedWhy: r.over ? 'subscription_over' : r.ended_why,
    })),
  };
}

// ---- what it pays ----

type Subscribed = NonNullable<Awaited<ReturnType<typeof currentSubscription>>>;

/** The subscription that runs and the price on it, as Stripe says them. */
interface Paying {
  subscription: string | null;
  price: Subscribed['item']['price'] | null;
  /** All of it, where it was read. */
  read?: Subscribed['subscription'];
  /** One runs, and Stripe does not say at what price, or says that another one does. */
  unread: boolean;
}

async function payingOf(tenantId: string, subscription: string | null): Promise<Paying> {
  if (subscription === null) return { subscription, price: null, unread: false };
  const unread: Paying = { subscription, price: null, unread: true };
  if (!billingMode()) return unread;
  const stripe = stripeClient();
  try {
    const found = await currentSubscription(tenantId, {
      db: authDb('admin'),
      platform: platformApi('admin'),
      stripe,
    });
    if (found?.subscription.id !== subscription) return unread;
    return { subscription, price: found.item.price, read: found.subscription, unread: false };
  } catch (error) {
    if (!(error instanceof stripe.errors.StripeError)) throw error;
    console.error('tenants: the price on a subscription could not be read', scrubError(error));
    return unread;
  }
}

interface Held {
  choice: PriceChoice | null;
  by: TenantPrice['heldBy'];
}

/** The price the company holds: what `priceFor` answers, and where it comes from. Asks Stripe nothing. */
async function heldNow(
  conn: SqlRunner,
  api: PlatformApi,
  tenantId: string,
  planKey: string,
  paying: Paying,
): Promise<Held> {
  if (paying.unread) return { choice: null, by: 'subscription' };
  const ask = { tenantId, planKey, subscribed: paying.price };
  const choice = await priceFor(ask, { platform: api });
  if (choice?.by === 'subscription') return { choice, by: 'subscription' };
  if (choice?.by !== 'line') return { choice, by: 'in_use' };
  const [line] = await conn.query<{ held_by: 'given' | 'offer' | 'signup'; price_id: string }>(
    'select held_by, price_id::text as price_id from platform.tenant_held_line($1::uuid, $2::bool)',
    [tenantId, choice.line.livemode],
  );
  return { choice, by: line?.price_id === choice.line.id ? line.held_by : 'in_use' };
}

/** What the price is known by: the id at Stripe of the one on a subscription, else our line's. */
const keyOf = ({ choice, by }: Held): string => {
  if (choice?.by === 'subscription') return `${by}:${choice.price.id}`;
  return `${by}:${choice?.by === 'line' ? choice.line.id : (choice?.by ?? 'none')}`;
};

/** True when this line is the price held; null: when the price held is no line of ours. */
const isHeld = (
  { choice }: Held,
  line: Pick<PlanPrice, 'id' | 'stripePriceId'> | null,
): boolean => {
  if (!line) return choice?.by === 'lookup' || (choice?.by === 'subscription' && !choice.line);
  return choice?.by === 'subscription'
    ? choice.price.id === line.stripePriceId
    : choice?.by === 'line' && choice.line.id === line.id;
};

/** The price held as it is shown. Stripe is asked only for one that is sold by its lookup key. */
async function lineOf({ choice }: Held): Promise<TenantPriceLine | null> {
  const price = await shownPrice(choice);
  if (!choice || !price) return null;
  return {
    id: choice.by === 'lookup' ? null : (choice.line?.id ?? null),
    amountMinor: price.unitAmount,
    currency: price.currency.toUpperCase(),
    interval: price.interval,
    tax: price.tax,
    inUse: !choice.held && (choice.by !== 'line' || choice.line.inUse),
    ...(price.rounded ? { rounded: true as const } : {}),
  };
}
/** As `lineOf`, without a question to Stripe: for a transaction. */
const lineKnown = async (held: Held): Promise<TenantPriceLine | null> =>
  held.choice?.by === 'lookup' ? null : lineOf(held);

const versionOf = (s: Stored, held: Held): string =>
  hashValue({
    planKey: s.planKey,
    subscription: s.subscription,
    noted: s.noted,
    held: keyOf(held),
    given: s.given.map((g) => [
      g.id,
      g.forSubscription,
      g.notBefore,
      g.toldAt,
      g.appliedAt,
      g.endedAt,
      g.endedWhy,
    ]),
  });

// ---- the answer ----

/** In what a line differs from what the subscription can be changed to: each is an issue of `priceId`. */
function otherTerms(
  price: Paying['price'],
  line: Pick<PlanPrice, 'currency' | 'interval'>,
): string[] {
  if (!price) return [];
  const { recurring } = price;
  const sameInterval = recurring?.interval === line.interval && recurring.interval_count === 1;
  return [
    ...(price.currency.toUpperCase() === line.currency ? [] : ['other_currency']),
    ...(sameInterval ? [] : ['other_interval']),
  ];
}

/** The finished prices of the plan in this mode that `give` takes as far as is known here. */
async function choicesOf(
  s: Stored,
  held: Held,
  paying: Paying,
  open: boolean,
): Promise<TenantPriceLine[]> {
  const mode = billingMode();
  if (!mode || s.closed || paying.unread) return [];
  const rows = await authDb('admin').query<LineRow & { stripe_price_id: string }>(
    `select ${LINE}, l.stripe_price_id
       from platform.plan_prices l
      where l.plan_key = $1::text and l.livemode = $2::bool and l.stripe_price_id is not null
      order by l.currency, l."interval", l.amount_minor, l.id`,
    [s.planKey, mode.livemode],
  );
  return rows
    .filter(
      (row) =>
        otherTerms(paying.price, row).length === 0 &&
        (open || !isHeld(held, { id: row.id, stripePriceId: row.stripe_price_id })),
    )
    .map(said);
}

/** `known`: what Stripe said a moment ago, so that a price that was given is answered whatever it says now. */
async function answerOf(errors: unknown, tenantId: string, known?: Paying): Promise<TenantPrice> {
  const db = authDb('admin');
  const s = await stored(db, tenantId);
  if (!s) throw (errors as { NOT_FOUND(): Error }).NOT_FOUND();
  const paying =
    known?.subscription === s.subscription
      ? known
      : await inTime(payingOf(tenantId, s.subscription), {
          subscription: s.subscription,
          price: null,
          unread: true,
        });
  const held = await heldNow(db, platformApi('admin'), tenantId, s.planKey, paying);
  const [line, unread] = await heldLine(held);
  const open = s.given.find(isOpen) ?? null;
  const names = await staffNames(s.given.map((g) => g.by));
  const named = (g: GivenStored): TenantPriceGiven => ({ ...g, byName: names.get(g.by) ?? null });
  return {
    version: versionOf(s, held),
    mode: billingMode(),
    plan: s.planKey,
    held: line,
    heldBy: held.by,
    unread: paying.unread || unread,
    open: open && named(open),
    past: s.given.filter((g) => g !== open).map(named),
    choices: await choicesOf(s, held, paying, open !== null),
    higherFrom: s.higherFrom.toISOString(),
  };
}

/** `lineOf` within the time an answer waits; the second value: Stripe did not say it. */
async function heldLine(held: Held): Promise<[TenantPriceLine | null, boolean]> {
  const late: [null, boolean] = [null, true];
  const asked = lineOf(held).then(
    (line): [TenantPriceLine | null, boolean] => [line, false],
    (error: unknown) => {
      if (!(error instanceof stripeClient().errors.StripeError)) throw error;
      console.error('tenants: the price of a plan could not be read', scrubError(error));
      return late;
    },
  );
  return inTime(asked, late);
}

const idIssues = (path: string, id: string): Issue[] =>
  UUID.test(id) ? [] : [{ path, code: 'invalid_id' }];

export const tenantsPriceGet = impl.tenants.price.get.handler(async ({ input, errors }) => {
  refuse(errors, idIssues('tenantId', input.tenantId));
  return answerOf(errors, input.tenantId);
});

// ---- giving ----

/**
 * Staff decided by a page that shows this price on the subscription. A row of it that is over and was told has
 * come all the same, and nobody noted it: the sweep is not to put back what was there before, and there is
 * nothing to tell (`back_told_at`, migration 4246). Without a subscription the price held is the row itself.
 */
async function settleHeld(
  api: PlatformApi,
  tenantId: string,
  given: GivenStored[],
  { choice }: Held,
): Promise<void> {
  const held = choice?.by === 'subscription' ? choice.line?.id : undefined;
  for (const g of given) {
    if (g.line.id !== held || g.toldAt === null || g.appliedAt !== null) continue;
    await api.tenant_price_back_told(tenantId, g.id);
  }
}

/** Ends the open row of the company, if there is one. */
const endOpen = (tx: SqlRunner, tenantId: string, why: string): Promise<unknown> =>
  tx.query(
    `update platform.tenant_prices set ended_at = now(), ended_why = $2::text
      where tenant_id = $1::uuid and applied_at is null and ended_at is null`,
    [tenantId, why],
  );

export const tenantsPriceGive = impl.tenants.price.give.handler(
  async ({ input, context, errors }) => {
    // A price is the plan's as well as the company's: who may not change a plan gives none.
    if (!context.permissions.includes('plans.write')) throw errors.FORBIDDEN();
    const { tenantId, expectedVersion } = input;
    const priceId = input.priceId?.toLowerCase() ?? null;
    refuse(errors, [
      ...reasonIssues(input.reason),
      ...idIssues('tenantId', tenantId),
      ...(priceId === null ? [] : idIssues('priceId', priceId)),
    ]);
    const reason = cleanReason(input.reason);
    const refusePrice = (codes: string[]) =>
      refuse(
        errors,
        codes.map((code) => ({ path: 'priceId', code })),
      );

    const before = await stored(authDb('admin'), tenantId);
    if (!before || before.closed) throw errors.NOT_FOUND();
    const outside = platformApi('admin');
    const problem = priceId === null ? null : await offerPriceProblem(before.planKey, priceId);
    const line = priceId === null ? null : await outside.plan_price_get(priceId);
    const paying = await payingOf(tenantId, before.subscription);
    // To name the price it holds gives nothing, it takes the open one back. So that price may be archived at
    // Stripe, or be no line of ours.
    const keeps =
      (priceId === null || line !== null) &&
      isHeld(await heldNow(authDb('admin'), outside, tenantId, before.planKey, paying), line);
    if (!keeps) {
      if (problem) refusePrice([problem]);
      if (paying.unread) refusePrice(['not_answered']);
      refusePrice(line ? otherTerms(paying.price, line) : ['unknown_price']);
    }

    await authDb('admin').transaction(async (tx) => {
      await lockTenant(tx, tenantId, 'no key update');
      const now = await stored(tx, tenantId);
      if (!now || now.closed) throw errors.NOT_FOUND();
      // The line is of the plan, and the terms are those of the subscription, that were asked about.
      if (now.planKey !== before.planKey || now.subscription !== paying.subscription) {
        conflict(errors, 'stale');
      }
      const api = platformApiIn(tx);
      const held = await heldNow(tx, api, tenantId, now.planKey, paying);
      if (versionOf(now, held) !== expectedVersion) conflict(errors, 'stale');

      const open = now.given.find(isOpen);
      const from = await lineKnown(held);
      // A bill can have come against what the company was told of the open one. Seen now, by what was paid until
      // now: the newer price can be on the subscription before anybody looks again.
      if (open && paying.read) await noteBilledBefore(api, {}, tenantId, open.id, paying.read);
      if (isHeld(held, line)) {
        if (!open) return refusePrice(['same_price']);
        await endOpen(tx, tenantId, 'taken_back');
        await settleHeld(api, tenantId, now.given, held);
        const after = await heldNow(tx, api, tenantId, now.planKey, paying);
        return context.audit.record(tx, {
          target: `tenant:${tenantId}`,
          detail: {
            reason,
            takenBack: open.id,
            before: open.line,
            after: await lineKnown(after),
            notBefore: null,
          },
        });
      }
      // It was held when Stripe was asked and is not any more: whether it can be given was not looked at.
      if (keeps || !line) return conflict(errors, 'stale');
      // One whose subscription is over was not replaced, though nobody had noted its end yet.
      await tx.query(
        `update platform.tenant_prices set ended_at = now(), ended_why = 'subscription_over'
          where tenant_id = $1::uuid and applied_at is null and ended_at is null
            and platform.tenant_price_over(tenant_id, stripe_subscription_id)`,
        [tenantId],
      );
      await endOpen(tx, tenantId, 'replaced');
      await settleHeld(api, tenantId, now.given, held);
      // Without a subscription it counts at once: nobody is charged before they buy at the price shown.
      const [given] = await tx.query<{ id: string; not_before: Date | null }>(
        `insert into platform.tenant_prices
           (id, tenant_id, price_id, was_price_id, stripe_subscription_id, reason, given_by, not_before)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::text, $6::text, $7::uuid,
                 case when $5::text is not null then
                   platform.tenant_price_not_before($3::uuid, $8::int8, $9::text, $10::text, $11::text) end)
         returning id::text as id, not_before`,
        [
          newId(),
          tenantId,
          priceId,
          from?.id ?? null,
          paying.subscription,
          reason,
          context.staff.staffId,
          // Rounded up it may be less than it says.
          from?.rounded ? null : (from?.amountMinor ?? null),
          from?.currency ?? null,
          from?.interval ?? null,
          from?.tax ?? null,
        ],
      );
      await context.audit.record(tx, {
        target: `tenant:${tenantId}`,
        detail: {
          reason,
          given: given?.id,
          ...(open ? { replaced: open.id } : {}),
          before: from,
          after: said({
            id: line.id,
            plan_key: line.planKey,
            amount_minor: line.amountMinor,
            currency: line.currency,
            interval: line.interval,
            tax: line.tax,
            in_use: line.inUse,
          }),
          notBefore: iso(given?.not_before ?? null),
          forSubscription: paying.subscription !== null,
        },
      });
    });
    return answerOf(errors, tenantId, paying);
  },
);
