// `signup` on `app.<domain>`, for a signed-in user (their address is the owner's): start a signup
// with its checkout (or, for a card-less trial, its six-digit code and `verify`), then follow it
// to the workspace.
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
        /** Where the workspace's data is stored, one of `signup.regions`; `eu` when absent. */
        region: z.string().trim().toLowerCase().max(8).optional(),
      }),
    )
    .output(
      z.object({
        signupId: z.string(),
        /** Where the browser goes next; absent for a card-less trial (`verify` is true). */
        checkoutUrl: z.string().optional(),
        /** The trial the signup got: a plan, prospect or campaign offer. Absent: no trial. */
        trial: z.object({ days: z.number().int(), cardRequired: z.boolean() }).optional(),
        /** Whether a six-digit code must be checked next (a card-less trial). */
        verify: z.boolean().optional(),
      }),
    ),
  /**
   * Checks the six-digit code of a card-less trial. A wrong code answers `ok: false` and counts;
   * after five wrong codes none is accepted. The right code answers `ok: true`: the trial starts,
   * or (refused) the signup goes on as a paid one and `status` gives its `checkoutUrl`.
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
