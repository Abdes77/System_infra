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
  smallint,
  text,
  timestamp,
  uniqueIndex,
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

// Org units and user groups (part 12, migration 1200_org_units).
export const orgUnits = tenantSchema.table(
  'org_units',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    parentId: uuid('parent_id'),
    kind: text('kind').notNull(),
    code: text('code'),
    name: jsonb('name').notNull(),
    archivedAt: at('archived_at'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    uniqueIndex('org_units_code_key').on(t.tenantId, t.code).where(sql`${t.code} is not null`),
    index('org_units_parent_idx').on(t.tenantId, t.parentId),
  ],
);

export const orgUnitClosure = tenantSchema.table(
  'org_unit_closure',
  {
    tenantId: uuid('tenant_id').notNull(),
    ancestorId: uuid('ancestor_id').notNull(),
    descendantId: uuid('descendant_id').notNull(),
    depth: integer('depth').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.ancestorId, t.descendantId] }),
    index('org_unit_closure_desc_idx').on(t.tenantId, t.descendantId),
  ],
);

export const userOrgUnits = tenantSchema.table(
  'user_org_units',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    orgUnitId: uuid('org_unit_id').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    includeBelow: boolean('include_below').notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId, t.orgUnitId] }),
    uniqueIndex('user_org_units_primary_key').on(t.tenantId, t.userId).where(sql`${t.isPrimary}`),
    index('user_org_units_unit_idx').on(t.tenantId, t.orgUnitId),
  ],
);

export const userGroups = tenantSchema.table(
  'user_groups',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    key: text('key').notNull(),
    name: jsonb('name').notNull(),
    archivedAt: at('archived_at'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    uniqueIndex('user_groups_key').on(t.tenantId, t.key),
  ],
);

export const userGroupMembers = tenantSchema.table(
  'user_group_members',
  {
    tenantId: uuid('tenant_id').notNull(),
    groupId: uuid('group_id').notNull(),
    userId: uuid('user_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.groupId, t.userId] }),
    index('user_group_members_user_idx').on(t.tenantId, t.userId),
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

// Notifications (part 7, migrations 0700 to 0702).
export const notifications = tenantSchema.table(
  'notifications',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    kind: text('kind').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    actorUserId: uuid('actor_user_id'),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    subject: jsonb('subject').notNull().default(sql`'{}'`),
    text: jsonb('text'),
    dedupeKey: text('dedupe_key'),
    readAt: at('read_at'),
    archivedAt: at('archived_at'),
    inbox: boolean('inbox').notNull().default(true),
    emailState: text('email_state').notNull().default('none'),
    pushState: text('push_state').notNull().default('none'),
    emailAt: at('email_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('notifications_kind_len', sql`char_length(${t.kind}) <= 60`),
    check('notifications_dedupe_len', sql`char_length(${t.dedupeKey}) <= 200`),
    check('notifications_subject_size', sql`octet_length(${t.subject}::text) <= 2000`),
    check(
      'notifications_email_state',
      sql`${t.emailState} in ('none', 'queued', 'sending', 'sent', 'digest', 'skipped', 'failed')`,
    ),
    check(
      'notifications_push_state',
      sql`${t.pushState} in ('none', 'queued', 'sent', 'skipped', 'failed')`,
    ),
    index('notifications_inbox_idx')
      .on(t.tenantId, t.userId, t.createdAt.desc(), t.id)
      .where(sql`${t.archivedAt} is null and ${t.inbox}`),
    index('notifications_unread_idx')
      .on(t.tenantId, t.userId)
      .where(sql`${t.readAt} is null and ${t.archivedAt} is null and ${t.inbox}`),
    uniqueIndex('notifications_dedupe_idx')
      .on(t.tenantId, t.userId, t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null`),
    index('notifications_digest_idx')
      .on(t.tenantId, t.userId)
      .where(sql`${t.emailState} = 'digest'`),
    index('notifications_age_idx').on(t.tenantId, t.createdAt),
  ],
);

export const notificationPrefs = tenantSchema.table(
  'notification_prefs',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    kind: text('kind').notNull(),
    inbox: boolean('inbox'),
    email: text('email'),
    push: boolean('push'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId, t.kind] }),
    check('notification_prefs_email', sql`${t.email} in ('off', 'instant', 'digest')`),
  ],
);

export const notificationDefaults = tenantSchema.table(
  'notification_defaults',
  {
    tenantId: uuid('tenant_id').notNull(),
    kind: text('kind').notNull(),
    inbox: boolean('inbox'),
    email: text('email'),
    push: boolean('push'),
    locked: boolean('locked').notNull().default(false),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.kind] }),
    check('notification_defaults_email', sql`${t.email} in ('off', 'instant', 'digest')`),
  ],
);

export const notificationUsers = tenantSchema.table(
  'notification_users',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    digestHour: smallint('digest_hour').notNull().default(7),
    timeZone: text('time_zone').notNull().default('UTC'),
    locale: text('locale'),
    lastDigestOn: date('last_digest_on'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId] }),
    check('notification_users_digest_hour', sql`${t.digestHour} between 0 and 23`),
  ],
);

export const pushSubscriptions = tenantSchema.table(
  'push_subscriptions',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    endpoint: text('endpoint').notNull(),
    endpointHash: text('endpoint_hash').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    lastOkAt: at('last_ok_at'),
    failures: integer('failures').notNull().default(0),
    userAgent: text('user_agent'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('push_subscriptions_endpoint_len', sql`char_length(${t.endpoint}) <= 2000`),
    check('push_subscriptions_user_agent_len', sql`char_length(${t.userAgent}) <= 300`),
    uniqueIndex('push_subscriptions_endpoint_key').on(t.tenantId, t.endpointHash),
    index('push_subscriptions_user_idx').on(t.tenantId, t.userId),
  ],
);
