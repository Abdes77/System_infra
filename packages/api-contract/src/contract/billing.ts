// `billing`: the subscription of the workspace. Lock-exempt, so a locked workspace can pay.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { seatsSchema } from './members.ts';

/**
 * The non-payment stage of the workspace (docs/design/part-01.md 2.5): `ok` while nothing is
 * overdue, `past_due` before `readOnlyAt`, `restricted` (reads only) before `shutAt`, then `shut`.
 */
export const billingStageSchema = z.enum(['ok', 'past_due', 'restricted', 'shut']);

/**
 * The billing state of the workspace (docs/design/part-06.md 2.13): `trialing` during a trial,
 * `active` when paid, then `past_due`, `restricted` and `shut` as the stage of the same name;
 * `closed` only for a trial that ended unpaid (such a workspace is no longer found).
 */
export const billingStateNameSchema = z.enum([
  'trialing',
  'active',
  'past_due',
  'restricted',
  'shut',
  'closed',
]);

const exempt = { feature: 'core', scope: 'tenant', lockExempt: true } as const;

/** Whether an amount holds the tax; `unspecified`: the price does not say. */
const priceTaxSchema = z.enum(['exclusive', 'inclusive', 'unspecified']);

/**
 * The offer the company can go on with now, as `billing.takeOffer` would give it; `id` says which version was
 * read. Given only to the billing user, only with the feature `billing.offers`, and only while it can be taken,
 * or while the day is known from which it can (`from`).
 */
export const nextOfferSchema = z.object({
  id: z.string(),
  /** Language maps; absent when staff wrote none. */
  title: z.record(z.string(), z.string()).optional(),
  description: z.record(z.string(), z.string()).optional(),
  /** How long it runs from the day it is taken; absent: it has no end. */
  days: z.number().int().optional(),
  /** The feature keys the workspace would have with it, sorted, and those of its plan it leaves out. */
  features: z.array(z.string()),
  featuresOff: z.array(z.string()),
  /** The numbers that would hold; null: no number. */
  limits: z.object({ seats: z.number().nullable(), records: z.number().nullable() }),
  /** The keys of the record types that can be added to and changed; absent: all. */
  kinds: z.array(z.string()).optional(),
  /** False while more people, open invitations included, are in the workspace than it allows. */
  fits: z.boolean(),
  /**
   * The day (ISO) access ends, of a workspace that is cancelled and still open: from then on the offer can be
   * taken, and until then `billing.takeOffer` refuses it. Absent: it can be taken now.
   */
  from: z.string().optional(),
});
export type BillingNextOffer = z.infer<typeof nextOfferSchema>;

/** The offer in force: a running one, or one without an end. */
export const presentOfferSchema = z.object({
  /** Language maps; absent when staff wrote none. */
  title: z.record(z.string(), z.string()).optional(),
  description: z.record(z.string(), z.string()).optional(),
  /** How long it runs in all; absent: it has no end. Its last day is `trialEndsAt`. */
  days: z.number().int().optional(),
  /** The feature keys of the plan it leaves out, sorted. */
  featuresOff: z.array(z.string()),
  /** The numbers in force; null: no number. */
  limits: z.object({ seats: z.number().nullable(), records: z.number().nullable() }),
  /** The keys of the record types that can be added to and changed; absent: all. */
  kinds: z.array(z.string()).optional(),
});
export type BillingPresentOffer = z.infer<typeof presentOfferSchema>;

export const billingStatusSchema = z.object({
  plan: z.object({ key: z.string(), name: z.string() }),
  seats: seatsSchema,
  pastDueSince: z.string().nullable(),
  /** When the workspace shuts if nothing is paid (equals `shutAt`); `null` while nothing is overdue. */
  lockAt: z.string().nullable(),
  /** The workspace is shut (`stage === 'shut'`). */
  locked: z.boolean(),
  stage: billingStageSchema.optional(),
  /** When the workspace becomes read-only if nothing is paid; `null` while nothing is overdue. */
  readOnlyAt: z.string().nullable().optional(),
  /** When the workspace shuts if nothing is paid; `null` while nothing is overdue. */
  shutAt: z.string().nullable().optional(),
  /** The billing state: `trialing`, `active`, `past_due`, `restricted`, `shut` or `closed`. */
  state: billingStateNameSchema.optional(),
  /** When the trial ends (ISO date); `null` outside a trial. */
  trialEndsAt: z.string().nullable().optional(),
  /** The user is the tenant's billing user and may open the portal. */
  billingUser: z.boolean(),
  /**
   * The workspace has a customer at the payment service, so `billing.portal` has a page to open;
   * given only to the billing user.
   */
  portal: z.boolean().optional(),
  /**
   * The workspace has a current subscription; while it has none `billing.checkout` sells one, also
   * after one that ended. Given to the billing user; to anyone else only as `false`, when the
   * workspace has a payment customer and pays for nothing any more.
   */
  subscribed: z.boolean().optional(),
  /**
   * The last day (ISO date) of a workspace that is cancelled and still open: the last paid one while a
   * subscription, a trial with a card too, runs until then, and nothing is charged after it; once it ended,
   * the day it is open until. Absent while it goes on, without a subscription, once access ended, and while
   * an ended workspace is open without a day.
   */
  endsAt: z.string().optional(),
  /**
   * The last paid day (ISO date) a cancellation made now would have; `billing.cancel` takes it back. Given
   * to the billing user while a subscription runs on and that day is known.
   */
  cancelEndsAt: z.string().optional(),
  /** The last paid day of a workspace whose access ended because it was cancelled, not for a debt. */
  endedAt: z.string().optional(),
  /** The day access ends or ended, where it is later than the last paid day (14 days more, say). */
  openUntil: z.string().optional(),
  /**
   * The day the data is kept until, after that it can be deleted; while the workspace is not cancelled, given
   * only to the billing user, as if it were cancelled now. Absent while no such day is known.
   */
  keptUntil: z.string().optional(),
  /** The days the data is kept after access ended; given with `keptUntil`. */
  keepDays: z.number().int().optional(),
  /** `true`: the subscription ended and no last day is known; the workspace stays open. Else absent. */
  endedDayUnknown: z.boolean().optional(),
  /**
   * Something is owed and the subscription is over: paying opens the workspace for this many days, after
   * that a new plan has to be bought. Else absent.
   */
  payOpensDays: z.number().int().optional(),
  /** Who to ask to pay; given to everyone but the billing user, and only when it is known. */
  payer: z.object({ name: z.string(), email: z.string() }).nullable().optional(),
  /** Absent while no offer is in force, and when it cannot be read. */
  offer: presentOfferSchema.optional(),
  nextOffer: nextOfferSchema.optional(),
  /**
   * What the company could go on with if `billing.cancel` were called now, with `from`, the day access would then
   * end (`cancelEndsAt`, or a later day that staff gave): as things stand, for the offer can be ended, used up or
   * changed before that day. Given as `nextOffer` is, and only while the subscription runs on, uncancelled and with
   * nothing owed.
   */
  offerAfterEnd: nextOfferSchema.optional(),
  /**
   * What `billing.checkout` would sell now for the plan of the workspace: the price it holds since its
   * signup, else the one of now. Given to the billing user, signed in by themselves, of a workspace
   * without a current subscription; absent when nothing would be sold, or when the price cannot be said
   * quickly or exactly. It is shown, never sent back.
   */
  toPay: z
    .object({
      /** Per seat and interval, in minor units. */
      unitAmount: z.number().int(),
      /** Lower case. */
      currency: z.string(),
      interval: z.enum(['month', 'year']),
      tax: priceTaxSchema,
      /** The name of the company that sells; absent: it is not known here. */
      seller: z.string().optional(),
      /** The users there are, at least the plan's smallest number. */
      seats: z.number().int(),
      /** `unitAmount` for all `seats`, per `interval`. */
      total: z.number().int(),
    })
    .optional(),
  /**
   * `true`: there is no price for the plan of the workspace, so `billing.checkout` cannot sell it. Given to whom
   * `toPay` is given, never beside it; absent in every other case, also when the price is only not known now.
   */
  noPrice: z.literal(true).optional(),
  /**
   * The price per user the company was told of by mail and does not pay yet on its subscription; only for the
   * billing user, signed in by themselves. Without a subscription the price stands in `toPay`.
   * `from` (ISO, midnight UTC): it counts from the first billing period that begins on or after that day.
   * Null: from the next bill.
   */
  nextPrice: z
    .object({
      /** In minor units. */
      unitAmount: z.number().int(),
      /** Lower case. */
      currency: z.string(),
      interval: z.enum(['month', 'year']),
      tax: priceTaxSchema,
      from: z.string().nullable(),
    })
    .optional(),
});

/**
 * The plan and seat changes of the billing user (docs/design/part-06.md 2.16 and 4.3): lock-exempt,
 * so a read-only or shut workspace can still change what it pays for.
 */
const selfService = { feature: 'billing.self_service', scope: 'tenant', lockExempt: true } as const;

const planKeySchema = z.string().min(1).max(64);
const seatCountSchema = z.number().int().min(1).max(100_000);

/**
 * The codes of a refused `billing.checkout` (`VALIDATION`, `data.issues[0].code`). A client shows a
 * general text for a code it does not know; codes are only ever added.
 */
export const BILLING_CHECKOUT_REFUSALS = [
  'has_subscription',
  /** Paid a moment ago, the subscription is not here yet: "your payment is being processed". */
  'payment_processing',
  'plan_not_available',
  'seats_out_of_range',
  'no_price',
] as const;
export type BillingCheckoutRefusal = (typeof BILLING_CHECKOUT_REFUSALS)[number];

/**
 * The codes of a refused `billing.preview` or `billing.change` (`VALIDATION`,
 * `data.issues[0].code`). A client shows a general text for a code it does not know; codes are only
 * ever added.
 */
export const BILLING_CHANGE_REFUSALS = [
  'no_subscription',
  /**
   * Neither a public, active plan nor the workspace's own one, or priced in another currency than the
   * subscription.
   */
  'plan_not_available',
  'seats_out_of_range',
  'no_price',
  'invalid_proration_date',
  /** What the change costs cannot be said now: no amount is shown and nothing was changed. */
  'preview_unavailable',
  /** Another amount than `dueNow`, or another price, would be charged: nothing was changed, preview again. */
  'amount_changed',
  /**
   * The subscription was written while the change was on its way: read it again, preview again. Never
   * say that nothing was changed or charged: when the other change came right after this one, Stripe
   * had made this one too.
   */
  'changed_meanwhile',
  /** The plan is paid by another interval than the metered use of the subscription (T06D). */
  'metered_interval',
] as const;
export type BillingChangeRefusal = (typeof BILLING_CHANGE_REFUSALS)[number];

/**
 * The codes of a refused `billing.cancel` or `billing.resume` (`VALIDATION`, `data.issues[0].code`). A
 * client shows a general text for a code it does not know; codes are only ever added.
 */
export const BILLING_CANCEL_REFUSALS = [
  /** There is no subscription that runs. */
  'no_subscription',
  /**
   * The last day is another one than the customer read, or the subscription changed meanwhile: read
   * `billing.status` again. Never say that nothing was changed: when it was renewed or changed right beside
   * the cancellation, that was made all the same.
   */
  'changed_meanwhile',
  /** Of `billing.resume`: the subscription is over, a new plan has to be bought. */
  'already_ended',
] as const;
export type BillingCancelRefusal = (typeof BILLING_CANCEL_REFUSALS)[number];

/**
 * The codes of a refused `billing.takeOffer` (`VALIDATION` at `offerId`, `data.issues[0].code`). A client
 * shows a general text for a code it does not know; codes are only ever added.
 */
export const BILLING_TAKE_OFFER_REFUSALS = [
  /** The workspace has a subscription that runs, also one that is cancelled to a day to come. */
  'has_subscription',
  /** It is not in an offer that runs, nor in the read-only time after one. */
  'not_open',
  /** No offer follows, or only one that needs a card. */
  'no_offer',
  /** What follows is another version than the one read, or is not given any more: read `billing.status` again. */
  'offer_changed',
  /** The person has as many workspaces on such an offer as one person may have, or had it once before. */
  'already_used',
  /** A payment was made a moment ago and is on its way: ask again in a moment. */
  'payment_processing',
  /** Its plan is over and it can still be used: from the day access ends. */
  'not_ended',
  /** Its plan is over and something is owed: that is paid first, and then it can be taken once access has ended. */
  'has_debt',
  /** Its data is being removed. */
  'deletion_started',
] as const;
export type BillingTakeOfferRefusal = (typeof BILLING_TAKE_OFFER_REFUSALS)[number];

/** An amount in the minor units of `@erp/money` with its currency (lower case, as Stripe writes it). */
export const moneySchema = z.object({ amount: z.number().int(), currency: z.string() });

/**
 * A plan the workspace may choose, with its per-seat price: a public, active one, or its own. Of its own
 * plan `price` is the one it holds, of another one the price of now. `price`
 * is null when the plan has no Stripe price by the month or year, or one in a currency Stripe does not
 * list (the server logs which plan), and, of the own plan alone, while the price on the subscription cannot
 * be read. When the price of another plan cannot be read, the whole answer fails.
 */
export const billingPlanSchema = z.object({
  key: z.string(),
  /** Of the workspace's own plan that is not public: its key again, with an empty `description`. */
  name: z.string(),
  /** A language map. */
  description: z.record(z.string(), z.string()),
  price: z
    .object({
      /** Per seat and interval, in minor units. */
      unitAmount: z.number().int(),
      currency: z.string(),
      interval: z.enum(['month', 'year']),
      tax: priceTaxSchema.optional(),
    })
    .nullable(),
  /** True when `price` is not what a new customer of the plan gets now. Left out otherwise. */
  held: z.literal(true).optional(),
  /**
   * True when the workspace's subscription is in another currency than this plan: it cannot be
   * chosen (`billing.preview` and `billing.change` answer `plan_not_available`). Left out otherwise.
   */
  otherCurrency: z.boolean().optional(),
  seatMin: z.number().int(),
  seatMax: z.number().int().nullable(),
  /** The feature keys of the plan, sorted. */
  features: z.array(z.string()),
});

export const billingPlansSchema = z.object({
  current: z.object({
    planKey: z.string(),
    /** The seats of the current subscription; null without one. */
    seats: z.number().int().nullable(),
    state: billingStateNameSchema,
  }),
  plans: z.array(billingPlanSchema),
});

/** The price per seat of a plan, as `billing.preview` shows it and `billing.change` takes it back. */
const seatPriceSchema = z.strictObject({
  /** Per seat and interval, in minor units. */
  unitAmount: z.number().int(),
  /** Lower case. */
  currency: z.string().max(8),
  interval: z.enum(['month', 'year']),
  tax: priceTaxSchema,
});

/**
 * What a change costs. No amount holds tax that is not in the price, nor the balance of the
 * workspace's account at Stripe (a credit staff gave lowers the real charge): a page says so always.
 */
export const billingPreviewSchema = z.object({
  /**
   * What the change invoices at once, the credit for unused time taken off; 0 when nothing is
   * invoiced now, never below 0. `billing.change` takes it back.
   */
  dueNow: moneySchema,
  /**
   * What the customer gets back at the change, above 0: it is not paid out but used by the next
   * invoices. Left out when there is none.
   */
  credit: moneySchema.optional(),
  /**
   * The next invoice after the change, as much of `credit` as it can use already taken off; `at` is
   * its date (ISO). Nothing of `dueNow` is in it.
   */
  next: moneySchema.extend({ at: z.string() }),
  /**
   * True when the subscription is set to end and no new period follows: `next.at` is the day it
   * ends, and `next.amount` is 0 or what still waits for an invoice. Left out otherwise.
   */
  ends: z.boolean().optional(),
  /**
   * True while an earlier invoice is not paid (past due): it is owed besides every amount here, and
   * the change does not pay it. Left out otherwise.
   */
  openInvoice: z.boolean().optional(),
  /** The second (Unix time) the amounts were prorated for; `billing.change` takes it back. */
  prorationDate: z.number().int(),
  /**
   * The price the plan is paid at after the change; `billing.change` takes it back. Left out for a price
   * that cannot be said so (each three months, say).
   */
  price: seatPriceSchema.optional(),
});

export const billing = {
  status: procedure({ ...exempt, effect: 'read' }).output(billingStatusSchema),
  /** A billing portal session; only for the billing user. */
  portal: procedure({ ...exempt, effect: 'change' }).output(z.object({ url: z.string() })),
  /**
   * A Stripe Checkout session that gives the workspace itself a subscription of `seats` seats of
   * a public, active plan, or of its own plan while that is active: the way a card-less trial (running
   * or ended) or a workspace made by staff pays. Refused (`VALIDATION`, a code of `BILLING_CHECKOUT_REFUSALS`) while the workspace
   * has a current subscription (`has_subscription`) and while a payment it made is being processed
   * (`payment_processing`: ask again in a moment). A workspace has one open session: for the same
   * plan and seats the same `url` comes back, for others the session before stops working. Only
   * for the billing user; the browser goes to `url`.
   */
  checkout: procedure({ ...exempt, effect: 'spend' })
    .input(z.strictObject({ planKey: planKeySchema, seats: seatCountSchema }))
    .output(z.object({ url: z.string() })),
  /**
   * Ends the subscription for its last paid day; until then everything works, and `billing.resume` takes it
   * back. `endsAt` is the day the customer read (`cancelEndsAt` of `billing.status`): with another one by now
   * it is refused. What is cancelled already is answered as done. A debt stays owed. The answer: the last
   * paid day, and the day the data is kept until (null: not known). Refusals: `VALIDATION` with a code of
   * `BILLING_CANCEL_REFUSALS`. Only for the billing user, signed in by himself.
   */
  cancel: procedure({ ...exempt, effect: 'change' })
    .input(z.strictObject({ endsAt: z.iso.datetime() }))
    .output(z.object({ endsAt: z.string(), keptUntil: z.string().nullable() })),
  /**
   * Takes a cancellation back before its last day: the subscription goes on and is charged as before. One
   * that is not cancelled is answered as done. Refusals and caller as `billing.cancel`.
   */
  resume: procedure({ ...exempt, effect: 'spend' }).output(z.object({})),
  /**
   * Goes on with the offer that follows the present one (`nextOffer` of `billing.status`), while that runs and
   * in the read-only time after it; or, once a plan has ended and access with it, with the offer staff named for
   * that plan. Everything in the workspace stays; nothing is charged. `offerId` is the
   * version the customer read: the server decides whether it is the one they may take. Taken already: answered
   * as done. Refusals: `SEAT_LIMIT` while more people, open invitations included, are in the workspace than it
   * allows, or `VALIDATION` with a code of `BILLING_TAKE_OFFER_REFUSALS`. Only for the billing user.
   * `NOT_FOUND` without the feature `billing.offers`, which the server asks itself: the plan of the offer that was
   * taken may lack it, and whoever asks again is still answered as done.
   */
  takeOffer: procedure({ ...exempt, effect: 'change' })
    .input(z.strictObject({ offerId: z.uuid() }))
    .output(z.object({ planKey: z.string(), offerId: z.string() })),
  /**
   * The current plan and the plans the workspace may choose, with their prices: the public ones, and first
   * its own when that is not public. A retired one is listed only while the subscription runs on it (its
   * seats may change), so one that is not listed cannot be chosen anew. Only for the billing user.
   */
  plans: procedure({ ...selfService, effect: 'read' }).output(billingPlansSchema),
  /** What a change of plan and seats would cost; changes nothing. Only for the billing user. */
  preview: procedure({ ...selfService, effect: 'read' })
    .input(z.strictObject({ planKey: planKeySchema, seats: seatCountSchema }))
    .output(billingPreviewSchema),
  /**
   * Changes the plan and seats of the workspace's own subscription (the server finds it; a body
   * naming another field is refused). Only for the billing user. With `dueNow`, the amount of the
   * preview the customer agreed to, nothing is changed when Stripe would charge another amount now
   * (`amount_changed`), nor when the plan got its price after the preview; without it the change is made
   * whatever it costs. With `price`, the one of that preview, nothing is changed when the change would be
   * made at another price: to a cheaper plan and during a trial nothing is due now at any price, so `dueNow`
   * alone cannot tell. Both are compared and never used. An answer without an error
   * means that plan and seats are now the ones asked for. Refusals: `SEAT_LIMIT`, or
   * `VALIDATION` with a code of `BILLING_CHANGE_REFUSALS`.
   */
  change: procedure({ ...selfService, effect: 'spend' })
    .input(
      z.strictObject({
        planKey: planKeySchema,
        seats: seatCountSchema,
        prorationDate: z.number().int().positive(),
        dueNow: moneySchema.optional(),
        price: seatPriceSchema.optional(),
      }),
    )
    .output(z.object({ planKey: z.string(), seats: z.number().int() })),
};
