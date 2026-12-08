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

/** The tenant's mail settings, one row, created on the first write (part-09.md §3.3). */
export const emailSettings = tenantSchema.table(
  'email_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    replyTo: text('reply_to'),
    alertEmail: text('alert_email'),
    lastDailyOn: date('last_daily_on'),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check(
      'email_settings_reply_to_len',
      sql`${t.replyTo} is null or char_length(${t.replyTo}) <= 254`,
    ),
    check(
      'email_settings_alert_email_len',
      sql`${t.alertEmail} is null or char_length(${t.alertEmail}) <= 254`,
    ),
  ],
);

/** Sender addresses on the tenant's verified domains. */
export const emailSenders = tenantSchema.table(
  'email_senders',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    localPart: text('local_part').notNull(),
    domain: text('domain').notNull(),
    displayName: text('display_name').notNull(),
    replyTo: text('reply_to'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'email_senders_local_part_check',
      sql`${t.localPart} ~ '^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$'`,
    ),
    check('email_senders_display_name_len', sql`char_length(${t.displayName}) between 1 and 80`),
    uniqueIndex('email_senders_address_idx').on(t.tenantId, t.localPart, t.domain),
    uniqueIndex('email_senders_default_idx').on(t.tenantId).where(sql`${t.isDefault}`),
  ],
);

/** One row per message the app asked the provider to send. `recipient` is personal data. */
export const emailMessages = tenantSchema.table(
  'email_messages',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    kind: text('kind').notNull(),
    audience: text('audience').notNull(),
    refKind: text('ref_kind'),
    refId: text('ref_id'),
    recipient: text('recipient').notNull(),
    recipientHash: text('recipient_hash').notNull(),
    sender: text('sender'),
    via: text('via'),
    status: text('status').notNull(),
    statusAt: at('status_at').notNull().defaultNow(),
    providerId: text('provider_id'),
    errorCode: text('error_code'),
    attachments: smallint('attachments').notNull().default(0),
    bytes: integer('bytes').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('email_messages_idempotency_key_len', sql`char_length(${t.idempotencyKey}) <= 200`),
    check('email_messages_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_.]{0,39}$'`),
    check('email_messages_audience_check', sql`${t.audience} in ('member', 'external')`),
    check('email_messages_ref_kind_len', sql`char_length(${t.refKind}) <= 40`),
    check('email_messages_ref_id_len', sql`char_length(${t.refId}) <= 100`),
    check('email_messages_via_check', sql`${t.via} in ('own', 'fallback')`),
    check(
      'email_messages_status_check',
      sql`${t.status} in ('sent', 'delayed', 'delivered', 'bounced', 'complained', 'failed', 'held', 'suppressed', 'limited', 'paused', 'invalid')`,
    ),
    uniqueIndex('email_messages_key_idx').on(t.tenantId, t.idempotencyKey),
    index('email_messages_list_idx').on(t.tenantId, t.createdAt.desc(), t.id),
    index('email_messages_external_day_idx')
      .on(t.tenantId, t.createdAt)
      .where(
        sql`${t.audience} = 'external' and ${t.status} in ('sent', 'delayed', 'delivered', 'bounced', 'complained')`,
      ),
    index('email_messages_recipient_idx').on(t.tenantId, t.recipientHash),
  ],
);

/** Addresses (by hash) that no longer receive mail from the tenant. */
export const emailSuppressions = tenantSchema.table(
  'email_suppressions',
  {
    tenantId: uuid('tenant_id').notNull(),
    addressHash: text('address_hash').notNull(),
    reason: text('reason').notNull(),
    messageId: uuid('message_id'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.addressHash] }),
    check('email_suppressions_reason_check', sql`${t.reason} in ('bounce', 'complaint', 'manual')`),
  ],
);
