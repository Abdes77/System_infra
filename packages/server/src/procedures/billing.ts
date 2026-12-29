// `billing`: the subscription of the workspace. Every procedure is lock-exempt (contract), so a
// read-only or shut workspace can still see why and pay. `portal`, `checkout`, `plans`, `preview`
// and `change` are only for the tenant's billing user, signed in by themselves (`billingUserOnly`): changes
// made in the Stripe portal never reach the audit, so a support session (R22: every change audited
// with both identities) cannot open it (finding F-05), nor change the plan (design part 6, 4.3).
// `plans`, `preview` and `change` need the feature `billing.self_service` (design 2.16).
// `checkout` (feature `core`) lets a workspace without a current subscription pay through Stripe
// Checkout: a card-less trial, running or ended, or a workspace made by staff (design 4.3).

import { customerFeatures } from '@erp/config';
import { commitChange, platformApi } from '@erp/db';
import { countSeats, findMember } from '../auth/index.ts';
import {
  applyPlanChange,
  BillingError,
  checkPlanChange,
  createPortalLink,
  createTenantCheckout,
  PlanChangeError,
  type PlanChangeRefusal,
  previewPlanChange,
  priceObjectOf,
  stripeClient,
  subscriptionSeats,
  TenantCheckoutError,
  type TenantCheckoutRefusal,
} from '../billing/index.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/**
 * The guard of the billing user's procedures: the caller is the tenant's billing user and the
 * request is not a support session; otherwise `forbidden()` is thrown.
 */
export function billingUserOnly(t: TenantContext, forbidden: () => Error): void {
  if (t.runtime.billingUserId !== t.user.id) throw forbidden();
  if (t.actor.staffId) throw forbidden();
}

const INTERVALS = ['month', 'year'] as const;

/** The price of a plan as `billing.plans` gives it; null without a monthly or yearly price. */
export function priceView(
  price: Awaited<ReturnType<typeof priceObjectOf>>,
): { unitAmount: number; currency: string; interval: 'month' | 'year' } | null {
  const recurring = price?.recurring;
  if (!price || price.unit_amount === null || !recurring || recurring.interval_count !== 1) {
    return null;
  }
  const interval = INTERVALS.find((i) => i === recurring.interval);
  return interval ? { unitAmount: price.unit_amount, currency: price.currency, interval } : null;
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

export const billing = {
  status: impl.billing.status.handler(async ({ context }) => {
    const t = tenantContext(context);
    const { runtime } = t;
    const { stage, restrictedAt, shutAt, state, trialEndsAt } = runtime.billing;
    const billingUser = runtime.billingUserId === t.user.id;
    const payer = billingUser ? null : await payerOf(t);
    return {
      // Plan names are kept by staff in `platform.plans`, which the client role cannot read;
      // the key names the plan.
      plan: { key: runtime.planKey, name: runtime.planKey },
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
      ...(billingUser ? {} : { payer }),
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
      throw refusalOf(error, errors);
    }
  }),

  plans: impl.billing.plans.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    const stripe = stripeClient();
    const [seats, list] = await Promise.all([
      subscriptionSeats(t.tenant.id),
      platformApi().plans_public(),
    ]);
    const plans = await Promise.all(
      list.map(async (plan) => ({
        key: plan.key,
        name: plan.name,
        description: plan.description,
        price: priceView(await priceObjectOf(stripe, plan.key)),
        seatMin: plan.seatMin,
        seatMax: plan.seatMax,
        features: customerFeatures(plan.features),
      })),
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
        next: {
          amount: preview.next.amount,
          currency: preview.next.currency,
          at: new Date(preview.next.at * 1000).toISOString(),
        },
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
      );
      // Stripe has changed the subscription: the audit row records who did it (no card data).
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
      return { planKey: applied.after.planKey, seats: applied.after.seats };
    } catch (error) {
      throw refusalOf(error, errors);
    }
  }),
};

type BillingErrors = Parameters<Parameters<typeof impl.billing.change.handler>[0]>[0]['errors'];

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
