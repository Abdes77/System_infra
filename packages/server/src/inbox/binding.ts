// The inbox's binding to its record types (docs/design/part-36.md D2, 4.2, 13 L1; QINB.3). The
// inbox knows its record types only by the keys below, which are its own contract with the
// configuration; `bindInbox` looks them up in the tenant's published configuration once, checks
// each field's type (and the type a reference targets), and stores the ids in
// `tenant.inbox_settings.bindings`. From then on only the stored ids are used: a renamed label or
// key changes nothing, and an id that is gone from the published schema makes the binding stale
// (`readBinding`), which stops every inbox write until an administrator binds again.
//
// A field rule marked `optional` is bound when the type has a field of its key and type, and is
// otherwise left out without an issue; it never makes a binding stale, and a bound one that no
// longer fits is left out the same way. A binding stored before the key existed keeps working, and
// the feature that needs the key answers for itself: TINB3's `ai_state` is not shown; the message's
// template fields (TINB2S07) refuse with `inbox_template_unbound`; without the message's
// `attachments` (TINB2S08b) the message gets the catalog note instead (`media.ts`)
// (docs/DECISIONS.md, TINB2S07).
//
// The generic part (resolving by keys, the reference-target check, the stored binding, stale keys
// and the bind itself) lives in `../binding/by-keys.ts`, shared with the schedule; this file keeps
// the inbox's keys, names and codes and delegates (docs/DECISIONS.md, TSCHS04a).
import type { Actor, TenantDb } from '@erp/db';
import type { FieldTypeKey, SchemaView } from '@erp/records';
import {
  type BindingSettings,
  type BindingSpec,
  bindByKeys,
  readByKeys,
  resolveByKeys,
  staleKeysByKeys,
  typeIdsByKeys,
  withoutGoneOptionalByKeys,
} from '../binding/by-keys.ts';

export const INBOX_TYPE_KEYS = ['inbox_conversation', 'inbox_message', 'lead'] as const;
export type InboxTypeKey = (typeof INBOX_TYPE_KEYS)[number];

/** What a bound field must be: its field type, and for a reference the inbox type it targets. */
export interface InboxFieldRule {
  type: FieldTypeKey;
  target?: InboxTypeKey;
  /** Bound when present and fitting; missing, of another type or gone: unbound, no issue. */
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
    // TINB3 (QINB.41): the AI state shown on the conversation; optional, so a binding stored
    // before it and a type without it stay valid.
    ai_state: { type: 'choice', optional: true },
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
type Rules<T extends InboxTypeKey> = (typeof INBOX_FIELD_KEYS)[T];
/** The field keys of `T` marked `optional`: they may be absent from a binding. */
export type InboxOptionalFieldKey<T extends InboxTypeKey> = {
  [K in keyof Rules<T>]: Rules<T>[K] extends { optional: true } ? K : never;
}[keyof Rules<T>] &
  string;
type RequiredFieldKey<T extends InboxTypeKey> = Exclude<InboxFieldKey<T>, InboxOptionalFieldKey<T>>;

/**
 * One bound type: its id and, per field key of `INBOX_FIELD_KEYS`, the field's id; an optional
 * key only when it is bound.
 */
export interface InboxTypeBinding<T extends InboxTypeKey = InboxTypeKey> {
  typeId: string;
  fields: Record<RequiredFieldKey<T>, string> & Partial<Record<InboxOptionalFieldKey<T>, string>>;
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

/** The inbox's keys and codes, as the shared binding by keys reads them. */
const INBOX_SPEC: BindingSpec<InboxTypeKey, 'inbox'> = {
  typeKeys: INBOX_TYPE_KEYS,
  rules: INBOX_FIELD_KEYS,
  prefix: 'inbox',
};
/** Where the inbox stores its binding, and the audit action of a bind. */
const INBOX_SETTINGS: BindingSettings = {
  table: 'tenant.inbox_settings',
  action: 'inbox.settings.bind',
  kind: 'inbox_settings',
};

/**
 * Looks the inbox's types and fields up by their keys in `schema` and checks each field's type
 * and each reference's target. Issues name the key: `inbox_type_missing` (no type of the key),
 * `inbox_field_missing` (the type has no field of the key), `inbox_field_type` (the field has
 * another type, or a reference targets another type than the bound one).
 */
export function resolveBinding(schema: SchemaView): ResolvedBinding {
  const resolved = resolveByKeys(INBOX_SPEC, schema);
  return { bindings: resolved.bindings as InboxBindings | null, issues: resolved.issues };
}

/** The record types of the tenant's published configuration; none when it has none. */
export { publishedSchema } from '../binding/by-keys.ts';

/**
 * The keys of `bindings` whose ids no longer fit `schema`: a type id gone, a field id gone from
 * its type, a field whose type changed, or a reference that no longer targets the bound type.
 * Only ids are compared; keys and labels may change freely.
 */
export function staleKeys(bindings: InboxBindings, schema: SchemaView): string[] {
  return staleKeysByKeys(INBOX_SPEC, bindings, schema);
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
  const state = await readByKeys(INBOX_SPEC, INBOX_SETTINGS, db, schema);
  return {
    bindings: state.bindings as InboxBindings | null,
    stored: state.stored as InboxBindings | null,
    issues: state.issues,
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
  return (await bindByKeys(INBOX_SPEC, INBOX_SETTINGS, db, actor, schema)) as InboxBindings;
}

/**
 * `bindings` without the optional fields whose stored id no longer fits `schema` (gone, or of
 * another type): such a field is unbound, not stale.
 */
export function withoutGoneOptional(bindings: InboxBindings, schema: SchemaView): InboxBindings {
  return withoutGoneOptionalByKeys(INBOX_SPEC, bindings, schema) as InboxBindings;
}

/** Per inbox type key, the bound type id. */
export function typeIdsOf(bindings: InboxBindings): Record<InboxTypeKey, string> {
  return typeIdsByKeys(INBOX_SPEC, bindings);
}
