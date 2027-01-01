// `tenants` on `app.<domain>`: the workspaces of the signed-in user and the hand-off into one.
import { z } from 'zod';
import { ERRORS, signinRequiredDataSchema } from '../errors.ts';
import { procedure } from '../meta.ts';

export const tenantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  subdomain: z.string(),
  /** The hostname of the workspace. */
  host: z.string(),
});

/** A closed workspace: no address, because it opens for nobody (`tenants.handoff` refuses it). */
export const closedTenantSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** ISO time; null when it is not known. */
  closedAt: z.string().nullable(),
  /** `trial_ended`: a trial without a card that nobody paid for; `closed`: it was closed for them. */
  reason: z.enum(['trial_ended', 'closed']),
});

export const tenants = {
  /**
   * The workspaces the person is a member of. `closed` are those that no longer open, a list of their
   * own: a page that does not know it shows none of them. A server of before answers without it.
   */
  mine: procedure({ feature: 'core', scope: 'app', effect: 'read' }).output(
    z.object({
      tenants: z.array(tenantSummarySchema),
      closed: z.array(closedTenantSchema).optional(),
    }),
  ),
  /**
   * The URL that redeems a one-time hand-off on the tenant host (valid 60 s), carrying the sign-in
   * of the calling session (docs/design/part-05.md 2.9). `host`: the workspace's hostname the
   * person came from (it must be the tenant's); `next`: the path to land on there (the redeem
   * route follows it only when it is a safe path). Unknown fields are stripped. `from` of the refusal
   * `SIGNIN_REQUIRED`: the caller's sign-in, signed, for `/api/handoff/signin` of the workspace's address.
   */
  handoff: procedure({ feature: 'core', scope: 'app', effect: 'change' })
    .errors({
      SIGNIN_REQUIRED: {
        ...ERRORS.SIGNIN_REQUIRED,
        data: signinRequiredDataSchema.extend({ from: z.string().optional() }),
      },
    })
    .input(
      z.object({
        tenantId: z.string(),
        host: z.string().max(253).optional(),
        next: z.string().max(2048).optional(),
      }),
    )
    .output(z.object({ url: z.string() })),
};
