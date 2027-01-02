// Helpers of the tests of a price staff gave one company, from the mail to the next bill (TOF3S07), and of its
// measurement (tools/kpi/plans-grants.ts): a company that pays a price of its own plan at the stand-in, the row
// staff write, the sweep narrowed to the companies of a test, days that pass, and every amount that is billed.
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import type Stripe from 'stripe';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { grantPrices, type PricesSwept } from '../../src/billing/price-grant.ts';
import { subscriptionOfInvoice } from '../../src/billing/revenue.ts';
import type { BillingDeps } from '../../src/billing/types.ts';
import type { Budget } from '../../src/cron.ts';
import { unique } from '../request-path/support.ts';
import { FULL_BUDGET, platformSql } from './advance-support.ts';
import { atStripe, DAY, daysPass } from './ended-support.ts';
import { auditOf } from './once-support.ts';
import type { LinedPlan } from './price-lines.ts';
import { type BillingRig, provisionForTest } from './support.ts';

export const HOUR = DAY / 24;
type Api = ReturnType<typeof platformApi>;

export interface Payer {
  tenantId: string;
  email: string;
  userId: string;
  /** The Stripe id of its subscription. */
  id: string;
}

/** A company of a signup for this plan that never paid; its owner is responsible for payment. */
export async function freeCompany(
  rig: BillingRig,
  plan: LinedPlan,
  line: PlanPrice | null,
): Promise<Omit<Payer, 'id'>> {
  const api = platformApi();
  const email = `${unique('grant')}@example.test`;
  const userId = await findOrCreateUser(email);
  const signup = await api.signup_create({
    id: newId(),
    email,
    userId,
    companyName: `Company ${unique('c')}`,
    subdomain: unique('s'),
    planKey: plan.key,
    seats: 1,
  });
  if (line && !(await api.signup_set_price(signup.id, line.id))) {
    throw new Error('grant-support: the signup did not get the price');
  }
  await api.signup_mark_paid(signup.id);
  return { tenantId: await provisionForTest(signup.id, rig.auth), email, userId };
}

/** The company buys at this line: a payment page of its own is paid and the events are applied. */
export async function buys(
  rig: BillingRig,
  company: Omit<Payer, 'id'>,
  line: PlanPrice,
  how: { seats?: number; trialDays?: number } = {},
): Promise<Payer> {
  const { tenantId } = company;
  const session = await rig.stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: String(line.stripePriceId), quantity: how.seats ?? 2 }],
    customer_email: company.email,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
    metadata: { tenantId },
    subscription_data: {
      metadata: { tenantId },
      ...(how.trialDays ? { trial_period_days: how.trialDays } : {}),
    },
  });
  await rig.mock.pay(session.id);
  const id = rig.mock.state.sessions.get(session.id)?.subscription as string | undefined;
  const [row] = await platformSql(
    'select 1 from auth.subscription where stripe_subscription_id = $1 and reference_id = $2::uuid',
    [id, tenantId],
  );
  if (!id || !row) throw new Error('grant-support: the purchase did not reach the company');
  return { ...company, id };
}

/** Gives the company this line, as `tenants.price.give` of staff writes it. Answers the row's id. */
export async function giveLine(
  tenantId: string,
  line: PlanPrice,
  how: { subscription?: string | null; was?: PlanPrice | null } = {},
): Promise<string> {
  const id = newId();
  await withConn('admin', 'platform', async (c) => {
    await c.query('begin');
    await c.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
      tenantId,
    ]);
    await c.query(
      `update platform.tenant_prices set ended_at = now(), ended_why = 'replaced'
        where tenant_id = $1::uuid and applied_at is null and ended_at is null`,
      [tenantId],
    );
    await c.query(
      `insert into platform.tenant_prices
         (id, tenant_id, price_id, was_price_id, stripe_subscription_id, reason, given_by)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'Only staff read this', $1::uuid)`,
      [id, tenantId, line.id, how.was?.id ?? null, how.subscription ?? null],
    );
    await c.query('commit');
  });
  return id;
}

/** Staff take the open price back; `minutes` ago. */
export const takeBack = (id: string, minutes = 0) =>
  platformSql(
    `update platform.tenant_prices
        set ended_at = now() - make_interval(mins => $2::int), ended_why = 'taken_back'
      where id = $1::uuid and applied_at is null and ended_at is null`,
    [id, minutes],
  );

export interface GrantRow {
  subscription: string | null;
  told: boolean;
  applied: boolean;
  why: string | null;
  notBefore: Date | null;
  backTold: boolean;
}
export async function grantOf(id: string): Promise<GrantRow> {
  const [row] = await platformSql(
    `select stripe_subscription_id as subscription, told_at is not null as told,
            applied_at is not null as applied, ended_why as why, not_before as "notBefore",
            back_told_at is not null as "backTold"
       from platform.tenant_prices where id = $1::uuid`,
    [id],
  );
  return row as unknown as GrantRow;
}
/** `open`, `told`, `applied`, or why it ended. */
export const stateOfGrant = async (id: string): Promise<string> => {
  const row = await grantOf(id);
  return row.why ?? (row.applied ? 'applied' : row.told ? 'told' : 'open');
};
export const alertsOfGrant = (id: string) =>
  platformSql(
    `select rule, params ->> 'code' as code, resolved_at is not null as resolved
       from platform.alerts where key like 'billing_price_%:' || $1 order by first_seen_at, rule`,
    [id],
  ) as Promise<{ rule: string; code: string; resolved: boolean }[]>;

export interface SweepHow {
  platform?: Partial<Api>;
  stripe?: Stripe;
  budget?: Budget;
  /** False: the jobs the sweep starts do not run. */
  jobs?: boolean;
}

/** Whether something is to be done about a price of these companies that may be handed out. */
async function anyDue(own: readonly string[]): Promise<boolean> {
  const rows = await platformSql(
    `select 1 from platform.tenant_prices p
      where p.tenant_id = any($1::uuid[]) and p.back_told_at is null
        and (p.claimed_at is null or p.claimed_at <= now() - interval '60 minutes')
        and platform.tenant_price_todo(p.id) is not null limit 1`,
    [own],
  );
  return rows.length > 0;
}

/**
 * The platform with the prices given to `own` alone. Another company's row is handed out in the database, as
 * by any sweep, and left: nobody else sweeps prices in the tests (`narrowedPlatform`). The sweeps of other files
 * hold the rows of all companies but theirs for a moment (`holdOthers`), and a company that is held is left out
 * of an answer: then it is asked for again.
 */
export function pricesOf(own: readonly string[]): Api {
  const real = platformApi();
  return {
    ...real,
    tenant_prices_due: async (region, limit) => {
      for (;;) {
        const due = await real.tenant_prices_due(region, limit);
        const ofOwn = due.filter((d) => own.includes(d.tenantId));
        if (ofOwn.length > 0) return ofOwn;
        if (due.length > 0) continue;
        if (!(await anyDue(own))) return [];
        await new Promise((done) => setTimeout(done, 25));
      }
    },
  };
}

/** The price part of the sweep for these companies, then the jobs it started. */
export async function sweepGrants(
  rig: BillingRig,
  own: string[],
  how: SweepHow = {},
): Promise<PricesSwept> {
  const api: Api = { ...pricesOf(own), ...how.platform };
  const deps: BillingDeps = { stripe: how.stripe ?? rig.stripe, platform: api };
  const swept = await grantPrices(how.budget ?? FULL_BUDGET, { api, deps });
  if (how.jobs !== false) await runJobsUntilIdle({ tenantIds: own });
  return swept;
}

/** So much time goes by for a company: what is known of it, here and at the stand-in, lies further back. */
export async function timePasses(rig: BillingRig, c: Payer, ms: number): Promise<void> {
  await daysPass(rig, c.tenantId, [c.id], ms / DAY);
  await platformSql(
    `update platform.tenant_prices
        set claimed_at = claimed_at - make_interval(secs => $2::float8),
            not_before = case when applied_at is null and ended_at is null
                              then not_before - make_interval(secs => $2::float8) else not_before end
      where tenant_id = $1::uuid`,
    [c.tenantId, ms / 1000],
  );
}
/** A next sweep may be handed the row again. */
export const hourPasses = (tenantId: string) =>
  platformSql(
    `update platform.tenant_prices set claimed_at = claimed_at - interval '61 minutes'
      where tenant_id = $1::uuid`,
    [tenantId],
  );

const itemOf = (rig: BillingRig, id: string) =>
  (atStripe(rig, id) as unknown as Stripe.Subscription).items.data.find(
    (i) => i.price.recurring?.usage_type !== 'metered',
  ) as Stripe.SubscriptionItem;
/** The price per user (in Stripe's units) and the users on the subscription at the stand-in. */
export const paysAt = (rig: BillingRig, id: string) => {
  const item = itemOf(rig, id);
  return [item.price.unit_amount, item.quantity];
};
/** How long its present period runs yet, in ms. */
export const periodLeft = (rig: BillingRig, id: string): number =>
  itemOf(rig, id).current_period_end * 1000 - Date.now();
/** The time passes until its period ends in `ms`. */
export const untilEndIn = (rig: BillingRig, c: Payer, ms: number) =>
  timePasses(rig, c, periodLeft(rig, c.id) - ms);

/** The next period begins and is paid: what the bill comes to, and the lines of it that are no period. */
export async function nextBill(rig: BillingRig, c: Payer) {
  const invoice = (await rig.mock.renew(c.id, 'paid')) as unknown as Stripe.Invoice;
  // Stripe tells the new period with this event too; the stand-in tells only the invoice.
  await rig.mock.send('customer.subscription.updated', atStripe(rig, c.id), {});
  const prorations = invoice.lines.data.filter(
    (l) => l.parent?.subscription_item_details?.proration,
  );
  return { paid: invoice.amount_paid, prorations: prorations.length };
}

/** Everything that was or will be charged or credited beside the periods: to compare before and after. */
export function moneyOf(rig: BillingRig, id: string) {
  const sub = atStripe(rig, id) as unknown as Stripe.Subscription;
  const customer = rig.mock.state.customers.get(String(sub.customer)) as { balance?: number };
  return {
    bills: [...rig.mock.state.invoices.values()]
      .filter((i) => subscriptionOfInvoice(i as never) === id)
      .map((i) => (i as unknown as Stripe.Invoice).amount_paid),
    pending: (rig.mock.state.pending.get(id) ?? []).length,
    balance: customer?.balance ?? 0,
  };
}

/** The texts of the mails a person got since. */
export const mailsSince = async (email: string, since: number) =>
  (await readFakeInboxSince(email, since)).map((m) => ({
    subject: m.subject,
    text: m.text.replace(/\s+/g, ' '),
  }));

/** The rows of the company's own log about prices, whole. */
export const loggedOf = async (tenantId: string) =>
  (await auditOf(tenantId)).filter((r) => r.action === 'billing.price').map((r) => r.detail);
/** Their steps, in the order of the alphabet. */
export const stepsOf = async (tenantId: string) =>
  (await loggedOf(tenantId)).map((detail) => (detail as { step: string }).step).sort();
