// The timeline entries of a record besides its field changes (docs/design/part-07.md 3.2 and
// 4.5): `defineActivityKind` names a kind (its key, the feature it needs and the catalog key of
// its text in `activity/locales`), `logActivity` writes one row of `tenant.activity` inside the
// caller's own `commitChange`. An entry's data holds identifiers and counts only, so no field
// value can enter the timeline through it.
import type { FeatureKey } from '@erp/config';
import type { Json, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';

export interface ActivityKindDef {
  /** Lower case, digits, `.` and `_`; at most 60 characters (the column's limit). */
  key: string;
  /** The feature a tenant needs to see entries of this kind. */
  feature: FeatureKey;
  /** Catalog key of the entry's text (`activity/locales/<lang>.json`). */
  textKey: string;
}

export type ActivityKind = Readonly<ActivityKindDef>;

/** The largest `data` of an entry, in bytes of its JSON text. */
export const ACTIVITY_DATA_MAX_BYTES = 2000;

const KIND_KEY = /^[a-z][a-z0-9_.]{0,59}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IDS = 100;
/** A member name of `data`: an identifier (the `{name}` of a text), never free text. */
const DATA_NAME = /^[A-Za-z][A-Za-z0-9_]{0,59}$/;

const kinds = new Map<string, ActivityKind>();

/** Registers a kind; throws on a key that is malformed or defined before. */
export function defineActivityKind(def: ActivityKindDef): ActivityKind {
  if (typeof def.key !== 'string' || !KIND_KEY.test(def.key)) {
    throw new Error(`defineActivityKind: the key "${String(def.key)}" is not valid`);
  }
  if (kinds.has(def.key)) {
    throw new Error(`defineActivityKind: the kind "${def.key}" is defined twice`);
  }
  const kind: ActivityKind = Object.freeze({ ...def });
  kinds.set(def.key, kind);
  return kind;
}

/** Every defined kind, in the order of definition. */
export function activityKinds(): ActivityKind[] {
  return [...kinds.values()];
}

/** The kind of `key`, or undefined. */
export function getActivityKind(key: string): ActivityKind | undefined {
  return kinds.get(key);
}

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Throws unless `data` is a flat object of ids, counts, booleans and short id arrays. */
function checkData(data: Json): void {
  const proto = data !== null && typeof data === 'object' ? Object.getPrototypeOf(data) : undefined;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('logActivity: data must be a flat object');
  }
  if (proto !== Object.prototype && proto !== null) {
    throw new Error('logActivity: data must be a plain object');
  }
  for (const [name, value] of Object.entries(data)) {
    if (!DATA_NAME.test(name)) {
      throw new Error('logActivity: a member name of data must be an identifier');
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error(`logActivity: data.${name} is not finite`);
      // A number is a count (Q7.43): a fraction or a negative number could only be a value.
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error(`logActivity: data.${name} must be a count`);
      }
    } else if (typeof value === 'boolean') {
      // allowed
    } else if (typeof value === 'string') {
      if (!isUuid(value)) throw new Error(`logActivity: data.${name} must be an id`);
    } else if (Array.isArray(value)) {
      if (value.length > MAX_IDS || !value.every(isUuid)) {
        throw new Error(`logActivity: data.${name} must be at most ${MAX_IDS} ids`);
      }
    } else {
      throw new Error(`logActivity: data.${name} must be an id, a number, a boolean or ids`);
    }
  }
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > ACTIVITY_DATA_MAX_BYTES) {
    throw new Error(`logActivity: data is over ${ACTIVITY_DATA_MAX_BYTES} bytes`);
  }
}

/**
 * Inserts one row of `tenant.activity` for the tenant of `tx`. Call it inside the caller's own
 * `commitChange` (it opens no transaction). Throws for an undefined kind, ids that are not UUIDs
 * and data that is not identifiers, counts (whole numbers from 0) and booleans, or is over
 * 2,000 bytes.
 */
export async function logActivity(
  tx: TenantWriteTx,
  e: {
    typeId: string;
    recordId: string;
    kind: string;
    actorUserId?: string | null;
    data?: Json;
  },
): Promise<void> {
  if (!kinds.has(e.kind))
    throw new Error(`logActivity: the kind "${String(e.kind)}" is not defined`);
  if (!isUuid(e.typeId)) throw new Error('logActivity: typeId is not an id');
  if (!isUuid(e.recordId)) throw new Error('logActivity: recordId is not an id');
  const actor = e.actorUserId ?? null;
  if (actor !== null && !isUuid(actor)) throw new Error('logActivity: actorUserId is not an id');
  const data: Json = e.data ?? {};
  checkData(data);
  // The column counts the stored jsonb text, which has a space after each `:` and `,`.
  const [size] = await tx.query<{ bytes: number }>(
    'select octet_length($1::jsonb::text) as bytes',
    [JSON.stringify(data)],
  );
  if (Number(size?.bytes) > ACTIVITY_DATA_MAX_BYTES) {
    throw new Error(`logActivity: data is over ${ACTIVITY_DATA_MAX_BYTES} bytes`);
  }
  await tx.query(
    `insert into tenant.activity (tenant_id, id, type_id, record_id, kind, actor_user_id, data)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, $7::jsonb)`,
    [tx.tenantId, newId(), e.typeId, e.recordId, e.kind, actor, JSON.stringify(data)],
  );
}
