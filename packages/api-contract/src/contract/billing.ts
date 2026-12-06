// `billing`: the subscription of the workspace. Lock-exempt, so a locked workspace can pay.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { seatsSchema } from './members.ts';

const exempt = { feature: 'core', scope: 'tenant', lockExempt: true } as const;

export const billingStatusSchema = z.object({
  plan: z.object({ key: z.string(), name: z.string() }),
  seats: seatsSchema,
  pastDueSince: z.string().nullable(),
  /** When the workspace locks if nothing is paid; `null` while nothing is overdue. */
  lockAt: z.string().nullable(),
  locked: z.boolean(),
  /** The user is the tenant's billing user and may open the portal. */
  billingUser: z.boolean(),
});

export const billing = {
  status: procedure(exempt).output(billingStatusSchema),
  /** A billing portal session; only for the billing user. */
  portal: procedure(exempt).output(z.object({ url: z.string() })),
};
