// `tenants` on `app.<domain>`: the workspaces of the signed-in user and the hand-off into one.
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const tenantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  subdomain: z.string(),
  /** The hostname of the workspace. */
  host: z.string(),
});

export const tenants = {
  mine: procedure({ feature: 'core', scope: 'app', effect: 'read' }).output(
    z.object({ tenants: z.array(tenantSummarySchema) }),
  ),
  /**
   * The URL that redeems a one-time hand-off on the tenant host (valid 60 s), carrying the sign-in
   * of the calling session (docs/design/part-05.md 2.9). `host`: the workspace's hostname the
   * person came from (it must be the tenant's); `next`: the path to land on there (the redeem
   * route follows it only when it is a safe path). Unknown fields are stripped.
   */
  handoff: procedure({ feature: 'core', scope: 'app', effect: 'change' })
    .input(
      z.object({
        tenantId: z.string(),
        host: z.string().max(253).optional(),
        next: z.string().max(2048).optional(),
      }),
    )
    .output(z.object({ url: z.string() })),
};
