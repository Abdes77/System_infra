// Billing (docs/ARCHITECTURE.md section 12): Stripe through the plugin of the sign-in library,
// subscriptions owned by the organization with quantity = seats, verified webhooks applied
// once each, and the seat limit taken from the subscription.
import {
  type BillingState,
  platformApi,
  platformApiIn,
  type SqlRunner,
  type TenantRuntime,
  type WorkspaceEnd,
} from '@erp/db';
import { workspaceEndOf } from './end.ts';
import { allowanceIn } from './state.ts';
import { seatsAndEnd, subscriptionSeats } from './store.ts';
import type { BillingDeps } from './types.ts';

export {
  fromStripe,
  STRIPE_DIGITS,
  StripeCurrencyError,
  toStripe,
} from '../adapters/stripe-decimals.ts';
export { runsAtStripe } from './ask-end.ts';
export { type BeyondInput, billedBeyondOf } from './beyond.ts';
export {
  type Cancelled,
  cancelWorkspace,
  type EndChanged,
  EndRefused,
  type RecordEnd,
  resumeWorkspace,
} from './cancel.ts';
export { END_ASKED, END_TAKEN_BACK, type EndAction, endRecorder } from './cancel-record.ts';
export {
  type AppliedChange,
  applyPlanChange,
  type CheckedChange,
  type CurrentSubscription,
  checkPlanChange,
  currentSubscription,
  PlanChangeError,
  type PlanChangeRefusal,
  type PlanChangeRequest,
  PRORATION_WINDOW,
  previewPlanChange,
  prorationDateAllowed,
  prorationOf,
  sameCurrency,
  yearlyAmount,
} from './change.ts';
export {
  BillingError,
  type BillingRefusal,
  type CheckoutInput,
  checkoutParams,
  createCheckout,
  createPortalLink,
  createTenantCheckout,
  priceObjectOf,
  priceOf,
  TenantCheckoutError,
  type TenantCheckoutInput,
  type TenantCheckoutRefusal,
  TRIAL_DAYS_MAX,
} from './checkout.ts';
export {
  CLOSING_MARK,
  ClosingRefused,
  type EndedForClosing,
  endForClosing,
  expireOpenCheckout,
  type GoesOn,
  goOnAfterOpening,
} from './closing.ts';
export { endFacts, workspaceEndOf } from './end.ts';
export { HANDLED_EVENTS, onBillingEvent, subscriptionFields } from './events.ts';
export {
  billingChanges,
  DAY_MS,
  DEFAULT_GRACE_DAYS,
  DEFAULT_SHUT_DAYS,
  daysLeft,
  lockAtOf,
  noteBillingChange,
  type StageInput,
  stageOf,
} from './grace.ts';
export { onPaid } from './hooks.ts';
export {
  METER_AFTER_CURSOR,
  METER_CALL_MS,
  METER_CURSOR,
  METER_EVENT,
  METER_EVERY_MS,
  METER_LOOK_EVERY_MS,
  METER_MIN_BUDGET_MS,
  METER_REPORT_JOB,
  METER_SLICE_MS,
  type MeterReportMemory,
  type MeterReportOptions,
  type MeterReportResult,
  meterReportJob,
  meterReportMemory,
  runMeterReport,
} from './meter-job.ts';
export {
  mayGoOn,
  nextOfferOf,
  offerAfterEndOf,
  presentOfferOf,
  type ShownNextOffer,
} from './next-offer.ts';
export {
  type EndedCheckout,
  endStoredCheckout,
  finishSignupPayment,
  signupPayment,
  WorkspaceClosedError,
} from './open-checkout.ts';
export { type PlaceTaken, takePlace } from './places.ts';
export {
  billingPlugin,
  PLAN_KEY,
  PLAN_LIST_TTL_MS,
  type PluginPlan,
  pluginPlans,
} from './plugin.ts';
export { noteBilledBefore } from './price-grant.ts';
export {
  type BillingMode,
  billingMode,
  chargedPrice,
  checkLine,
  compareWithLine,
  type LineCheck,
  type PriceChoice,
  planOfPrice,
  priceFor,
  type ShownPrice,
  salePrice,
  shownOrNone,
  shownPrice,
  storedPrice,
} from './prices.ts';
export {
  EVENT_STRIPE_MS,
  idOf,
  putChargeRefunds,
  putDisputeRevenue,
  putInvoiceRevenue,
  REVENUE_BATCH,
  REVENUE_EVENTS,
  type RevenueDeps,
  type RevenueResult,
  revenueOfEvent,
  subscriptionOfInvoice,
} from './revenue.ts';
export {
  assertSignupSale,
  judgeSale,
  openedAsOwn,
  openOwnPlan,
  SaleError,
  type SaleRefusal,
} from './sale.ts';
export {
  isPriceAway,
  priceOfLine,
  priceView,
  type Sale,
  type SalePrice,
  type SaleTax,
  saleOf,
  salePriceOf,
  saleUnasked,
} from './sale-price.ts';
export {
  allowanceIn,
  applyReadOnly,
  applyTrial,
  type FeaturesAndLimits,
  LOCK_EXEMPT_FEATURES,
  lockExemptFeaturesOf,
  tenantAllowance,
} from './state.ts';
export { customerOfTenant, subscriptionSeats } from './store.ts';
export {
  type CancelOutcome,
  type ChangePreview,
  ChangePreviewError,
  type ChangePreviewInput,
  cancelSubscription,
  createStripeClient,
  ensureMeteredItem,
  findMeter,
  type MeterEventInput,
  type MeteredItemInput,
  type MeteredItemOutcome,
  type MeterSumInput,
  type Money,
  meteredPrice,
  meterSum,
  type ProrationBehavior,
  previewChange,
  reportMeterEvent,
  STRIPE_MOCK_URL,
  STRIPE_MOCK_WEBHOOK_SECRET,
  type SubscriptionChange,
  seatItem,
  stripeClient,
  stripeWebhookSecret,
  updateSubscription,
  usesStripeMock,
} from './stripe.ts';
export { recordOffer, TakeOfferError, takeNextOffer, wentOnWith } from './take-offer.ts';
export type { BillingDeps } from './types.ts';
export {
  receiveWebhook,
  STRIPE_WEBHOOK_PATH,
  verifiedEvent,
  WebhookError,
} from './webhook.ts';

/**
 * The limits with `seats` from the subscription: its quantity, capped by the plan's (and
 * overrides') `seats` when those set one. Without a current subscription the limits stay as
 * they are (a workspace made by staff or seeds).
 */
export function limitsWithSeats(
  limits: Readonly<Record<string, number>>,
  quantity: number | null,
): Record<string, number> {
  if (quantity === null) return { ...limits };
  const cap = limits.seats;
  return { ...limits, seats: typeof cap === 'number' ? Math.min(cap, quantity) : quantity };
}

/** The tenant's limits as the request context holds them (`limits.seats` from the subscription). */
export async function tenantLimits(
  tenantId: string,
  runtime: Pick<TenantRuntime, 'limits'>,
  deps: Pick<BillingDeps, 'db'> = {},
): Promise<Record<string, number>> {
  return limitsWithSeats(runtime.limits, await subscriptionSeats(tenantId, deps.db));
}

/**
 * The number of users in force for the tenant, for whoever is invited and whoever joins: a running
 * trial's own where its offer names one, with a card never above the bought seats, else the one of the
 * plan, the overrides and the bought seats. Put together as the request path does (`runtimeReader`),
 * but read now, not from its copy. Null: no number, or no such tenant. `on`: the open transaction of the
 * platform to read it in, on its one connection; whoever holds the lock of the seats (../auth/seats.ts)
 * gives it, and sees what the transaction wrote.
 */
export async function seatsInForce(tenantId: string, on?: SqlRunner): Promise<number | null> {
  const api = on ? platformApiIn(on) : platformApi();
  const runtime = await api.tenant_runtime(tenantId);
  if (!runtime) return null;
  const [bought, billing] = await Promise.all([
    subscriptionSeats(tenantId, on),
    api.billing_state(tenantId),
  ]);
  const limits = limitsWithSeats(runtime.limits, bought);
  const current = { features: [...runtime.features], limits };
  return allowanceIn(current, billing, bought).limits.seats ?? null;
}

/**
 * `tenantLimits` for the member's request path, and what a workspace that is cancelled or shut is
 * (`WorkspaceEnd`; null for every other one). Who pays and stays costs no question more: the seats come with
 * the answer whether a cancellation is stored.
 */
export async function tenantLimitsAndEnd(
  tenantId: string,
  runtime: Pick<TenantRuntime, 'limits'>,
  billing: Promise<Pick<BillingState, 'stage'>>,
): Promise<{ limits: Record<string, number>; bought: number | null; end: WorkspaceEnd | null }> {
  const [{ seats, cancelled }, { stage }] = await Promise.all([seatsAndEnd(tenantId), billing]);
  return {
    limits: limitsWithSeats(runtime.limits, seats),
    bought: seats,
    end: cancelled || stage === 'shut' ? await workspaceEndOf(tenantId) : null,
  };
}
