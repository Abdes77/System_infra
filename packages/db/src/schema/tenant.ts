// Drizzle definitions of the base tables of schema `tenant` (docs/contracts/tenancy.md §2.3).
// The migrations in packages/db/migrations/tenant are the source of the real tables; this file
// only describes them to the query builder. Later steps add their tables here.

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const tenantSchema = pgSchema('tenant');

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const auditLog = tenantSchema.table(
  'audit_log',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    at: at('at').notNull().defaultNow(),
    actorUserId: uuid('actor_user_id'),
    actorStaffId: uuid('actor_staff_id'),
    action: text('action').notNull(),
    objectKind: text('object_kind').notNull(),
    objectId: text('object_id').notNull(),
    detail: jsonb('detail'),
    requestId: text('request_id'),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.id] })],
);

export const outbox = tenantSchema.table(
  'outbox',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    topic: text('topic').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    availableAt: at('available_at').notNull().defaultNow(),
    attempts: integer('attempts').notNull().default(0),
    processedAt: at('processed_at'),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.id] })],
);

export const files = tenantSchema.table(
  'files',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    kind: text('kind').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    bytes: bytea('bytes').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('files_bytes_max', sql`octet_length(${t.bytes}) <= 524288`),
  ],
);

export const userRoles = tenantSchema.table(
  'user_roles',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    roleId: uuid('role_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId, t.roleId] })],
);

const systemColumns = {
  tenantId: uuid('tenant_id').notNull(),
  id: uuid('id').notNull(),
  typeId: uuid('type_id').notNull(),
  ownerId: uuid('owner_id'),
  createdAt: at('created_at').notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: at('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  version: integer('version').notNull().default(1),
  deletedAt: at('deleted_at'),
};

/** Records of types with `json` storage (docs/contracts/records.md §1.1). */
export const records = tenantSchema.table(
  'records',
  { ...systemColumns, data: jsonb('data').notNull().default({}) },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('records_version_min', sql`${t.version} >= 1`),
    check('records_data_object', sql`jsonb_typeof(${t.data}) = 'object'`),
    index('records_type_idx').on(t.tenantId, t.typeId, t.id).where(sql`${t.deletedAt} is null`),
    index('records_owner_idx')
      .on(t.tenantId, t.typeId, t.ownerId)
      .where(sql`${t.deletedAt} is null`),
  ],
);

/** The typed sample table (docs/contracts/records.md §1.2). */
export const rtSample = tenantSchema.table(
  'rt_sample',
  {
    ...systemColumns,
    cText: text('c_text'),
    cNumeric: numeric('c_numeric'),
    cMoney: bigint('c_money', { mode: 'number' }),
    cMoneyCurrency: text('c_money_currency'),
    cDate: date('c_date'),
    cTimestamptz: at('c_timestamptz'),
    cBoolean: boolean('c_boolean'),
    cJsonb: jsonb('c_jsonb'),
    cUuid: uuid('c_uuid'),
    extra: jsonb('extra').notNull().default({}),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('rt_sample_version_min', sql`${t.version} >= 1`),
    check('rt_sample_extra_object', sql`jsonb_typeof(${t.extra}) = 'object'`),
    check('rt_sample_money_pair', sql`(${t.cMoney} is null) = (${t.cMoneyCurrency} is null)`),
    index('rt_sample_type_idx').on(t.tenantId, t.typeId, t.id).where(sql`${t.deletedAt} is null`),
    index('rt_sample_owner_idx')
      .on(t.tenantId, t.typeId, t.ownerId)
      .where(sql`${t.deletedAt} is null`),
  ],
);

/** Immutable configuration versions (docs/contracts/configuration.md §7.1); no update, no delete. */
export const configVersions = tenantSchema.table(
  'config_versions',
  {
    tenantId: uuid('tenant_id').notNull(),
    version: integer('version').notNull(),
    doc: jsonb('doc').notNull(),
    pins: jsonb('pins').notNull(),
    source: text('source').notNull(),
    note: text('note'),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.version] }),
    check('config_versions_version_min', sql`${t.version} >= 1`),
    check(
      'config_versions_source_check',
      sql`${t.source} in ('provision', 'publish', 'rollback', 'upgrade')`,
    ),
    check('config_versions_doc_object', sql`jsonb_typeof(${t.doc}) = 'object'`),
    check('config_versions_pins_array', sql`jsonb_typeof(${t.pins}) = 'array'`),
  ],
);

/** The published version and the one open draft of a tenant (configuration.md §7.2). */
export const configState = tenantSchema.table(
  'config_state',
  {
    tenantId: uuid('tenant_id').notNull(),
    publishedVersion: integer('published_version').notNull(),
    draft: jsonb('draft'),
    draftPins: jsonb('draft_pins'),
    draftBaseVersion: integer('draft_base_version'),
    draftRev: integer('draft_rev').notNull().default(0),
    draftUpdatedBy: uuid('draft_updated_by'),
    draftUpdatedAt: at('draft_updated_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check(
      'config_state_draft_whole',
      sql`(${t.draft} is null) = (${t.draftPins} is null) and (${t.draft} is null) = (${t.draftBaseVersion} is null)`,
    ),
    check('config_state_rev_min', sql`${t.draftRev} >= 0`),
  ],
);

/** Which job has finished which event of the tenant (docs/design/part-02.md 2.4). */
export const jobsDone = tenantSchema.table(
  'jobs_done',
  {
    tenantId: uuid('tenant_id').notNull(),
    outboxId: uuid('outbox_id').notNull(),
    job: text('job').notNull(),
    doneAt: at('done_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.outboxId, t.job] })],
);

// Part 03 side tables (docs/design/part-03.md 3.1; migrations 0300 to 0305).

/** The history of a record: one row per create, update or delete. Append-only for the app roles. */
export const recordVersions = tenantSchema.table(
  'record_versions',
  {
    tenantId: uuid('tenant_id').notNull(),
    typeId: uuid('type_id').notNull(),
    recordId: uuid('record_id').notNull(),
    version: integer('version').notNull(),
    action: text('action').notNull(),
    changes: jsonb('changes').notNull().default(sql`'{}'`),
    baseVersion: integer('base_version'),
    cause: jsonb('cause'),
    actorUserId: uuid('actor_user_id'),
    actorStaffId: uuid('actor_staff_id'),
    commandId: uuid('command_id'),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.typeId, t.recordId, t.version] }),
    check('record_versions_version_min', sql`${t.version} >= 1`),
    check('record_versions_action_check', sql`${t.action} in ('create', 'update', 'delete')`),
    check('record_versions_changes_object', sql`jsonb_typeof(${t.changes}) = 'object'`),
  ],
);

/** Which record points at which record through a reference field. */
export const recordLinks = tenantSchema.table(
  'record_links',
  {
    tenantId: uuid('tenant_id').notNull(),
    fromTypeId: uuid('from_type_id').notNull(),
    fromRecordId: uuid('from_record_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    toRecordId: uuid('to_record_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fromRecordId, t.fieldId, t.toRecordId] }),
    index('record_links_to_idx').on(t.tenantId, t.toRecordId, t.fieldId),
  ],
);

/** The build state of the unique keys of a field. */
export const recordUniqueFields = tenantSchema.table(
  'record_unique_fields',
  {
    tenantId: uuid('tenant_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    typeId: uuid('type_id').notNull(),
    state: text('state').notNull(),
    duplicates: integer('duplicates').notNull().default(0),
    sample: jsonb('sample').notNull().default(sql`'[]'`),
    cursor: uuid('cursor'),
    startedAt: at('started_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fieldId] }),
    check('record_unique_fields_state_check', sql`${t.state} in ('building', 'active', 'failed')`),
  ],
);

/** One row per value of a unique field; the primary key makes the value unique. */
export const recordUniqueKeys = tenantSchema.table(
  'record_unique_keys',
  {
    tenantId: uuid('tenant_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    valueHash: text('value_hash').notNull(),
    typeId: uuid('type_id').notNull(),
    recordId: uuid('record_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fieldId, t.valueHash] }),
    index('record_unique_keys_record_idx').on(t.tenantId, t.recordId),
  ],
);

/** The next number of an auto-number field. */
export const recordCounters = tenantSchema.table(
  'record_counters',
  {
    tenantId: uuid('tenant_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    typeId: uuid('type_id').notNull(),
    nextValue: bigint('next_value', { mode: 'number' }).notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fieldId] }),
    check('record_counters_next_min', sql`${t.nextValue} >= 1`),
  ],
);

/** Commands already carried out, so a repeated command is answered and not run again. */
export const commandLog = tenantSchema.table(
  'command_log',
  {
    tenantId: uuid('tenant_id').notNull(),
    commandId: uuid('command_id').notNull(),
    actorUserId: uuid('actor_user_id'),
    actorStaffId: uuid('actor_staff_id'),
    action: text('action').notNull(),
    objectKind: text('object_kind').notNull(),
    objectId: text('object_id').notNull(),
    result: jsonb('result'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.commandId] }),
    index('command_log_created_idx').on(t.tenantId, t.createdAt),
  ],
);

/** Files in object storage: scan state and the record field that claims the file. */
export const fileObjects = tenantSchema.table(
  'file_objects',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    sha256: text('sha256'),
    status: text('status').notNull(),
    scanDetail: text('scan_detail'),
    scannedAt: at('scanned_at'),
    uploadedBy: uuid('uploaded_by'),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    fieldId: uuid('field_id'),
    attachedAt: at('attached_at'),
    detachedAt: at('detached_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    deletedAt: at('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('file_objects_size_min', sql`${t.size} >= 0`),
    check(
      'file_objects_status_check',
      sql`${t.status} in ('uploading', 'scanning', 'clean', 'infected', 'failed')`,
    ),
    index('file_objects_record_idx')
      .on(t.tenantId, t.recordId)
      .where(sql`${t.recordId} is not null`),
    index('file_objects_sweep_idx').on(t.tenantId, t.status, t.createdAt),
  ],
);
