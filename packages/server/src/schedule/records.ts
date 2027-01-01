// The schedule's system store (docs/design/part-37.md M3 and 6; autobuild/SPEC.md Q37.34).
// Calendly deliveries and the AI of TSCH2 write bookings as the system, as the inbox's jobs write
// conversations: no member is acting, so the store is built with `systemPolicy()`. This is the
// only file of the schedule that imports `@erp/records/system` (docs/contracts/permissions.md
// §6.1). Its store answers only for the booking type id the tenant bound (`binding.ts`); every
// other type id is refused before the record store is called, for every method, `getMany`,
// `labels`, `history` and a query object included (`restrictStore` of `../binding/by-keys.ts`). A
// tenant without a binding, or with a stale one, gets no store at all. While the tenant's offer
// leaves bookings out of its kinds of record (`limits/offer-kinds.ts`) the store reads and removes
// them and refuses to add or change one (`ForbiddenError`).
import { getTenantDb, type TenantWriteTx } from '@erp/db';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { freezeDeep, publishedSchema, restrictStore } from '../binding/by-keys.ts';
import { withinOffer } from '../limits/offer-kinds.ts';
import {
  readScheduleBinding,
  SCHEDULE_TYPE_KEYS,
  type ScheduleBindingIssue,
  type ScheduleBindings,
} from './binding.ts';

/** The tenant has no usable binding: `schedule_not_bound`, or `schedule_binding_stale`. */
export class ScheduleBindingError extends Error {
  readonly code: 'schedule_not_bound' | 'schedule_binding_stale';
  readonly issues: ScheduleBindingIssue[];
  constructor(
    code: 'schedule_not_bound' | 'schedule_binding_stale',
    issues: ScheduleBindingIssue[] = [],
  ) {
    super(issues.length ? `${code}: ${issues.map((i) => i.key).join(', ')}` : code);
    this.name = 'ScheduleBindingError';
    this.code = code;
    this.issues = issues;
  }
}

/** The schedule's system store was asked for a type id the tenant did not bind. */
export class ScheduleTypeNotBoundError extends Error {
  readonly code = 'schedule_type_not_bound';
  constructor(readonly typeId: string) {
    super(`the schedule store serves only its bound booking type, not ${typeId}`);
    this.name = 'ScheduleTypeNotBoundError';
  }
}

export interface ScheduleRecords {
  /** A system store limited to the bound booking type id. */
  store: RecordStore;
  /** The binding the store was built for; frozen. */
  bindings: ScheduleBindings;
  /** Whether the tenant's offer has bookings; without them the store refuses to add or change one. */
  offered: boolean;
}

export interface ScheduleRecordsOptions {
  /** The record types of the tenant; default its published configuration. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The store's clock; default the real time. */
  now?: () => Date;
  /** Runs first in the transaction of every write of the store (records.md §6.1). */
  beforeWrite?: (tx: TenantWriteTx) => Promise<void>;
}

/**
 * The system store of the schedule for one tenant and the bound id. Opens
 * `getTenantDb(tenantId)` itself; its writes' audit rows name no user and the request id
 * `schedule`. Throws `ScheduleBindingError` when the tenant has no binding or a stale one.
 */
export async function scheduleRecords(
  tenantId: string,
  options: ScheduleRecordsOptions = {},
): Promise<ScheduleRecords> {
  const db = getTenantDb(tenantId);
  const schema = await (options.schemaOf ?? publishedSchema)(tenantId);
  const state = await readScheduleBinding(db, schema);
  if (!state.bindings) {
    throw state.issues.length > 0
      ? new ScheduleBindingError('schedule_binding_stale', state.issues)
      : new ScheduleBindingError('schedule_not_bound');
  }
  const bindings = freezeDeep(structuredClone(state.bindings));
  const policy = await withinOffer(tenantId, systemPolicy(), schema);
  const inner = createRecordStore({
    db,
    schema,
    policy,
    actor: { userId: null, staffId: null, requestId: 'schedule' },
    ...(options.now ? { now: options.now } : {}),
    ...(options.beforeWrite ? { beforeWrite: options.beforeWrite } : {}),
  });
  const store = restrictStore(
    inner,
    SCHEDULE_TYPE_KEYS.map((key) => bindings[key].typeId),
    (typeId) => new ScheduleTypeNotBoundError(typeId),
  );
  const { typeId } = bindings.schedule_booking;
  const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
  return { store, bindings, offered: entry?.create.allow === true };
}
