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
  /** The URL that redeems a one-time hand-off on the tenant host (valid 60 s). */
  handoff: procedure({ feature: 'core', scope: 'app', effect: 'change' })
    .input(z.object({ tenantId: z.string() }))
    .output(z.object({ url: z.string() })),
};
