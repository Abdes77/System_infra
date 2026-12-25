// The re-check of an enrolled device (docs/design/part-21.md 2.6, 4.3; track T21C): `offline.check`
// answers the device's grant and, only while it is `active`, the rows the device holds by the
// rules of `device.open` (one function, `checkItems` of `../device/check.ts`). The device row is
// looked up in the request's tenant (`ctx.db`) and for the signed-in user only: anything else,
// another user's device, another tenant's, an unknown id, is `unknown`. The grant comes only from
// the server's state (the device row, `offlineEligibility`, the settings), never from the input; a
// grant that is not `active` checks no item and answers no type, id or digest. A check of an
// active device is recorded on its row (`last_check_at`, audit `offline.device_seen` with ids
// only) at most once a day, and never while the tenant is read-only.
import { commitChange, ValidationError } from '@erp/db';
import type { RecordRow } from '@erp/records';
import { permissionsVersion } from '../context.ts';
import { type CheckAnswer, type CheckItem, checkItems } from '../device/check.ts';
import type { TenantContext } from '../middleware/context.ts';
import type { RevokedReason } from './devices.ts';
import { type OfflineReason, offlineEligibility } from './eligibility.ts';
import { readSettings } from './settings.ts';

/** The most items one check takes. */
export const OFFLINE_CHECK_ITEMS_MAX = 500;
/** The most record types the items of one check may name. */
export const OFFLINE_CHECK_TYPES_MAX = 20;
/** The most changed rows one check answers. */
export const OFFLINE_CHECK_CHANGED_MAX = 500;
/** How often a check is recorded on the device row, in hours. */
export const OFFLINE_SEEN_HOURS = 24;

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GrantState = 'active' | 'revoked' | 'not_eligible' | 'unknown';

export interface OfflineCheck {
  grant: {
    state: GrantState;
    /** `revoked`: its reason; `not_eligible`: the reason of eligibility; else null. */
    reason: RevokedReason | OfflineReason | null;
    /** `active` only: now plus `maxDays` days (ISO, UTC). */
    until: string | null;
    maxDays: number;
  };
  permissionsVersion: number;
  configVersion: number;
  types: CheckAnswer['types'];
  same: CheckAnswer['same'];
  changed: RecordRow[];
  checkedAt: string;
}

type DeviceState = {
  revoked_at: unknown;
  revoked_reason: RevokedReason | null;
  seen_due: boolean;
};

/** Raised inside the change when another check recorded the device first: nothing is written. */
class SeenMeanwhile extends Error {}

/** `VALIDATION` `too_many_items` beyond 500 items or 20 types; an empty list is allowed. */
function checkBounds(items: readonly CheckItem[]): void {
  if (
    items.length > OFFLINE_CHECK_ITEMS_MAX ||
    new Set(items.map((item) => item.typeId)).size > OFFLINE_CHECK_TYPES_MAX
  ) {
    throw new ValidationError([{ path: 'items', code: 'too_many_items' }]);
  }
}

/** The caller's own device in the request's tenant, or null. */
async function deviceOf(ctx: TenantContext, deviceId: string): Promise<DeviceState | null> {
  if (!UUID.test(deviceId)) return null;
  const [row] = await ctx.db.read((tx) =>
    tx.query<DeviceState>(
      `select revoked_at, revoked_reason,
              last_check_at < now() - make_interval(hours => $4) as seen_due
         from tenant.offline_devices
        where tenant_id = $1 and id = $2::uuid and user_id = $3::uuid`,
      [tx.tenantId, deviceId, ctx.user.id, OFFLINE_SEEN_HOURS],
    ),
  );
  return row ?? null;
}

/**
 * Records the check on the device row in one `commitChange`. The `where` repeats every condition
 * (the caller's device, active, last recorded more than a day ago), so of two checks that race
 * only one writes; the other rolls back and writes nothing.
 */
async function recordSeen(ctx: TenantContext, deviceId: string): Promise<void> {
  const userId = ctx.user.id;
  try {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'offline.device_seen',
      object: { kind: 'offline_device', id: deviceId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query(
          `update tenant.offline_devices set last_check_at = now()
            where tenant_id = $1 and id = $2::uuid and user_id = $3::uuid
              and revoked_at is null
              and last_check_at < now() - make_interval(hours => $4)
            returning id`,
          [tx.tenantId, deviceId, userId, OFFLINE_SEEN_HOURS],
        );
        if (!row) throw new SeenMeanwhile();
      },
      audit: () => ({ deviceId, userId }),
      events: () => [{ topic: 'offline.device_seen', payload: { deviceId, userId } }],
    });
  } catch (error) {
    if (!(error instanceof SeenMeanwhile)) throw error;
  }
}

/** The re-check of the caller's device `deviceId` with the rows it holds. */
export async function checkDevice(
  ctx: TenantContext,
  deviceId: string,
  items: readonly CheckItem[],
): Promise<OfflineCheck> {
  checkBounds(items);
  const settings = await readSettings(ctx);
  const base = {
    permissionsVersion: permissionsVersion(
      ctx.config.heldRoleIds,
      ctx.configVersion,
      ctx.attributesHash,
    ),
    configVersion: ctx.configVersion,
  };
  const refused = (
    state: Exclude<GrantState, 'active'>,
    reason: OfflineCheck['grant']['reason'],
  ): OfflineCheck => ({
    grant: { state, reason, until: null, maxDays: settings.maxDays },
    ...base,
    types: [],
    same: [],
    changed: [],
    checkedAt: new Date().toISOString(),
  });

  const device = await deviceOf(ctx, deviceId);
  if (!device) return refused('unknown', null);
  if (device.revoked_at !== null && device.revoked_at !== undefined) {
    return refused('revoked', device.revoked_reason ?? null);
  }
  const eligibility = await offlineEligibility(ctx, settings);
  if (!eligibility.eligible) return refused('not_eligible', eligibility.reason);

  const checked = await checkItems(ctx, items, { changedMax: OFFLINE_CHECK_CHANGED_MAX });
  // A read-only tenant (or a shut one, which reaches no procedure but a lock-exempt one) records
  // nothing: the check itself is a read.
  const stage = ctx.runtime.billing.stage;
  if (device.seen_due && stage !== 'restricted' && stage !== 'shut') {
    await recordSeen(ctx, deviceId);
  }
  const now = Date.now();
  return {
    grant: {
      state: 'active',
      reason: null,
      until: new Date(now + settings.maxDays * DAY_MS).toISOString(),
      maxDays: settings.maxDays,
    },
    ...base,
    ...checked,
    checkedAt: new Date(now).toISOString(),
  };
}
