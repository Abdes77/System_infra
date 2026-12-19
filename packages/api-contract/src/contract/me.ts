// `me`: who is signed in, where, with what (docs/ARCHITECTURE.md section 10).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { grantsSchema, resolvedRoleSchema } from '../schemas/config.ts';
import { billingStageSchema, billingStateNameSchema } from './billing.ts';

/** The navigation a device class shows: the side menu, the bottom bar, or both. */
export const navigationModeSchema = z.enum(['side', 'bottom', 'both']);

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
  /**
   * Only for the tenant's billing user, while a payment is overdue. `lockAt` is the day the
   * workspace stops accepting changes (`readOnlyAt`).
   */
  billingAlert: z
    .object({
      pastDueSince: z.string(),
      lockAt: z.string().nullable(),
      /** Whole days until the workspace becomes read-only; 0 on the last day and from then on. */
      daysLeft: z.number().int(),
    })
    .nullable(),
  /** The workspace is shut for non-payment (`stage === 'shut'`). */
  locked: z.boolean(),
  /** The non-payment stage: in `restricted` the workspace reads but changes nothing. */
  stage: billingStageSchema.optional(),
  /** When the workspace becomes read-only if nothing is paid; `null` while nothing is overdue. */
  readOnlyAt: z.string().nullable().optional(),
  /** When the workspace shuts if nothing is paid; `null` while nothing is overdue. */
  shutAt: z.string().nullable().optional(),
  /** The billing state: `trialing`, `active`, `past_due`, `restricted`, `shut` or `closed`. */
  state: billingStateNameSchema.optional(),
  /** When the trial ends (ISO date); `null` outside a trial. */
  trialEndsAt: z.string().nullable().optional(),
  /** Set when the session is a support sign-in by staff. */
  support: z.object({ staffId: z.string(), expiresAt: z.string() }).nullable(),
  /**
   * How this session was signed in (docs/design/part-05.md 4.6): the methods and when; the
   * address where the person manages their credentials, null while only the emailed code is
   * deployed. `me.get` and `device.open` always answer it; optional in the shape only because
   * the staff console builds a `me` of its own for a preview (no session behind it).
   */
  signIn: z
    .object({
      methods: z.array(z.string()),
      authenticatedAt: z.string(),
      accountUrl: z.string().nullable(),
    })
    .optional(),
  /** With the feature `notifications.inbox`: the caller's unread notifications, counted up to 100. */
  inbox: z.object({ unread: z.number().int() }).optional(),
  /** With the feature `workflows.approvals`: the caller's open approvals, counted up to 100. */
  approvals: z.object({ open: z.number().int() }).optional(),
  /**
   * With the feature `settings.module`: the navigation the caller sees on a desktop and on a phone
   * (the settings `shell.navigation.*`; a choice stored for the member comes first).
   */
  navigation: z.object({ desktop: navigationModeSchema, mobile: navigationModeSchema }).optional(),
});

export const me = {
  // Lock-exempt: a locked workspace must still learn that it is locked.
  get: procedure({ feature: 'core', scope: 'tenant', lockExempt: true, effect: 'read' }).output(
    meSchema,
  ),
};
