// The schedule's binding to its booking type (docs/design/part-37.md M3 and 6;
// autobuild/SPEC.md Q37.33). The schedule knows its record type only by the keys below, its
// contract with the configuration; `bindSchedule` looks them up in the tenant's published
// configuration once, checks each field's type, and stores the ids in
// `tenant.schedule_settings.bindings`. From then on only the stored ids are used: a renamed label
// or key changes nothing, and an id that is gone from the published schema makes the binding
// stale (`readScheduleBinding`), which stops every booking write until an administrator binds
// again. The generic part is `../binding/by-keys.ts`, shared with the inbox.
import type { Actor, TenantDb } from '@erp/db';
import type { FieldTypeKey, SchemaView } from '@erp/records';
import {
  type BindingSettings,
  type BindingSpec,
  bindByKeys,
  readByKeys,
  resolveByKeys,
  typeIdsByKeys,
} from '../binding/by-keys.ts';

export const SCHEDULE_TYPE_KEYS = ['schedule_booking'] as const;
export type ScheduleTypeKey = (typeof SCHEDULE_TYPE_KEYS)[number];

/** What a bound field must be: its field type. */
export interface ScheduleFieldRule {
  type: FieldTypeKey;
  target?: ScheduleTypeKey;
}

/** Per schedule type key: field key → the field type it must have (Q37.31, TSCHS02). */
export const SCHEDULE_FIELD_KEYS = {
  schedule_booking: {
    title: { type: 'text' },
    starts_at: { type: 'dateTime' },
    ends_at: { type: 'dateTime' },
    status: { type: 'choice' },
    customer_name: { type: 'text' },
    customer_email: { type: 'email' },
    customer_phone: { type: 'phone' },
    location: { type: 'text' },
    notes: { type: 'longText' },
    assignee: { type: 'user' },
    source: { type: 'choice' },
  },
} as const satisfies Record<ScheduleTypeKey, Record<string, ScheduleFieldRule>>;

export type ScheduleFieldKey<T extends ScheduleTypeKey = ScheduleTypeKey> =
  keyof (typeof SCHEDULE_FIELD_KEYS)[T] & string;

/** One bound type: its id and, per field key of `SCHEDULE_FIELD_KEYS`, the field's id. */
export interface ScheduleTypeBinding<T extends ScheduleTypeKey = ScheduleTypeKey> {
  typeId: string;
  fields: Record<ScheduleFieldKey<T>, string>;
}
export type ScheduleBindings = { [T in ScheduleTypeKey]: ScheduleTypeBinding<T> };

export const SCHEDULE_BINDING_CODES = [
  'schedule_type_missing',
  'schedule_field_missing',
  'schedule_field_type',
  'schedule_binding_stale',
] as const;
export type ScheduleBindingCode = (typeof SCHEDULE_BINDING_CODES)[number];
/** `key` is a type key (`schedule_booking`) or a type and a field key (`schedule_booking.title`). */
export interface ScheduleBindingIssue {
  code: ScheduleBindingCode;
  key: string;
}

export interface ResolvedScheduleBinding {
  /** Null exactly when `issues` is not empty. */
  bindings: ScheduleBindings | null;
  issues: ScheduleBindingIssue[];
}

export interface ScheduleBindingState {
  /** The stored binding when it still fits the published schema; null when none or stale. */
  bindings: ScheduleBindings | null;
  /** The binding as stored, also when stale; null when the tenant has none. */
  stored: ScheduleBindings | null;
  /** `schedule_binding_stale` per key that no longer fits; empty when fit or none is stored. */
  issues: ScheduleBindingIssue[];
}

const SCHEDULE_SPEC: BindingSpec<ScheduleTypeKey, 'schedule'> = {
  typeKeys: SCHEDULE_TYPE_KEYS,
  rules: SCHEDULE_FIELD_KEYS,
  prefix: 'schedule',
};
const SCHEDULE_SETTINGS: BindingSettings = {
  table: 'tenant.schedule_settings',
  action: 'schedule.settings.bind',
  kind: 'schedule_settings',
};

/**
 * Looks the booking type and its fields up by their keys in `schema` and checks each field's
 * type. Issues name the key: `schedule_type_missing`, `schedule_field_missing`,
 * `schedule_field_type`.
 */
export function resolveScheduleBinding(schema: SchemaView): ResolvedScheduleBinding {
  const resolved = resolveByKeys(SCHEDULE_SPEC, schema);
  return { bindings: resolved.bindings as ScheduleBindings | null, issues: resolved.issues };
}

/**
 * Reads `tenant.schedule_settings.bindings` and checks the stored ids against `schema` (default:
 * the tenant's published configuration). A tenant without a binding has `bindings` and `stored`
 * null and no issue; the callers answer `schedule_not_bound`. A binding that no longer fits has
 * `schedule_binding_stale` per key.
 */
export async function readScheduleBinding(
  db: TenantDb,
  schema?: SchemaView,
): Promise<ScheduleBindingState> {
  const state = await readByKeys(SCHEDULE_SPEC, SCHEDULE_SETTINGS, db, schema);
  return {
    bindings: state.bindings as ScheduleBindings | null,
    stored: state.stored as ScheduleBindings | null,
    issues: state.issues,
  };
}

/**
 * Binds the schedule to the booking type of `schema` (the tenant's published schema) and stores
 * the ids in one `commitChange` (audit action `schedule.settings.bind`): an upsert of the one row
 * of `tenant.schedule_settings` with `version + 1`; the meeting rules of the row are left as they
 * are. Refused with `ValidationError`, nothing written, when `resolveScheduleBinding` has
 * issues: each issue is `{ path: <key>, code }`. Who may bind is the caller's check.
 */
export async function bindSchedule(
  db: TenantDb,
  actor: Actor,
  schema: SchemaView,
): Promise<ScheduleBindings> {
  return (await bindByKeys(
    SCHEDULE_SPEC,
    SCHEDULE_SETTINGS,
    db,
    actor,
    schema,
  )) as ScheduleBindings;
}

/** Per schedule type key, the bound type id. */
export function scheduleTypeIdsOf(bindings: ScheduleBindings): Record<ScheduleTypeKey, string> {
  return typeIdsByKeys(SCHEDULE_SPEC, bindings);
}
