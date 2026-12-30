// `limits`: how close the workspace is to each fair-use limit (docs/design/part-06.md 4.2). After
// the quotas come the two ceilings of the customer portal, each with period `now`: `portal.users`
// (the tenant's portal users, whatever their status) and `portal.links` (its public links that are
// neither expired nor revoked). A workspace with the tax provider switched on has one more, `day`:
// `finance.taxQuotesPerDay`, the questions to the tax service since midnight UTC, with who asked.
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
      period: z.enum(['minute', 'now', 'day', 'month']),
      /** Use above the limit is billed instead of refused; only `ai.tokens_month` can be true. */
      billedBeyond: z.boolean(),
      /** Who used it, the most first, at most 10; a null name is one who is no member any more. */
      people: z
        .array(z.object({ name: z.string().nullable(), used: z.number() }))
        .max(10)
        .optional(),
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
