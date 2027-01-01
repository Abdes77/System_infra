// `billing`: the subscription of the workspace. Every procedure is lock-exempt (contract), so a
// read-only or shut workspace can still see why and pay. `portal`, `checkout`, `cancel`, `resume`, `plans`,
// `preview` and `change` are only for the tenant's billing user, signed in by themselves (`billingUserOnly`): changes
// made in the Stripe portal never reach the audit, so a support session (R22: every change audited
// with both identities) cannot open it (finding F-05), nor change the plan (design part 6, 4.3).
// `plans`, `preview` and `change` need the feature `billing.self_service` (design 2.16).
// `checkout` (feature `core`) lets a workspace without a current subscription pay through Stripe
// Checkout: a card-less trial, running or ended, or a workspace made by staff (design 4.3).
// `cancel` and `resume` (feature `core`: leaving must not depend on a plan) end the subscription for its last
// paid day and take that back (../billing/cancel.ts).

import { customerFeatures } from '@erp/config';
import { commitChange, platformApi } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { fromStripe, StripeCurrencyError } from '../adapters/stripe-decimals.ts';
import { countSeats, findMember } from '../auth/index.ts';
import {
  applyPlanChange,
  BillingError,
  cancelWorkspace,
  checkPlanChange,
  createPortalLink,
  createTenantCheckout,
  currentSubscription,
  customerOfTenant,
  END_ASKED,
  END_TAKEN_BACK,
  type EndAction,
  EndRefused,
  endFacts,
  endRecorder,
  openOwnPlan,
  PlanChangeError,
  type PlanChangeRefusal,
  previewPlanChange,
  priceObjectOf,
  type RecordEnd,
  resumeWorkspace,
  sameCurrency,
  stripeClient,
  subscriptionSeats,
  TenantCheckoutError,
  type TenantCheckoutRefusal,
  WorkspaceClosedError,
  workspaceEndOf,
} from '../billing/index.ts';
import { planName } from '../billing/plan-names.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'billing',
  place: 'user',
  labelKey: 'billing:links.billing',
  opens: { route: '/billing' },
  feature: 'core',
  right: 'billingUser',
  order: 20,
});

/**
 * The guard of the billing user's procedures: the caller is the tenant's billing user and the
 * request is not a support session; otherwise `forbidden()` is thrown.
 */
export function billingUserOnly(t: TenantContext, forbidden: () => Error): void {
  if (t.runtime.billingUserId !== t.user.id) throw forbidden();
  if (t.actor.staffId) throw forbidden();
}

const INTERVALS = ['month', 'year'] as const;

/**
 * The price of a plan as `billing.plans` gives it, in the minor units of `@erp/money`; null
 * without a monthly or yearly price, or in a currency of which the amount cannot be said (logged
 * with the plan's key, so staff can tell it from a plan without a price).
 */
export function priceView(
  planKey: string,
  price: Awaited<ReturnType<typeof priceObjectOf>>,
): { unitAmount: number; currency: string; interval: 'month' | 'year' } | null {
  const recurring = price?.recurring;
  if (!price || price.unit_amount === null || !recurring || recurring.interval_count !== 1) {
    return null;
  }
  const interval = INTERVALS.find((i) => i === recurring.interval);
  if (!interval) return null;
  try {
    const unitAmount = fromStripe(price.unit_amount, price.currency, 'up');
    return { unitAmount, currency: price.currency, interval };
  } catch (error) {
    if (!(error instanceof StripeCurrencyError)) throw error;
    console.error(`billing: the plan ${planKey} is shown without a price: ${error.message}`);
    return null;
  }
}

/**
 * The price the workspace pays now; null without a subscription. When Stripe does not answer, it is
 * null too: the plans are still listed, and `checkPlanChange` refuses what cannot be chosen.
 */
async function presentPrice(tenantId: string) {
  const stripe = stripeClient();
  try {
    return (await currentSubscription(tenantId, { stripe }))?.item.price ?? null;
  } catch (error) {
    if (!(error instanceof stripe.errors.StripeError)) throw error;
    console.error('billing: the present price could not be read', scrubError(error));
    return null;
  }
}

/** The name and address of the workspace's billing user, whom to ask; null when nobody is known. */
export async function payerOf(t: TenantContext): Promise<{ name: string; email: string } | null> {
  if (!t.runtime.billingUserId) return null;
  try {
    const found = await findMember(t.headers, t.tenant.id, t.runtime.billingUserId, t.auth);
    return found ? { name: found.name, email: found.email } : null;
  } catch {
    // Who to ask is a convenience: the answer is given without it.
    return null;
  }
}

const iso = (d: Date): string => d.toISOString();

/** Where the billing portal sends the user back: the workspace they came from. */
function returnUrlOf(headers: Headers, hostname: string): string {
  const host = headers.get('host') ?? hostname;
  const local = hostname === 'localhost' || hostname.endsWith('.localhost');
  return `${local ? 'http' : 'https'}://${host}/`;
}

/**
 * What `billing.status` tells of the end: each day that is known. What a cancellation would come to is told
 * only who can make one.
 */
async function endStatus(tenantId: string, billingUser: boolean) {
  const end = await workspaceEndOf(tenantId);
  if (!end) return {};
  const facts = endFacts(end);
  const day = <K extends string>(key: K, at: Date | null) =>
    (at ? { [key]: iso(at) } : {}) as { [P in K]?: string };
  const cancelled = facts.endsAt !== null || facts.endedAt !== null;
  return {
    ...day('endsAt', facts.endsAt),
    ...day('endedAt', facts.endedAt),
    ...day('openUntil', facts.openUntil),
    ...(billingUser ? day('cancelEndsAt', facts.cancelEndsAt) : {}),
    ...((billingUser || cancelled) && facts.keptUntil
      ? { keptUntil: iso(facts.keptUntil), keepDays: facts.keepDays }
      : {}),
    ...(facts.endedDayUnknown ? { endedDayUnknown: true } : {}),
    ...(facts.payOpensDays === null ? {} : { payOpensDays: facts.payOpensDays }),
  };
}

export const billing = {
  status: impl.billing.status.handler(async ({ context }) => {
    const t = tenantContext(context);
    const { runtime } = t;
    const { stage, restrictedAt, shutAt, state, trialEndsAt } = runtime.billing;
    const billingUser = runtime.billingUserId === t.user.id;
    const payer = billingUser ? null : await payerOf(t);
    // The reads `billing.portal` and `billing.checkout` make, and our own rows; nothing is asked of the
    // payment service.
    const portal = (await customerOfTenant(t.tenant.id)) !== null;
    const subscribed = (await subscriptionSeats(t.tenant.id)) !== null;
    return {
      // The name staff gave a public plan; the key for any other plan (../billing/plan-names.ts).
      plan: { key: runtime.planKey, name: await planName(runtime.planKey) },
      seats: { used: await countSeats(t.tenant.id, t.auth), limit: t.limits.seats ?? null },
      pastDueSince: runtime.pastDueSince ? iso(runtime.pastDueSince) : null,
      // `lockAt` is the shut date and `locked` the shut stage (docs/design/part-01.md 4.2).
      lockAt: shutAt ? iso(shutAt) : null,
      locked: stage === 'shut',
      stage,
      readOnlyAt: restrictedAt ? iso(restrictedAt) : null,
      shutAt: shutAt ? iso(shutAt) : null,
      state,
      trialEndsAt: trialEndsAt ? iso(trialEndsAt) : null,
      billingUser,
      ...(await endStatus(t.tenant.id, billingUser)),
      // A member hears of a subscription only that it is over, so that the page does not call the
      // workspace paid up. Without a payment customer there never was one.
      ...(billingUser
        ? { portal, subscribed }
        : { payer, ...(portal && !subscribed ? { subscribed: false } : {}) }),
    };
  }),

  portal: impl.billing.portal.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    try {
      return await createPortalLink(t.tenant.id, returnUrlOf(t.headers, t.tenant.host));
    } catch (error) {
      if (error instanceof BillingError) throw errors.NOT_FOUND();
      throw error;
    }
  }),

  checkout: impl.billing.checkout.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    const base = returnUrlOf(t.headers, t.tenant.host);
    try {
      const session = await createTenantCheckout({
        tenantId: t.tenant.id,
        planKey: input.planKey,
        seats: input.seats,
        email: t.user.email,
        successUrl: `${base}billing?checkout=done`,
        cancelUrl: `${base}billing`,
        seatsInUse: () => countSeats(t.tenant.id, t.auth),
      });
      return { url: session.url };
    } catch (error) {
      // As every route answers for a closed workspace, which this one was not yet when the request came.
      if (error instanceof WorkspaceClosedError) throw errors.NOT_FOUND();
      throw refusalOf(error, errors);
    }
  }),

  cancel: impl.billing.cancel.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    const { endsAt, keptUntil } = await endOrRefuse(t, END_ASKED, errors, (record) =>
      cancelWorkspace(t.tenant.id, new Date(input.endsAt), record),
    );
    return { endsAt: iso(endsAt), keptUntil: keptUntil ? iso(keptUntil) : null };
  }),

  resume: impl.billing.resume.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    await endOrRefuse(t, END_TAKEN_BACK, errors, (record) => resumeWorkspace(t.tenant.id, record));
    return {};
  }),

  plans: impl.billing.plans.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    const stripe = stripeClient();
    const api = platformApi();
    const [seats, listed, present] = await Promise.all([
      subscriptionSeats(t.tenant.id),
      api.plans_public(),
      presentPrice(t.tenant.id),
    ]);
    // The workspace's own plan first when it is not public, as far as it can be bought or kept. Its name
    // is its key, as in `billing.status`, and what staff wrote about it stays with them. Without an answer
    // of Stripe (`present` null) a subscription is taken to run on it; `checkPlanChange` decides. Not asked
    // for a workspace on a listed plan, so that only the others need migration 5988.
    const runsOn = seats === null ? undefined : (present?.lookup_key ?? null);
    const isListed = (key: string) => listed.some((plan) => plan.key === key);
    const own = isListed(t.runtime.planKey) ? null : await openOwnPlan(api, t.tenant.id, runsOn);
    const list =
      !own || isListed(own.key) ? listed : [{ ...own, name: own.key, description: {} }, ...listed];
    const plans = await Promise.all(
      list.map(async (plan) => {
        const price = await priceObjectOf(stripe, plan.key);
        return {
          key: plan.key,
          name: plan.name,
          description: plan.description,
          price: priceView(plan.key, price),
          ...(price && present && !sameCurrency(price, present) ? { otherCurrency: true } : {}),
          seatMin: plan.seatMin,
          seatMax: plan.seatMax,
          features: customerFeatures(plan.features),
        };
      }),
    );
    return {
      current: { planKey: t.runtime.planKey, seats, state: t.runtime.billing.state },
      plans,
    };
  }),

  preview: impl.billing.preview.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    try {
      const change = await checkPlanChange({
        tenantId: t.tenant.id,
        planKey: input.planKey,
        seats: input.seats,
        seatsInUse: () => countSeats(t.tenant.id, t.auth),
      });
      const preview = await previewPlanChange(change, undefined);
      return {
        dueNow: preview.dueNow,
        ...(preview.credit ? { credit: preview.credit } : {}),
        next: {
          amount: preview.next.amount,
          currency: preview.next.currency,
          at: new Date(preview.next.at * 1000).toISOString(),
        },
        ...(preview.ends ? { ends: true } : {}),
        ...(change.current.subscription.status === 'past_due' ? { openInvoice: true } : {}),
        prorationDate: preview.prorationDate,
      };
    } catch (error) {
      throw refusalOf(error, errors);
    }
  }),

  change: impl.billing.change.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    try {
      const change = await checkPlanChange({
        tenantId: t.tenant.id,
        planKey: input.planKey,
        seats: input.seats,
        seatsInUse: () => countSeats(t.tenant.id, t.auth),
      });
      const applied = await applyPlanChange(
        t.tenant.id,
        t.runtime.planKey,
        change,
        input.prorationDate,
        {},
        input.dueNow,
      );
      // Stripe has changed the subscription: the audit row records who did it (no card data), also when
      // another change came right after it.
      await commitChange(t.db, {
        actor: t.actor,
        action: 'billing.change',
        object: { kind: 'tenant', id: t.tenant.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => applied,
        audit: (result) => ({
          before: result.before,
          after: result.after,
          proration: result.proration,
          subscriptionId: change.current.subscription.id,
        }),
        events: (result) => [{ topic: 'billing.changed', payload: { ...result.after } }],
      });
      if (!applied.stands) {
        throw new PlanChangeError({
          kind: 'validation',
          path: 'subscription',
          code: 'changed_meanwhile',
        });
      }
      return { planKey: applied.after.planKey, seats: applied.after.seats };
    } catch (error) {
      throw refusalOf(error, errors);
    }
  }),
};

type BillingErrors = Parameters<Parameters<typeof impl.billing.change.handler>[0]>[0]['errors'];

/** Runs a change of the subscription's end with its audit row; a refusal becomes `VALIDATION`. */
async function endOrRefuse<T>(
  t: TenantContext,
  action: EndAction,
  errors: BillingErrors,
  change: (record: RecordEnd) => Promise<T>,
): Promise<T> {
  try {
    return await change(await endRecorder(t.db, t.actor, action));
  } catch (error) {
    if (!(error instanceof EndRefused)) throw error;
    const { path, code } = error;
    throw errors.VALIDATION({ data: { issues: [{ path, code }] } });
  }
}

/**
 * The answer of a refused change or Checkout: `VALIDATION` with one issue, or `SEAT_LIMIT`;
 * anything else as it is.
 */
function refusalOf(error: unknown, errors: BillingErrors): unknown {
  if (!(error instanceof PlanChangeError) && !(error instanceof TenantCheckoutError)) return error;
  const refusal: PlanChangeRefusal | TenantCheckoutRefusal = error.refusal;
  if (refusal.kind === 'seat_limit') {
    return errors.SEAT_LIMIT({ data: { used: refusal.used, limit: refusal.limit } });
  }
  return errors.VALIDATION({ data: { issues: [{ path: refusal.path, code: refusal.code }] } });
}
