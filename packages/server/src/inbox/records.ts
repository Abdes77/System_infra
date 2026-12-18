// The inbox's system store (docs/design/part-36.md D1, D3, 7, 11; QINB.4). Inbox jobs (the
// ingest, lead resolution, sends) write conversations, messages and leads as the system, as
// `usage-sweep.ts` counts records as the system: no member is acting, so the store is built with
// `systemPolicy()`. This is the only file of the inbox that imports `@erp/records/system`
// (docs/contracts/permissions.md §6.1). Its store answers only for the three type ids the tenant
// bound (`binding.ts`); every other type id is refused before the record store is called, for
// every method, `getMany`, `labels` and `history` included. A tenant without a binding, or with a
// stale one, gets no store at all.
import { getTenantDb } from '@erp/db';
import {
  createRecordStore,
  type ListQuery,
  type RecordStore,
  type SchemaView,
  type TotalsQuery,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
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
  const bound: ReadonlySet<string> = new Set(INBOX_TYPE_KEYS.map((key) => bindings[key].typeId));
  const inner = createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { userId: null, staffId: null, requestId: options.requestId ?? 'inbox' },
    ...(options.now ? { now: options.now } : {}),
  });
  /** Refuses a type id that is not one of the three bound ids, before the store sees it. */
  const only = (typeId: unknown): string => {
    if (typeof typeId !== 'string' || !bound.has(typeId)) {
      throw new InboxTypeNotBoundError(String(typeId));
    }
    return typeId;
  };
  const store: RecordStore = {
    // The query is copied with the checked id, so a query object cannot show one id to the
    // check and another to the store.
    list: async (q: ListQuery) => inner.list({ ...q, typeId: only(q?.typeId) }),
    get: async (typeId, id) => inner.get(only(typeId), id),
    totals: async (q: TotalsQuery) => inner.totals({ ...q, typeId: only(q?.typeId) }),
    labels: async (typeId, ids) => inner.labels(only(typeId), ids),
    getMany: async (typeId, ids) => inner.getMany(only(typeId), ids),
    create: async (typeId, input) => inner.create(only(typeId), input),
    update: async (typeId, id, input) => inner.update(only(typeId), id, input),
    remove: async (typeId, id, input) => inner.remove(only(typeId), id, input),
    history: async (typeId, id, opts) => inner.history(only(typeId), id, opts),
    computed: async (typeId, ids, fieldIds) => inner.computed(only(typeId), ids, fieldIds),
    recompute: async (typeId, ids) => inner.recompute(only(typeId), ids),
  };
  return { store: Object.freeze(store), bindings };
}

function freezeDeep<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) freezeDeep(inner);
    Object.freeze(value);
  }
  return value;
}
