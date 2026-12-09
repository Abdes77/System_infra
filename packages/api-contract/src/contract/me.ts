// `me`: who is signed in, where, with what (docs/ARCHITECTURE.md section 10).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { grantsSchema, resolvedRoleSchema } from '../schemas/config.ts';

export const meSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string() }),
  tenant: z.object({ id: z.string(), name: z.string(), subdomain: z.string() }),
  /** The roles the user holds in this tenant. */
  roles: z.array(resolvedRoleSchema),
  grants: grantsSchema,
  /** The feature keys that are on for the tenant. */
  features: z.array(z.string()),
  /** Changes whenever the user's roles or the rules behind them change; the client then clears its cache. */
  permissionsVersion: z.number().int(),
  /** The published configuration version. */
  configVersion: z.number().int(),
  /** Only for the tenant's billing user, while a payment is overdue. */
  billingAlert: z
    .object({
      pastDueSince: z.string(),
      lockAt: z.string().nullable(),
      /** Whole days until the workspace locks; 0 on the last day and once it is locked. */
      daysLeft: z.number().int(),
    })
    .nullable(),
  locked: z.boolean(),
  /** Set when the session is a support sign-in by staff. */
  support: z.object({ staffId: z.string(), expiresAt: z.string() }).nullable(),
  /** With the feature `notifications.inbox`: the caller's unread notifications, counted up to 100. */
  inbox: z.object({ unread: z.number().int() }).optional(),
});

export const me = {
  // Lock-exempt: a locked workspace must still learn that it is locked.
  get: procedure({ feature: 'core', scope: 'tenant', lockExempt: true }).output(meSchema),
};
