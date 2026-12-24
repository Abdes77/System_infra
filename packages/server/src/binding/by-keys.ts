// Binding by keys, shared by the inbox and the schedule (docs/design/part-36.md D2, part-37.md M3
// and 6; autobuild/SPEC.md Q37.33, Q37.34). A module knows its record types only by its own type
// and field keys, its contract with the configuration. Binding looks the keys up in the tenant's
// published configuration once, checks each field's type (and the type a reference targets), and
// stores the ids in the module's settings row (`tenant.<module>_settings.bindings`). From then on
// only the stored ids are used: a renamed label or key changes nothing, and an id that is gone
// from the published schema makes the binding stale, which stops the module's writes until an
// administrator binds again. A field rule marked `optional` (the inbox's `ai_state`, TINB3) is
// bound when the type has a field of its key and type, and is otherwise left out without an issue;
// it never makes a binding stale, and `readByKeys` drops it when its stored id no longer fits.
//
// The module is generic over the type keys, the field rules and the prefix of the issue codes
// (`inbox` gives `inbox_type_missing`, `inbox_field_missing`, `inbox_field_type`,
// `inbox_binding_stale`). It never imports the system policy: the module that builds a system
// store (`inbox/records.ts`, `schedule/records.ts`) imports it and wraps that store with
// `restrictStore`, which refuses every type id the tenant did not bind.
import { ConfigConflictError, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import {
  type Actor,
  commitChange,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import type {
  FieldDef,
  FieldTypeKey,
  ListQuery,
  RecordStore,
  RecordTypeDef,
  SchemaView,
  TotalsQuery,
} from '@erp/records';

/** What a bound field must be: its field type, and for a reference the type key it targets. */
export interface FieldRule<K extends string = string> {
  type: FieldTypeKey;
  target?: K;
  /** Bound when present and fitting; missing, of another type or gone: unbound, no issue. */
  optional?: true;
}

/** Per type key: field key → the rule the field must meet. */
export type FieldRules<K extends string> = Record<K, Record<string, FieldRule<K>>>;

/** One bound type: its id and, per field key of its rules, the field's id. */
export interface TypeBinding {
  typeId: string;
  fields: Record<string, string>;
}
export type Bindings<K extends string> = Record<K, TypeBinding>;

/** The four issue codes of a module, by its prefix. */
export type BindingCode<P extends string> =
  | `${P}_type_missing`
  | `${P}_field_missing`
  | `${P}_field_type`
  | `${P}_binding_stale`;

/** `key` is a type key (`lead`) or a type key and a field key (`inbox_message.conversation`). */
export interface BindingIssue<P extends string = string> {
  code: BindingCode<P>;
  key: string;
}

/** What a module binds: its type keys in order, the rules per type key and the code prefix. */
export interface BindingSpec<K extends string, P extends string> {
  typeKeys: readonly K[];
  rules: FieldRules<K>;
  prefix: P;
}

/** The module's settings row that stores the binding, and the audit action of a bind. */
export interface BindingSettings {
  /** A settings table of the tenant schema (one row per tenant), e.g. `tenant.inbox_settings`. */
  table: `tenant.${string}_settings`;
  /** The jsonb column of the binding; default `bindings` (the inbox's lead map: `lead_binding`). */
  column?: string;
  /** The audit action and outbox topic of a bind, e.g. `inbox.settings.bind`. */
  action: string;
  /** The audit object kind, e.g. `inbox_settings`. */
  kind: string;
}

export interface ResolvedByKeys<K extends string, P extends string> {
  /** Null exactly when `issues` is not empty. */
  bindings: Bindings<K> | null;
  issues: BindingIssue<P>[];
}

export interface BindingStateByKeys<K extends string, P extends string> {
  /** The stored binding when it still fits the published schema; null when none or stale. */
  bindings: Bindings<K> | null;
  /** The binding as stored, also when stale; null when the tenant has none. */
  stored: Bindings<K> | null;
  /** `<prefix>_binding_stale` per key that no longer fits; empty when fit or none is stored. */
  issues: BindingIssue<P>[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SETTINGS_TABLE = /^tenant\.[a-z][a-z0-9_]*_settings$/;
const SETTINGS_COLUMN = /^[a-z][a-z0-9_]*$/;

const fieldRules = <K extends string>(
  spec: BindingSpec<K, string>,
  typeKey: K,
): [string, FieldRule<K>][] => Object.entries(spec.rules[typeKey]);

/**
 * Looks the spec's types and fields up by their keys in `schema` and checks each field's type
 * and each reference's target. Issues name the key: `<prefix>_type_missing` (no type of the key),
 * `<prefix>_field_missing` (the type has no field of the key), `<prefix>_field_type` (the field
 * has another type, or a reference targets another type than the bound one).
 */
export function resolveByKeys<K extends string, P extends string>(
  spec: BindingSpec<K, P>,
  schema: SchemaView,
): ResolvedByKeys<K, P> {
  const issues: BindingIssue<P>[] = [];
  const types = new Map<K, RecordTypeDef>();
  for (const key of spec.typeKeys) {
    const type = schema.types.find((t) => t.key === key);
    if (type) types.set(key, type);
    else issues.push({ code: `${spec.prefix}_type_missing`, key });
  }
  const bindings: Partial<Record<K, TypeBinding>> = {};
  for (const [typeKey, type] of types) {
    const fields: Record<string, string> = {};
    for (const [fieldKey, rule] of fieldRules(spec, typeKey)) {
      const field = type.fields.find((f) => f.key === fieldKey);
      const key = `${typeKey}.${fieldKey}`;
      if (rule.optional) {
        if (field && fits(field, rule, (target) => types.get(target)?.id)) {
          fields[fieldKey] = field.id;
        }
      } else if (!field) {
        issues.push({ code: `${spec.prefix}_field_missing`, key });
      } else if (rule.target !== undefined && !types.has(rule.target)) {
        // The target type is missing: `<prefix>_type_missing` names it already.
      } else if (!fits(field, rule, (target) => types.get(target)?.id)) {
        issues.push({ code: `${spec.prefix}_field_type`, key });
      } else {
        fields[fieldKey] = field.id;
      }
    }
    bindings[typeKey] = { typeId: type.id, fields };
  }
  if (issues.length > 0) return { bindings: null, issues };
  return { bindings: bindings as Bindings<K>, issues };
}

/** True when `field` has the rule's type and, for a reference, targets the bound target type. */
function fits<K extends string>(
  field: FieldDef,
  rule: FieldRule<K>,
  targetId: (key: K) => string | undefined,
): boolean {
  if (field.type !== rule.type) return false;
  if (rule.target === undefined) return true;
  const target = targetId(rule.target);
  return target !== undefined && field.targetTypeId === target;
}

/** The record types of the tenant's published configuration; none when it has none. */
export async function publishedSchema(tenantId: string): Promise<SchemaView> {
  try {
    return toSchemaView(effectiveConfig(await loadConfigInput(tenantId)));
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') {
      return { types: [] };
    }
    throw error;
  }
}

/**
 * The stored binding as a value of `Bindings<K>`, or the keys at which it is not one. A binding
 * stored before the rules gained a key lacks that key: it is stale until bound again, unless the
 * key is optional.
 */
export function parseStored<K extends string>(
  spec: BindingSpec<K, string>,
  value: unknown,
): { bindings: Bindings<K>; missing: string[] } | null {
  if (!isObject(value) || Object.keys(value).length === 0) return null;
  const missing: string[] = [];
  const out: Partial<Record<K, TypeBinding>> = {};
  for (const typeKey of spec.typeKeys) {
    const entry = value[typeKey];
    if (!isObject(entry) || !isId(entry.typeId) || !isObject(entry.fields)) {
      missing.push(typeKey);
      continue;
    }
    const stored = entry.fields;
    const fields: Record<string, string> = {};
    for (const [fieldKey, rule] of fieldRules(spec, typeKey)) {
      const id = stored[fieldKey];
      if (isId(id)) fields[fieldKey] = id;
      else if (!rule.optional) missing.push(`${typeKey}.${fieldKey}`);
    }
    out[typeKey] = { typeId: entry.typeId, fields };
  }
  return { bindings: out as Bindings<K>, missing };
}

/**
 * The keys of `bindings` whose ids no longer fit `schema`: a type id gone, a field id gone from
 * its type, a field whose type changed, or a reference that no longer targets the bound type.
 * Only ids are compared; keys and labels may change freely.
 */
export function staleKeysByKeys<K extends string>(
  spec: BindingSpec<K, string>,
  bindings: Bindings<K>,
  schema: SchemaView,
): string[] {
  const stale: string[] = [];
  const byId = new Map(schema.types.map((t) => [t.id, t]));
  for (const typeKey of spec.typeKeys) {
    const bound = bindings[typeKey];
    const type = byId.get(bound.typeId);
    if (!type) {
      stale.push(typeKey);
      continue;
    }
    const fields = bound.fields;
    for (const [fieldKey, rule] of fieldRules(spec, typeKey)) {
      // An optional field never makes the binding stale (`readByKeys` drops it when gone).
      if (rule.optional) continue;
      const field = type.fields.find((f) => f.id === fields[fieldKey]);
      if (!field || !fits(field, rule, (target) => bindings[target].typeId)) {
        stale.push(`${typeKey}.${fieldKey}`);
      }
    }
  }
  return stale;
}

/** The value of the settings row's binding column as stored; undefined without a row. */
export async function readStored(settings: BindingSettings, db: TenantDb): Promise<unknown> {
  const table = settingsTable(settings);
  const column = settingsColumn(settings);
  const [row] = await db.read((tx) =>
    tx.query<{ stored: unknown }>(
      `select ${column} as stored from ${table} where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return row?.stored;
}

/**
 * Reads the stored binding of `settings.table` and checks its ids against `schema` (default: the
 * tenant's published configuration). A tenant without a binding has `bindings` and `stored` null
 * and no issue; the callers answer `<prefix>_not_bound`.
 */
export async function readByKeys<K extends string, P extends string>(
  spec: BindingSpec<K, P>,
  settings: BindingSettings,
  db: TenantDb,
  schema?: SchemaView,
): Promise<BindingStateByKeys<K, P>> {
  const parsed = parseStored(spec, await readStored(settings, db));
  if (!parsed) return { bindings: null, stored: null, issues: [] };
  const missing = parsed.missing;
  const view = missing.length > 0 ? undefined : (schema ?? (await publishedSchema(db.tenantId)));
  const stale = view === undefined ? missing : staleKeysByKeys(spec, parsed.bindings, view);
  const issues = stale.map(
    (key): BindingIssue<P> => ({ code: `${spec.prefix}_binding_stale`, key }),
  );
  return {
    bindings:
      view !== undefined && issues.length === 0
        ? withoutGoneOptionalByKeys(spec, parsed.bindings, view)
        : null,
    stored: parsed.bindings,
    issues,
  };
}

/**
 * `bindings` without the optional fields whose stored id no longer fits `schema` (gone, or of
 * another type): such a field is unbound, not stale.
 */
export function withoutGoneOptionalByKeys<K extends string>(
  spec: BindingSpec<K, string>,
  bindings: Bindings<K>,
  schema: SchemaView,
): Bindings<K> {
  const out = structuredClone(bindings);
  const byId = new Map(schema.types.map((t) => [t.id, t]));
  for (const typeKey of spec.typeKeys) {
    const type = byId.get(out[typeKey].typeId);
    const fields = out[typeKey].fields;
    for (const [fieldKey, rule] of fieldRules(spec, typeKey)) {
      if (!rule.optional || fields[fieldKey] === undefined) continue;
      const field = type?.fields.find((f) => f.id === fields[fieldKey]);
      if (!field || !fits(field, rule, (target) => out[target].typeId)) delete fields[fieldKey];
    }
  }
  return out;
}

/**
 * Binds the spec's keys to the types of `schema` (the tenant's published schema) and stores the
 * ids in one `commitChange` (audit action `settings.action`): an upsert of the one settings row
 * with `version + 1`. Refused with `ValidationError`, nothing written, when `resolveByKeys` has
 * issues: each issue is `{ path: <key>, code }`. Who may bind is the caller's check.
 */
export async function bindByKeys<K extends string, P extends string>(
  spec: BindingSpec<K, P>,
  settings: BindingSettings,
  db: TenantDb,
  actor: Actor,
  schema: SchemaView,
): Promise<Bindings<K>> {
  const resolved = resolveByKeys(spec, schema);
  return storeBinding(settings, db, actor, {
    value: resolved.bindings,
    issues: resolved.issues,
    detail: (bindings) => ({ types: typeIdsByKeys(spec, bindings) }),
  });
}

/**
 * Stores a resolved binding in one `commitChange` (audit action and topic `settings.action`): an
 * upsert of the settings row's binding column with `version + 1`. Refused with `ValidationError`
 * (each issue `{ path: <key>, code }`), nothing written, when `value` is null. `detail` is what
 * the audit row and the event say: ids only.
 */
export async function storeBinding<T extends object>(
  settings: BindingSettings,
  db: TenantDb,
  actor: Actor,
  resolved: {
    value: T | null;
    issues: readonly { key: string; code: string }[];
    detail: (value: T) => Json;
    /** What else the same change writes, after the binding is stored. */
    also?: (tx: TenantWriteTx) => Promise<void>;
  },
): Promise<T> {
  const table = settingsTable(settings);
  const column = settingsColumn(settings);
  return commitChange(db, {
    actor,
    action: settings.action,
    object: { kind: settings.kind, id: db.tenantId },
    authorize: async () => {},
    validate: async () => {
      if (!resolved.value) {
        throw new ValidationError(resolved.issues.map((i) => ({ path: i.key, code: i.code })));
      }
    },
    apply: async (tx) => {
      const value = resolved.value as T;
      await tx.query(
        `insert into ${table} (tenant_id, ${column}, updated_by)
         values ($1::uuid, $2::jsonb, $3::uuid)
         on conflict (tenant_id) do update
           set ${column} = excluded.${column},
               version = ${table}.version + 1,
               updated_at = now(),
               updated_by = excluded.updated_by`,
        [tx.tenantId, JSON.stringify(value), actor.userId],
      );
      await resolved.also?.(tx);
      return value;
    },
    audit: resolved.detail,
    events: (value) => [{ topic: settings.action, payload: resolved.detail(value) }],
  });
}

/** Per type key, the bound type id. */
export function typeIdsByKeys<K extends string>(
  spec: BindingSpec<K, string>,
  bindings: Bindings<K>,
): Record<K, string> {
  return Object.fromEntries(spec.typeKeys.map((key) => [key, bindings[key].typeId])) as Record<
    K,
    string
  >;
}

/**
 * A store that answers only for `boundTypeIds`: every method refuses any other type id with
 * `refuse(typeId)` before `inner` is called, `getMany`, `labels`, `history` and `allows` included.
 * A query object is copied with the checked id, so it cannot show one id to the check and
 * another to the store. The returned store is frozen.
 */
export function restrictStore(
  inner: RecordStore,
  boundTypeIds: Iterable<string>,
  refuse: (typeId: string) => Error,
): RecordStore {
  const bound: ReadonlySet<string> = new Set(boundTypeIds);
  /** Refuses a type id that is not one of the bound ids, before the store sees it. */
  const only = (typeId: unknown): string => {
    if (typeof typeId !== 'string' || !bound.has(typeId)) {
      throw refuse(String(typeId));
    }
    return typeId;
  };
  const store: RecordStore = {
    list: async (q: ListQuery) => inner.list({ ...q, typeId: only(q?.typeId) }),
    get: async (typeId, id) => inner.get(only(typeId), id),
    totals: async (q: TotalsQuery) => inner.totals({ ...q, typeId: only(q?.typeId) }),
    labels: async (typeId, ids) => inner.labels(only(typeId), ids),
    getMany: async (typeId, ids) => inner.getMany(only(typeId), ids),
    create: async (typeId, input) => inner.create(only(typeId), input),
    update: async (typeId, id, input) => inner.update(only(typeId), id, input),
    remove: async (typeId, id, input) => inner.remove(only(typeId), id, input),
    history: async (typeId, id, opts) => inner.history(only(typeId), id, opts),
    allows: async (typeId, action, recordId) => inner.allows(only(typeId), action, recordId),
    computed: async (typeId, ids, fieldIds) => inner.computed(only(typeId), ids, fieldIds),
    recompute: async (typeId, ids) => inner.recompute(only(typeId), ids),
  };
  return Object.freeze(store);
}

/** Freezes `value` and everything it holds. */
export function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) freezeDeep(inner);
    Object.freeze(value);
  }
  return value;
}

/** The table name, checked: it is put into the statement text, so only a settings table passes. */
function settingsTable(settings: BindingSettings): string {
  if (!SETTINGS_TABLE.test(settings.table)) {
    throw new Error(`not a settings table: ${settings.table}`);
  }
  return settings.table;
}

/** The binding column, checked for the same reason. */
function settingsColumn(settings: BindingSettings): string {
  const column = settings.column ?? 'bindings';
  if (!SETTINGS_COLUMN.test(column)) throw new Error(`not a settings column: ${column}`);
  return column;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}
