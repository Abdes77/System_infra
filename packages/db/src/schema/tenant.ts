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
  unique,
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
    storage: smallint('storage').notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('config_state_storage_check', sql`${t.storage} in (1, 2)`),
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

/** Versions stored per object: from `fromVersion` on the document holds `entry` (null: none). */
export const configObjectRevs = tenantSchema.table(
  'config_object_revs',
  {
    tenantId: uuid('tenant_id').notNull(),
    objectId: uuid('object_id').notNull(),
    fromVersion: integer('from_version').notNull(),
    format: smallint('format').notNull(),
    entry: jsonb('entry'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.objectId, t.fromVersion] }),
    check('config_object_revs_version_min', sql`${t.fromVersion} >= 1`),
    check('config_object_revs_format_min', sql`${t.format} >= 1`),
    check(
      'config_object_revs_entry_object',
      sql`${t.entry} is null or jsonb_typeof(${t.entry}) = 'object'`,
    ),
  ],
);

/** The entries in which the open draft differs from the published version. */
export const configDraftEntries = tenantSchema.table(
  'config_draft_entries',
  {
    tenantId: uuid('tenant_id').notNull(),
    objectId: uuid('object_id').notNull(),
    format: smallint('format').notNull(),
    entry: jsonb('entry'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.objectId] }),
    check('config_draft_entries_format_min', sql`${t.format} >= 1`),
    check(
      'config_draft_entries_entry_object',
      sql`${t.entry} is null or jsonb_typeof(${t.entry}) = 'object'`,
    ),
  ],
);

/** Connections to outside services (docs/design/part-08.md §3.1, 0800_integration_connections). */
export const integrationConnections = tenantSchema.table(
  'integration_connections',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    connector: text('connector').notNull(),
    host: text('host').notNull(),
    settings: jsonb('settings').notNull().default({}),
    secretBox: jsonb('secret_box'),
    secretNames: text('secret_names').array().notNull().default(sql`'{}'::text[]`),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    lastTestAt: at('last_test_at'),
    lastTestOk: boolean('last_test_ok'),
    lastTestCode: text('last_test_code'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('integration_connections_key_pattern', sql`${t.key} ~ '^[a-z][a-z0-9_]{0,39}$'`),
    check('integration_connections_name_length', sql`char_length(${t.name}) between 1 and 100`),
    check('integration_connections_connector_length', sql`char_length(${t.connector}) <= 60`),
    check('integration_connections_host_length', sql`char_length(${t.host}) <= 253`),
    check('integration_connections_settings_object', sql`jsonb_typeof(${t.settings}) = 'object'`),
    check('integration_connections_settings_size', sql`octet_length(${t.settings}::text) <= 8192`),
    check('integration_connections_status_check', sql`${t.status} in ('active', 'disabled')`),
    check('integration_connections_version_min', sql`${t.version} >= 1`),
    uniqueIndex('integration_connections_key_idx').on(t.tenantId, t.key),
  ],
);

/** One row per call a connection made (docs/design/part-08.md §3.1, 0801_connector_calls). */
export const connectorCalls = tenantSchema.table(
  'connector_calls',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    source: text('source').notNull(),
    runId: uuid('run_id'),
    stepRunId: uuid('step_run_id'),
    method: text('method').notNull(),
    host: text('host').notNull(),
    path: text('path').notNull(),
    status: integer('status'),
    errorCode: text('error_code'),
    durationMs: integer('duration_ms').notNull(),
    requestBytes: integer('request_bytes').notNull().default(0),
    responseBytes: integer('response_bytes').notNull().default(0),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('connector_calls_source_check', sql`${t.source} in ('test', 'workflow')`),
    check('connector_calls_path_length', sql`char_length(${t.path}) <= 500`),
    index('connector_calls_connection_idx').on(t.tenantId, t.connectionId, t.at.desc()),
    index('connector_calls_at_idx').on(t.tenantId, t.at),
    index('connector_calls_run_idx').on(t.tenantId, t.runId).where(sql`${t.runId} is not null`),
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

// Legal entities, enabled currencies and manual exchange rates (part 14, migrations
// 1410_money_legal_entities, 1411_money_currencies, 1412_money_exchange_rates).
export const legalEntities = tenantSchema.table(
  'legal_entities',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull().default(''),
    legalName: text('legal_name').notNull().default(''),
    country: text('country'),
    registrationNumber: text('registration_number').notNull().default(''),
    vatNumber: text('vat_number').notNull().default(''),
    address: jsonb('address').notNull().default(sql`'{}'::jsonb`),
    baseCurrency: text('base_currency').notNull(),
    rateType: text('rate_type').notNull().default('spot'),
    fiscalYearStartMonth: smallint('fiscal_year_start_month').notNull().default(1),
    timeZone: text('time_zone').notNull().default('UTC'),
    isDefault: boolean('is_default').notNull().default(false),
    archivedAt: at('archived_at'),
    currencyLockedAt: at('currency_locked_at'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    unique('legal_entities_code_key').on(t.tenantId, t.code),
    uniqueIndex('legal_entities_default_idx').on(t.tenantId).where(sql`${t.isDefault}`),
    check('legal_entities_code_check', sql`${t.code} ~ '^[A-Z0-9]{1,8}$'`),
    check('legal_entities_name_length', sql`char_length(${t.name}) <= 120`),
    check('legal_entities_legal_name_length', sql`char_length(${t.legalName}) <= 200`),
    check('legal_entities_country_check', sql`${t.country} is null or ${t.country} ~ '^[A-Z]{2}$'`),
    check('legal_entities_registration_length', sql`char_length(${t.registrationNumber}) <= 40`),
    check('legal_entities_address_check', sql`jsonb_typeof(${t.address}) = 'object'`),
    check('legal_entities_currency_check', sql`${t.baseCurrency} ~ '^[A-Z]{3}$'`),
    check('legal_entities_rate_type_check', sql`${t.rateType} ~ '^[a-z][a-z0-9_]{0,19}$'`),
    check('legal_entities_fiscal_month_check', sql`${t.fiscalYearStartMonth} between 1 and 12`),
    check('legal_entities_default_live', sql`not (${t.isDefault} and ${t.archivedAt} is not null)`),
  ],
);

export const currencies = tenantSchema.table(
  'currencies',
  {
    tenantId: uuid('tenant_id').notNull(),
    code: text('code').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.code] }),
    check('currencies_code_check', sql`${t.code} ~ '^[A-Z]{3}$'`),
  ],
);

// numeric(24,12) as PostgreSQL prints it; drizzle's own `numeric` spells it with a space.
const rate = customType<{ data: string; driverData: string }>({
  dataType: () => 'numeric(24,12)',
});

export const exchangeRates = tenantSchema.table(
  'exchange_rates',
  {
    tenantId: uuid('tenant_id').notNull(),
    rateType: text('rate_type').notNull(),
    base: text('base').notNull(),
    quote: text('quote').notNull(),
    day: date('day').notNull(),
    rate: rate('rate').notNull(),
    note: text('note').notNull().default(''),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.rateType, t.base, t.quote, t.day] }),
    check('exchange_rates_rate_type_check', sql`${t.rateType} ~ '^[a-z][a-z0-9_]{0,19}$'`),
    check('exchange_rates_base_check', sql`${t.base} ~ '^[A-Z]{3}$'`),
    check('exchange_rates_quote_check', sql`${t.quote} ~ '^[A-Z]{3}$'`),
    check('exchange_rates_pair_check', sql`${t.quote} <> ${t.base}`),
    check('exchange_rates_rate_check', sql`${t.rate} > 0`),
    check('exchange_rates_note_length', sql`char_length(${t.note}) <= 200`),
  ],
);
