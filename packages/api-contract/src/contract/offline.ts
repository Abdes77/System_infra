// `offline`: offline use (docs/design/part-21.md §4.2, track T21B). The tenant's consent, its
// window and its roles (`settingsGet`, `settingsSet`) and the working sets devices may keep
// (`workingSetSet`, `workingSetRemove`), all with the grant `customize`. Inputs carry shapes only:
// the ranges (`maxDays` 1 to 13, at most 100 role ids, `maxRows` 1 to 2,000) and the filter's own
// rules reach the client as `VALIDATION` issues with a path and a code, never as a 400. Every
// procedure needs the feature `offline.use`.
//
// Then what every member does (T21BS03): `policy` (may I use the app offline, and which working
// sets would my devices keep), `enroll` (a device), `devices` (my devices) and `deviceRevoke` (my
// device, or with `manageMembers` any device of the tenant; lock-exempt, so a lost device can
// always be revoked); `devicesAll` lists every device of the tenant for `manageMembers`.
//
// T21C (docs/design/part-21.md 2.6, 4.3): `check`, the re-check of an enrolled device: its grant
// and the rows it holds, by the rules of `device.open`.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { exprSchema, recordRowSchema } from '../schemas/records.ts';

const manage = { feature: 'offline.use', scope: 'tenant', grant: 'customize' } as const;
const member = { feature: 'offline.use', scope: 'tenant' } as const;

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

/**
 * Why a member may not use the app offline (design 2.4); null when they may. `device_memory`: the
 * tenant has no device copy (no feature `device.copy`, or its device mode is `memory`).
 */
export const OFFLINE_REASONS = [
  'not_allowed',
  'role',
  'support',
  'preview',
  'device_memory',
] as const;
export type OfflineReason = (typeof OFFLINE_REASONS)[number];

/** Eligibility, the window, and the working sets of the types the caller may read. */
export const offlinePolicySchema = z.object({
  eligible: z.boolean(),
  reason: z.enum(OFFLINE_REASONS).nullable(),
  maxDays: z.number().int(),
  workingSets: z.array(offlineWorkingSetSchema),
});

export const offlineEnrollInputSchema = z.object({
  /** For example "Chrome on Android"; trimmed, 1 to 80 characters, no NUL nor half a surrogate pair. */
  label: z.string(),
});

export const offlineEnrollSchema = z.object({
  deviceId: z.string(),
  /** The end of the first window (ISO, UTC): enrolment time plus `maxDays` days. */
  until: z.string(),
  maxDays: z.number().int(),
});

/** One enrolled device, as its user sees it. */
export const offlineDeviceSchema = z.object({
  id: z.string(),
  label: z.string(),
  createdAt: z.string(),
  lastCheckAt: z.string(),
  revokedAt: z.string().nullable(),
  revokedReason: z.enum(['user', 'admin', 'settings']).nullable(),
});

/** The caller's own devices: active first, then newest first; at most 500. */
export const offlineDevicesSchema = z.object({ devices: z.array(offlineDeviceSchema) });

/** Every device of the tenant with its user: active first, then newest first; at most 500. */
export const offlineDevicesAllSchema = z.object({
  devices: z.array(offlineDeviceSchema.extend({ userId: z.string() })),
});

export const offlineDeviceRevokeInputSchema = z.object({ deviceId: z.string() });

export const offlineDeviceRevokeSchema = z.object({ id: z.string(), revokedAt: z.string() });

/** One row a device holds: its type, its id and its stored version (`0`: send me the row). */
export const offlineCheckItemSchema = z.object({
  typeId: z.string(),
  id: z.string(),
  version: z.number().int().nonnegative(),
});

/**
 * The device and the rows it holds. No bound in the schema: an empty list renews the window, and
 * more than 500 items or 20 types answer `VALIDATION` with path `items`, code `too_many_items`.
 */
export const offlineCheckInputSchema = z.object({
  deviceId: z.string(),
  items: z.array(offlineCheckItemSchema),
});

/** The states of a device's grant (design 2.6). */
export const OFFLINE_GRANT_STATES = ['active', 'revoked', 'not_eligible', 'unknown'] as const;

export const offlineCheckSchema = z.object({
  grant: z.object({
    state: z.enum(OFFLINE_GRANT_STATES),
    /** `revoked`: `user`, `admin` or `settings`; `not_eligible`: a reason of `policy`; else null. */
    reason: z.string().nullable(),
    /** `active` only: the end of the new window (ISO, UTC), now plus `maxDays` days. */
    until: z.string().nullable(),
    maxDays: z.number().int(),
  }),
  permissionsVersion: z.number().int(),
  configVersion: z.number().int(),
  /** The types the caller may read, as `device.open` answers them; empty unless `active`. */
  types: z.array(
    z.object({ typeId: z.string(), digest: z.string(), offDevice: z.array(z.string()) }),
  ),
  /** Per type, the ids whose version is the stored one; empty unless `active`. */
  same: z.array(z.object({ typeId: z.string(), ids: z.array(z.string()) })),
  /** Readable rows of the items whose version differs (version `0` always); empty unless `active`. */
  changed: z.array(recordRowSchema),
  checkedAt: z.string(),
});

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
  /** Whether the caller may use the app offline, with the reason when not, and the window. */
  policy: procedure({ ...member, effect: 'read' }).output(offlinePolicySchema),
  /**
   * Enrols the caller's device; one audit row `offline.device_enroll`. `FORBIDDEN` with
   * `data.reason` when the caller is not eligible; `VALIDATION` `too_many_devices` beyond 10
   * active devices of the caller.
   */
  enroll: procedure({ ...member, effect: 'change' })
    .input(offlineEnrollInputSchema)
    .output(offlineEnrollSchema),
  /** The caller's own devices. */
  devices: procedure({ ...member, effect: 'read' }).output(offlineDevicesSchema),
  /** Every device of the tenant, with its user. */
  devicesAll: procedure({ ...member, grant: 'manageMembers', effect: 'read' }).output(
    offlineDevicesAllSchema,
  ),
  /**
   * Revokes the caller's own device, or with `manageMembers` any device of the tenant; anything
   * else is `NOT_FOUND`. One audit row `offline.device_revoke`; a revoked device answers its
   * stored `revokedAt`. Lock-exempt: a lost device can be revoked while the workspace is locked.
   */
  deviceRevoke: procedure({ ...member, lockExempt: true, effect: 'change' })
    .input(offlineDeviceRevokeInputSchema)
    .output(offlineDeviceRevokeSchema),
  /**
   * Re-checks the caller's enrolled device: its grant (`unknown` for a device that is not the
   * caller's, `revoked` with its reason, `not_eligible` with the reason of `policy`, or `active`
   * with a new window) and, only when `active`, the rows it holds by the rules of `device.open`.
   * Records the check on the device row at most once a day.
   */
  check: procedure({ ...member, effect: 'read' })
    .input(offlineCheckInputSchema)
    .output(offlineCheckSchema),
};
