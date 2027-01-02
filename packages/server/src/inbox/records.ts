// The inbox's system store (docs/design/part-36.md D1, D3, 7, 11; QINB.4). Inbox jobs (the
// ingest, lead resolution, sends) write conversations, messages and leads as the system, as
// `usage-sweep.ts` counts records as the system: no member is acting, so the store is built with
// `systemPolicy()`. This is the only file of the inbox that imports `@erp/records/system`
// (docs/contracts/permissions.md §6.1). Its store answers only for the three type ids the tenant
// bound (`binding.ts`); every other type id is refused before the record store is called, for
// every method, `getMany`, `labels` and `history` included. A tenant without a binding, or with a
// stale one, gets no store at all. The restriction itself is `restrictStore` of
// `../binding/by-keys.ts`, shared with the schedule's system store.
import { getTenantDb } from '@erp/db';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { freezeDeep, restrictStore } from '../binding/by-keys.ts';
import { withinOffer } from '../limits/offer-kinds.ts';
import {
  INBOX_TYPE_KEYS,
  type InboxBindingIssue,
  type InboxBindings,
  publishedSchema,
  readBinding,
} from './binding.ts';

/** The tenant has no usable binding: `inbox_not_bound`, or `inbox_binding_stale` with its keys. */
export class InboxBindingError extends Error {
  readonly code: 'inbox_not_bound' | 'inbox_binding_stale';
  readonly issues: InboxBindingIssue[];
  constructor(code: 'inbox_not_bound' | 'inbox_binding_stale', issues: InboxBindingIssue[] = []) {
    super(issues.length ? `${code}: ${issues.map((i) => i.key).join(', ')}` : code);
    this.name = 'InboxBindingError';
    this.code = code;
    this.issues = issues;
  }
}

/** The inbox's system store was asked for a type id the tenant did not bind. */
export class InboxTypeNotBoundError extends Error {
  readonly code = 'inbox_type_not_bound';
  constructor(readonly typeId: string) {
    super(`the inbox store serves only its bound record types, not ${typeId}`);
    this.name = 'InboxTypeNotBoundError';
  }
}

export interface InboxRecords {
  /** A system store limited to the three bound type ids. */
  store: RecordStore;
  /** The binding the store was built for; frozen. */
  bindings: InboxBindings;
  /**
   * Whether the tenant's offer has all three kinds of record a message becomes. Without one of them
   * the store refuses to add or change it (`ForbiddenError`), so a received message waits as it
   * arrived (`ingest.ts`, `sweep.ts`) until the tenant has them.
   */
  offered: boolean;
  /**
   * The same store for a record whose choice field `fieldId` holds `option`, which a publish took from
   * the field since: a save that carries the value unchanged is not refused for it, so that a change of
   * the field by somebody else is a conflict (`leads/write.ts`).
   */
  keeping: (typeId: string, fieldId: string, option: string) => RecordStore;
}

export interface InboxRecordsOptions {
  /** The record types of the tenant; default its published configuration. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The request id of the writes' audit rows; default `inbox`. */
  requestId?: string;
  /** The store's clock; default the real time. */
  now?: () => Date;
}

/**
 * The system store of the inbox for one tenant and the bound ids. Opens `getTenantDb(tenantId)`
 * itself. Throws `InboxBindingError` when the tenant has no binding or a stale one.
 */
export async function inboxRecords(
  tenantId: string,
  options: InboxRecordsOptions = {},
): Promise<InboxRecords> {
  const db = getTenantDb(tenantId);
  const schema = await (options.schemaOf ?? publishedSchema)(tenantId);
  const state = await readBinding(db, schema);
  if (!state.bindings) {
    throw state.issues.length > 0
      ? new InboxBindingError('inbox_binding_stale', state.issues)
      : new InboxBindingError('inbox_not_bound');
  }
  const bindings = freezeDeep(structuredClone(state.bindings));
  const policy = await withinOffer(tenantId, systemPolicy(), schema);
  const offered = INBOX_TYPE_KEYS.every((key) => {
    const { typeId } = bindings[key];
    const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
    return entry?.create.allow === true;
  });
  const storeOn = (types: SchemaView): RecordStore =>
    restrictStore(
      createRecordStore({
        db,
        schema: types,
        policy,
        actor: { userId: null, staffId: null, requestId: options.requestId ?? 'inbox' },
        ...(options.now ? { now: options.now } : {}),
      }),
      INBOX_TYPE_KEYS.map((key) => bindings[key].typeId),
      (typeId) => new InboxTypeNotBoundError(typeId),
    );
  const store = storeOn(schema);
  return {
    store,
    bindings,
    offered,
    keeping: (typeId, fieldId, option) => {
      const field = schema.types
        .find((type) => type.id === typeId)
        ?.fields.find((f) => f.id === fieldId);
      const known = field?.options?.some((o) => o.id === option) ?? true;
      return known ? store : storeOn(withOption(schema, typeId, fieldId, option));
    },
  };
}

/** `schema` with `option` among the options of the choice field `fieldId` of the type `typeId`. */
function withOption(
  schema: SchemaView,
  typeId: string,
  fieldId: string,
  option: string,
): SchemaView {
  const types = schema.types.map((type) =>
    type.id !== typeId
      ? type
      : {
          ...type,
          fields: type.fields.map((field) =>
            field.id === fieldId
              ? { ...field, options: [...(field.options ?? []), { id: option }] }
              : field,
          ),
        },
  );
  return { ...schema, types };
}
