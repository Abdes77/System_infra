// `device`: the device copy (docs/design/part-13.md §4.1, F17). `open` is the one short request
// of a warm start: it hands out the session's device key and store id and re-checks the ids of
// the browser's sealed index through the caller's own store. The tenant's own switch
// (`settingsGet`, `settingsSet`, grant `customize`) keeps nothing on its users' devices when set
// to `memory`. All of it needs the feature `device.copy`.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { recordRowSchema } from '../schemas/records.ts';
import { meSchema } from './me.ts';

const manage = { feature: 'device.copy', scope: 'tenant', grant: 'customize' } as const;

/** `device`: the browser may keep a sealed copy; `memory`: it keeps nothing between starts. */
export const deviceModeSchema = z.enum(['device', 'memory']);

const modeObject = z.object({ mode: deviceModeSchema });

/** A value sealed with AES-GCM in the browser: base64url text of the IV and of the data. */
export const sealedIndexSchema = z.object({
  iv: z.string().max(32),
  data: z.string().max(140_000),
});

export const deviceOpenInputSchema = z.object({
  /** The store id the browser's profile was written under; null when it has none. */
  storeId: z.string().length(22).nullable(),
  /** The sealed index of stored record ids and versions; null when there is none. */
  index: sealedIndexSchema.nullable(),
});

export const deviceOpenOutputSchema = z.object({
  mode: deviceModeSchema,
  /** This session's store id (22 base64url characters); null in mode `memory`. */
  storeId: z.string().nullable(),
  /** This session's device key, base64url of 32 bytes; null in mode `memory`. */
  key: z.string().nullable(),
  /** The stored copy is not this session's (or unreadable): the browser starts afresh. */
  fresh: z.boolean(),
  /** Exactly what `me.get` answers. */
  me: meSchema,
  /** Every record type the caller may read, with its digest and its off-device fields. */
  types: z.array(
    z.object({ typeId: z.string(), digest: z.string(), offDevice: z.array(z.string()) }),
  ),
  /** Ids that came back from the caller's store with the stored version. */
  same: z.array(z.object({ typeId: z.string(), ids: z.array(z.string()) })),
  /** Rows that came back with another version (at most 200). */
  changed: z.array(recordRowSchema),
  /** When the check ran (ISO, UTC). */
  checkedAt: z.string(),
});

export const device = {
  /**
   * The device key and store id of this session, and the check of the sealed index. `memory`
   * (support session, preview request, tenant setting) gives no key and empty lists. More than
   * 1,000 items or 20 types in the opened index: `VALIDATION` `index_too_large`.
   */
  open: procedure({ feature: 'device.copy', scope: 'tenant', effect: 'read' })
    .input(deviceOpenInputSchema)
    .output(deviceOpenOutputSchema),
  /** The tenant's setting; `device` while the tenant never set one. */
  settingsGet: procedure({ ...manage, effect: 'read' }).output(modeObject),
  /** Stores the tenant's setting; every call writes one audit row `device.settings_set`. */
  settingsSet: procedure({ ...manage, effect: 'change' })
    .input(modeObject)
    .output(modeObject),
};
