// `signup` on `app.<domain>`, for a signed-in user (their address is the owner's): start a signup
// with its checkout, then follow it to the workspace.
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const SIGNUP_STATUSES = ['started', 'paid', 'provisioned'] as const;

export const signup = {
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
      }),
    )
    .output(z.object({ signupId: z.string(), checkoutUrl: z.string() })),
  status: procedure({ feature: 'core', scope: 'app', effect: 'read' })
    .input(z.object({ signupId: z.string() }))
    .output(
      z.object({
        status: z.enum(SIGNUP_STATUSES),
        /** The workspace hostname once it is provisioned. */
        host: z.string().nullable(),
        /** A hand-off into the new workspace once it is provisioned. */
        handoffUrl: z.string().nullable(),
      }),
    ),
};
