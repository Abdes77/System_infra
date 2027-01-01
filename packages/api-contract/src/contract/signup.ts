// `signup` on `app.<domain>`, for a signed-in user (their address is the owner's): ask what it gives
// and costs (`terms`), start a signup with its checkout (or, for a card-less trial, its six-digit
// code and `verify`), then follow it to the workspace.
import { z } from 'zod';
import { procedure } from '../meta.ts';

/** `trial`: a card-less trial whose address was proven, waiting for its workspace. */
export const SIGNUP_STATUSES = ['started', 'paid', 'trial', 'provisioned'] as const;

/**
 * How the payment of a `started` signup stands, once there is something to say. `processing`: paid at
 * the payment page a moment ago, and the workspace is not made yet ("your payment is being
 * processed"). Values are only ever added; a client goes on waiting for one it does not know.
 */
export const SIGNUP_PAYMENTS = ['processing'] as const;
export type SignupPayment = (typeof SIGNUP_PAYMENTS)[number];

export const signup = {
  /** The regions a new workspace may choose, ids only; `default` is the one without a choice. */
  regions: procedure({ feature: 'core', scope: 'app', effect: 'read' }).output(
    z.object({ regions: z.array(z.object({ id: z.string(), default: z.boolean() })) }),
  ),
  /**
   * What a signup with this plan, offer and number of seats gives and costs, before anything is
   * confirmed. It writes nothing. Its refusals of a plan and of seats are those of `start`, and a code
   * that gives no offer is never told apart from an unknown one: `offer` is what applies without it.
   */
  terms: procedure({ feature: 'core', scope: 'app', effect: 'read' })
    .input(
      z.object({
        /** The three as in `start`. */
        planKey: z.string().optional(),
        offer: z.string().trim().toLowerCase().max(40).optional(),
        seats: z.number().int().optional(),
        /**
         * Only ever `true`: no offer is looked up and `offer` is not read, so only a public plan is sold, at
         * its own price. For a visitor whose trial was refused, whom the same offer would be shown again.
         */
        withoutOffer: z.literal(true).optional(),
      }),
    )
    .output(
      z.object({
        /** The plan; `description` is a language map. */
        plan: z.object({
          key: z.string(),
          name: z.string(),
          description: z.record(z.string(), z.string()),
        }),
        /** The offer the signup would get; null: none, the plan is paid from the first day. */
        offer: z
          .object({
            id: z.string(),
            /** How long it lasts; null: it has no end. */
            days: z.number().int().nullable(),
            /** Whether a card is asked for before it starts. */
            cardRequired: z.boolean(),
            /** The keys of the plan's features the offer leaves out, sorted; the page names them. */
            featuresOff: z.array(z.string()),
            /** The limits in force while the offer runs; null: no number is set. */
            limits: z.object({
              /** Users. */
              seats: z.number().nullable(),
              /** Records of all types together. */
              records: z.number().nullable(),
            }),
            /** The offer's own title and text, language maps; absent: it has none. */
            title: z.record(z.string(), z.string()).optional(),
            description: z.record(z.string(), z.string()).optional(),
            /** The only record types that can be added to while it runs; absent: all. */
            kinds: z.array(z.string()).optional(),
          })
          .nullable(),
        /** The name of the company that sells; absent: it is not known here. */
        seller: z.string().optional(),
        /** The price per user; null: the plan has none, or (`priceUnknown`) it cannot be read now. */
        price: z
          .object({
            /** Minor units. */
            amount: z.number().int(),
            /** Lower case, as in `billing.plans`. */
            currency: z.string(),
            interval: z.enum(['month', 'year']),
            /** Whether `amount` holds the tax; `unspecified`: the price does not say. */
            tax: z.enum(['exclusive', 'inclusive', 'unspecified']),
          })
          .nullable(),
        /** The number of users the answer is for. */
        seats: z.number().int(),
        /**
         * `price.amount` for all `seats`, per `interval`; null without a price, and when that amount is
         * rounded up, because the total would then not be what the payment page asks for.
         */
        total: z.number().int().nullable(),
        /**
         * Only ever `true`: the price could not be read at this moment. Never said when the signup
         * would have to pay or give a card: then the call fails.
         */
        priceUnknown: z.literal(true).optional(),
        /**
         * Only ever `true`: `offer` has a price of its own that cannot be charged at this moment, so `start`
         * refuses it (`planKey`/`no_price`), also without a card. A plan without a price is not this.
         */
        unsold: z.literal(true).optional(),
        /**
         * Only ever `true`: a code was sent, and the answer is what applies without it, be that an
         * offer for everybody or none. It never says why. Absent: no code was sent, or it gives `offer`.
         */
        codeUnused: z.literal(true).optional(),
        /** What follows the offer; null without an offer, and when nothing follows: it has no end. */
        after: z
          .object({
            /**
             * `charged`: the price is charged by itself. `read_only`: the workspace can be read and
             * not changed until somebody pays. `next_offer`: the company can go on with the offer of
             * `title`. More may come: a client says something general for one it does not know.
             */
            kind: z.string(),
            /** The title of what follows, a language map, where it has one. */
            title: z.record(z.string(), z.string()).optional(),
          })
          .nullable(),
      }),
    ),
  start: procedure({ feature: 'core', scope: 'app', effect: 'change' })
    .input(
      z.object({
        /** The company name; it becomes the name of the workspace. */
        workspaceName: z.string(),
        /** The first label of the workspace's address. */
        subdomain: z.string(),
        /** The seats to pay for; 1 when absent. */
        seats: z.number().int().optional(),
        /** The plan; the default plan when absent. */
        planKey: z.string().optional(),
        /** A campaign code (`?offer=` of the link); trimmed and lower-cased. */
        offer: z.string().trim().toLowerCase().max(40).optional(),
        /** As in `terms`. */
        withoutOffer: z.literal(true).optional(),
        /** Where the workspace's data is stored, one of `signup.regions`; `eu` when absent. */
        region: z.string().trim().toLowerCase().max(8).optional(),
        /**
         * What `signup.terms` answered and the visitor saw: `offer.id`, `offer.days` and the four of
         * `price`, each null where there was none. When one of them is no longer so, nothing is
         * started and the answer is `VALIDATION` with `seen`/`terms_changed`. It is compared and
         * nothing else. Absent: nothing is compared; `tax` alone may be absent too, and is then not
         * compared.
         */
        seen: z
          .object({
            offerId: z.string().max(64).nullable(),
            days: z.number().int().nullable(),
            amount: z.number().int().nullable(),
            currency: z.string().max(8).nullable(),
            interval: z.string().max(16).nullable(),
            tax: z.enum(['exclusive', 'inclusive', 'unspecified']).nullable().optional(),
          })
          .optional(),
      }),
    )
    .output(
      z.object({
        signupId: z.string(),
        /** Where the browser goes next; absent for a card-less trial (`verify` is true). */
        checkoutUrl: z.string().optional(),
        /**
         * The offer the signup got: a plan, prospect or campaign offer. Absent: none. `days` absent: it
         * has no end.
         */
        trial: z
          .object({ days: z.number().int().optional(), cardRequired: z.boolean() })
          .optional(),
        /** Whether a six-digit code must be checked next (a card-less trial). */
        verify: z.boolean().optional(),
      }),
    ),
  /**
   * Checks the six-digit code of a card-less trial. A wrong code answers `ok: false` and counts;
   * after five wrong codes none is accepted. The right code answers `ok: true`: the trial starts,
   * or (refused) the signup goes on as a paid one and `status` gives its `checkoutUrl`. When the offer
   * had a price of its own it does not go on: `status` answers `seen`/`terms_changed`, and a new `start`
   * with `withoutOffer` is sold at the plan's price.
   */
  verify: procedure({ feature: 'core', scope: 'app', effect: 'change' })
    .input(z.object({ signupId: z.string(), code: z.string().max(20) }))
    .output(z.object({ ok: z.boolean() })),
  status: procedure({ feature: 'core', scope: 'app', effect: 'read' })
    .input(z.object({ signupId: z.string() }))
    .output(
      z.object({
        status: z.enum(SIGNUP_STATUSES),
        /** The workspace hostname once it is provisioned. */
        host: z.string().nullable(),
        /** A hand-off into the new workspace once it is provisioned. */
        handoffUrl: z.string().nullable(),
        /**
         * A started signup whose card-less trial was refused: the Checkout to pay instead. The same
         * one each time it is asked, until it is paid or runs out.
         */
        checkoutUrl: z.string().optional(),
        /** Only with `started`, and never with a `checkoutUrl`: nothing more is to be paid. */
        payment: z.enum(SIGNUP_PAYMENTS).optional(),
      }),
    ),
};
