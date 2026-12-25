// `limits`: how close the workspace is to each fair-use limit (docs/design/part-06.md 4.2). After
// the quotas come the two ceilings of the customer portal, each with period `now`: `portal.users`
// (the tenant's portal users, whatever their status) and `portal.links` (its public links that are
// neither expired nor revoked; `used` is `null`, not measured, until there are links).
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const limitsStatusSchema = z.object({
  /** `observe`: limits are only counted; `enforce`: they refuse. */
  mode: z.enum(['observe', 'enforce']),
  items: z.array(
    z.object({
      /** The limit key (`rate.user`, `db.concurrent`, `records.count`, ...). */
      key: z.string(),
      /** Used now; `null` when it is not measured. */
      used: z.number().nullable(),
      /** The limit; `null` when the quota has no value. */
      limit: z.number().nullable(),
      period: z.enum(['minute', 'now', 'month']),
      /** Use above the limit is billed instead of refused; only `ai.tokens_month` can be true. */
      billedBeyond: z.boolean(),
    }),
  ),
});

export const limits = {
  status: procedure({
    feature: 'core',
    scope: 'tenant',
    effect: 'read',
    grant: 'manageMembers',
  }).output(limitsStatusSchema),
};
