// The devices of offline use (docs/design/part-21.md 2.4, 3.1, 4.2; track T21B): a member enrols
// a device (`enroll`), lists their own (`listMine`), a member with `manageMembers` lists every
// device of the tenant (`listAll`), and a device is revoked by its user or by such a member
// (`revoke`). Rows of `tenant.offline_devices` are never deleted: they are the tenant's record of
// which devices held data. Every write is one `commitChange` with its audit row and its event,
// which no job handles (Q21.28).
import { commitChange, type SqlRunner, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { deviceMode } from '../device/mode.ts';
import type { TenantContext } from '../middleware/context.ts';
import { unstorableText } from '../storable-text.ts';
import { eligibilityOf, type OfflineReason, offlineEligibility } from './eligibility.ts';
import { OFFLINE_MAX_DAYS_DEFAULT } from './settings.ts';

/** The most active devices one user may have enrolled (design 2.4). */
export const OFFLINE_DEVICES_MAX = 10;
/** The longest label, in characters (the table's check). */
export const OFFLINE_LABEL_MAX = 80;
/** The most devices one list answers. */
export const OFFLINE_DEVICES_LIST_MAX = 500;

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RevokedReason = 'user' | 'admin' | 'settings';

export interface OfflineDevice {
  id: string;
  label: string;
  createdAt: string;
  lastCheckAt: string;
  revokedAt: string | null;
  revokedReason: RevokedReason | null;
}

export interface Enrolled {
  deviceId: string;
  /** The end of the first window (ISO, UTC). */
  until: string;
  maxDays: number;
}

/** Raised when the member may not enrol a device: the procedure answers `FORBIDDEN` with it. */
export class NotEligibleError extends Error {
  constructor(readonly reason: OfflineReason) {
    super(`offline use is not allowed for this member (${reason})`);
    this.name = 'NotEligibleError';
  }
}

type Tx = SqlRunner & { readonly tenantId: string };
type Ctx = Pick<
  TenantContext,
  'db' | 'actor' | 'user' | 'session' | 'headers' | 'config' | 'features'
>;

const iso = (v: unknown): string => (v instanceof Date ? v : new Date(String(v))).toISOString();
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));

type DeviceRow = {
  id: string;
  user_id: string;
  label: string;
  created_at: unknown;
  last_check_at: unknown;
  revoked_at: unknown;
  revoked_reason: RevokedReason | null;
};

const toDevice = (r: DeviceRow): OfflineDevice => ({
  id: r.id,
  label: r.label,
  createdAt: iso(r.created_at),
  lastCheckAt: iso(r.last_check_at),
  revokedAt: isoOrNull(r.revoked_at),
  revokedReason: r.revoked_reason ?? null,
});

const COLUMNS = `id::text as id, user_id::text as user_id, label, created_at, last_check_at,
  revoked_at, revoked_reason`;
/** Active devices first, then the newest; the id settles equal times. */
const ORDER = `order by (revoked_at is null) desc, created_at desc, id desc
  limit ${OFFLINE_DEVICES_LIST_MAX}`;

/** The label trimmed, or the `VALIDATION` issue of path `label` (`required`, `invalid`, `too_long`). */
function checkLabel(label: string): string {
  const trimmed = label.trim();
  if (trimmed === '') throw new ValidationError([{ path: 'label', code: 'required' }]);
  // A NUL character or half a surrogate pair: `text` refuses the first and changes the second.
  if (unstorableText(trimmed)) throw new ValidationError([{ path: 'label', code: 'invalid' }]);
  // Characters as the table's `char_length` counts them (code points).
  if ([...trimmed].length > OFFLINE_LABEL_MAX) {
    throw new ValidationError([{ path: 'label', code: 'too_long' }]);
  }
  return trimmed;
}

/**
 * Enrols a device of the member in one `commitChange`. The label is checked first, then whether
 * the member is eligible (`NotEligibleError`). Inside the change, under a lock per tenant and user
 * (so two enrolments of one user are counted one after the other), the settings row is read
 * `for share` (so offline use cannot be turned off between the check and the insert) and
 * eligibility is checked again; then at most `OFFLINE_DEVICES_MAX` active devices of the user.
 */
export async function enroll(ctx: Ctx, label: string): Promise<Enrolled> {
  const trimmed = checkLabel(label);
  const first = await offlineEligibility(ctx);
  if (!first.eligible && first.reason) throw new NotEligibleError(first.reason);
  // The device mode read once, before the change: `eligibilityOf` inside it stays synchronous.
  const mode = await deviceMode(ctx);
  const userId = ctx.user.id;
  const deviceId = newId();
  let maxDays = OFFLINE_MAX_DAYS_DEFAULT;
  const result = await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'offline.device_enroll',
    object: { kind: 'offline_device', id: deviceId },
    authorize: async () => {},
    validate: async (tx) => {
      await tx.query(
        `select pg_advisory_xact_lock(
           hashtextextended('tenant.offline_devices:' || $1 || ':' || $2, 0))`,
        [tx.tenantId, userId],
      );
      const [row] = await tx.query<{
        allowed: boolean;
        max_days: number;
        role_ids: string[] | null;
      }>(
        `select allowed, max_days, role_ids::text[] as role_ids
           from tenant.offline_settings where tenant_id = $1 for share`,
        [tx.tenantId],
      );
      const now = eligibilityOf(
        ctx,
        { allowed: row?.allowed === true, roleIds: row ? row.role_ids : null },
        mode,
      );
      if (!now.eligible && now.reason) throw new NotEligibleError(now.reason);
      maxDays = row?.max_days ?? OFFLINE_MAX_DAYS_DEFAULT;
      const [count] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.offline_devices
          where tenant_id = $1 and user_id = $2::uuid and revoked_at is null`,
        [tx.tenantId, userId],
      );
      if ((count?.n ?? 0) >= OFFLINE_DEVICES_MAX) {
        throw new ValidationError([{ path: '', code: 'too_many_devices' }]);
      }
    },
    apply: async (tx) => {
      const [row] = await tx.query<{ created_at: unknown }>(
        `insert into tenant.offline_devices (tenant_id, id, user_id, label)
         values ($1, $2::uuid, $3::uuid, $4)
         returning created_at`,
        [tx.tenantId, deviceId, userId, trimmed],
      );
      const createdAt = new Date(iso(row?.created_at)).getTime();
      return { deviceId, until: new Date(createdAt + maxDays * DAY_MS).toISOString(), maxDays };
    },
    audit: () => ({ deviceId, label: trimmed }),
    events: () => [{ topic: 'offline.device_enrolled', payload: { deviceId, userId } }],
  });
  return result;
}

/** The member's own devices: active first, then the newest; at most 500. */
export function listMine(ctx: Pick<TenantContext, 'db' | 'user'>): Promise<OfflineDevice[]> {
  return ctx.db.read(async (tx) => {
    const rows = await tx.query<DeviceRow>(
      `select ${COLUMNS} from tenant.offline_devices
        where tenant_id = $1 and user_id = $2::uuid ${ORDER}`,
      [tx.tenantId, ctx.user.id],
    );
    return rows.map(toDevice);
  });
}

/** Every device of the tenant with its user: active first, then the newest; at most 500. */
export function listAll(
  ctx: Pick<TenantContext, 'db'>,
): Promise<(OfflineDevice & { userId: string })[]> {
  return ctx.db.read(async (tx) => {
    const rows = await tx.query<DeviceRow>(
      `select ${COLUMNS} from tenant.offline_devices where tenant_id = $1 ${ORDER}`,
      [tx.tenantId],
    );
    return rows.map((r) => ({ ...toDevice(r), userId: r.user_id }));
  });
}

async function deviceOf(tx: Tx, deviceId: string): Promise<DeviceRow | null> {
  const [row] = await tx.query<DeviceRow>(
    `select ${COLUMNS} from tenant.offline_devices where tenant_id = $1 and id = $2::uuid`,
    [tx.tenantId, deviceId],
  );
  return row ?? null;
}

/** Raised inside the change when another revocation came first: the transaction writes nothing. */
class RevokedMeanwhile extends Error {}

/**
 * Revokes a device: the member's own (reason `user`), or with `manageAll` any device of the
 * tenant (reason `admin` when it is not the member's own). Null for anything else (unknown, not
 * an id, another user's without `manageAll`; another tenant's is never seen): the procedure
 * answers `NOT_FOUND`, and nothing is written. A device already revoked answers its stored
 * `revokedAt` and writes nothing, as does a revocation that lost a race with another.
 */
export async function revoke(
  ctx: Pick<TenantContext, 'db' | 'actor' | 'user'>,
  deviceId: string,
  manageAll: boolean,
): Promise<{ id: string; revokedAt: string } | null> {
  if (!UUID.test(deviceId)) return null;
  const callerId = ctx.user.id;
  const found = await ctx.db.read((tx) => deviceOf(tx, deviceId));
  if (!found || (found.user_id !== callerId && !manageAll)) return null;
  if (found.revoked_at !== null && found.revoked_at !== undefined) {
    return { id: found.id, revokedAt: iso(found.revoked_at) };
  }
  const reason: RevokedReason = found.user_id === callerId ? 'user' : 'admin';
  const payload = { deviceId: found.id, userId: found.user_id, reason };
  // An admin's revocation reaches the device's user within one feed poll (design 2.16, Q21.32):
  // the device re-checks and empties itself. The user's own revocation needs no such row.
  const feed = reason === 'admin' ? { subject: 'offline.device', userId: found.user_id } : null;
  try {
    return await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'offline.device_revoke',
      object: { kind: 'offline_device', id: found.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ revoked_at: unknown }>(
          `update tenant.offline_devices
              set revoked_at = now(), revoked_by = $3::uuid, revoked_reason = $4
            where tenant_id = $1 and id = $2::uuid and revoked_at is null
            returning revoked_at`,
          [tx.tenantId, found.id, callerId, reason],
        );
        if (!row) throw new RevokedMeanwhile();
        return { id: found.id, revokedAt: iso(row.revoked_at) };
      },
      audit: () => payload,
      events: () => [{ topic: 'offline.device_revoked', payload, ...(feed ? { feed } : {}) }],
    });
  } catch (error) {
    if (!(error instanceof RevokedMeanwhile)) throw error;
    const stored = await ctx.db.read((tx) => deviceOf(tx, found.id));
    return { id: found.id, revokedAt: iso(stored?.revoked_at) };
  }
}
