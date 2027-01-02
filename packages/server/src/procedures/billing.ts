// `billing`: the subscription of the workspace. Every procedure is lock-exempt (contract), so a
// read-only or shut workspace can still see why and pay. `portal`, `checkout`, `cancel`, `resume`, `plans`,
// `preview` and `change` are only for the tenant's billing user, signed in by themselves (`billingUserOnly`): changes
// made in the Stripe portal never reach the audit, so a support session (R22: every change audited
// with both identities) cannot open it (finding F-05), nor change the plan (design part 6, 4.3).
// `plans`, `preview` and `change` need the feature `billing.self_service` (design 2.16).
// `checkout` (feature `core`) lets a workspace without a current subscription pay through Stripe
// Checkout: a card-less trial, running or ended, or a workspace made by staff (design 4.3).
// `takeOffer` (feature `billing.offers`) goes on with the offer that follows the present one
// (../billing/take-offer.ts); it is not about a payment, and only the billing user decides it too.
// `cancel` and `resume` (feature `core`: leaving must not depend on a plan) end the subscription for its last
// paid day and take that back (../billing/cancel.ts).

import { customerFeatures } from '@erp/config';
import { commitChange, platformApi } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { countSeats, findMember } from '../auth/index.ts';
import {
  applyPlanChange,
  BillingError,
  billingMode,
  type CheckedChange,
  type CurrentSubscription,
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
  judgeSale,
  mayGoOn,
  nextOfferOf,
  offerAfterEndOf,
  openedAsOwn,
  openOwnPlan,
  PlanChangeError,
  type PlanChangeRefusal,
  planOfPrice,
  presentOfferOf,
  previewPlanChange,
  priceFor,
  type RecordEnd,
  recordOffer,
  resumeWorkspace,
  type ShownPrice,
  shownOrNone,
  shownPrice,
  stripeClient,
  subscriptionSeats,
  TakeOfferError,
  TenantCheckoutError,
  type TenantCheckoutRefusal,
  takeNextOffer,
  WorkspaceClosedError,
  wentOnWith,
  workspaceEndOf,
} from '../billing/index.ts';
import { planName } from '../billing/plan-names.ts';
import { forgetOfferKinds } from '../limits/offer-kinds.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { isBillingUser } from '../shell/rights.ts';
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

type StripePrice = CurrentSubscription['item']['price'];

/** What the workspace pays now. */
export interface Paying {
  tenantId: string;
  /** The seats of the current subscription; null without one. */
  seats: number | null;
  /**
   * The price on it. Null without a subscription, and with one when Stripe does not say it: the plans are
   * still listed then, and `checkPlanChange` refuses what cannot be chosen.
   */
  present: StripePrice | null;
  /** The plan whose price is the one that cannot be read; null while it is known. */
  unread: string | null;
}

export async function payingOf(tenantId: string): Promise<Paying> {
  const seats = await subscriptionSeats(tenantId);
  if (seats === null) return { tenantId, seats, present: null, unread: null };
  const stripe = stripeClient();
  let present: StripePrice | null = null;
  try {
    present = (await currentSubscription(tenantId, { stripe }))?.item.price ?? null;
  } catch (error) {
    if (!(error instanceof stripe.errors.StripeError)) throw error;
    console.error('billing: the present price could not be read', scrubError(error));
  }
  if (present) return { tenantId, seats, present, unread: null };
  const own = await platformApi().tenant_own_plan(tenantId);
  return { tenantId, seats, present, unread: own?.key ?? null };
}

/**
 * What the workspace would pay for a plan, as the next press charges it: for its own plan the price it
 * holds, for another one the price of now (`priceFor`); `held` when a new customer gets another one. Null
 * without a price, and for the own plan while the price on the subscription cannot be read: never the
 * price of now in place of the one that is held. When the payment service does not answer for the price of
 * a plan that is sold by its lookup key, its error is thrown: "no price" is never said of a plan that has one.
 */
export async function priceToShow(
  { tenantId, present, unread }: Paying,
  planKey: string,
): Promise<{ price: ShownPrice | null; held: boolean }> {
  if (unread === planKey) return { price: null, held: false };
  const stripe = stripeClient();
  const choice = await priceFor({ tenantId, planKey, subscribed: present }, { stripe });
  const price = await shownPrice(choice, { stripe });
  return { price, held: price !== null && choice?.held === true };
}

/** The price per seat a checked change is made at, as the preview says it; null when it cannot be said. */
async function priceOfChange({ price }: CheckedChange) {
  const shown = await shownPrice({ by: 'subscription', price, line: null, held: false });
  if (!shown) return null;
  const { unitAmount, currency, interval, tax } = shown;
  return { unitAmount, currency, interval, tax };
}

/**
 * How long `billing.status`, which every page may ask, waits for the price of a plan that is sold by its
 * lookup key, in milliseconds. A price that is a line of ours needs no request.
 */
export const TO_PAY_WAIT_MS = 1_000;

/** The answer of `work`, or null when it takes longer than `ms`; what it then does is nobody's any more. */
async function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What the button "Pay" of a workspace without a current subscription would sell: its own plan for the
 * users it has, at least the plan's smallest number, judged as `billing.checkout` judges it. `noPrice` when
 * the plan has no price, which is then known for certain: the button could only fail. Null when that
 * would be refused, and when the price cannot be said or is not known in time. It is said beside the answer
 * and never keeps it from being given: a failure is logged.
 */
async function toPay(t: TenantContext, used: number) {
  const api = platformApi();
  const { planKey } = t.runtime;
  const tenantId = t.tenant.id;
  const judge = (seats: number) =>
    judgeSale(api, { planKey, seats, opened: openedAsOwn(api, tenantId) });
  try {
    let seats = Math.max(used, 1);
    let judged = await judge(seats);
    if ('refused' in judged && judged.refused.path === 'seats' && judged.refused.bound === 'min') {
      seats = judged.refused.limit;
      judged = await judge(seats);
    }
    if ('refused' in judged) return null;
    const plan = judged.plan.key;
    // Nobody gets here with a current subscription, as in `billing.checkout`.
    const read = async () => {
      const stripe = stripeClient();
      const choice = await priceFor({ tenantId, planKey: plan, subscribed: null }, { stripe });
      return shownOrNone(choice, { stripe });
    };
    const shown = await within(TO_PAY_WAIT_MS, read());
    if (shown?.none) return { noPrice: true as const };
    // A rounded amount times the users is not what the payment page asks for.
    if (!shown?.price || shown.price.rounded) return null;
    const { unitAmount, currency, interval, tax, seller } = shown.price;
    const offered = {
      unitAmount,
      currency,
      interval,
      tax,
      ...(seller ? { seller: seller.name } : {}),
      seats,
      total: unitAmount * seats,
    };
    return { toPay: offered };
  } catch (error) {
    console.error('billing: what is to pay could not be said', scrubError(error));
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

/**
 * `nextPrice` of `billing.status`: the price the company was told of by mail that is still to come (Q42.304),
 * for the billing user alone, as every other amount here. When it cannot be read the page shows the rest
 * without it.
 */
async function nextPriceOf(tenantId: string) {
  const mode = billingMode();
  if (!mode) return {};
  try {
    const next = await platformApi().tenant_price_next(tenantId, mode.livemode);
    if (!next) return {};
    const { amountMinor, currency, interval, tax, notBefore } = next;
    return {
      nextPrice: {
        unitAmount: amountMinor,
        currency: currency.toLowerCase(),
        interval,
        tax,
        from: notBefore ? iso(notBefore) : null,
      },
    };
  } catch (error) {
    console.error('billing: the price to come could not be read', scrubError(error));
    return {};
  }
}

/** The features of the plan and of staff, before the billing state took any away. */
const heldBy = (t: TenantContext): readonly string[] => t.runtime.held ?? t.runtime.features;

/** How long a change of the offer without an audit row is looked for, each time the page asks for the status. */
const OFFER_ROW_MS = 30 * 86_400_000;

/**
 * The offer in force, for everybody, and the one the billing user can go on with, for `billing.status`. When
 * one cannot be read, the page shows the rest without it. `endable`: a subscription runs on and could be cancelled,
 * which is read about before it is done.
 */
async function offersOf(t: TenantContext, people: number, endable: boolean) {
  const { billing } = t.runtime;
  const quietly = async <T>(what: string, read: () => Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      console.error(`billing: ${what}`, scrubError(error));
      return null;
    }
  };
  const mayTake = isBillingUser(t);
  const told = mayTake && mayGoOn(heldBy(t), billing);
  const [offer, next, afterEnd] = await Promise.all([
    quietly('the present offer could not be read', () =>
      presentOfferOf(t.tenant.id, { held: heldBy(t), limits: t.limits, billing }),
    ),
    told
      ? quietly('the next offer could not be read', () => nextOfferOf(t.tenant.id, people))
      : null,
    told && endable
      ? quietly('the offer after an end could not be read', () =>
          offerAfterEndOf(t.tenant.id, people),
        )
      : null,
  ]);
  // The offer was taken and its audit row could not be written: whoever took it looks at this page next.
  if (mayTake) {
    await quietly('the audit row of an offer could not be written', () =>
      recordOffer(t.db, t.actor, null, new Date(Date.now() - OFFER_ROW_MS)),
    );
  }
  return {
    ...(offer ? { offer } : {}),
    ...(next ? { nextOffer: next } : {}),
    ...(afterEnd ? { offerAfterEnd: afterEnd } : {}),
  };
}

export const billing = {
  status: impl.billing.status.handler(async ({ context }) => {
    const t = tenantContext(context);
    const { runtime } = t;
    const { stage, restrictedAt, shutAt, state, trialEndsAt } = runtime.billing;
    const billingUser = runtime.billingUserId === t.user.id;
    const payer = billingUser ? null : await payerOf(t);
    // The reads `billing.portal` and `billing.checkout` make, and our own rows. The payment service is asked
    // for nothing but the price of a plan sold by its lookup key, and not waited for (`toPay`).
    const portal = (await customerOfTenant(t.tenant.id)) !== null;
    const subscribed = (await subscriptionSeats(t.tenant.id)) !== null;
    const used = await countSeats(t.tenant.id, t.auth);
    // Not for a support session, for which `billing.checkout` sells nothing either.
    const offered = !subscribed && isBillingUser(t) ? await toPay(t, used) : null;
    const end = await endStatus(t.tenant.id, billingUser);
    return {
      // The name staff gave a public plan; the key for any other plan (../billing/plan-names.ts).
      plan: { key: runtime.planKey, name: await planName(runtime.planKey) },
      seats: { used, limit: t.limits.seats ?? null },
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
      ...end,
      // A member hears of a subscription only that it is over, so that the page does not call the
      // workspace paid up. Without a payment customer there never was one.
      ...(billingUser
        ? { portal, subscribed }
        : { payer, ...(portal && !subscribed ? { subscribed: false } : {}) }),
      ...offered,
      // Nobody is asked without a subscription: what is to pay (`offered`) has the price given already.
      ...(subscribed && isBillingUser(t) ? await nextPriceOf(t.tenant.id) : {}),
      ...(await offersOf(t, used, 'cancelEndsAt' in end)),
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

  takeOffer: impl.billing.takeOffer.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    // Asked here and not by the door: the plan of an offer that was taken may lack the feature.
    if (
      !mayGoOn(heldBy(t), t.runtime.billing) &&
      !(isBillingUser(t) && (await wentOnWith(t.tenant.id, input.offerId)))
    ) {
      throw errors.NOT_FOUND();
    }
    billingUserOnly(t, () => errors.FORBIDDEN());
    try {
      const taken = await takeNextOffer(t.tenant.id, t.user.id, input.offerId);
      try {
        await recordOffer(t.db, t.actor, taken.taken ? taken.beforePlan : null);
      } catch (error) {
        // The offer stands, so the customer is told so; the page asks for the status next, which writes the row.
        console.error('billing: the audit row of an offer could not be written', scrubError(error));
      }
      // What this process keeps of the company is read anew at once; elsewhere it is 30 seconds old at most.
      forgetOfferKinds(t.tenant.id);
      await context.runtimeNow?.({ fresh: true });
      return { planKey: taken.planKey, offerId: taken.offerId };
    } catch (error) {
      if (error instanceof WorkspaceClosedError) throw errors.NOT_FOUND();
      if (!(error instanceof TakeOfferError)) throw error;
      const { refusal } = error;
      if (refusal.kind === 'not_theirs') throw errors.FORBIDDEN();
      if (refusal.kind === 'seat_limit') {
        throw errors.SEAT_LIMIT({ data: { used: refusal.used, limit: refusal.limit } });
      }
      throw errors.VALIDATION({ data: { issues: [{ path: 'offerId', code: refusal.code }] } });
    }
  }),

  plans: impl.billing.plans.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    billingUserOnly(t, () => errors.FORBIDDEN());
    const api = platformApi();
    const [listed, paying] = await Promise.all([api.plans_public(), payingOf(t.tenant.id)]);
    const { seats, present } = paying;
    // The workspace's own plan first when it is not public, as far as it can be bought or kept. Its name
    // is its key, as in `billing.status`, and what staff wrote about it stays with them. Without an answer
    // of Stripe (`present` null) a subscription is taken to run on it; `checkPlanChange` decides. Not asked
    // for a workspace on a listed plan, so that only the others need migration 5988.
    const runsOn =
      seats === null ? undefined : present ? (await planOfPrice(present)).planKey : null;
    const isListed = (key: string) => listed.some((plan) => plan.key === key);
    const own = isListed(t.runtime.planKey) ? null : await openOwnPlan(api, t.tenant.id, runsOn);
    const list =
      !own || isListed(own.key) ? listed : [{ ...own, name: own.key, description: {} }, ...listed];
    const plans = await Promise.all(
      list.map(async (plan) => {
        const { price, held } = await priceToShow(paying, plan.key);
        return {
          key: plan.key,
          name: plan.name,
          description: plan.description,
          price: price && {
            unitAmount: price.unitAmount,
            currency: price.currency,
            interval: price.interval,
            tax: price.tax,
          },
          ...(held ? { held: true as const } : {}),
          ...(price && present && price.currency.toLowerCase() !== present.currency.toLowerCase()
            ? { otherCurrency: true }
            : {}),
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
      const price = await priceOfChange(change);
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
        ...(price ? { price } : {}),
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
      if (input.price) {
        // The amount due now is the same at two prices when nothing is due now: the price itself is compared
        // with the one this very change is made at, and never used.
        const now = await priceOfChange(change);
        const { unitAmount, currency, interval, tax } = input.price;
        const same =
          now?.unitAmount === unitAmount &&
          now.currency === currency &&
          now.interval === interval &&
          now.tax === tax;
        if (!same) {
          throw new PlanChangeError({
            kind: 'validation',
            path: 'dueNow',
            code: 'amount_changed',
          });
        }
      }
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
