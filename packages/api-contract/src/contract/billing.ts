// `billing`: the subscription of the workspace. Lock-exempt, so a locked workspace can pay.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { seatsSchema } from './members.ts';

/**
 * The non-payment stage of the workspace (docs/design/part-01.md 2.5): `ok` while nothing is
 * overdue, `past_due` before `readOnlyAt`, `restricted` (reads only) before `shutAt`, then `shut`.
 */
export const billingStageSchema = z.enum(['ok', 'past_due', 'restricted', 'shut']);

const exempt = { feature: 'core', scope: 'tenant', lockExempt: true } as const;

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
  /** The user is the tenant's billing user and may open the portal. */
  billingUser: z.boolean(),
  /** Who to ask to pay; given to everyone but the billing user, and only when it is known. */
  payer: z.object({ name: z.string(), email: z.string() }).nullable().optional(),
});

export const billing = {
  status: procedure({ ...exempt, effect: 'read' }).output(billingStatusSchema),
  /** A billing portal session; only for the billing user. */
  portal: procedure({ ...exempt, effect: 'change' }).output(z.object({ url: z.string() })),
};
