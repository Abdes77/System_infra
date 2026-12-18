// The inbox's binding to its record types (docs/design/part-36.md D2, 4.2, 13 L1; QINB.3). The
// inbox knows its record types only by the keys below, which are its own contract with the
// configuration; `bindInbox` looks them up in the tenant's published configuration once, checks
// each field's type (and the type a reference targets), and stores the ids in
// `tenant.inbox_settings.bindings`. From then on only the stored ids are used: a renamed label or
// key changes nothing, and an id that is gone from the published schema makes the binding stale
// (`readBinding`), which stops every inbox write until an administrator binds again.
//
// A key marked `optional` (TINB2S07: the message's template fields) is bound when the schema has a
// field of the key and type, and otherwise left out without an issue: a binding stored before the
// key existed keeps working, and the feature that needs the key refuses on its own
// (`inbox_template_unbound`). A bound optional field that no longer fits is left out the same way,
// never stale (docs/DECISIONS.md, TINB2S07). The message's `attachments` (TINB2S08b) is optional by
// the same rule: a message whose binding lacks it gets the catalog note instead of attachments
// (`media.ts`).
import { ConfigConflictError, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import { type Actor, commitChange, type TenantDb, ValidationError } from '@erp/db';
import type { FieldDef, FieldTypeKey, RecordTypeDef, SchemaView } from '@erp/records';

export const INBOX_TYPE_KEYS = ['inbox_conversation', 'inbox_message', 'lead'] as const;
export type InboxTypeKey = (typeof INBOX_TYPE_KEYS)[number];

/** What a bound field must be: its field type, and for a reference the inbox type it targets. */
export interface InboxFieldRule {
  type: FieldTypeKey;
  target?: InboxTypeKey;
  /** Bound when present and fitting; its absence is no issue (see the head of this file). */
  optional?: true;
}

/** Per inbox type key: field key → the field type it must have (design 4.2 and 13 L1). */
export const INBOX_FIELD_KEYS = {
  inbox_conversation: {
    subject: { type: 'text' },
    channel: { type: 'choice' },
    customer_name: { type: 'text' },
    customer_email: { type: 'email' },
    customer_phone: { type: 'phone' },
    status: { type: 'choice' },
    assignee: { type: 'user' },
    last_message_at: { type: 'dateTime' },
    last_message_preview: { type: 'text' },
    lead: { type: 'reference', target: 'lead' },
  },
  inbox_message: {
    conversation: { type: 'reference', target: 'inbox_conversation' },
    direction: { type: 'choice' },
    author: { type: 'choice' },
    author_user: { type: 'user' },
    body: { type: 'longText' },
    preview: { type: 'text' },
    sent_at: { type: 'dateTime' },
    kind: { type: 'choice' },
    email_subject: { type: 'text' },
    // A WhatsApp template's name, language and parameters (a JSON array), TINB2S07.
    template_name: { type: 'text', optional: true },
    template_language: { type: 'text', optional: true },
    template_params: { type: 'longText', optional: true },
    // The customer's pictures and files, stored by `inbox.media.fetch` (TINB2S08b).
    attachments: { type: 'attachment', optional: true },
  },
  lead: {
    name: { type: 'text' },
    email: { type: 'email' },
    phone: { type: 'phone' },
    channels: { type: 'multiChoice' },
    last_message_at: { type: 'dateTime' },
    last_message_preview: { type: 'text' },
    last_channel: { type: 'choice' },
    assignee: { type: 'user' },
  },
} as const satisfies Record<InboxTypeKey, Record<string, InboxFieldRule>>;

export type InboxFieldKey<T extends InboxTypeKey> = keyof (typeof INBOX_FIELD_KEYS)[T] & string;
/** The keys of a type marked `optional`. */
export type InboxOptionalFieldKey<T extends InboxTypeKey> = {
  [K in InboxFieldKey<T>]: (typeof INBOX_FIELD_KEYS)[T][K] extends { optional: true } ? K : never;
}[InboxFieldKey<T>];
export type InboxRequiredFieldKey<T extends InboxTypeKey> = Exclude<
  InboxFieldKey<T>,
  InboxOptionalFieldKey<T>
>;

/**
 * One bound type: its id and, per field key of `INBOX_FIELD_KEYS`, the field's id; an optional
 * key only when it is bound.
 */
export interface InboxTypeBinding<T extends InboxTypeKey = InboxTypeKey> {
  typeId: string;
  fields: Record<InboxRequiredFieldKey<T>, string> &
    Partial<Record<InboxOptionalFieldKey<T>, string>>;
}
export type InboxBindings = { [T in InboxTypeKey]: InboxTypeBinding<T> };

export const INBOX_BINDING_CODES = [
  'inbox_type_missing',
  'inbox_field_missing',
  'inbox_field_type',
  'inbox_binding_stale',
] as const;
export type InboxBindingCode = (typeof INBOX_BINDING_CODES)[number];
/** `key` is a type key (`lead`) or a type key and a field key (`inbox_message.conversation`). */
export interface InboxBindingIssue {
  code: InboxBindingCode;
  key: string;
}

export interface ResolvedBinding {
  /** Null exactly when `issues` is not empty. */
  bindings: InboxBindings | null;
  issues: InboxBindingIssue[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fieldRules = (typeKey: InboxTypeKey): [string, InboxFieldRule][] =>
  Object.entries(INBOX_FIELD_KEYS[typeKey]);

/**
 * Looks the inbox's types and fields up by their keys in `schema` and checks each field's type
 * and each reference's target. Issues name the key: `inbox_type_missing` (no type of the key),
 * `inbox_field_missing` (the type has no field of the key), `inbox_field_type` (the field has
 * another type, or a reference targets another type than the bound one).
 */
export function resolveBinding(schema: SchemaView): ResolvedBinding {
  const issues: InboxBindingIssue[] = [];
  const types = new Map<InboxTypeKey, RecordTypeDef>();
  for (const key of INBOX_TYPE_KEYS) {
    const type = schema.types.find((t) => t.key === key);
    if (type) types.set(key, type);
    else issues.push({ code: 'inbox_type_missing', key });
  }
  const bindings: Partial<Record<InboxTypeKey, InboxTypeBinding>> = {};
  for (const [typeKey, type] of types) {
    const fields: Record<string, string> = {};
    for (const [fieldKey, rule] of fieldRules(typeKey)) {
      const field = type.fields.find((f) => f.key === fieldKey);
      const key = `${typeKey}.${fieldKey}`;
      if (rule.optional) {
        // Bound when it fits; otherwise left out, never an issue.
        if (field && fits(field, rule, (target) => types.get(target)?.id)) {
          fields[fieldKey] = field.id;
        }
      } else if (!field) {
        issues.push({ code: 'inbox_field_missing', key });
      } else if (rule.target !== undefined && !types.has(rule.target)) {
        // The target type is missing: `inbox_type_missing` names it already.
      } else if (!fits(field, rule, (target) => types.get(target)?.id)) {
        issues.push({ code: 'inbox_field_type', key });
      } else {
        fields[fieldKey] = field.id;
      }
    }
    bindings[typeKey] = { typeId: type.id, fields } as InboxTypeBinding;
  }
  if (issues.length > 0) return { bindings: null, issues };
  return { bindings: bindings as InboxBindings, issues };
}

/** True when `field` has the rule's type and, for a reference, targets the bound target type. */
function fits(
  field: FieldDef,
  rule: InboxFieldRule,
  targetId: (key: InboxTypeKey) => string | undefined,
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
 * The stored binding as a value of `InboxBindings`, or the keys at which it is not one. A
 * binding stored before `INBOX_FIELD_KEYS` gained a key lacks that key: it is stale until bound
 * again.
 */
function parseStored(value: unknown): { bindings: InboxBindings; missing: string[] } | null {
  if (!isObject(value) || Object.keys(value).length === 0) return null;
  const missing: string[] = [];
  const out: Partial<Record<InboxTypeKey, InboxTypeBinding>> = {};
  for (const typeKey of INBOX_TYPE_KEYS) {
    const entry = value[typeKey];
    if (!isObject(entry) || !isId(entry.typeId) || !isObject(entry.fields)) {
      missing.push(typeKey);
      continue;
    }
    const stored = entry.fields;
    const fields: Record<string, string> = {};
    for (const [fieldKey, rule] of fieldRules(typeKey)) {
      const id = stored[fieldKey];
      if (isId(id)) fields[fieldKey] = id;
      else if (!rule.optional) missing.push(`${typeKey}.${fieldKey}`);
    }
    out[typeKey] = { typeId: entry.typeId, fields } as InboxTypeBinding;
  }
  return { bindings: out as InboxBindings, missing };
}

/**
 * The keys of `bindings` whose ids no longer fit `schema`: a type id gone, a field id gone from
 * its type, a field whose type changed, or a reference that no longer targets the bound type.
 * Only ids are compared; keys and labels may change freely.
 */
export function staleKeys(bindings: InboxBindings, schema: SchemaView): string[] {
  const stale: string[] = [];
  const byId = new Map(schema.types.map((t) => [t.id, t]));
  for (const typeKey of INBOX_TYPE_KEYS) {
    const bound = bindings[typeKey];
    const type = byId.get(bound.typeId);
    if (!type) {
      stale.push(typeKey);
      continue;
    }
    const fields = bound.fields as Record<string, string>;
    for (const [fieldKey, rule] of fieldRules(typeKey)) {
      // An optional key is never stale: `withoutUnfitOptional` leaves it out instead.
      if (rule.optional) continue;
      const field = type.fields.find((f) => f.id === fields[fieldKey]);
      if (!field || !fits(field, rule, (target) => bindings[target].typeId)) {
        stale.push(`${typeKey}.${fieldKey}`);
      }
    }
  }
  return stale;
}

/** `bindings` without the optional keys whose bound field no longer fits `schema`. */
function withoutUnfitOptional(bindings: InboxBindings, schema: SchemaView): InboxBindings {
  const byId = new Map(schema.types.map((t) => [t.id, t]));
  const out = structuredClone(bindings);
  for (const typeKey of INBOX_TYPE_KEYS) {
    const type = byId.get(out[typeKey].typeId);
    const fields = out[typeKey].fields as Record<string, string>;
    for (const [fieldKey, rule] of fieldRules(typeKey)) {
      if (!rule.optional || fields[fieldKey] === undefined) continue;
      const field = type?.fields.find((f) => f.id === fields[fieldKey]);
      if (!field || !fits(field, rule, (target) => bindings[target].typeId)) {
        delete fields[fieldKey];
      }
    }
  }
  return out;
}

export interface InboxBindingState {
  /** The stored binding when it still fits the published schema; null when none or stale. */
  bindings: InboxBindings | null;
  /** The binding as stored, also when stale; null when the tenant has none. */
  stored: InboxBindings | null;
  /** `inbox_binding_stale` per key that no longer fits; empty when fit or when none is stored. */
  issues: InboxBindingIssue[];
}

/**
 * Reads `tenant.inbox_settings.bindings` and checks the stored ids against `schema` (default:
 * the tenant's published configuration). A tenant without a binding has `bindings` and `stored`
 * null and no issue; the callers answer `inbox_not_bound`.
 */
export async function readBinding(db: TenantDb, schema?: SchemaView): Promise<InboxBindingState> {
  const [row] = await db.read((tx) =>
    tx.query<{ bindings: unknown }>(
      'select bindings from tenant.inbox_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  const parsed = parseStored(row?.bindings);
  if (!parsed) return { bindings: null, stored: null, issues: [] };
  const missing = parsed.missing;
  if (missing.length > 0) {
    const issues = missing.map((key): InboxBindingIssue => ({ code: 'inbox_binding_stale', key }));
    return { bindings: null, stored: parsed.bindings, issues };
  }
  const published = schema ?? (await publishedSchema(db.tenantId));
  const stale = staleKeys(parsed.bindings, published);
  const issues = stale.map((key): InboxBindingIssue => ({ code: 'inbox_binding_stale', key }));
  return {
    bindings: issues.length === 0 ? withoutUnfitOptional(parsed.bindings, published) : null,
    stored: parsed.bindings,
    issues,
  };
}

/**
 * Binds the inbox to the types of `schema` (the tenant's published schema) and stores the ids
 * in one `commitChange` (audit action `inbox.settings.bind`). Refused with `ValidationError`,
 * nothing written, when `resolveBinding` has issues: each issue is `{ path: <key>, code }`.
 * Who may bind is the caller's check (an administrator, TINBS11).
 */
export async function bindInbox(
  db: TenantDb,
  actor: Actor,
  schema: SchemaView,
): Promise<InboxBindings> {
  const resolved = resolveBinding(schema);
  return commitChange(db, {
    actor,
    action: 'inbox.settings.bind',
    object: { kind: 'inbox_settings', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {
      if (!resolved.bindings) {
        throw new ValidationError(resolved.issues.map((i) => ({ path: i.key, code: i.code })));
      }
    },
    apply: async (tx) => {
      const bindings = resolved.bindings as InboxBindings;
      await tx.query(
        `insert into tenant.inbox_settings (tenant_id, bindings, updated_by)
         values ($1::uuid, $2::jsonb, $3::uuid)
         on conflict (tenant_id) do update
           set bindings = excluded.bindings,
               version = tenant.inbox_settings.version + 1,
               updated_at = now(),
               updated_by = excluded.updated_by`,
        [tx.tenantId, JSON.stringify(bindings), actor.userId],
      );
      return bindings;
    },
    audit: (bindings) => ({ types: typeIdsOf(bindings) }),
    events: (bindings) => [
      { topic: 'inbox.settings.bind', payload: { types: typeIdsOf(bindings) } },
    ],
  });
}

/** Per inbox type key, the bound type id. */
export function typeIdsOf(bindings: InboxBindings): Record<InboxTypeKey, string> {
  return Object.fromEntries(INBOX_TYPE_KEYS.map((key) => [key, bindings[key].typeId])) as Record<
    InboxTypeKey,
    string
  >;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}
