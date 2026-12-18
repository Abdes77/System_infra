// `portalSettings`: the tenant's customer portal, switched on and off by a member with
// `manageMembers` (docs/design/part-20.md 4.4). T20AS12 adds `portalUsers` to this file.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema } from '../schemas/config.ts';

const manage = { feature: 'portal', scope: 'tenant', grant: 'manageMembers' } as const;

/** What a member can set; `title` null shows the tenant's name, `rememberDays` null offers no "stay signed in". */
export const portalSettingsSchema = z.object({
  enabled: z.boolean(),
  title: localizedTextSchema.nullable(),
  sessionHours: z.number().int().min(1).max(720),
  rememberDays: z.number().int().min(1).max(90).nullable(),
});

export const portalSettings = {
  /** No row yet: the defaults (off, no title, 12 hours, 30 days) with `version` 0. */
  get: procedure({ ...manage, effect: 'read' }).output(
    z.object({ settings: portalSettingsSchema, version: z.number().int(), portalUrl: z.string() }),
  ),
  /** `version` is the one `get` answered (0: no row yet); a stale one is `CONFLICT`. */
  set: procedure({ ...manage, effect: 'change' })
    .input(portalSettingsSchema.extend({ version: z.number().int().min(0) }))
    .output(z.object({ version: z.number().int() })),
};
