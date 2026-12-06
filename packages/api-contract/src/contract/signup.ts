// `signup` on `app.<domain>`: start a signup with its checkout, then follow it to the workspace.
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const SIGNUP_STATUSES = ['pending', 'paid', 'provisioned', 'failed'] as const;

export const signup = {
  start: procedure({ feature: 'core', scope: 'app' })
    .input(
      z.object({
        email: z.string(),
        workspaceName: z.string(),
        subdomain: z.string(),
        /** The plan; the default plan when absent. */
        planKey: z.string().optional(),
      }),
    )
    .output(z.object({ signupId: z.string(), checkoutUrl: z.string() })),
  status: procedure({ feature: 'core', scope: 'app' })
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
