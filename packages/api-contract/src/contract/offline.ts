// `offline`: offline use (docs/design/part-21.md §4.2, track T21B). The tenant's consent, its
// window and its roles (`settingsGet`, `settingsSet`) and the working sets devices may keep
// (`workingSetSet`, `workingSetRemove`), all with the grant `customize`. Inputs carry shapes only:
// the ranges (`maxDays` 1 to 13, at most 100 role ids, `maxRows` 1 to 2,000) and the filter's own
// rules reach the client as `VALIDATION` issues with a path and a code, never as a 400. Every
// procedure needs the feature `offline.use`.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { exprSchema } from '../schemas/records.ts';

const manage = { feature: 'offline.use', scope: 'tenant', grant: 'customize' } as const;

/** One working set: the records of a type a device keeps; `filter` null is every readable one. */
export const offlineWorkingSetSchema = z.object({
  typeId: z.string(),
  filter: exprSchema.nullable(),
  maxRows: z.number().int(),
});

/** The tenant's working sets, by type id. */
export const offlineWorkingSetsSchema = z.object({
  workingSets: z.array(offlineWorkingSetSchema),
});

/** The tenant's settings; no row reads as `allowed` false, `maxDays` 3, `roleIds` null. */
export const offlineSettingsSchema = z.object({
  allowed: z.boolean(),
  maxDays: z.number().int(),
  /** Null: every member; else the roles whose members may enrol a device (`[]`: nobody). */
  roleIds: z.array(z.string()).nullable(),
  /** When offline use was last allowed (ISO, UTC); null while it is not. */
  consentAt: z.string().nullable(),
  workingSets: z.array(offlineWorkingSetSchema),
});

export const offlineSettingsSetInputSchema = z.object({
  allowed: z.boolean(),
  maxDays: z.number().int(),
  roleIds: z.array(z.string()).nullable(),
});

export const offlineWorkingSetSetInputSchema = z.object({
  typeId: z.string(),
  /** An expression document, or null for every record the user may read; must be present. */
  filter: z.json(),
  maxRows: z.number().int(),
});

export const offlineWorkingSetRemoveInputSchema = z.object({ typeId: z.string() });

export const offline = {
  /** The tenant's consent, window, roles and working sets. */
  settingsGet: procedure({ ...manage, effect: 'read' }).output(offlineSettingsSchema),
  /**
   * Stores the consent, the window and the roles; one audit row `offline.settings_set`. Turning
   * `allowed` off revokes every active device of the tenant in the same change. `FORBIDDEN` in a
   * support session and in a preview.
   */
  settingsSet: procedure({ ...manage, effect: 'change' })
    .input(offlineSettingsSetInputSchema)
    .output(offlineSettingsSchema),
  /** Stores the working set of a type; one audit row `offline.working_set_set`. */
  workingSetSet: procedure({ ...manage, effect: 'change' })
    .input(offlineWorkingSetSetInputSchema)
    .output(offlineWorkingSetsSchema),
  /** Removes the working set of a type; one audit row `offline.working_set_remove` when it had one. */
  workingSetRemove: procedure({ ...manage, effect: 'change' })
    .input(offlineWorkingSetRemoveInputSchema)
    .output(offlineWorkingSetsSchema),
};
