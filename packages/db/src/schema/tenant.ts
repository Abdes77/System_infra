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
  foreignKey,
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

/** `char(n)`, spelled as PostgreSQL prints it: Drizzle's own `char` says `char(n)`. */
const character = customType<{
  data: string;
  driverData: string;
  config: { length: number };
  configRequired: true;
}>({ dataType: (config) => `character(${config.length})` });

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

/**
 * The metadata of one connection's OAuth tokens (track TOAU, 3740_integration_oauth); the tokens
 * are in the connection's secret box. `connectedAt` is set only by the token store.
 */
export const integrationOauth = tenantSchema.table(
  'integration_oauth',
  {
    tenantId: uuid('tenant_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    flow: text('flow').notNull(),
    expiresAt: at('expires_at'),
    scopes: text('scopes').array().notNull().default(sql`'{}'::text[]`),
    connectedAt: at('connected_at'),
    connectedBy: uuid('connected_by'),
    refreshedAt: at('refreshed_at'),
    refreshFailedAt: at('refresh_failed_at'),
    refreshFailedCode: text('refresh_failed_code'),
    refreshRetryAt: at('refresh_retry_at'),
    refreshTries: integer('refresh_tries').notNull().default(0),
    refreshRefusedSince: at('refresh_refused_since'),
    refreshRefusedCode: text('refresh_refused_code'),
    refreshAwaySince: at('refresh_away_since'),
    refreshLeaseId: uuid('refresh_lease_id'),
    refreshLeaseUntil: at('refresh_lease_until'),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.connectionId] }),
    check('integration_oauth_flow_check', sql`${t.flow} in ('code', 'client_credentials')`),
    check('integration_oauth_scopes_count', sql`cardinality(${t.scopes}) <= 100`),
    check(
      'integration_oauth_failed_code_pattern',
      sql`${t.refreshFailedCode} is null or ${t.refreshFailedCode} ~ '^[a-z0-9_]{1,60}$'`,
    ),
    check('integration_oauth_version_min', sql`${t.version} >= 1`),
    check('integration_oauth_tries_min', sql`${t.refreshTries} >= 0`),
    check(
      'integration_oauth_refused_code_pattern',
      sql`${t.refreshRefusedCode} is null or ${t.refreshRefusedCode} ~ '^[a-z0-9_]{1,60}$'`,
    ),
    index('integration_oauth_expiry_idx').on(t.tenantId, t.expiresAt),
  ],
);

/**
 * The API keys of a workspace (track T09A, 0900_api_keys): the SHA-256 of each key's secret, never
 * the key.
 */
export const apiKeys = tenantSchema.table(
  'api_keys',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    roleId: uuid('role_id').notNull(),
    secretHash: text('secret_hash').notNull(),
    last4: text('last4').notNull(),
    status: text('status').notNull().default('active'),
    expiresAt: at('expires_at'),
    auditedUntil: at('audited_until').notNull().default(sql`date_trunc('hour', now(), 'UTC')`),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by').notNull(),
    revokedAt: at('revoked_at'),
    revokedBy: uuid('revoked_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('api_keys_name_length', sql`char_length(${t.name}) between 1 and 100`),
    check('api_keys_secret_hash_check', sql`${t.secretHash} ~ '^[0-9a-f]{64}$'`),
    check('api_keys_status_check', sql`${t.status} in ('active', 'revoked')`),
    check('api_keys_version_min', sql`${t.version} >= 1`),
    index('api_keys_active_idx').on(t.tenantId, t.status, t.createdAt.desc()),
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
    // Re-created by tenant migrations 3612 (TINB2) and 3723 (TSCH), each with the union of every
    // planned source, so either may run last.
    check(
      'connector_calls_source_check',
      sql`${t.source} in ('test', 'workflow', 'datasource', 'import', 'script', 'inbox', 'integrations', 'schedule')`,
    ),
    check('connector_calls_path_length', sql`char_length(${t.path}) <= 500`),
    index('connector_calls_connection_idx').on(t.tenantId, t.connectionId, t.at.desc()),
    index('connector_calls_at_idx').on(t.tenantId, t.at),
    index('connector_calls_run_idx').on(t.tenantId, t.runId).where(sql`${t.runId} is not null`),
  ],
);

// Workflow engine (docs/design/part-08.md §3.2, migrations 0820 to 0824).

/** Each published body of a workflow, by hash (0820_workflow_runs). */
export const workflowDefinitions = tenantSchema.table(
  'workflow_definitions',
  {
    tenantId: uuid('tenant_id').notNull(),
    workflowId: uuid('workflow_id').notNull(),
    hash: text('hash').notNull(),
    body: jsonb('body').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.workflowId, t.hash] }),
    check('workflow_definitions_body_size', sql`octet_length(${t.body}::text) <= 262144`),
  ],
);

/** One row per run of a workflow (0820_workflow_runs). */
export const workflowRuns = tenantSchema.table(
  'workflow_runs',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    workflowId: uuid('workflow_id').notNull(),
    defHash: text('def_hash').notNull(),
    configVersion: integer('config_version').notNull(),
    triggerKind: text('trigger_kind').notNull(),
    triggerKey: text('trigger_key').notNull(),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    recordVersion: integer('record_version'),
    event: text('event'),
    startedBy: uuid('started_by'),
    startedByStaff: uuid('started_by_staff'),
    principalKind: text('principal_kind').notNull(),
    principalUserId: uuid('principal_user_id'),
    principalRoleId: uuid('principal_role_id'),
    depth: smallint('depth').notNull().default(1),
    status: text('status').notNull(),
    errorCode: text('error_code'),
    errorStepId: uuid('error_step_id'),
    vars: jsonb('vars').notNull().default({}),
    input: jsonb('input'),
    stepsDone: integer('steps_done').notNull().default(0),
    startedAt: at('started_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'workflow_runs_trigger_kind_check',
      sql`${t.triggerKind} in ('record', 'schedule', 'button', 'webhook')`,
    ),
    check('workflow_runs_trigger_key_length', sql`char_length(${t.triggerKey}) <= 200`),
    check('workflow_runs_event_check', sql`${t.event} in ('created', 'updated', 'deleted')`),
    check('workflow_runs_principal_kind_check', sql`${t.principalKind} in ('user', 'role')`),
    check(
      'workflow_runs_principal_check',
      sql`(${t.principalKind} = 'user' and ${t.principalUserId} is not null and ${t.principalRoleId} is null)
        or (${t.principalKind} = 'role' and ${t.principalRoleId} is not null and ${t.principalUserId} is null)`,
    ),
    check('workflow_runs_depth_check', sql`${t.depth} between 1 and 5`),
    check(
      'workflow_runs_status_check',
      sql`${t.status} in ('running', 'waiting', 'paused', 'done', 'failed', 'cancelled')`,
    ),
    check('workflow_runs_vars_size', sql`octet_length(${t.vars}::text) <= 32768`),
    check('workflow_runs_input_size', sql`octet_length(${t.input}::text) <= 65536`),
    check('workflow_runs_steps_done_check', sql`${t.stepsDone} <= 200`),
    uniqueIndex('workflow_runs_trigger_idx').on(t.tenantId, t.workflowId, t.triggerKey),
    index('workflow_runs_list_idx').on(t.tenantId, t.workflowId, t.startedAt.desc(), t.id),
    index('workflow_runs_open_idx')
      .on(t.tenantId, t.status)
      .where(sql`${t.status} in ('running', 'waiting', 'paused')`),
    index('workflow_runs_age_idx').on(t.tenantId, t.finishedAt),
    index('workflow_runs_record_idx')
      .on(t.tenantId, t.recordId)
      .where(sql`${t.recordId} is not null`),
  ],
);

/** One row per step a run reached, in order (0820_workflow_runs). */
export const workflowStepRuns = tenantSchema.table(
  'workflow_step_runs',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    runId: uuid('run_id').notNull(),
    stepId: uuid('step_id').notNull(),
    seq: integer('seq').notNull(),
    status: text('status').notNull(),
    commandId: uuid('command_id').notNull(),
    outboxId: uuid('outbox_id'),
    wakeAt: at('wake_at'),
    emailState: text('email_state').default('none'),
    output: jsonb('output').notNull().default({}),
    errorCode: text('error_code'),
    errorDetail: text('error_detail'),
    startedAt: at('started_at'),
    finishedAt: at('finished_at'),
    usageReserved: integer('usage_reserved').notNull().default(0),
    usageReservedOn: date('usage_reserved_on'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('workflow_step_runs_usage_reserved_check', sql`${t.usageReserved} >= 0`),
    check(
      'workflow_step_runs_status_check',
      sql`${t.status} in ('queued', 'running', 'waiting', 'done', 'failed', 'skipped', 'cancelled')`,
    ),
    check(
      'workflow_step_runs_email_state_check',
      sql`${t.emailState} in ('none', 'sending', 'sent')`,
    ),
    check('workflow_step_runs_output_size', sql`octet_length(${t.output}::text) <= 16384`),
    check('workflow_step_runs_error_detail_length', sql`char_length(${t.errorDetail}) <= 500`),
    uniqueIndex('workflow_step_runs_seq_idx').on(t.tenantId, t.runId, t.seq),
    uniqueIndex('workflow_step_runs_command_idx').on(t.tenantId, t.commandId),
  ],
);

/** One row per approval a run's step asked for (0821_workflow_approvals). */
export const workflowApprovals = tenantSchema.table(
  'workflow_approvals',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    runId: uuid('run_id').notNull(),
    stepRunId: uuid('step_run_id').notNull(),
    workflowId: uuid('workflow_id').notNull(),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    title: jsonb('title').notNull(),
    mode: text('mode').notNull(),
    state: text('state').notNull().default('open'),
    dueAt: at('due_at'),
    escalatedAt: at('escalated_at'),
    escalateOutboxId: uuid('escalate_outbox_id'),
    createdAt: at('created_at').notNull().defaultNow(),
    decidedAt: at('decided_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('workflow_approvals_title_object', sql`jsonb_typeof(${t.title}) = 'object'`),
    check('workflow_approvals_mode_check', sql`${t.mode} in ('any', 'all')`),
    check(
      'workflow_approvals_state_check',
      sql`${t.state} in ('open', 'approved', 'rejected', 'cancelled')`,
    ),
    index('workflow_approvals_run_idx').on(t.tenantId, t.runId),
    index('workflow_approvals_due_idx').on(t.tenantId, t.state, t.dueAt),
  ],
);

/** One row per person asked to decide an approval (0821_workflow_approvals). */
export const workflowApprovalAssignees = tenantSchema.table(
  'workflow_approval_assignees',
  {
    tenantId: uuid('tenant_id').notNull(),
    approvalId: uuid('approval_id').notNull(),
    userId: uuid('user_id').notNull(),
    addedBy: text('added_by').notNull(),
    decision: text('decision'),
    comment: text('comment'),
    decidedAt: at('decided_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.approvalId, t.userId] }),
    check(
      'workflow_approval_assignees_added_by_check',
      sql`${t.addedBy} in ('step', 'escalation')`,
    ),
    check(
      'workflow_approval_assignees_decision_check',
      sql`${t.decision} in ('approve', 'reject')`,
    ),
    check('workflow_approval_assignees_comment_length', sql`char_length(${t.comment}) <= 1000`),
    index('workflow_approval_assignees_open_idx')
      .on(t.tenantId, t.userId)
      .where(sql`${t.decision} is null`),
  ],
);

/** One row per workflow with a schedule trigger (0822_workflow_schedules). */
export const workflowSchedules = tenantSchema.table(
  'workflow_schedules',
  {
    tenantId: uuid('tenant_id').notNull(),
    workflowId: uuid('workflow_id').notNull(),
    rev: integer('rev').notNull(),
    spec: jsonb('spec').notNull(),
    nextAt: at('next_at').notNull(),
    outboxId: uuid('outbox_id'),
    lastFiredAt: at('last_fired_at'),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.workflowId] })],
);

/** One row per import that runs on a schedule, from 0950_import_schedules. */
export const importSchedules = tenantSchema.table(
  'import_schedules',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    connectionId: uuid('connection_id').notNull(),
    connectionPin: text('connection_pin').notNull(),
    operation: text('operation').notNull(),
    input: jsonb('input').notNull().default({}),
    rows: jsonb('rows').notNull(),
    mapping: jsonb('mapping').notNull(),
    typeId: uuid('type_id').notNull(),
    matchFieldId: uuid('match_field_id'),
    schedule: jsonb('schedule').notNull(),
    ownerUserId: uuid('owner_user_id').notNull(),
    status: text('status').notNull().default('active'),
    nextAt: at('next_at'),
    outboxId: uuid('outbox_id'),
    lastFiredAt: at('last_fired_at'),
    lastImportId: uuid('last_import_id'),
    lastCode: text('last_code'),
    manualFrom: at('manual_from'),
    manualCount: integer('manual_count').notNull().default(0),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('import_schedules_name_check', sql`char_length(${t.name}) between 1 and 100`),
    check(
      'import_schedules_connection_pin_check',
      sql`char_length(${t.connectionPin}) between 1 and 64`,
    ),
    check(
      'import_schedules_input_check',
      sql`jsonb_typeof(${t.input}) = 'object' and octet_length(${t.input}::text) <= 16384`,
    ),
    check('import_schedules_rows_check', sql`jsonb_typeof(${t.rows}) = 'object'`),
    check(
      'import_schedules_mapping_check',
      sql`case when jsonb_typeof(${t.mapping}) = 'array' then jsonb_array_length(${t.mapping}) between 1 and 100 else false end`,
    ),
    check('import_schedules_schedule_check', sql`jsonb_typeof(${t.schedule}) = 'object'`),
    check('import_schedules_status_check', sql`${t.status} in ('active', 'paused')`),
    check('import_schedules_last_code_check', sql`char_length(${t.lastCode}) <= 64`),
  ],
);

/** One row per incoming-call address of a workflow (0823_workflow_hooks). */
export const workflowHooks = tenantSchema.table(
  'workflow_hooks',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    workflowId: uuid('workflow_id').notNull(),
    secretBox: jsonb('secret_box').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    rotatedAt: at('rotated_at'),
    disabledAt: at('disabled_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    index('workflow_hooks_workflow_idx').on(t.tenantId, t.workflowId),
  ],
);

/** The digest of each signature a hook received, against replays (0823_workflow_hooks). */
export const workflowHookReceipts = tenantSchema.table(
  'workflow_hook_receipts',
  {
    tenantId: uuid('tenant_id').notNull(),
    hookId: uuid('hook_id').notNull(),
    digest: text('digest').notNull(),
    receivedAt: at('received_at').notNull().defaultNow(),
    runId: uuid('run_id'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.hookId, t.digest] }),
    index('workflow_hook_receipts_received_idx').on(t.tenantId, t.hookId, t.receivedAt),
  ],
);

/** Workflow counters per tenant and UTC day (0824_workflow_usage). */
export const workflowUsage = tenantSchema.table(
  'workflow_usage',
  {
    tenantId: uuid('tenant_id').notNull(),
    day: date('day').notNull(),
    runs: integer('runs').notNull().default(0),
    steps: integer('steps').notNull().default(0),
    calls: integer('calls').notNull().default(0),
    emails: integer('emails').notNull().default(0),
    skippedLimit: integer('skipped_limit').notNull().default(0),
    skippedChain: integer('skipped_chain').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.day] })],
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

/**
 * The next number of an auto-number field with a pattern, per scope `<period>|<per>` (part 7,
 * migration 0742; docs/design/part-07.md 2.27, 3.3).
 */
export const recordCounterScopes = tenantSchema.table(
  'record_counter_scopes',
  {
    tenantId: uuid('tenant_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    scope: text('scope').notNull(),
    typeId: uuid('type_id').notNull(),
    nextValue: bigint('next_value', { mode: 'number' }).notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fieldId, t.scope] }),
    check('record_counter_scopes_scope_max', sql`char_length(${t.scope}) <= 120`),
    check('record_counter_scopes_next_min', sql`${t.nextValue} >= 1`),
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
    /** `apikey:<key id>` for a command of an API key, else null (migration 0902). */
    actorPrincipal: text('actor_principal'),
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

/**
 * The tenant's own switch for the device copy (docs/design/part-13.md §2.8): `device` or
 * `memory`; no row means `device`. `updatedBy` is null for the system.
 */
export const deviceSettings = tenantSchema.table(
  'device_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    mode: text('mode').notNull().default('device'),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('device_settings_mode_check', sql`${t.mode} in ('device', 'memory')`),
  ],
);

/**
 * The tenant's network allow-list (migration 1215, design part 12, 3.2), one row per tenant. No
 * row means no restriction. The ranges are checked in code.
 */
export const networkPolicy = tenantSchema.table(
  'network_policy',
  {
    tenantId: uuid('tenant_id').notNull(),
    cidrs: text('cidrs').array().notNull(),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [primaryKey({ columns: [t.tenantId] })],
);

/**
 * One user's chat conversation (migration 1320, docs/design/part-13.md §3): seen only by
 * `userId`, closed when what the user may see changed (`accessDigest`), expired by `expiresAt`.
 */
export const aiConversations = tenantSchema.table(
  'ai_conversations',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull().default(''),
    accessDigest: text('access_digest').notNull(),
    closedAt: at('closed_at'),
    closedReason: text('closed_reason'),
    messageCount: integer('message_count').notNull().default(0),
    tokens: bigint('tokens', { mode: 'number' }).notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'ai_conversations_closed_reason_check',
      sql`${t.closedReason} is null or ${t.closedReason} in ('access_changed')`,
    ),
    index('ai_conversations_user_idx').on(t.tenantId, t.userId, t.updatedAt.desc()),
    index('ai_conversations_expires_idx').on(t.tenantId, t.expiresAt),
  ],
);

/** One message of a conversation (migration 1320); `grounds` maps a type id to record ids. */
export const aiMessages = tenantSchema.table(
  'ai_messages',
  {
    tenantId: uuid('tenant_id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    seq: integer('seq').notNull(),
    id: uuid('id').notNull(),
    role: text('role').notNull(),
    parts: jsonb('parts').notNull(),
    stopped: text('stopped'),
    grounds: jsonb('grounds'),
    groundsOverflow: boolean('grounds_overflow').notNull().default(false),
    model: text('model'),
    tokens: integer('tokens').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.conversationId, t.seq] }),
    uniqueIndex('ai_messages_tenant_id_id_key').on(t.tenantId, t.id),
    foreignKey({
      name: 'ai_messages_conversation_fkey',
      columns: [t.tenantId, t.conversationId],
      foreignColumns: [aiConversations.tenantId, aiConversations.id],
    }).onDelete('cascade'),
    check('ai_messages_role_check', sql`${t.role} in ('user', 'assistant')`),
    check(
      'ai_messages_stopped_check',
      sql`${t.stopped} is null or ${t.stopped} in ('done', 'step_limit', 'declined')`,
    ),
  ],
);

/**
 * An action the assistant suggests (migration 1330, docs/design/part-13.md §3), done only when
 * `userId` confirms, under the `commandId` fixed at the proposal. `state` 'proposed' with
 * `decidedAt` set: the command may be running; 'expired' is worked out from `expiresAt` at read.
 * Migration 4611 (docs/design/part-46.md section 3): kind 'action' names a `procedure` and its
 * `input`; a proposal of a turn (`turnId`) has no conversation until the turn ends; `turnKey` is
 * unique in its turn and null once the proposal failed.
 */
export const aiProposals = tenantSchema.table(
  'ai_proposals',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    conversationId: uuid('conversation_id'),
    messageSeq: integer('message_seq'),
    userId: uuid('user_id').notNull(),
    kind: text('kind').notNull(),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    expectedVersion: integer('expected_version'),
    values: jsonb('values'),
    workflowId: uuid('workflow_id'),
    workflowRecordId: uuid('workflow_record_id'),
    commandId: uuid('command_id').notNull(),
    state: text('state').notNull().default('proposed'),
    result: jsonb('result'),
    createdAt: at('created_at').notNull().defaultNow(),
    decidedAt: at('decided_at'),
    expiresAt: at('expires_at').notNull(),
    procedure: text('procedure'),
    input: jsonb('input'),
    turnId: uuid('turn_id'),
    dependsOn: uuid('depends_on').array().notNull().default(sql`'{}'::uuid[]`),
    decidedBy: text('decided_by'),
    turnKey: text('turn_key'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    unique('ai_proposals_command_key').on(t.tenantId, t.commandId),
    foreignKey({
      name: 'ai_proposals_conversation_fkey',
      columns: [t.tenantId, t.conversationId],
      foreignColumns: [aiConversations.tenantId, aiConversations.id],
    }).onDelete('cascade'),
    check('ai_proposals_kind_check', sql`${t.kind} in ('create', 'update', 'workflow', 'action')`),
    check(
      'ai_proposals_state_check',
      sql`${t.state} in ('proposed', 'running', 'confirmed', 'dismissed', 'failed', 'expired', 'unknown')`,
    ),
    check('ai_proposals_decided_by_check', sql`${t.decidedBy} in ('user', 'words', 'switch')`),
    check(
      'ai_proposals_message_check',
      sql`(${t.conversationId} is null) = (${t.messageSeq} is null)`,
    ),
    check(
      'ai_proposals_origin_check',
      sql`${t.conversationId} is not null or ${t.turnId} is not null`,
    ),
    check(
      'ai_proposals_action_check',
      sql`(${t.kind} = 'action') = (${t.procedure} is not null) and (${t.kind} = 'action') = (${t.input} is not null)`,
    ),
    check(
      'ai_proposals_action_only',
      sql`${t.kind} <> 'action' or num_nonnulls(${t.typeId}, ${t.recordId}, ${t.expectedVersion}, ${t.values}, ${t.workflowId}, ${t.workflowRecordId}) = 0`,
    ),
    check('ai_proposals_procedure_len', sql`char_length(${t.procedure}) <= 200`),
    check('ai_proposals_input_size', sql`octet_length(${t.input}::text) <= 262144`),
    check('ai_proposals_depends_on_max', sql`cardinality(${t.dependsOn}) <= 20`),
    check('ai_proposals_turn_key_check', sql`${t.turnKey} ~ '^[0-9a-f]{64}$'`),
    check('ai_proposals_turn_key_turn', sql`${t.turnKey} is null or ${t.turnId} is not null`),
    index('ai_proposals_conversation_idx').on(t.tenantId, t.conversationId),
    uniqueIndex('ai_proposals_turn_key')
      .on(t.tenantId, t.turnId, t.turnKey)
      .where(sql`${t.turnId} is not null`),
  ],
);

/**
 * The workspace's own design pack (migration 0060, QDSN.3): a pack key or null (a reset); no
 * row, null or an unknown key means the platform default. `updatedBy` is null for the system.
 * `mode` (migration 3830): `light` or `dark` fixes the mode the pack is shown in; null shows it in
 * its own appearance.
 */
export const designSettings = tenantSchema.table(
  'design_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    pack: text('pack'),
    mode: text('mode'),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('design_settings_pack_check', sql`${t.pack} ~ '^[a-z][a-z0-9-]{1,39}$'`),
    check('design_settings_mode_check', sql`${t.mode} in ('light', 'dark')`),
  ],
);

// Offline use (part 21, migration 2100). No `offline_settings` row means "not allowed".
/** The tenant's consent to offline use: one row. `roleIds` null: every member. */
export const offlineSettings = tenantSchema.table(
  'offline_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    allowed: boolean('allowed').notNull().default(false),
    maxDays: integer('max_days').notNull().default(3),
    roleIds: uuid('role_ids').array(),
    consentAt: at('consent_at'),
    consentBy: uuid('consent_by'),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('offline_settings_max_days_check', sql`${t.maxDays} between 1 and 13`),
    check(
      'offline_settings_role_ids_check',
      sql`${t.roleIds} is null or cardinality(${t.roleIds}) <= 100`,
    ),
  ],
);

/** The record types a device may keep: an optional filter (an expression document) and a row cap. */
export const offlineWorkingSets = tenantSchema.table(
  'offline_working_sets',
  {
    tenantId: uuid('tenant_id').notNull(),
    typeId: uuid('type_id').notNull(),
    filter: jsonb('filter'),
    maxRows: integer('max_rows').notNull().default(500),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.typeId] }),
    check('offline_working_sets_max_rows_check', sql`${t.maxRows} between 1 and 2000`),
  ],
);

/** The devices users enrolled for offline use; a revoked device keeps its row. */
export const offlineDevices = tenantSchema.table(
  'offline_devices',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    label: text('label').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    lastCheckAt: at('last_check_at').notNull().defaultNow(),
    revokedAt: at('revoked_at'),
    revokedBy: uuid('revoked_by'),
    revokedReason: text('revoked_reason'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('offline_devices_label_check', sql`char_length(${t.label}) between 1 and 80`),
    check(
      'offline_devices_revoked_reason_check',
      sql`${t.revokedReason} is null or ${t.revokedReason} in ('user', 'admin', 'settings')`,
    ),
    index('offline_devices_user_idx').on(t.tenantId, t.userId).where(sql`${t.revokedAt} is null`),
  ],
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

// Unified inbox (track TINB, docs/design/part-36.md 4.1 and 13 L2, L3; migrations 3600 to 3606;
// TINB3's AI columns and `inbox_ai_turns`, design 4.3, migrations 3620 and 3621; TINB4's lead
// qualification and merging, design 13 L5 and L7, migrations 3630 to 3633).

/** The tenant's inbox settings, one row: the record types and field keys the inbox writes. */
export const inboxSettings = tenantSchema.table(
  'inbox_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    bindings: jsonb('bindings').notNull().default({}),
    /** The AI settings (`inboxAiSettingsSchema` of packages/server/src/inbox/ai/settings.ts). */
    ai: jsonb('ai').notNull().default({}),
    /** The lead fields the assessment writes, as field ids. */
    leadBinding: jsonb('lead_binding').notNull().default({}),
    /** The qualification settings of the leads. */
    leads: jsonb('leads').notNull().default({}),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('inbox_settings_bindings_object', sql`jsonb_typeof(${t.bindings}) = 'object'`),
    check('inbox_settings_bindings_size', sql`octet_length(${t.bindings}::text) <= 8192`),
    check('inbox_settings_ai_object', sql`jsonb_typeof(${t.ai}) = 'object'`),
    check('inbox_settings_ai_size', sql`octet_length(${t.ai}::text) <= 16384`),
    check('inbox_settings_lead_binding_object', sql`jsonb_typeof(${t.leadBinding}) = 'object'`),
    check('inbox_settings_lead_binding_size', sql`octet_length(${t.leadBinding}::text) <= 8192`),
    check('inbox_settings_leads_object', sql`jsonb_typeof(${t.leads}) = 'object'`),
    check('inbox_settings_leads_size', sql`octet_length(${t.leads}::text) <= 16384`),
  ],
);

/** A connected channel; `externalId` is the provider's account id the platform route maps. */
export const inboxChannels = tenantSchema.table(
  'inbox_channels',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('active'),
    externalId: text('external_id').notNull(),
    connectionId: uuid('connection_id'),
    settings: jsonb('settings').notNull().default({}),
    secretBox: jsonb('secret_box'),
    secretNames: text('secret_names').array().notNull().default(sql`'{}'::text[]`),
    cursor: jsonb('cursor').notNull().default({}),
    aiMode: text('ai_mode').notNull().default('off'),
    lastOkAt: at('last_ok_at'),
    lastErrorCode: text('last_error_code'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    /** The SHA-256 of the mailbox proof's token (TINB2S16); never the token. */
    verifyHash: text('verify_hash'),
    verifySentAt: at('verify_sent_at'),
    verifyExpiresAt: at('verify_expires_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'inbox_channels_kind_check',
      sql`${t.kind} in ('email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test')`,
    ),
    check(
      'inbox_channels_status_check',
      sql`${t.status} in ('active', 'paused', 'error', 'disabled', 'unverified')`,
    ),
    check('inbox_channels_name_len', sql`char_length(${t.name}) between 1 and 100`),
    check('inbox_channels_external_id_len', sql`char_length(${t.externalId}) between 1 and 320`),
    check('inbox_channels_settings_object', sql`jsonb_typeof(${t.settings}) = 'object'`),
    check('inbox_channels_settings_size', sql`octet_length(${t.settings}::text) <= 8192`),
    check('inbox_channels_ai_mode_check', sql`${t.aiMode} in ('off', 'draft', 'auto')`),
    uniqueIndex('inbox_channels_external_idx').on(t.tenantId, t.kind, t.externalId),
  ],
);

/** A channel identity of a person writing in, and the lead it resolves to (13 L2). */
export const inboxIdentities = tenantSchema.table(
  'inbox_identities',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    channelId: uuid('channel_id').notNull(),
    externalId: text('external_id').notNull(),
    displayName: text('display_name'),
    phone: text('phone'),
    email: text('email'),
    optedOutAt: at('opted_out_at'),
    blocked: boolean('blocked').notNull().default(false),
    firstSeenAt: at('first_seen_at').notNull().defaultNow(),
    lastSeenAt: at('last_seen_at').notNull().defaultNow(),
    leadId: uuid('lead_id'),
    leadTypeId: uuid('lead_type_id'),
    leadCommandId: uuid('lead_command_id'),
    /** The kind of its channel, also after the channel was removed; null on rows before 3616. */
    channelKind: text('channel_kind'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    uniqueIndex('inbox_identities_external_idx').on(t.tenantId, t.channelId, t.externalId),
    index('inbox_identities_lead_idx').on(t.tenantId, t.leadId).where(sql`${t.leadId} is not null`),
  ],
);

/** The operational state of a conversation record (`conversationId`, of type `typeId`). */
export const inboxThreads = tenantSchema.table(
  'inbox_threads',
  {
    tenantId: uuid('tenant_id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    typeId: uuid('type_id').notNull(),
    channelId: uuid('channel_id').notNull(),
    identityId: uuid('identity_id').notNull(),
    externalThreadId: text('external_thread_id'),
    state: text('state').notNull().default('open'),
    messageSeq: integer('message_seq').notNull().default(0),
    lastInboundAt: at('last_inbound_at'),
    lastOutboundAt: at('last_outbound_at'),
    lastMessageAt: at('last_message_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    /** Null: not paused; a future time: paused until then; 'infinity': until released. */
    aiPausedUntil: at('ai_paused_until'),
    /** The member who paused the AI when `aiPausedReason` is `member`; null otherwise. */
    aiPausedBy: uuid('ai_paused_by'),
    aiPausedReason: text('ai_paused_reason'),
    replyLeaseUntil: at('reply_lease_until'),
    handledThroughSeq: integer('handled_through_seq').notNull().default(0),
    /** When a person last answered from the provider's own app, as the provider timed it. */
    lastHumanReplyAt: at('last_human_reply_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.conversationId] }),
    check('inbox_threads_state_check', sql`${t.state} in ('open', 'closed')`),
    check(
      'inbox_threads_ai_paused_reason_check',
      sql`${t.aiPausedReason} in ('member', 'provider', 'ai')`,
    ),
    check('inbox_threads_handled_seq_check', sql`${t.handledThroughSeq} >= 0`),
    uniqueIndex('inbox_threads_external_idx')
      .on(t.tenantId, t.channelId, t.externalThreadId)
      .where(sql`${t.externalThreadId} is not null`),
    uniqueIndex('inbox_threads_open_idx')
      .on(t.tenantId, t.channelId, t.identityId)
      .where(sql`${t.state} = 'open' and ${t.externalThreadId} is null`),
    index('inbox_threads_identity_idx').on(
      t.tenantId,
      t.identityId,
      t.state,
      t.lastMessageAt.desc(),
    ),
  ],
);

/** The delivery state of a message record; `payload` only while `staged` or `draft`. */
export const inboxMessages = tenantSchema.table(
  'inbox_messages',
  {
    tenantId: uuid('tenant_id').notNull(),
    messageId: uuid('message_id').notNull(),
    typeId: uuid('type_id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    channelId: uuid('channel_id').notNull(),
    direction: text('direction').notNull(),
    state: text('state').notNull(),
    externalId: text('external_id'),
    commandId: uuid('command_id').notNull(),
    conversationCommandId: uuid('conversation_command_id'),
    payload: jsonb('payload'),
    attempts: integer('attempts').notNull().default(0),
    errorCode: text('error_code'),
    receivedAt: at('received_at'),
    queuedAt: at('queued_at'),
    sentAt: at('sent_at'),
    deliveredAt: at('delivered_at'),
    readAt: at('read_at'),
    failedAt: at('failed_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    // Inbound only (3618): the proof of an email's sender, the mark that keeps the AI off, and the
    // thread's `message_seq` the message got.
    senderProven: boolean('sender_proven'),
    automated: text('automated'),
    seq: integer('seq'),
    // How many more times it was queued on the day of `queued_at` (3636), for the channel's limit.
    sentAgain: integer('sent_again').notNull().default(0),
    // Inbound email only (3637): it came from another address than the person of its conversation.
    otherSender: boolean('other_sender'),
    // Of a text a reply turn wrote (3638): the live bookings it names, and those it says are off.
    namesBookings: uuid('names_bookings').array(),
    namesCancelled: uuid('names_cancelled').array(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.messageId] }),
    check('inbox_messages_direction_check', sql`${t.direction} in ('in', 'out')`),
    check(
      'inbox_messages_state_check',
      sql`${t.state} in ('staged', 'stored', 'draft', 'queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'skipped')`,
    ),
    check(
      'inbox_messages_payload_size',
      sql`${t.payload} is null or octet_length(${t.payload}::text) <= 262144`,
    ),
    check(
      'inbox_messages_payload_state',
      sql`${t.payload} is null or ${t.state} in ('staged', 'draft')`,
    ),
    uniqueIndex('inbox_messages_external_idx')
      .on(t.tenantId, t.channelId, t.direction, t.externalId)
      .where(sql`${t.externalId} is not null`),
    index('inbox_messages_state_idx').on(t.tenantId, t.state, t.updatedAt),
    index('inbox_messages_conversation_idx').on(t.tenantId, t.conversationId, t.createdAt),
  ],
);

/** The provider messages an outbound message was sent as, one per part. */
export const inboxMessageParts = tenantSchema.table(
  'inbox_message_parts',
  {
    tenantId: uuid('tenant_id').notNull(),
    messageId: uuid('message_id').notNull(),
    part: integer('part').notNull(),
    externalId: text('external_id'),
    state: text('state').notNull(),
    sentAt: at('sent_at'),
    errorCode: text('error_code'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.messageId, t.part] }),
    check('inbox_message_parts_state_check', sql`${t.state} in ('sent', 'failed')`),
  ],
);

/** The normalized keys of an identity (lower-case email, E.164 phone), their source and its lead. */
export const inboxIdentityKeys = tenantSchema.table(
  'inbox_identity_keys',
  {
    tenantId: uuid('tenant_id').notNull(),
    kind: text('kind').notNull(),
    value: text('value').notNull(),
    identityId: uuid('identity_id').notNull(),
    leadId: uuid('lead_id'),
    /** `channel`: given by the channel; `conversation`: found in what the customer wrote. */
    source: text('source').notNull().default('channel'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.kind, t.value, t.identityId] }),
    check('inbox_identity_keys_source_check', sql`${t.source} in ('channel', 'conversation')`),
    check('inbox_identity_keys_kind_check', sql`${t.kind} in ('email', 'phone')`),
    index('inbox_identity_keys_value_idx').on(t.tenantId, t.kind, t.value),
    index('inbox_identity_keys_lead_idx')
      .on(t.tenantId, t.leadId)
      .where(sql`${t.leadId} is not null`),
  ],
);

/** The inbox state of a lead: unread per lead and the times the inbox list sorts by. */
export const inboxLeadState = tenantSchema.table(
  'inbox_lead_state',
  {
    tenantId: uuid('tenant_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    typeId: uuid('type_id').notNull(),
    unreadCount: integer('unread_count').notNull().default(0),
    lastInboundAt: at('last_inbound_at'),
    lastMessageAt: at('last_message_at'),
    lastReadAt: at('last_read_at'),
    lastReadBy: uuid('last_read_by'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.leadId] }),
    check('inbox_lead_state_unread_check', sql`${t.unreadCount} >= 0`),
    index('inbox_lead_state_recent_idx').on(t.tenantId, t.lastMessageAt.desc()),
  ],
);

// Meta and widget channels (track TINB2, docs/design/part-36.md 4.3; migrations 3610 and 3611).

/** A website-chat visitor session of a widget channel; a credential, never restored. */
export const inboxWidgetSessions = tenantSchema.table(
  'inbox_widget_sessions',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    channelId: uuid('channel_id').notNull(),
    visitorId: text('visitor_id').notNull(),
    identityId: uuid('identity_id'),
    conversationId: uuid('conversation_id'),
    origin: text('origin').notNull(),
    ipHash: text('ip_hash'),
    profile: jsonb('profile').notNull().default({}),
    expiresAt: at('expires_at').notNull(),
    revokedAt: at('revoked_at'),
    lastSeenAt: at('last_seen_at'),
    lastMessageAt: at('last_message_at'),
    pendingFiles: uuid('pending_files').array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'inbox_widget_sessions_visitor_id_len',
      sql`char_length(${t.visitorId}) between 1 and 100`,
    ),
    check('inbox_widget_sessions_origin_len', sql`char_length(${t.origin}) between 1 and 300`),
    check('inbox_widget_sessions_profile_object', sql`jsonb_typeof(${t.profile}) = 'object'`),
    check('inbox_widget_sessions_profile_size', sql`octet_length(${t.profile}::text) <= 1024`),
    check('inbox_widget_sessions_pending_files_max', sql`cardinality(${t.pendingFiles}) <= 3`),
    uniqueIndex('inbox_widget_sessions_visitor_idx').on(t.tenantId, t.channelId, t.visitorId),
    index('inbox_widget_sessions_channel_idx').on(t.tenantId, t.channelId, t.revokedAt),
  ],
);

/** The mirror of a WhatsApp channel's message templates at Meta, one row per name and language. */
export const inboxWaTemplates = tenantSchema.table(
  'inbox_wa_templates',
  {
    tenantId: uuid('tenant_id').notNull(),
    channelId: uuid('channel_id').notNull(),
    name: text('name').notNull(),
    language: text('language').notNull(),
    status: text('status').notNull(),
    category: text('category'),
    components: jsonb('components').notNull().default([]),
    externalId: text('external_id'),
    rejectionReason: text('rejection_reason'),
    syncedAt: at('synced_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.channelId, t.name, t.language] }),
    check('inbox_wa_templates_name_len', sql`char_length(${t.name}) between 1 and 512`),
    check('inbox_wa_templates_language_len', sql`char_length(${t.language}) between 2 and 15`),
    check(
      'inbox_wa_templates_status_check',
      sql`${t.status} in ('draft', 'pending', 'approved', 'rejected', 'paused', 'disabled')`,
    ),
    check('inbox_wa_templates_components_array', sql`jsonb_typeof(${t.components}) = 'array'`),
    check('inbox_wa_templates_components_size', sql`octet_length(${t.components}::text) <= 65536`),
  ],
);

/** One AI turn on a conversation: what came of a model call; no text of the conversation. */
export const inboxAiTurns = tenantSchema.table(
  'inbox_ai_turns',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    conversationId: uuid('conversation_id').notNull(),
    /** The thread's `message_seq` the turn answered. */
    seq: integer('seq').notNull(),
    task: text('task').notNull(),
    outcome: text('outcome').notNull(),
    tokens: integer('tokens').notNull().default(0),
    model: text('model'),
    promptVersion: text('prompt_version'),
    guardCodes: text('guard_codes').array().notNull().default(sql`'{}'::text[]`),
    /** The outbound message the turn queued or drafted; null when none. */
    messageId: uuid('message_id'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('inbox_ai_turns_task_check', sql`${t.task} in ('inbox.reply', 'inbox.leads')`),
    check(
      'inbox_ai_turns_outcome_check',
      sql`${t.outcome} in ('replied', 'drafted', 'after_hours', 'handoff', 'ended', 'not_a_fit', 'silent', 'limit', 'opted_out', 'failed', 'assessed')`,
    ),
    check('inbox_ai_turns_tokens_check', sql`${t.tokens} >= 0`),
    check('inbox_ai_turns_seq_check', sql`${t.seq} >= 0`),
    check(
      'inbox_ai_turns_guard_codes_check',
      sql`array_to_string(${t.guardCodes}, ',') ~ '^([a-z][a-z_]{0,39}(,|$))*$' and position(',' in array_to_string(${t.guardCodes}, '')) = 0 and array_position(${t.guardCodes}, null) is null and not ('' = any (${t.guardCodes})) and cardinality(${t.guardCodes}) <= 64`,
    ),
    check('inbox_ai_turns_model_check', sql`${t.model} ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$'`),
    check(
      'inbox_ai_turns_prompt_version_check',
      sql`${t.promptVersion} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'`,
    ),
    index('inbox_ai_turns_conversation_idx').on(t.tenantId, t.conversationId, t.createdAt.desc()),
  ],
);

/**
 * The assessment state of a lead: the last confirmed assessment, one whose record write is open,
 * and what the inbox last wrote (record data: read only after the lead was read through the store).
 */
export const inboxLeadAssessments = tenantSchema.table(
  'inbox_lead_assessments',
  {
    tenantId: uuid('tenant_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    typeId: uuid('type_id').notNull(),
    /** The last assessment whose record write is confirmed. */
    assessedSeq: integer('assessed_seq').notNull().default(0),
    /** An assessment whose record write started; null when none. */
    writingSeq: integer('writing_seq'),
    /** The `commandId` of the open write, made before it. */
    commandId: uuid('command_id'),
    /** The values of the open write, by field id. */
    pendingValues: jsonb('pending_values'),
    /** The record version the open write expects (`expectedVersion`). */
    pendingBaseVersion: integer('pending_base_version'),
    writtenValues: jsonb('written_values').notNull().default({}),
    writtenVersion: integer('written_version'),
    assessmentHash: text('assessment_hash'),
    notAFitCode: text('not_a_fit_code'),
    requestedAt: at('requested_at'),
    lastRunAt: at('last_run_at'),
    errorCode: text('error_code'),
    updatedAt: at('updated_at').notNull().defaultNow(),
    /** The time of the last assessment, also of one that changed nothing on the record. */
    assessedAt: at('assessed_at'),
    /** What the row and the record hold was made with emails nobody proved (3634). */
    fromUnproven: boolean('from_unproven').notNull().default(false),
    /** The fields whose fact comes from an email nobody proved (3635); ids only. */
    unconfirmed: jsonb('unconfirmed').notNull().default({}),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.leadId] }),
    check('inbox_lead_assessments_assessed_seq_check', sql`${t.assessedSeq} >= 0`),
    check(
      'inbox_lead_assessments_writing_seq_check',
      sql`${t.writingSeq} is null or ${t.writingSeq} > ${t.assessedSeq}`,
    ),
    check(
      'inbox_lead_assessments_command_check',
      sql`(${t.writingSeq} is null) = (${t.commandId} is null)`,
    ),
    check(
      'inbox_lead_assessments_base_version_check',
      sql`(${t.writingSeq} is null) = (${t.pendingBaseVersion} is null)`,
    ),
    check(
      'inbox_lead_assessments_pending_object',
      sql`${t.pendingValues} is null or jsonb_typeof(${t.pendingValues}) = 'object'`,
    ),
    check(
      'inbox_lead_assessments_pending_size',
      sql`${t.pendingValues} is null or octet_length(${t.pendingValues}::text) <= 65536`,
    ),
    check(
      'inbox_lead_assessments_written_object',
      sql`jsonb_typeof(${t.writtenValues}) = 'object'`,
    ),
    check(
      'inbox_lead_assessments_written_size',
      sql`octet_length(${t.writtenValues}::text) <= 65536`,
    ),
    check(
      'inbox_lead_assessments_unconfirmed_object',
      sql`jsonb_typeof(${t.unconfirmed}) = 'object'`,
    ),
    check(
      'inbox_lead_assessments_unconfirmed_size',
      sql`octet_length(${t.unconfirmed}::text) <= 8192`,
    ),
    check('inbox_lead_assessments_hash_check', sql`${t.assessmentHash} ~ '^[0-9a-f]{64}$'`),
    check('inbox_lead_assessments_not_a_fit_check', sql`${t.notAFitCode} ~ '^[a-z][a-z_]{0,39}$'`),
    check('inbox_lead_assessments_error_check', sql`${t.errorCode} ~ '^[a-z][a-z_]{0,39}$'`),
    index('inbox_lead_assessments_writing_idx')
      .on(t.tenantId, t.updatedAt)
      .where(sql`${t.writingSeq} is not null`),
  ],
);

/** Two leads that may be one person (`leadId < otherLeadId`), once per pair and reason. */
export const inboxMergeSuggestions = tenantSchema.table(
  'inbox_merge_suggestions',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    typeId: uuid('type_id').notNull(),
    leadId: uuid('lead_id').notNull(),
    otherLeadId: uuid('other_lead_id').notNull(),
    reason: text('reason').notNull(),
    /** The kind of the shared key, never the key; null only for the reason `member`. */
    keyKind: text('key_kind'),
    state: text('state').notNull().default('open'),
    /** The lead of the pair a merge keeps. */
    keepLeadId: uuid('keep_lead_id'),
    /** How far the merge got, so a crash continues it. */
    mergeCursor: jsonb('merge_cursor').notNull().default({}),
    decidedBy: uuid('decided_by'),
    decidedAt: at('decided_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('inbox_merge_suggestions_pair_check', sql`${t.leadId} < ${t.otherLeadId}`),
    check(
      'inbox_merge_suggestions_reason_check',
      sql`${t.reason} in ('shared_channel_key', 'unverified_channel_key', 'conversation_key', 'member')`,
    ),
    check('inbox_merge_suggestions_key_kind_check', sql`${t.keyKind} in ('email', 'phone')`),
    check(
      'inbox_merge_suggestions_key_kind_given',
      sql`${t.keyKind} is not null or ${t.reason} = 'member'`,
    ),
    check(
      'inbox_merge_suggestions_state_check',
      sql`${t.state} in ('open', 'merging', 'merged', 'dismissed')`,
    ),
    check(
      'inbox_merge_suggestions_keep_check',
      sql`${t.keepLeadId} is null or ${t.keepLeadId} in (${t.leadId}, ${t.otherLeadId})`,
    ),
    check(
      'inbox_merge_suggestions_keep_given',
      sql`${t.keepLeadId} is not null or ${t.state} not in ('merging', 'merged')`,
    ),
    check('inbox_merge_suggestions_cursor_object', sql`jsonb_typeof(${t.mergeCursor}) = 'object'`),
    check(
      'inbox_merge_suggestions_cursor_size',
      sql`octet_length(${t.mergeCursor}::text) <= 16384`,
    ),
    uniqueIndex('inbox_merge_suggestions_pair_idx').on(
      t.tenantId,
      t.leadId,
      t.otherLeadId,
      t.reason,
    ),
    index('inbox_merge_suggestions_state_idx').on(t.tenantId, t.state, t.updatedAt),
    index('inbox_merge_suggestions_other_idx').on(t.tenantId, t.otherLeadId),
  ],
);

/** Whom a member confirmed as one person with a merge: joins these identities in the AI's scope. */
export const inboxIdentityConfirmations = tenantSchema.table(
  'inbox_identity_confirmations',
  {
    tenantId: uuid('tenant_id').notNull(),
    suggestionId: uuid('suggestion_id').notNull(),
    identityId: uuid('identity_id').notNull(),
    /** The lead the identity was on when the member decided. */
    fromLeadId: uuid('from_lead_id').notNull(),
    confirmedBy: uuid('confirmed_by').notNull(),
    confirmedAt: at('confirmed_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.suggestionId, t.identityId] }),
    index('inbox_identity_confirmations_identity_idx').on(t.tenantId, t.identityId),
  ],
);

// Module settings (track TSET, docs/design/part-37.md section 3; migration 3790).

/**
 * The tenant's own value of one declared setting. A reset keeps the row as a tombstone (`value`
 * null, `clearedAt` set, `version` bumped) so versions keep counting.
 */
export const moduleSettings = tenantSchema.table(
  'module_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    module: text('module').notNull(),
    key: text('key').notNull(),
    value: jsonb('value'),
    clearedAt: at('cleared_at'),
    version: integer('version').notNull().default(1),
    updatedBy: uuid('updated_by'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.module, t.key] }),
    check('module_settings_tombstone', sql`(${t.value} is null) = (${t.clearedAt} is not null)`),
    check('module_settings_module_check', sql`${t.module} ~ '^[a-z][a-z0-9_]{0,39}$'`),
    check(
      'module_settings_key_check',
      sql`char_length(${t.key}) <= 64 and ${t.key} ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$'`,
    ),
    check('module_settings_version_check', sql`${t.version} >= 1`),
    check('module_settings_value_size', sql`octet_length(${t.value}::text) <= 32768`),
  ],
);

// Meeting scheduling (track TSCH, docs/design/part-37.md M3 and 3; migrations 3720, 3721, 3724).

/** The tenant's schedule settings, one row: the bound booking type and the meeting rules. */
export const scheduleSettings = tenantSchema.table(
  'schedule_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    bindings: jsonb('bindings').notNull().default({}),
    rules: jsonb('rules').notNull().default({}),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('schedule_settings_bindings_object', sql`jsonb_typeof(${t.bindings}) = 'object'`),
    check('schedule_settings_bindings_size', sql`octet_length(${t.bindings}::text) <= 8192`),
    check('schedule_settings_rules_object', sql`jsonb_typeof(${t.rules}) = 'object'`),
    check('schedule_settings_rules_size', sql`octet_length(${t.rules}::text) <= 16384`),
  ],
);

/**
 * The hold of a booking record on its span of time. Overlaps are refused in code under the lock
 * of the settings row, not by a constraint. `schedule_holds_command_idx` is `nulls not distinct`
 * in the migration (Drizzle's index builder has no such option), so a system write without
 * `createdBy` is found once by its `commandId` too.
 */
export const scheduleHolds = tenantSchema.table(
  'schedule_holds',
  {
    tenantId: uuid('tenant_id').notNull(),
    bookingId: uuid('booking_id').notNull(),
    typeId: uuid('type_id').notNull(),
    startsAt: at('starts_at').notNull(),
    endsAt: at('ends_at').notNull(),
    state: text('state').notNull(),
    source: text('source').notNull(),
    externalId: text('external_id'),
    calendarEventId: text('calendar_event_id'),
    commandId: uuid('command_id'),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    /** For whom the system booked (3731); null for a member's, a user's and a Calendly booking. */
    callerKind: text('caller_kind'),
    /** `inbox_lead`: the lead's record id; `website_visitor`: SHA-256 (hex) of the token. */
    callerKey: text('caller_key'),
    /** The code of a write to the outside calendar that failed for good. */
    calendarErrorCode: text('calendar_error_code'),
    /** SHA-256 (hex) of each contact detail of a website visitor the AI booked for (3734); else null. */
    visitorKeys: text('visitor_keys').array(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.bookingId] }),
    check('schedule_holds_span_check', sql`${t.endsAt} > ${t.startsAt}`),
    check('schedule_holds_state_check', sql`${t.state} in ('held', 'confirmed', 'cancelled')`),
    check('schedule_holds_source_check', sql`${t.source} in ('manual', 'ai', 'calendly')`),
    check('schedule_holds_external_id_len', sql`char_length(${t.externalId}) <= 500`),
    check('schedule_holds_calendar_event_id_len', sql`char_length(${t.calendarEventId}) <= 500`),
    check(
      'schedule_holds_caller_pair_check',
      sql`(${t.callerKind} is null) = (${t.callerKey} is null)`,
    ),
    check(
      'schedule_holds_caller_kind_check',
      sql`${t.callerKind} in ('inbox_lead', 'website_visitor')`,
    ),
    check(
      'schedule_holds_caller_key_check',
      sql`case ${t.callerKind}
        when 'inbox_lead' then ${t.callerKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        when 'website_visitor' then ${t.callerKey} ~ '^[0-9a-f]{64}$'
      end`,
    ),
    check(
      'schedule_holds_calendar_error_code_check',
      sql`${t.calendarErrorCode} ~ '^[a-z0-9_]{1,64}$'`,
    ),
    uniqueIndex('schedule_holds_external_idx')
      .on(t.tenantId, t.externalId)
      .where(sql`${t.externalId} is not null`),
    uniqueIndex('schedule_holds_command_idx')
      .on(t.tenantId, t.createdBy, t.commandId)
      .where(sql`${t.commandId} is not null`),
    index('schedule_holds_span_idx')
      .on(t.tenantId, t.startsAt, t.endsAt)
      .where(sql`${t.state} <> 'cancelled'`),
    index('schedule_holds_state_idx').on(t.tenantId, t.state, t.createdAt),
    index('schedule_holds_caller_idx')
      .on(t.tenantId, t.callerKind, t.callerKey, t.endsAt)
      .where(sql`${t.callerKey} is not null and ${t.state} <> 'cancelled'`),
    check(
      'schedule_holds_visitor_keys_check',
      sql`cardinality(${t.visitorKeys}) between 1 and 2
        and ${t.visitorKeys}[1] ~ '^[0-9a-f]{64}$'
        and (cardinality(${t.visitorKeys}) = 1 or ${t.visitorKeys}[2] ~ '^[0-9a-f]{64}$')`,
    ),
  ],
);

/** The tenant's Calendly link, one row: connection, webhook route key, sealed signing key. */
export const scheduleCalendly = tenantSchema.table(
  'schedule_calendly',
  {
    tenantId: uuid('tenant_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    routeKey: text('route_key').notNull(),
    subscriptionUri: text('subscription_uri'),
    signingBox: jsonb('signing_box').notNull(),
    syncedAt: at('synced_at'),
    errorCode: text('error_code'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('schedule_calendly_route_key_check', sql`${t.routeKey} ~ '^[A-Za-z0-9_-]{43}$'`),
    check('schedule_calendly_subscription_uri_len', sql`char_length(${t.subscriptionUri}) <= 500`),
    check('schedule_calendly_error_code_len', sql`char_length(${t.errorCode}) <= 64`),
  ],
);

/**
 * The tenant's connected calendar, one row (3730): the integration connection, the chosen calendar
 * and its busy time. `busyCache` holds spans only, `[{ start, end }]` in ISO UTC: the check
 * refuses any other key or text, so nothing of an event is stored.
 */
export const scheduleCalendars = tenantSchema.table(
  'schedule_calendars',
  {
    tenantId: uuid('tenant_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    provider: text('provider').notNull(),
    calendarId: text('calendar_id'),
    timeZone: text('time_zone'),
    busyCache: jsonb('busy_cache').notNull().default([]),
    busyFrom: at('busy_from'),
    busyUntil: at('busy_until'),
    syncedAt: at('synced_at'),
    errorCode: text('error_code'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check(
      'schedule_calendars_provider_check',
      sql`${t.provider} in ('google_calendar', 'microsoft_calendar')`,
    ),
    check('schedule_calendars_calendar_id_len', sql`char_length(${t.calendarId}) <= 500`),
    check('schedule_calendars_time_zone_len', sql`char_length(${t.timeZone}) <= 64`),
    check('schedule_calendars_error_code_check', sql`${t.errorCode} ~ '^[a-z0-9_]{1,64}$'`),
    check('schedule_calendars_busy_cache_array', sql`jsonb_typeof(${t.busyCache}) = 'array'`),
    check('schedule_calendars_busy_cache_size', sql`octet_length(${t.busyCache}::text) <= 262144`),
    check('schedule_calendars_busy_window_check', sql`${t.busyUntil} > ${t.busyFrom}`),
    check(
      'schedule_calendars_busy_cache_objects',
      sql`not jsonb_path_exists(${t.busyCache}, '$[*].type() ? (@ != "object")')`,
    ),
    check(
      'schedule_calendars_busy_cache_spans',
      sql`not jsonb_path_exists(${t.busyCache}, '$[*] ? (
        exists(@.keyvalue() ? (@.key != "start" && @.key != "end"))
        || @.start.type() != "string" || @.end.type() != "string"
        || !(@.start like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,6})?)?Z$")
        || !(@.end like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,6})?)?Z$")
      )')`,
    ),
  ],
);

/**
 * The times offered to a caller (3732), one row per caller and slot: a booking accepts only a time
 * offered to that same caller. `callerKey` is the inbox conversation's id, the SHA-256 (hex) of
 * the visitor's token or the user's id; `slotId` is `slotIdOf` of `@erp/scheduling`.
 */
export const scheduleOffers = tenantSchema.table(
  'schedule_offers',
  {
    tenantId: uuid('tenant_id').notNull(),
    callerKind: text('caller_kind').notNull(),
    callerKey: text('caller_key').notNull(),
    slotId: text('slot_id').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.callerKind, t.callerKey, t.slotId] }),
    check(
      'schedule_offers_caller_kind_check',
      sql`${t.callerKind} in ('inbox_lead', 'website_visitor', 'user')`,
    ),
    check(
      'schedule_offers_caller_key_check',
      sql`case
        when ${t.callerKind} in ('inbox_lead', 'user')
          then ${t.callerKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        when ${t.callerKind} = 'website_visitor' then ${t.callerKey} ~ '^[0-9a-f]{64}$'
      end`,
    ),
    check(
      'schedule_offers_slot_id_check',
      sql`${t.slotId} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}Z$'`,
    ),
    index('schedule_offers_expires_idx').on(t.tenantId, t.expiresAt),
  ],
);

// Knowledge base (TKNW, migrations 3700 to 3702, docs/design/part-37.md section 3).
const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => 'tsvector',
});

/** A website the crawl reads; `host` is lower case as entered, one source per host. */
export const knowledgeSources = tenantSchema.table(
  'knowledge_sources',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    kind: text('kind').notNull().default('website'),
    url: text('url').notNull(),
    host: text('host').notNull(),
    status: text('status').notNull().default('idle'),
    crawlStartedAt: at('crawl_started_at'),
    lastCrawlAt: at('last_crawl_at'),
    /** Crawl errors only; extraction problems stay on the page. */
    lastErrorCode: text('last_error_code'),
    pagesFound: integer('pages_found').notNull().default(0),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('knowledge_sources_kind_check', sql`${t.kind} in ('website')`),
    check('knowledge_sources_url_https', sql`${t.url} like 'https://%'`),
    check('knowledge_sources_url_len', sql`char_length(${t.url}) between 1 and 300`),
    check('knowledge_sources_host_lower', sql`${t.host} = lower(${t.host})`),
    check('knowledge_sources_host_len', sql`char_length(${t.host}) between 1 and 253`),
    check(
      'knowledge_sources_status_check',
      sql`${t.status} in ('idle', 'queued', 'crawling', 'ready', 'failed')`,
    ),
    check('knowledge_sources_error_len', sql`char_length(${t.lastErrorCode}) <= 64`),
    check('knowledge_sources_pages_found_check', sql`${t.pagesFound} >= 0`),
    uniqueIndex('knowledge_sources_host_idx').on(t.tenantId, t.host),
  ],
);

/**
 * A fact of the tenant's business (a module row, not a record). A website fact carries its
 * source, quote and stable `key`; `editedBy` marks a fact a person edited or archived, which a
 * crawl never changes. `audience` says who may know the fact (`public`: anyone, `internal`:
 * members only), `takenAt` when its source was read. `search` is generated from title and content.
 */
export const knowledgeItems = tenantSchema.table(
  'knowledge_items',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    sourceId: uuid('source_id'),
    origin: text('origin').notNull(),
    category: text('category').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    quote: text('quote'),
    pageUrl: text('page_url'),
    key: text('key'),
    pinned: boolean('pinned').notNull().default(false),
    archivedAt: at('archived_at'),
    editedBy: uuid('edited_by'),
    position: integer('position').notNull().default(0),
    search: tsvector('search').generatedAlwaysAs(
      sql`to_tsvector('simple', title || ' ' || content)`,
    ),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
    audience: text('audience').notNull().default('public'),
    takenAt: at('taken_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'knowledge_items_origin_check',
      sql`${t.origin} in ('manual', 'website', 'import', 'file', 'public', 'answer')`,
    ),
    check('knowledge_items_audience_check', sql`${t.audience} in ('public', 'internal')`),
    check(
      'knowledge_items_category_check',
      sql`${t.category} in ('services', 'service_area', 'hours', 'licenses', 'warranties', 'financing', 'team', 'brands', 'reviews', 'differentiators', 'pricing', 'policies', 'faq', 'other')`,
    ),
    check('knowledge_items_title_len', sql`char_length(${t.title}) between 1 and 200`),
    check('knowledge_items_content_len', sql`char_length(${t.content}) between 1 and 4000`),
    check('knowledge_items_quote_len', sql`char_length(${t.quote}) <= 500`),
    check('knowledge_items_page_url_len', sql`char_length(${t.pageUrl}) <= 300`),
    check('knowledge_items_key_len', sql`char_length(${t.key}) <= 160`),
    check(
      'knowledge_items_website_check',
      sql`${t.origin} <> 'website' or (${t.sourceId} is not null and ${t.quote} is not null and ${t.key} is not null)`,
    ),
    index('knowledge_items_search_idx').using('gin', t.search),
    index('knowledge_items_category_idx')
      .on(t.tenantId, t.category, t.position)
      .where(sql`${t.archivedAt} is null`),
    uniqueIndex('knowledge_items_key_idx')
      .on(t.tenantId, t.sourceId, t.key)
      .where(sql`${t.key} is not null`),
  ],
);

/**
 * The business profile, one row per tenant. `fields` holds per field `{ value, from, url, at }`;
 * `saveProfile` of the server is its only writer and decides which origin may replace which.
 */
export const knowledgeProfile = tenantSchema.table(
  'knowledge_profile',
  {
    tenantId: uuid('tenant_id').notNull(),
    fields: jsonb('fields').notNull().default({}),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('knowledge_profile_fields_object', sql`jsonb_typeof(${t.fields}) = 'object'`),
    check('knowledge_profile_fields_size', sql`octet_length(${t.fields}::text) <= 65536`),
    check('knowledge_profile_version_check', sql`${t.version} >= 1`),
  ],
);

/** A picture of the business: where its stored file lies and what it shows, never the bytes. */
export const knowledgeImages = tenantSchema.table(
  'knowledge_images',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    source: text('source').notNull(),
    pageUrl: text('page_url'),
    objectKey: text('object_key').notNull(),
    /** Hash of the stored bytes, lower-case hex. */
    sha256: text('sha256').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    role: text('role').notNull(),
    alt: text('alt'),
    hidden: boolean('hidden').notNull().default(false),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('knowledge_images_source_check', sql`${t.source} in ('website', 'file')`),
    check('knowledge_images_page_url_len', sql`char_length(${t.pageUrl}) <= 300`),
    check('knowledge_images_object_key_len', sql`char_length(${t.objectKey}) between 1 and 300`),
    check('knowledge_images_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('knowledge_images_width_check', sql`${t.width} between 1 and 20000`),
    check('knowledge_images_height_check', sql`${t.height} between 1 and 20000`),
    check('knowledge_images_role_check', sql`${t.role} ~ '^[a-z][a-z_]{0,31}$'`),
    check('knowledge_images_alt_len', sql`char_length(${t.alt}) <= 300`),
    check('knowledge_images_version_check', sql`${t.version} >= 1`),
    uniqueIndex('knowledge_images_sha256_idx').on(t.tenantId, t.sha256),
  ],
);

/** The crawl's frontier: one row per page of a source, keyed by the sha256 of `pageKey(url)`. */
export const knowledgeCrawlPages = tenantSchema.table(
  'knowledge_crawl_pages',
  {
    tenantId: uuid('tenant_id').notNull(),
    sourceId: uuid('source_id').notNull(),
    urlHash: text('url_hash').notNull(),
    url: text('url').notNull(),
    state: text('state').notNull().default('queued'),
    depth: smallint('depth').notNull().default(0),
    fetchedAt: at('fetched_at'),
    /** Hash of the page text last read; null or different means changed. */
    contentHash: text('content_hash'),
    /** A crawl code or an extraction code. */
    errorCode: text('error_code'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.sourceId, t.urlHash] }),
    check('knowledge_crawl_pages_url_hash_check', sql`${t.urlHash} ~ '^[0-9a-f]{64}$'`),
    check('knowledge_crawl_pages_url_len', sql`char_length(${t.url}) between 1 and 300`),
    check(
      'knowledge_crawl_pages_state_check',
      sql`${t.state} in ('queued', 'read', 'unchanged', 'disallowed', 'off_site', 'failed')`,
    ),
    check('knowledge_crawl_pages_depth_check', sql`${t.depth} between 0 and 3`),
    check('knowledge_crawl_pages_content_hash_check', sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`),
    check('knowledge_crawl_pages_error_len', sql`char_length(${t.errorCode}) <= 64`),
    index('knowledge_crawl_pages_state_idx').on(t.tenantId, t.sourceId, t.state),
  ],
);

/**
 * The tenant's own list for one section of the industry playbook (track TKNW2, migration 3710):
 * it replaces that section of the published playbook. `baseVersion` is the published version it
 * was written against.
 */
export const knowledgePlaybookOverrides = tenantSchema.table(
  'knowledge_playbook_overrides',
  {
    tenantId: uuid('tenant_id').notNull(),
    section: text('section').notNull(),
    content: jsonb('content').notNull(),
    baseVersion: integer('base_version'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.section] }),
    check(
      'knowledge_playbook_overrides_section_check',
      sql`${t.section} in ('commonJobs', 'customerLanguage', 'urgencySignals', 'qualificationQuestions', 'objections', 'seasonalPatterns', 'priceNorms', 'permitsAndRegulations', 'vocabulary')`,
    ),
    check('knowledge_playbook_overrides_content_check', sql`jsonb_typeof(${t.content}) = 'array'`),
    check(
      'knowledge_playbook_overrides_content_size',
      sql`octet_length(${t.content}::text) <= 65536`,
    ),
    check('knowledge_playbook_overrides_base_version_check', sql`${t.baseVersion} >= 1`),
    check('knowledge_playbook_overrides_version_check', sql`${t.version} >= 1`),
  ],
);

// Customer portal (track T20A, docs/design/part-20.md 3.1; migration 2000). Constraint names are
// PostgreSQL's defaults for the unnamed checks and foreign keys of the migration.

/** The tenant's portal settings, one row: on/off, its title and the session limits. */
export const portalSettings = tenantSchema.table(
  'portal_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    enabled: boolean('enabled').notNull().default(false),
    title: jsonb('title'),
    sessionHours: integer('session_hours').notNull().default(12),
    rememberDays: integer('remember_days').default(30),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check('portal_settings_session_hours_check', sql`${t.sessionHours} between 1 and 720`),
    check('portal_settings_remember_days_check', sql`${t.rememberDays} between 1 and 90`),
  ],
);

/** A portal user: a person outside the tenant, optionally tied to one record, with portal roles. */
export const portalUsers = tenantSchema.table(
  'portal_users',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('invited'),
    recordTypeId: uuid('record_type_id'),
    recordId: uuid('record_id'),
    roleIds: uuid('role_ids').array().notNull().default(sql`'{}'::uuid[]`),
    invitedBy: uuid('invited_by'),
    invitedAt: at('invited_at').notNull().defaultNow(),
    activatedAt: at('activated_at'),
    lastSigninAt: at('last_signin_at'),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'portal_users_email_check',
      sql`${t.email} = lower(${t.email}) and length(${t.email}) between 3 and 254`,
    ),
    check('portal_users_name_check', sql`length(${t.name}) between 1 and 100`),
    check('portal_users_status_check', sql`${t.status} in ('invited', 'active', 'disabled')`),
    check('portal_users_check', sql`(${t.recordTypeId} is null) = (${t.recordId} is null)`),
    uniqueIndex('portal_users_email_key').on(t.tenantId, t.email),
    index('portal_users_record_idx')
      .on(t.tenantId, t.recordId)
      .where(sql`${t.recordId} is not null`),
  ],
);

/** A one-time sign-in code of a portal user (only its hash is stored). */
export const portalCodes = tenantSchema.table(
  'portal_codes',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    portalUserId: uuid('portal_user_id').notNull(),
    codeHash: text('code_hash').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    usedAt: at('used_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'portal_codes_tenant_id_portal_user_id_fkey',
      columns: [t.tenantId, t.portalUserId],
      foreignColumns: [portalUsers.tenantId, portalUsers.id],
    }).onDelete('cascade'),
    index('portal_codes_user_idx').on(t.tenantId, t.portalUserId, t.createdAt),
    index('portal_codes_created_idx').on(t.tenantId, t.createdAt),
  ],
);

/** A signed-in session of a portal user (only the token's hash is stored). */
export const portalSessions = tenantSchema.table(
  'portal_sessions',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    portalUserId: uuid('portal_user_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    host: text('host').notNull(),
    remember: boolean('remember').notNull().default(false),
    userAgent: text('user_agent'),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'portal_sessions_tenant_id_portal_user_id_fkey',
      columns: [t.tenantId, t.portalUserId],
      foreignColumns: [portalUsers.tenantId, portalUsers.id],
    }).onDelete('cascade'),
    uniqueIndex('portal_sessions_token_key').on(t.tenantId, t.tokenHash),
    index('portal_sessions_user_idx').on(t.tenantId, t.portalUserId),
  ],
);

/**
 * A public link to one record, viewed with a portal role (track T20D, migration 2001; only the
 * token's hash is stored). No foreign key: a link outlives its record, role, page and creator and
 * is judged on each request.
 */
export const portalLinks = tenantSchema.table(
  'portal_links',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    tokenHash: text('token_hash').notNull(),
    recordTypeId: uuid('record_type_id').notNull(),
    recordId: uuid('record_id').notNull(),
    roleId: uuid('role_id').notNull(),
    pageId: uuid('page_id').notNull(),
    paramName: text('param_name').notNull(),
    note: text('note'),
    expiresAt: at('expires_at').notNull(),
    revokedAt: at('revoked_at'),
    createdBy: uuid('created_by').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('portal_links_note_check', sql`length(${t.note}) <= 200`),
    uniqueIndex('portal_links_token_key').on(t.tenantId, t.tokenHash),
    index('portal_links_record_idx').on(t.tenantId, t.recordTypeId, t.recordId),
    index('portal_links_creator_idx').on(t.tenantId, t.createdBy, t.createdAt),
  ],
);

// Comments and timeline entries (part 7, migrations 0720 and 0721).
export const comments = tenantSchema.table(
  'comments',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    typeId: uuid('type_id').notNull(),
    recordId: uuid('record_id').notNull(),
    parentId: uuid('parent_id'),
    authorId: uuid('author_id').notNull(),
    body: text('body').notNull(),
    mentions: uuid('mentions').array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: at('created_at').notNull().defaultNow(),
    editedAt: at('edited_at'),
    deletedAt: at('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('comments_body_len', sql`char_length(${t.body}) <= 10000`),
    check('comments_mentions_max', sql`cardinality(${t.mentions}) <= 20`),
    check('comments_not_own_parent', sql`${t.parentId} is distinct from ${t.id}`),
    index('comments_record_idx').on(t.tenantId, t.typeId, t.recordId, t.createdAt.desc(), t.id),
    index('comments_parent_idx').on(t.tenantId, t.parentId).where(sql`${t.parentId} is not null`),
  ],
);

export const activity = tenantSchema.table(
  'activity',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    typeId: uuid('type_id').notNull(),
    recordId: uuid('record_id').notNull(),
    kind: text('kind').notNull(),
    actorUserId: uuid('actor_user_id'),
    at: at('at').notNull().defaultNow(),
    data: jsonb('data').notNull().default(sql`'{}'`),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('activity_kind_len', sql`char_length(${t.kind}) <= 60`),
    check('activity_data_size', sql`octet_length(${t.data}::text) <= 2000`),
    check('activity_data_object', sql`jsonb_typeof(${t.data}) = 'object'`),
    index('activity_record_idx').on(t.tenantId, t.typeId, t.recordId, t.at.desc(), t.id),
  ],
);

// The state of a stored computed field (part 7, migration 0740; docs/design/part-07.md 3.3).
export const computedFields = tenantSchema.table(
  'computed_fields',
  {
    tenantId: uuid('tenant_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    typeId: uuid('type_id').notNull(),
    formulaHash: text('formula_hash').notNull(),
    state: text('state').notNull(),
    cursor: uuid('cursor'),
    done: bigint('done', { mode: 'number' }).notNull().default(0),
    total: bigint('total', { mode: 'number' }),
    error: text('error'),
    startedAt: at('started_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fieldId] }),
    check('computed_fields_state_check', sql`${t.state} in ('filling', 'ready', 'failed')`),
  ],
);

// The record each source row of a stored rollup last counted for (part 7, migration 0741;
// docs/design/part-07.md 3.3).
export const formulaLinks = tenantSchema.table(
  'formula_links',
  {
    tenantId: uuid('tenant_id').notNull(),
    fieldId: uuid('field_id').notNull(),
    sourceRecordId: uuid('source_record_id').notNull(),
    targetRecordId: uuid('target_record_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fieldId, t.sourceRecordId] }),
    index('formula_links_target_idx').on(t.tenantId, t.fieldId, t.targetRecordId),
  ],
);

/**
 * Outputs of print templates and report exports (docs/design/part-10.md §3, migration 1000):
 * one row per file a person asked for and the state of its job. No record data: the title and
 * file name are built at download. Rows are never deleted by the app.
 */
export const printOutputs = tenantSchema.table(
  'print_outputs',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    source: text('source').notNull(),
    format: text('format').notNull(),
    pageId: uuid('page_id').notNull(),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    lang: text('lang').notNull(),
    timeZone: text('time_zone').notNull().default('UTC'),
    vars: jsonb('vars').notNull().default(sql`'{}'`),
    permVersion: integer('perm_version').notNull(),
    state: text('state').notNull().default('queued'),
    error: text('error'),
    fileId: uuid('file_id'),
    size: bigint('size', { mode: 'number' }),
    notices: jsonb('notices').notNull().default(sql`'[]'`),
    createdAt: at('created_at').notNull().defaultNow(),
    startedAt: at('started_at'),
    finishedAt: at('finished_at'),
    expiresAt: at('expires_at').notNull(),
    attachedAt: at('attached_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('print_outputs_source_check', sql`${t.source} in ('print', 'report')`),
    check('print_outputs_format_check', sql`${t.format} in ('pdf', 'xlsx')`),
    check(
      'print_outputs_state_check',
      sql`${t.state} in ('queued', 'running', 'done', 'failed', 'expired')`,
    ),
    check('print_outputs_lang_len', sql`char_length(${t.lang}) <= 35`),
    check('print_outputs_time_zone_len', sql`char_length(${t.timeZone}) <= 64`),
    check('print_outputs_error_len', sql`char_length(${t.error}) <= 60`),
    check('print_outputs_vars_size', sql`octet_length(${t.vars}::text) <= 2000`),
    index('print_outputs_user_idx').on(t.tenantId, t.userId, t.createdAt.desc(), t.id),
    index('print_outputs_expiry_idx')
      .on(t.tenantId, t.expiresAt)
      .where(sql`${t.state} = 'done' and ${t.attachedAt} is null`),
  ],
);

/**
 * Runs of scripts (docs/design/part-19.md 2.11 and 3.1, migration 1910): one row per run, written
 * through `commitChange`. No foreign key: the script and its version live on the platform.
 * `tokenHash` is the hex SHA-256 of the run token's secret, null once the run has finished.
 */
export const scriptInvocations = tenantSchema.table(
  'script_invocations',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    scriptId: uuid('script_id').notNull(),
    versionId: uuid('version_id').notNull(),
    scriptKey: text('script_key').notNull(),
    number: integer('number').notNull(),
    trigger: text('trigger').notNull(),
    triggerRef: text('trigger_ref'),
    startedBy: uuid('started_by'),
    readOnly: boolean('read_only').notNull().default(false),
    status: text('status').notNull().default('running'),
    errorCode: text('error_code'),
    errorDetail: text('error_detail'),
    tokenHash: text('token_hash'),
    tokenExpiresAt: at('token_expires_at'),
    startedAt: at('started_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
    durationMs: integer('duration_ms'),
    cpuMs: integer('cpu_ms'),
    apiCalls: integer('api_calls').notNull().default(0),
    connectorCalls: integer('connector_calls').notNull().default(0),
    hosts: text('hosts').array().notNull().default(sql`'{}'`),
    inputBytes: integer('input_bytes').notNull().default(0),
    outputBytes: integer('output_bytes').notNull().default(0),
    output: jsonb('output'),
    logs: jsonb('logs'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('script_invocations_script_key_check', sql`char_length(${t.scriptKey}) <= 40`),
    check(
      'script_invocations_trigger_check',
      sql`${t.trigger} in ('workflow', 'datasource', 'test')`,
    ),
    check('script_invocations_trigger_ref_check', sql`char_length(${t.triggerRef}) <= 100`),
    check(
      'script_invocations_status_check',
      sql`${t.status} in ('running', 'ok', 'error', 'timeout', 'limit', 'refused', 'lost')`,
    ),
    check('script_invocations_error_detail_check', sql`char_length(${t.errorDetail}) <= 500`),
    check(
      'script_invocations_output_check',
      sql`${t.output} is null or octet_length(${t.output}::text) <= 1048576`,
    ),
    index('script_invocations_list_idx').on(t.tenantId, t.scriptId, t.startedAt.desc(), t.id),
    index('script_invocations_time_idx').on(t.tenantId, t.startedAt),
    index('script_invocations_ref_idx')
      .on(t.tenantId, t.triggerRef)
      .where(sql`${t.triggerRef} is not null`),
  ],
);

// Advertising money (TADY, migrations 4105 and 4107, autobuild/SPEC.md Q41.501). Amounts are whole minor
// units; `currency` is upper case.

/**
 * The ledger of a tenant's advertising money: signed amounts, one row per `sourceKey`. Insert
 * only: neither app role may update or delete a row.
 */
export const adsFunds = tenantSchema.table(
  'ads_funds',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    sourceKey: text('source_key').notNull(),
    kind: text('kind').notNull(),
    mediaMinor: bigint('media_minor', { mode: 'number' }).notNull(),
    feeMinor: bigint('fee_minor', { mode: 'number' }).notNull(),
    taxMinor: bigint('tax_minor', { mode: 'number' }).notNull(),
    currency: character('currency', { length: 3 }).notNull(),
    accountId: text('account_id'),
    day: date('day'),
    chargeId: uuid('charge_id'),
    note: text('note'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    unique('ads_funds_source_key_key').on(t.tenantId, t.sourceKey),
    check('ads_funds_source_key_len', sql`char_length(${t.sourceKey}) between 1 and 500`),
    check(
      'ads_funds_kind_check',
      sql`${t.kind} in ('received', 'refunded', 'disputed', 'spent', 'corrected', 'absorbed', 'adjusted', 'shared')`,
    ),
    check('ads_funds_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('ads_funds_account_id_len', sql`char_length(${t.accountId}) between 1 and 200`),
    check('ads_funds_note_len', sql`char_length(${t.note}) <= 500`),
  ],
);

/** One charge of advertising money: the first, a renewal of a month or a raise. */
export const adsCharges = tenantSchema.table(
  'ads_charges',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    purpose: text('purpose').notNull(),
    period: text('period').notNull(),
    throughMonth: character('through_month', { length: 7 }).notNull(),
    budgetMinor: bigint('budget_minor', { mode: 'number' }).notNull(),
    mediaMinor: bigint('media_minor', { mode: 'number' }).notNull(),
    feeMinor: bigint('fee_minor', { mode: 'number' }).notNull(),
    feeBp: integer('fee_bp').notNull(),
    taxMinor: bigint('tax_minor', { mode: 'number' }),
    currency: character('currency', { length: 3 }).notNull(),
    stripeInvoiceId: text('stripe_invoice_id'),
    paymentUrl: text('payment_url'),
    state: text('state').notNull().default('draft'),
    tries: smallint('tries').notNull().default(0),
    /** The plan of tries only; `leaseUntil` alone says that an attempt runs. */
    nextAt: at('next_at'),
    leaseUntil: at('lease_until'),
    syncedAt: at('synced_at'),
    errorCode: text('error_code'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    /** When its money was there, by the clock of the code; null: none came. */
    paidAt: at('paid_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    unique('ads_charges_period_key').on(t.tenantId, t.purpose, t.period),
    check('ads_charges_purpose_check', sql`${t.purpose} in ('first', 'renewal', 'raise')`),
    check('ads_charges_period_check', sql`${t.period} ~ '^\\d{4}-\\d{2}(#[1-9]\\d*)?$'`),
    check('ads_charges_through_month_check', sql`${t.throughMonth} ~ '^\\d{4}-(0[1-9]|1[0-2])$'`),
    check(
      'ads_charges_amounts_check',
      sql`${t.budgetMinor} >= 0 and ${t.mediaMinor} >= 0 and ${t.feeMinor} >= 0 and ${t.taxMinor} >= 0`,
    ),
    check('ads_charges_fee_bp_check', sql`${t.feeBp} between 0 and 10000`),
    check('ads_charges_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('ads_charges_stripe_invoice_id_len', sql`char_length(${t.stripeInvoiceId}) <= 255`),
    check('ads_charges_payment_url_len', sql`char_length(${t.paymentUrl}) <= 5000`),
    check(
      'ads_charges_state_check',
      sql`${t.state} in ('draft', 'open', 'paid', 'failed', 'void')`,
    ),
    check('ads_charges_tries_check', sql`${t.tries} >= 0`),
    check(
      'ads_charges_error_code_check',
      sql`${t.errorCode} in ('card_declined', 'action_needed', 'no_card', 'tax_location', 'stripe')`,
    ),
    index('ads_charges_due_idx').on(t.tenantId, t.state, t.nextAt),
    uniqueIndex('ads_charges_renewal_idx')
      .on(t.tenantId, t.throughMonth)
      .where(sql`${t.purpose} = 'renewal' and ${t.state} <> 'void'`),
    uniqueIndex('ads_charges_first_idx')
      .on(t.tenantId)
      .where(sql`${t.purpose} = 'first' and ${t.state} in ('draft', 'open', 'failed')`),
  ],
);

/** The funding state, one row per tenant: the budget, what was agreed and the end of collection. */
export const adsFunding = tenantSchema.table(
  'ads_funding',
  {
    tenantId: uuid('tenant_id').notNull(),
    budgetMinor: bigint('budget_minor', { mode: 'number' }),
    wantedMinor: bigint('wanted_minor', { mode: 'number' }),
    currency: character('currency', { length: 3 }),
    nextBudgetMinor: bigint('next_budget_minor', { mode: 'number' }),
    /** The month (`YYYY-MM`) from which `nextBudgetMinor` is in force; both null or both set. */
    nextFrom: character('next_from', { length: 7 }),
    renew: boolean('renew').notNull().default(false),
    refundAfter: at('refund_after'),
    stoppedAt: at('stopped_at'),
    feeBpOverride: integer('fee_bp_override'),
    agreedAt: at('agreed_at'),
    agreedBy: uuid('agreed_by'),
    agreedFeeBp: integer('agreed_fee_bp'),
    agreedBudgetMinor: bigint('agreed_budget_minor', { mode: 'number' }),
    /** The alarms of invoices that stand, each `<code>:<invoice id>`: staff were told of them. */
    alarms: text('alarms').array().notNull().default(sql`'{}'::text[]`),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId] }),
    check(
      'ads_funding_amounts_check',
      sql`${t.budgetMinor} >= 0 and ${t.wantedMinor} >= 0 and ${t.nextBudgetMinor} >= 0 and ${t.agreedBudgetMinor} >= 0`,
    ),
    check('ads_funding_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('ads_funding_next_from_check', sql`${t.nextFrom} ~ '^\\d{4}-(0[1-9]|1[0-2])$'`),
    check('ads_funding_next_check', sql`(${t.nextBudgetMinor} is null) = (${t.nextFrom} is null)`),
    check('ads_funding_fee_bp_override_check', sql`${t.feeBpOverride} between 0 and 10000`),
    check('ads_funding_agreed_fee_bp_check', sql`${t.agreedFeeBp} between 0 and 10000`),
  ],
);

/** One refund of ours for one charge, written before Stripe is called. */
export const adsRefunds = tenantSchema.table(
  'ads_refunds',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    chargeId: uuid('charge_id').notNull(),
    mediaMinor: bigint('media_minor', { mode: 'number' }).notNull(),
    feeMinor: bigint('fee_minor', { mode: 'number' }).notNull(),
    taxMinor: bigint('tax_minor', { mode: 'number' }).notNull(),
    currency: character('currency', { length: 3 }).notNull(),
    cause: text('cause').notNull(),
    via: text('via').notNull(),
    /** The part that goes to the card, and the part that goes to the customer's credit balance. */
    refundMinor: bigint('refund_minor', { mode: 'number' }).notNull(),
    creditMinor: bigint('credit_minor', { mode: 'number' }).notNull(),
    state: text('state').notNull().default('sending'),
    stripeCreditNoteId: text('stripe_credit_note_id'),
    stripeRefundId: text('stripe_refund_id'),
    errorCode: text('error_code'),
    nextAt: at('next_at'),
    syncedAt: at('synced_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'ads_refunds_amounts_check',
      sql`${t.mediaMinor} >= 0 and ${t.feeMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.refundMinor} >= 0 and ${t.creditMinor} >= 0`,
    ),
    check('ads_refunds_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('ads_refunds_cause_check', sql`${t.cause} in ('stopped', 'asked', 'staff', 'deleted')`),
    check('ads_refunds_via_check', sql`${t.via} in ('credit_note', 'refund')`),
    check('ads_refunds_state_check', sql`${t.state} in ('sending', 'waiting', 'done', 'failed')`),
    check(
      'ads_refunds_stripe_credit_note_id_len',
      sql`char_length(${t.stripeCreditNoteId}) <= 255`,
    ),
    check('ads_refunds_stripe_refund_id_len', sql`char_length(${t.stripeRefundId}) <= 255`),
    check('ads_refunds_error_code_len', sql`char_length(${t.errorCode}) <= 100`),
    index('ads_refunds_due_idx').on(t.tenantId, t.state, t.nextAt),
  ],
);

/**
 * The intake core (docs/design/part-40-core.md section 3, migrations 4000 to 4006): projects,
 * runs, what a source holds, the staged rows, and what became of them. No foreign keys: the
 * server keeps the rows together under the project's lock.
 */
export const intakeProjects = tenantSchema.table(
  'intake_projects',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    ownerUserId: uuid('owner_user_id').notNull(),
    sourceKind: text('source_kind').notNull(),
    connectionId: uuid('connection_id'),
    /** `{ source, params, objects, account }`, `account` `{ id, label }` or null. */
    sourceConfig: jsonb('source_config').notNull().default(sql`'{}'`),
    state: text('state').notNull().default('open'),
    options: jsonb('options').notNull().default(sql`'{}'`),
    plan: jsonb('plan'),
    planOpen: jsonb('plan_open').notNull().default(sql`'[]'`),
    planToAsk: jsonb('plan_to_ask').notNull().default(sql`'[]'`),
    /** The plan's version, which a save names; a tenant restore raises it (KR3-1). */
    version: integer('version').notNull().default(0),
    previewRunId: uuid('preview_run_id'),
    createdAt: at('created_at').notNull().defaultNow(),
    touchedAt: at('touched_at').notNull().defaultNow(),
    /** The columns of the plan a person should look at: `{ table, column, code }` each. */
    planChecks: jsonb('plan_checks').notNull().default(sql`'[]'`),
    /** What a person settled of the plan: `{ table, column, by, at }` each, `column` null: the table. */
    planSettled: jsonb('plan_settled').notNull().default(sql`'[]'`),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('intake_projects_name_check', sql`char_length(${t.name}) between 1 and 100`),
    check('intake_projects_source_kind_check', sql`${t.sourceKind} in ('files', 'connector')`),
    check('intake_projects_state_check', sql`${t.state} in ('open', 'closed', 'removing')`),
    index('intake_projects_owner_idx').on(t.tenantId, t.ownerUserId, t.touchedAt),
  ],
);

export const intakeRuns = tenantSchema.table(
  'intake_runs',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    projectId: uuid('project_id').notNull(),
    kind: text('kind').notNull(),
    state: text('state').notNull().default('queued'),
    phase: text('phase').notNull().default(''),
    /** `cursor`, `progress`, `counts`: ids, numbers, codes and names, never a value of a row. */
    cursor: jsonb('cursor').notNull().default(sql`'{}'`),
    progress: jsonb('progress').notNull().default(sql`'{}'`),
    cancelRequested: boolean('cancel_requested').notNull().default(false),
    plan: jsonb('plan'),
    planVersion: integer('plan_version'),
    setsOff: text('sets_off').array().notNull().default(sql`'{}'`),
    leaveOut: boolean('leave_out').notNull().default(false),
    counts: jsonb('counts').notNull().default(sql`'{}'`),
    errorCode: text('error_code'),
    batchImportId: uuid('batch_import_id'),
    undoesRunId: uuid('undoes_run_id'),
    undoneByRunId: uuid('undone_by_run_id'),
    createdAt: at('created_at').notNull().defaultNow(),
    startedAt: at('started_at'),
    progressAt: at('progress_at'),
    finishedAt: at('finished_at'),
    /** When the sweep last sent the run's event again; null once the run moves. */
    askedAt: at('asked_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'intake_runs_kind_check',
      sql`${t.kind} in ('collect', 'preview', 'load', 'changes', 'undo', 'extract', 'people', 'files', 'propose')`,
    ),
    check(
      'intake_runs_state_check',
      sql`${t.state} in ('queued', 'running', 'paused', 'done', 'failed', 'cancelled')`,
    ),
    check(
      'intake_runs_cursor_check',
      sql`jsonb_typeof(${t.cursor}) = 'object' and octet_length(${t.cursor}::text) <= 1048576`,
    ),
    check(
      'intake_runs_progress_check',
      sql`jsonb_typeof(${t.progress}) = 'object' and octet_length(${t.progress}::text) <= 1048576`,
    ),
    check(
      'intake_runs_sets_off_check',
      sql`${t.setsOff} <@ array['workflows', 'notifications', 'webhooks', 'integrations', 'ai']::text[]`,
    ),
    check('intake_runs_counts_check', sql`jsonb_typeof(${t.counts}) = 'object'`),
    check('intake_runs_error_code_check', sql`char_length(${t.errorCode}) <= 64`),
    index('intake_runs_project_idx').on(t.tenantId, t.projectId, t.createdAt),
    uniqueIndex('intake_runs_active_idx')
      .on(t.tenantId, t.projectId)
      .where(sql`${t.state} in ('queued', 'running', 'paused')`),
    uniqueIndex('intake_runs_batch_idx')
      .on(t.tenantId, t.batchImportId)
      .where(sql`${t.batchImportId} is not null`),
  ],
);

export const intakeSources = tenantSchema.table(
  'intake_sources',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    projectId: uuid('project_id').notNull(),
    fileId: uuid('file_id').notNull(),
    name: text('name').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    state: text('state').notNull().default('uploading'),
    errorCode: text('error_code'),
    notices: jsonb('notices').notNull().default(sql`'[]'`),
    askedScanAt: at('asked_scan_at'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'intake_sources_state_check',
      sql`${t.state} in ('uploading', 'uploaded', 'staged', 'failed')`,
    ),
    check(
      'intake_sources_notices_check',
      sql`case when jsonb_typeof(${t.notices}) = 'array' then jsonb_array_length(${t.notices}) <= 100 else false end`,
    ),
    index('intake_sources_project_idx').on(t.tenantId, t.projectId),
  ],
);

export const intakeObjects = tenantSchema.table(
  'intake_objects',
  {
    tenantId: uuid('tenant_id').notNull(),
    projectId: uuid('project_id').notNull(),
    objectNo: integer('object_no').notNull(),
    objectKey: text('object_key').notNull(),
    sourceId: uuid('source_id'),
    name: text('name').notNull(),
    columns: jsonb('columns').notNull(),
    signature: text('signature').notNull(),
    rows: integer('rows').notNull().default(0),
    profiles: jsonb('profiles').notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull().default(0),
    state: text('state').notNull(),
    level: integer('level'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.projectId, t.objectNo] }),
    check('intake_objects_object_no_check', sql`${t.objectNo} >= 1`),
    check('intake_objects_object_key_check', sql`char_length(${t.objectKey}) between 1 and 200`),
    check('intake_objects_state_check', sql`${t.state} in ('staging', 'ready', 'stale')`),
    uniqueIndex('intake_objects_key_idx').on(t.tenantId, t.projectId, t.objectKey),
  ],
);

export const intakeSourceInfo = tenantSchema.table(
  'intake_source_info',
  {
    tenantId: uuid('tenant_id').notNull(),
    projectId: uuid('project_id').notNull(),
    kind: text('kind').notNull(),
    object: text('object').notNull().default(''),
    seq: integer('seq').notNull(),
    items: jsonb('items').notNull(),
    runId: uuid('run_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.projectId, t.kind, t.object, t.seq] }),
    check(
      'intake_source_info_kind_check',
      sql`${t.kind} in ('fields', 'pipelines', 'users', 'files', 'deleted')`,
    ),
  ],
);

export const intakeRows = tenantSchema.table(
  'intake_rows',
  {
    tenantId: uuid('tenant_id').notNull(),
    projectId: uuid('project_id').notNull(),
    objectNo: integer('object_no').notNull(),
    rowNo: integer('row_no').notNull(),
    cells: jsonb('cells').notNull(),
    places: jsonb('places'),
    readId: text('read_id'),
    sourceChangedAt: at('source_changed_at'),
    sourceKey: text('source_key'),
    outcome: text('outcome'),
    reason: text('reason'),
    issues: jsonb('issues').notNull().default(sql`'[]'`),
    recordId: uuid('record_id'),
    result: text('result'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.projectId, t.objectNo, t.rowNo] }),
    check('intake_rows_row_no_check', sql`${t.rowNo} >= 1`),
    check('intake_rows_cells_check', sql`jsonb_typeof(${t.cells}) = 'array'`),
    check(
      'intake_rows_places_check',
      sql`${t.places} is null or jsonb_typeof(${t.places}) = 'array'`,
    ),
    check(
      'intake_rows_outcome_check',
      sql`${t.outcome} in ('create', 'update', 'unchanged', 'skip')`,
    ),
    check(
      'intake_rows_issues_check',
      sql`case when jsonb_typeof(${t.issues}) = 'array' then jsonb_array_length(${t.issues}) <= 20 else false end`,
    ),
    check('intake_rows_result_check', sql`${t.result} in ('created', 'updated', 'skipped')`),
    uniqueIndex('intake_rows_read_idx')
      .on(t.tenantId, t.projectId, t.objectNo, t.readId)
      .where(sql`${t.readId} is not null`),
    index('intake_rows_source_key_idx').on(t.tenantId, t.projectId, t.objectNo, t.sourceKey),
    index('intake_rows_open_idx')
      .on(t.tenantId, t.projectId, t.objectNo, t.rowNo)
      .where(sql`${t.result} is null and ${t.outcome} in ('create', 'update')`),
  ],
);

export const intakeKeys = tenantSchema.table(
  'intake_keys',
  {
    tenantId: uuid('tenant_id').notNull(),
    projectId: uuid('project_id').notNull(),
    objectNo: integer('object_no').notNull(),
    columnNo: integer('column_no').notNull(),
    keyHash: text('key_hash').notNull(),
    rowNo: integer('row_no').notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.tenantId, t.projectId, t.objectNo, t.columnNo, t.keyHash, t.rowNo],
    }),
  ],
);

export const intakeLinks = tenantSchema.table(
  'intake_links',
  {
    tenantId: uuid('tenant_id').notNull(),
    projectId: uuid('project_id').notNull(),
    sourceObject: text('source_object').notNull(),
    sourceKey: text('source_key').notNull(),
    typeId: uuid('type_id').notNull(),
    recordId: uuid('record_id').notNull(),
    recordVersion: integer('record_version').notNull(),
    contentHash: text('content_hash'),
    sourceOwner: text('source_owner'),
    sourceChangedAt: at('source_changed_at'),
    runId: uuid('run_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.projectId, t.sourceObject, t.sourceKey] }),
    check('intake_links_source_owner_check', sql`char_length(${t.sourceOwner}) <= 254`),
    index('intake_links_record_idx').on(t.tenantId, t.typeId, t.recordId),
  ],
);

export const intakeWrites = tenantSchema.table(
  'intake_writes',
  {
    tenantId: uuid('tenant_id').notNull(),
    commandId: uuid('command_id').notNull(),
    runId: uuid('run_id').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    importId: uuid('import_id'),
    line: integer('line'),
    objectNo: integer('object_no').notNull(),
    rowNo: integer('row_no').notNull(),
    /** 1 the row, 2 references to its own object, 3 owner or person field, 4 files. */
    pass: smallint('pass').notNull().default(1),
    typeId: uuid('type_id').notNull(),
    recordId: uuid('record_id').notNull(),
    sourceObject: text('source_object').notNull(),
    sourceKey: text('source_key').notNull(),
    state: text('state').notNull().default('handed'),
    action: text('action'),
    /** The version of the record this write made, null while there is none; no counter of a save. */
    writtenVersion: integer('written_version'),
    undoCommandId: uuid('undo_command_id'),
    keptReason: text('kept_reason'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.commandId] }),
    check('intake_writes_pass_check', sql`${t.pass} between 1 and 4`),
    check(
      'intake_writes_state_check',
      sql`${t.state} in ('open', 'handed', 'written', 'refused', 'undone', 'kept')`,
    ),
    check('intake_writes_action_check', sql`${t.action} in ('create', 'update')`),
    index('intake_writes_run_idx').on(t.tenantId, t.runId, t.seq),
    uniqueIndex('intake_writes_undo_idx')
      .on(t.tenantId, t.undoCommandId)
      .where(sql`${t.undoCommandId} is not null`),
    index('intake_writes_import_idx')
      .on(t.tenantId, t.importId)
      .where(sql`${t.importId} is not null`),
  ],
);

/** What the workspace lacks for a project's plan and what the person chose (TIMPC, migration 4010). */
export const intakeSetup = tenantSchema.table(
  'intake_setup',
  {
    tenantId: uuid('tenant_id').notNull(),
    projectId: uuid('project_id').notNull(),
    /** The lock of a save: a new id with every write; no `version`, which a restore would raise. */
    revision: uuid('revision').notNull(),
    state: text('state').notNull(),
    wishes: jsonb('wishes').notNull(),
    items: jsonb('items').notNull(),
    /** Keys of the items the person set. */
    chosen: jsonb('chosen').notNull().default(sql`'[]'`),
    /** `{ more, passedOver }`. */
    counts: jsonb('counts').notNull().default(sql`'{}'`),
    /** The `version` of the project the proposal was made for. */
    planVersion: integer('plan_version').notNull(),
    planBefore: jsonb('plan_before'),
    /** What the last settled round made: `{ item, objectId?, options?, look? }` each. */
    made: jsonb('made').notNull().default(sql`'[]'`),
    /** Versions of the configuration: before the last settled round, and found at settling. */
    baseVersion: integer('base_version'),
    publishedVersion: integer('published_version'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.projectId] }),
    check('intake_setup_state_check', sql`${t.state} in ('proposed', 'settled')`),
    check(
      'intake_setup_wishes_check',
      sql`jsonb_typeof(${t.wishes}) = 'object' and octet_length(${t.wishes}::text) <= 1048576`,
    ),
    check(
      'intake_setup_items_check',
      sql`case when jsonb_typeof(${t.items}) = 'array' then jsonb_array_length(${t.items}) <= 500 and octet_length(${t.items}::text) <= 2097152 else false end`,
    ),
    check('intake_setup_chosen_check', sql`jsonb_typeof(${t.chosen}) = 'array'`),
    check('intake_setup_counts_check', sql`jsonb_typeof(${t.counts}) = 'object'`),
    check(
      'intake_setup_made_check',
      sql`jsonb_typeof(${t.made}) = 'array' and octet_length(${t.made}::text) <= 2097152`,
    ),
  ],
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

/**
 * What a test, or staff without one, put into use in the tenant, and its undo (track TAB3,
 * migration 4322); no app role deletes a row.
 */
export const experimentApplies = tenantSchema.table(
  'experiment_applies',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    testId: uuid('test_id'),
    kind: text('kind').notNull(),
    subject: text('subject').notNull(),
    version: text('version').notNull(),
    before: jsonb('before').notNull(),
    after: jsonb('after').notNull(),
    by: text('by').notNull(),
    staffId: uuid('staff_id'),
    reason: text('reason').notNull(),
    at: at('at').notNull().defaultNow(),
    undoneAt: at('undone_at'),
    undoneBy: text('undone_by'),
    undoneStaffId: uuid('undone_staff_id'),
    undoRefusedAt: at('undo_refused_at'),
    undoCode: text('undo_code'),
    undoReason: text('undo_reason'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'experiment_applies_kind_check',
      sql`char_length(${t.kind}) <= 80 and ${t.kind} ~ '^[a-z][a-z0-9_.:]*$'`,
    ),
    check('experiment_applies_subject_len', sql`char_length(${t.subject}) between 1 and 200`),
    check('experiment_applies_version_len', sql`char_length(${t.version}) between 1 and 200`),
    check('experiment_applies_before_size', sql`octet_length(${t.before}::text) <= 65536`),
    check('experiment_applies_after_size', sql`octet_length(${t.after}::text) <= 65536`),
    check('experiment_applies_by_check', sql`${t.by} in ('ai', 'kind', 'staff', 'watch')`),
    check('experiment_applies_staff_check', sql`(${t.by} = 'staff') = (${t.staffId} is not null)`),
    check('experiment_applies_reason_len', sql`char_length(${t.reason}) between 1 and 500`),
    check(
      'experiment_applies_undone_check',
      sql`(${t.undoneAt} is null) = (${t.undoneBy} is null)`,
    ),
    check(
      'experiment_applies_undone_by_check',
      sql`${t.undoneBy} in ('ai', 'kind', 'staff', 'watch')`,
    ),
    check(
      'experiment_applies_undone_staff_check',
      sql`(${t.undoneBy} is not distinct from 'staff') = (${t.undoneStaffId} is not null)`,
    ),
    check(
      'experiment_applies_undo_code_check',
      sql`(${t.undoCode} is not null) = (${t.undoneAt} is not null or ${t.undoRefusedAt} is not null)`,
    ),
    check('experiment_applies_undo_code_len', sql`char_length(${t.undoCode}) between 1 and 80`),
    check(
      'experiment_applies_undo_reason_check',
      sql`${t.undoReason} is null or ${t.undoCode} is not null`,
    ),
    check(
      'experiment_applies_undo_reason_len',
      sql`char_length(${t.undoReason}) between 1 and 500`,
    ),
    check('experiment_applies_test_by_check', sql`${t.testId} is not null or ${t.by} = 'staff'`),
    check(
      'experiment_applies_test_version_check',
      sql`${t.testId} is null or ${t.version} in ('b', 'c', 'd')`,
    ),
    uniqueIndex('experiment_applies_test_idx')
      .on(t.tenantId, t.testId)
      .where(sql`${t.testId} is not null`),
    index('experiment_applies_subject_idx').on(t.tenantId, t.kind, t.subject, t.at.desc()),
  ],
);

/**
 * Tenant payments (track TWS9, 4531): what a tenant's customer pays through the tenant's own
 * connected account. The database holds the rules: `state` follows from the facts beside it
 * (23514), what was agreed never changes and a fact is set once (42501). Lock a row with
 * `for no key update` only.
 */
export const payments = tenantSchema.table(
  'payments',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    purpose: text('purpose').notNull(),
    referenceId: text('reference_id').notNull(),
    commandId: uuid('command_id').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    lines: jsonb('lines').notNull(),
    email: text('email'),
    automaticTax: boolean('automatic_tax').notNull(),
    successUrl: text('success_url').notNull(),
    cancelUrl: text('cancel_url').notNull(),
    accountId: text('account_id').notNull(),
    /** The SHA-256 of the token of its pay address in hex, never the token (4531). */
    payTokenHash: text('pay_token_hash').notNull(),
    payUntil: at('pay_until').notNull(),
    sessionId: text('session_id'),
    sessionUrl: text('session_url'),
    intentId: text('intent_id'),
    paidAt: at('paid_at'),
    expiredAt: at('expired_at'),
    /** The provider said that the money of a finished page comes later. */
    waitingAt: at('waiting_at'),
    /** What came in, in `receivedCurrency`; `paidAt` says whether it counts as paid. */
    receivedMinor: bigint('received_minor', { mode: 'number' }).notNull().default(0),
    receivedCurrency: text('received_currency'),
    refundedMinor: bigint('refunded_minor', { mode: 'number' }).notNull().default(0),
    /** The latest look showed a refund that is under way. */
    refundPending: boolean('refund_pending').notNull().default(false),
    /** How many refunds the list merged last had, and how many of them had failed (4531). */
    refundsListed: integer('refunds_listed').notNull().default(0),
    refundsFailed: integer('refunds_failed').notNull().default(0),
    /** When a list last had a new refund and money was given back; `refundedMinor` need not rise. */
    refundedAt: at('refunded_at'),
    dispute: text('dispute'),
    state: text('state').notNull(),
    alarmCode: text('alarm_code'),
    /** The beginning of the latest look whose facts were merged. */
    mergedLookAt: at('merged_look_at'),
    /** When a look was last tried; never compared with the beginning of one. */
    lookedAt: at('looked_at'),
    /** When the next look is due; null: none. */
    lookAt: at('look_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('payments_purpose_check', sql`${t.purpose} ~ '^[a-z][a-z0-9_.]{0,39}$'`),
    check(
      'payments_reference_id_check',
      sql`${t.referenceId} ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$'`,
    ),
    check('payments_amount_check', sql`${t.amountMinor} between 1 and 99999999`),
    check('payments_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('payments_lines_check', sql`jsonb_typeof(${t.lines}) = 'array'`),
    check('payments_email_len', sql`char_length(${t.email}) <= 320`),
    check('payments_success_url_len', sql`char_length(${t.successUrl}) <= 2000`),
    check('payments_cancel_url_len', sql`char_length(${t.cancelUrl}) <= 2000`),
    check(
      'payments_account_id_check',
      sql`char_length(${t.accountId}) between 1 and 100 and ${t.accountId} ~ '^[A-Za-z0-9_]+$'`,
    ),
    check('payments_pay_token_hash_check', sql`${t.payTokenHash} ~ '^[0-9a-f]{64}$'`),
    check('payments_session_id_len', sql`char_length(${t.sessionId}) between 1 and 255`),
    check('payments_intent_id_len', sql`char_length(${t.intentId}) between 1 and 255`),
    check('payments_received_check', sql`${t.receivedMinor} between 0 and 9007199254740991`),
    check(
      'payments_received_currency_check',
      sql`${t.receivedCurrency} ~ '^[A-Z]{3}$' and (${t.receivedCurrency} is null) = (${t.receivedMinor} = 0)`,
    ),
    check('payments_paid_check', sql`${t.paidAt} is null or ${t.receivedMinor} > 0`),
    check('payments_refunded_check', sql`${t.refundedMinor} between 0 and ${t.receivedMinor}`),
    check('payments_refunds_listed_check', sql`${t.refundsListed} >= 0`),
    check(
      'payments_refunds_failed_check',
      sql`${t.refundsFailed} between 0 and ${t.refundsListed}`,
    ),
    check('payments_dispute_check', sql`${t.dispute} in ('open', 'won', 'lost')`),
    check('payments_alarm_code_len', sql`char_length(${t.alarmCode}) <= 64`),
    check(
      'payments_state_check',
      sql`${t.state} = case
        when ${t.receivedMinor} > 0 then
          case
            when ${t.refundedMinor} >= ${t.receivedMinor} then 'refunded'
            when ${t.paidAt} is null then 'differs'
            when ${t.refundedMinor} > 0 then 'partly_refunded'
            else 'paid'
          end
        when ${t.expiredAt} is not null then 'expired'
        when ${t.waitingAt} is not null then 'waiting'
        else 'started'
      end`,
    ),
    uniqueIndex('payments_command_idx').on(t.tenantId, t.commandId),
    uniqueIndex('payments_pay_token_idx').on(t.tenantId, t.payTokenHash),
    uniqueIndex('payments_session_idx')
      .on(t.tenantId, t.sessionId)
      .where(sql`${t.sessionId} is not null`),
    uniqueIndex('payments_intent_idx')
      .on(t.tenantId, t.intentId)
      .where(sql`${t.intentId} is not null`),
    index('payments_look_idx')
      .on(t.tenantId, t.lookAt)
      .where(sql`${t.state} in ('started', 'waiting')`),
    index('payments_reference_idx').on(t.tenantId, t.purpose, t.referenceId),
    index('payments_opened_idx').on(t.tenantId, t.createdAt).where(sql`${t.sessionId} is not null`),
    index('payments_refund_pending_idx').on(t.tenantId, t.id).where(sql`${t.refundPending}`),
    index('payments_refunded_idx')
      .on(t.tenantId, t.refundedAt)
      .where(sql`${t.refundedAt} is not null`),
  ],
);

/** The provider's events worked off for a payment (4532): one row per event id, no payload. */
export const paymentEvents = tenantSchema.table(
  'payment_events',
  {
    tenantId: uuid('tenant_id').notNull(),
    eventId: text('event_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    type: text('type').notNull(),
    outcome: text('outcome').notNull(),
    at: at('at').notNull().defaultNow(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.eventId] }),
    check('payment_events_event_id_len', sql`char_length(${t.eventId}) between 1 and 255`),
    check('payment_events_type_len', sql`char_length(${t.type}) between 1 and 255`),
    check(
      'payment_events_outcome_check',
      sql`${t.outcome} in ('changed', 'no_change', 'mismatch')`,
    ),
    foreignKey({
      name: 'payment_events_tenant_id_payment_id_fkey',
      columns: [t.tenantId, t.paymentId],
      foreignColumns: [payments.tenantId, payments.id],
    }),
    index('payment_events_payment_idx').on(t.tenantId, t.paymentId, t.at),
  ],
);

/**
 * Our own refunds of a payment (4533): `asked`, then `done` or `failed`. One made by hand at the
 * provider has no row and counts through `refundedMinor` of its payment. The database refuses
 * (42501) one above what is left of what came in.
 */
export const paymentRefunds = tenantSchema.table(
  'payment_refunds',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    commandId: uuid('command_id').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    state: text('state').notNull(),
    errorCode: text('error_code'),
    providerRefundId: text('provider_refund_id'),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('payment_refunds_amount_check', sql`${t.amountMinor} > 0`),
    check('payment_refunds_state_check', sql`${t.state} in ('asked', 'done', 'failed')`),
    check(
      'payment_refunds_done_check',
      sql`${t.state} <> 'done' or ${t.providerRefundId} is not null`,
    ),
    check(
      'payment_refunds_provider_refund_id_len',
      sql`char_length(${t.providerRefundId}) between 1 and 255`,
    ),
    check('payment_refunds_error_code_len', sql`char_length(${t.errorCode}) <= 200`),
    foreignKey({
      name: 'payment_refunds_tenant_id_payment_id_fkey',
      columns: [t.tenantId, t.paymentId],
      foreignColumns: [payments.tenantId, payments.id],
    }),
    uniqueIndex('payment_refunds_command_idx').on(t.tenantId, t.commandId),
    uniqueIndex('payment_refunds_provider_idx')
      .on(t.tenantId, t.providerRefundId)
      .where(sql`${t.providerRefundId} is not null`),
    index('payment_refunds_payment_idx').on(t.tenantId, t.paymentId),
    index('payment_refunds_changed_idx').on(t.tenantId, t.updatedAt),
    index('payment_refunds_asked_idx').on(t.tenantId, t.updatedAt).where(sql`${t.state} = 'asked'`),
  ],
);

export const countryPackEntities = tenantSchema.table(
  'country_pack_entities',
  {
    tenantId: uuid('tenant_id').notNull(),
    legalEntityId: uuid('legal_entity_id').notNull(),
    packId: text('pack_id').notNull(),
    packVersion: text('pack_version').notNull(),
    parts: jsonb('parts').notNull().default(sql`'{}'::jsonb`),
    appliedAt: at('applied_at').notNull().defaultNow(),
    appliedBy: uuid('applied_by'),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.legalEntityId] }),
    check('country_pack_entities_pack_id_check', sql`${t.packId} ~ '^[a-z]{2}$'`),
    check('country_pack_entities_parts_check', sql`jsonb_typeof(${t.parts}) = 'object'`),
  ],
);

export const taxEntitySettings = tenantSchema.table(
  'tax_entity_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    legalEntityId: uuid('legal_entity_id').notNull(),
    packId: text('pack_id').notNull(),
    offeredCodes: text('offered_codes').array(),
    defaultSalesCode: text('default_sales_code'),
    defaultPurchaseCode: text('default_purchase_code'),
    exemptionOptions: text('exemption_options').array().notNull().default(sql`'{}'::text[]`),
    knownCodes: text('known_codes').array().notNull().default(sql`'{}'::text[]`),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.legalEntityId] }),
    check('tax_entity_settings_pack_id_check', sql`${t.packId} ~ '^[a-z]{2}$'`),
  ],
);

export const taxRegistrations = tenantSchema.table(
  'tax_registrations',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    legalEntityId: uuid('legal_entity_id').notNull(),
    country: text('country').notNull(),
    region: text('region'),
    scheme: text('scheme').notNull(),
    vatNumber: text('vat_number').notNull().default(''),
    validFrom: date('valid_from').notNull(),
    validTo: date('valid_to'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('tax_registrations_country_check', sql`${t.country} ~ '^[A-Z]{2}$'`),
    check('tax_registrations_region_check', sql`${t.region} is null or ${t.region} ~ '^[A-Z]{2}$'`),
    check('tax_registrations_scheme_check', sql`${t.scheme} in ('vat', 'oss', 'us_sales_tax')`),
    check(
      'tax_registrations_region_scheme_check',
      sql`(${t.scheme} = 'us_sales_tax') = (${t.region} is not null)`,
    ),
    uniqueIndex('tax_registrations_key').on(
      t.tenantId,
      t.legalEntityId,
      t.country,
      sql`coalesce(${t.region}, '')`,
      t.scheme,
    ),
  ],
);

export const taxVatChecks = tenantSchema.table(
  'tax_vat_checks',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    country: text('country').notNull(),
    number: text('number').notNull(),
    status: text('status').notNull(),
    name: text('name').notNull().default(''),
    address: text('address').notNull().default(''),
    requestIdentifier: text('request_identifier').notNull().default(''),
    requester: text('requester').notNull().default(''),
    source: text('source').notNull(),
    checkedAt: at('checked_at').notNull(),
    checkedBy: uuid('checked_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('tax_vat_checks_status_check', sql`${t.status} in ('valid', 'invalid')`),
    check('tax_vat_checks_source_check', sql`${t.source} in ('vies', 'fixture')`),
    index('tax_vat_checks_number_idx').on(t.tenantId, t.country, t.number, t.checkedAt.desc()),
  ],
);

// Tests with real visitors, companies or cases (track TAB1, migration 4301, docs/design/part-43.md):
// the tests about the tenant's own things; schema `platform` has the same three tables. The database
// refuses a change of what is tested after the start.
export const experiments = tenantSchema.table(
  'experiments',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    key: text('key'),
    kind: text('kind').notNull(),
    subject: text('subject').notNull(),
    name: text('name').notNull(),
    delivery: text('delivery').notNull(),
    watchedBy: text('watched_by').notNull(),
    state: text('state').notNull(),
    versions: jsonb('versions').notNull(),
    stages: jsonb('stages').notNull(),
    goals: jsonb('goals').notNull(),
    forecast: jsonb('forecast'),
    minDays: integer('min_days').notNull(),
    maxDays: integer('max_days').notNull(),
    limitsRev: integer('limits_rev'),
    waived: text('waived').array().notNull().default(sql`'{}'::text[]`),
    waivedBy: uuid('waived_by'),
    waivedRev: integer('waived_rev'),
    winner: text('winner'),
    outcome: text('outcome'),
    outcomeCode: text('outcome_code'),
    origin: text('origin').notNull(),
    staffId: uuid('staff_id'),
    startedAt: at('started_at'),
    intakeUntil: at('intake_until'),
    watchFrom: at('watch_from'),
    watchedUntil: at('watched_until'),
    endedAt: at('ended_at'),
    rev: integer('rev').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    /** The code of the limit for which the watched winner goes back (track TAB3). */
    returnWanted: text('return_wanted'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    unique('experiments_key_key').on(t.tenantId, t.key),
    uniqueIndex('experiments_open_idx')
      .on(t.tenantId, t.kind, t.subject)
      .where(sql`${t.state} in ('running', 'waits', 'watching')`),
    index('experiments_list_idx').on(t.tenantId, t.createdAt.desc(), t.id.desc()),
    index('experiments_ended_idx').on(t.tenantId, t.endedAt).where(sql`${t.endedAt} is not null`),
    check('experiments_key_len', sql`char_length(${t.key}) <= 120`),
    check('experiments_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_.:]*$'`),
    check('experiments_kind_len', sql`char_length(${t.kind}) <= 80`),
    check('experiments_subject_len', sql`char_length(${t.subject}) between 1 and 200`),
    check('experiments_name_len', sql`char_length(${t.name}) between 1 and 200`),
    check('experiments_delivery_check', sql`${t.delivery} in ('drawn', 'outside')`),
    check('experiments_watched_by_check', sql`${t.watchedBy} in ('engine', 'kind')`),
    check(
      'experiments_state_check',
      sql`${t.state} in ('draft', 'running', 'waits', 'watching', 'ended')`,
    ),
    check(
      'experiments_versions_check',
      sql`case jsonb_typeof(${t.versions}) when 'array' then jsonb_array_length(${t.versions}) between 2 and 4 and not jsonb_path_exists(${t.versions}, 'strict $[*] ? (@.type() != "object")') else false end`,
    ),
    check(
      'experiments_stages_check',
      sql`case jsonb_typeof(${t.stages}) when 'array' then jsonb_array_length(${t.stages}) >= 1 and not jsonb_path_exists(${t.stages}, 'strict $[*] ? (@.type() != "object")') else false end`,
    ),
    check(
      'experiments_goals_check',
      sql`case jsonb_typeof(${t.goals}) when 'array' then jsonb_array_length(${t.goals}) between 1 and 4 and not jsonb_path_exists(${t.goals}, 'strict $[*] ? (@.type() != "object")') else false end`,
    ),
    check('experiments_days_check', sql`${t.minDays} >= 1 and ${t.maxDays} >= ${t.minDays}`),
    check('experiments_waived_len', sql`octet_length(${t.waived}::text) <= 4096`),
    check('experiments_winner_check', sql`${t.winner} in ('a', 'b', 'c', 'd')`),
    check(
      'experiments_outcome_check',
      sql`${t.outcome} in ('applied', 'returned', 'no_better', 'no_difference', 'undecided', 'broken', 'declined', 'stopped')`,
    ),
    check('experiments_outcome_code_len', sql`char_length(${t.outcomeCode}) <= 80`),
    check('experiments_origin_check', sql`${t.origin} in ('ai', 'staff', 'kind')`),
    check('experiments_draft_check', sql`(${t.state} = 'draft') = (${t.startedAt} is null)`),
    check('experiments_intake_check', sql`(${t.intakeUntil} is null) = (${t.startedAt} is null)`),
    check('experiments_ended_at_check', sql`(${t.state} = 'ended') = (${t.endedAt} is not null)`),
    check(
      'experiments_ended_outcome_check',
      sql`(${t.state} = 'ended') = (${t.outcome} is not null)`,
    ),
    check('experiments_return_wanted_len', sql`char_length(${t.returnWanted}) between 1 and 80`),
  ],
);

/** Who keeps which version of a test. */
export const experimentUnits = tenantSchema.table(
  'experiment_units',
  {
    tenantId: uuid('tenant_id').notNull(),
    testId: uuid('test_id').notNull(),
    unit: text('unit').notNull(),
    version: text('version').notNull(),
    stage: integer('stage').notNull(),
    share: integer('share').notNull(),
    counted: boolean('counted').notNull().default(true),
    seenAt: at('seen_at').notNull(),
    goalsDone: integer('goals_done').notNull().default(0),
    dueAt: at('due_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.testId, t.unit] }),
    index('experiment_units_due_idx')
      .on(t.tenantId, t.testId, t.dueAt)
      .where(sql`${t.dueAt} is not null`),
    check('experiment_units_unit_len', sql`char_length(${t.unit}) between 1 and 120`),
    check('experiment_units_version_check', sql`${t.version} in ('a', 'b', 'c', 'd')`),
    check('experiment_units_stage_check', sql`${t.stage} >= 1`),
    check('experiment_units_share_check', sql`${t.share} between 0 and 10000`),
    check('experiment_units_goals_done_check', sql`${t.goalsDone} >= 0`),
  ],
);

/** What happened to a test: rows are only added, the database refuses a change. */
export const experimentEvents = tenantSchema.table(
  'experiment_events',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    testId: uuid('test_id').notNull(),
    event: text('event').notNull(),
    detail: jsonb('detail').notNull().default({}),
    origin: text('origin').notNull(),
    staffId: uuid('staff_id'),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    index('experiment_events_test_idx').on(t.tenantId, t.testId, t.at, t.id),
    check('experiment_events_event_check', sql`${t.event} ~ '^[a-z_]+$'`),
    check('experiment_events_event_len', sql`char_length(${t.event}) <= 40`),
    check('experiment_events_detail_check', sql`jsonb_typeof(${t.detail}) = 'object'`),
    check('experiment_events_detail_len', sql`octet_length(${t.detail}::text) <= 4096`),
    check('experiment_events_origin_check', sql`${t.origin} in ('ai', 'staff', 'kind', 'watch')`),
  ],
);

/**
 * One turn of the assistant (migration 4610, docs/design/part-46.md section 3): a message of
 * `userId` and what was done about it, worked on by the call that holds the lease, kept for one
 * day. `calls` never holds a result; `parts` holds no text of the answer and `grounds` ids only.
 * `erp_admin` has no right on it and no export of a tenant holds it.
 */
export const assistantTurns = tenantSchema.table(
  'assistant_turns',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    conversationId: uuid('conversation_id'),
    state: text('state').notNull(),
    code: text('code'),
    text: text('text').notNull(),
    files: uuid('files').array().notNull().default(sql`'{}'::uuid[]`),
    typed: jsonb('typed'),
    place: jsonb('place'),
    calls: jsonb('calls').notNull().default([]),
    parts: jsonb('parts').notNull().default([]),
    permit: jsonb('permit'),
    yesProposalId: uuid('yes_proposal_id'),
    yesStatementHash: text('yes_statement_hash'),
    grounds: jsonb('grounds').notNull().default({}),
    groundsOverflow: boolean('grounds_overflow').notNull().default(false),
    steps: integer('steps').notNull().default(0),
    toolCalls: integer('tool_calls').notNull().default(0),
    saves: integer('saves').notNull().default(0),
    tokens: integer('tokens').notNull().default(0),
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' }).notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    cutSteps: integer('cut_steps').notNull().default(0),
    accessDigest: text('access_digest').notNull(),
    leaseId: uuid('lease_id'),
    leaseUntil: at('lease_until'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'assistant_turns_state_check',
      sql`${t.state} in ('working', 'done', 'stopped', 'cancelled', 'failed')`,
    ),
    check('assistant_turns_code_len', sql`char_length(${t.code}) <= 64`),
    check(
      'assistant_turns_code_check',
      sql`${t.state} <> 'working' or ${t.code} is null or ${t.code} = 'declined'`,
    ),
    check('assistant_turns_text_len', sql`char_length(${t.text}) <= 8000`),
    check('assistant_turns_files_max', sql`cardinality(${t.files}) <= 5`),
    check('assistant_turns_typed_check', sql`jsonb_typeof(${t.typed}) = 'array'`),
    check(
      'assistant_turns_typed_max',
      sql`jsonb_array_length(jsonb_path_query_array(${t.typed}, '$[*]')) <= 200`,
    ),
    check('assistant_turns_typed_size', sql`octet_length(${t.typed}::text) <= 16384`),
    check('assistant_turns_place_check', sql`jsonb_typeof(${t.place}) = 'object'`),
    check('assistant_turns_place_size', sql`octet_length(${t.place}::text) <= 1024`),
    check('assistant_turns_calls_check', sql`jsonb_typeof(${t.calls}) = 'array'`),
    check('assistant_turns_calls_size', sql`octet_length(${t.calls}::text) <= 262144`),
    check('assistant_turns_parts_check', sql`jsonb_typeof(${t.parts}) = 'array'`),
    check('assistant_turns_parts_size', sql`octet_length(${t.parts}::text) <= 262144`),
    check(
      'assistant_turns_parts_text',
      sql`not jsonb_path_exists(${t.parts}, '$[*] ? (@.kind == "text")')`,
    ),
    check('assistant_turns_permit_check', sql`jsonb_typeof(${t.permit}) = 'object'`),
    check('assistant_turns_permit_size', sql`octet_length(${t.permit}::text) <= 32768`),
    check(
      'assistant_turns_yes_pair',
      sql`(${t.yesStatementHash} is null) = (${t.yesProposalId} is null)`,
    ),
    check(
      'assistant_turns_yes_statement_hash_check',
      sql`${t.yesStatementHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check('assistant_turns_grounds_check', sql`jsonb_typeof(${t.grounds}) = 'object'`),
    check('assistant_turns_grounds_size', sql`octet_length(${t.grounds}::text) <= 65536`),
    check(
      'assistant_turns_grounds_max',
      sql`jsonb_array_length(jsonb_path_query_array(${t.grounds}, '$.*[*]')) <= 200`,
    ),
    check(
      'assistant_turns_grounds_values',
      sql`not jsonb_path_exists(${t.grounds}, 'strict $.* ? (@.type() != "array")')`,
    ),
    check('assistant_turns_access_digest_check', sql`${t.accessDigest} ~ '^[0-9a-f]{64}$'`),
    check(
      'assistant_turns_counts_check',
      sql`least(${t.steps}, ${t.toolCalls}, ${t.saves}, ${t.tokens}, ${t.costMicroUsd}, ${t.attempts}, ${t.cutSteps}) >= 0`,
    ),
    check('assistant_turns_lease_check', sql`(${t.leaseId} is null) = (${t.leaseUntil} is null)`),
    check('assistant_turns_expires_max', sql`${t.expiresAt} - ${t.createdAt} <= interval '2 days'`),
    index('assistant_turns_user_idx').on(t.tenantId, t.userId, t.createdAt.desc()),
    index('assistant_turns_expires_idx').on(t.tenantId, t.expiresAt),
  ],
);

/** What the server read from a file given to the assistant, kept for one day (TAS9). */
export const assistantFiles = tenantSchema.table(
  'assistant_files',
  {
    tenantId: uuid('tenant_id').notNull(),
    fileId: uuid('file_id').notNull(),
    userId: uuid('user_id').notNull(),
    kind: text('kind').notNull(),
    state: text('state').notNull().default('waiting'),
    code: text('code'),
    sha256: text('sha256'),
    pages: integer('pages'),
    // One entry `[page, text]` per line; the line number is the index + 1.
    lines: jsonb('lines'),
    notices: jsonb('notices').notNull().default([]),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.fileId] }),
    check(
      'assistant_files_kind_check',
      sql`${t.kind} in ('picture', 'text', 'table', 'document', 'other')`,
    ),
    check('assistant_files_state_check', sql`${t.state} in ('waiting', 'ready', 'unreadable')`),
    check('assistant_files_code_len', sql`char_length(${t.code}) <= 64`),
    check('assistant_files_code_check', sql`(${t.code} is not null) = (${t.state} = 'unreadable')`),
    check('assistant_files_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('assistant_files_pages_check', sql`${t.pages} >= 0`),
    check('assistant_files_lines_check', sql`jsonb_typeof(${t.lines}) = 'array'`),
    check('assistant_files_lines_size', sql`octet_length(${t.lines}::text) <= 2000000`),
    check('assistant_files_notices_check', sql`jsonb_typeof(${t.notices}) = 'array'`),
    check('assistant_files_notices_size', sql`octet_length(${t.notices}::text) <= 2000`),
    index('assistant_files_expires_idx').on(t.tenantId, t.expiresAt),
    index('assistant_files_user_idx').on(t.tenantId, t.userId, t.expiresAt),
  ],
);

// Sign-in by company (track T12E, docs/design/part-12.md 3.2; migration 1210). `signin_policy`
// itself is not described here; its two new columns (`sso_required`, `break_glass_user_id`) are
// read and written by SQL in T12ES05 onward.

/** A domain the company claims, proven by a token in its DNS. */
export const ssoDomains = tenantSchema.table(
  'sso_domains',
  {
    tenantId: uuid('tenant_id').notNull(),
    domain: text('domain').notNull(),
    token: text('token').notNull(),
    verifiedAt: at('verified_at'),
    lastCheckedAt: at('last_checked_at'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.domain] })],
);

/** One identity provider connection; `oidcClientSecret` is a sealed box of the secret box. */
export const ssoConnections = tenantSchema.table(
  'sso_connections',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    protocol: text('protocol').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('draft'),
    oidcIssuer: text('oidc_issuer'),
    oidcClientId: text('oidc_client_id'),
    oidcClientSecret: jsonb('oidc_client_secret'),
    oidcCompanyOnly: boolean('oidc_company_only').notNull().default(false),
    samlEntityId: text('saml_entity_id'),
    samlSsoUrl: text('saml_sso_url'),
    samlCertificates: text('saml_certificates').array(),
    claimMap: jsonb('claim_map').notNull().default({}),
    jit: boolean('jit').notNull().default(true),
    defaultRoleIds: uuid('default_role_ids').array().notNull().default(sql`'{}'::uuid[]`),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('sso_connections_protocol_check', sql`${t.protocol} in ('oidc', 'saml')`),
    check('sso_connections_status_check', sql`${t.status} in ('draft', 'active', 'disabled')`),
  ],
);

/** The link between a person of the tenant and a subject of a connection. */
export const ssoIdentities = tenantSchema.table(
  'sso_identities',
  {
    tenantId: uuid('tenant_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    subject: text('subject').notNull(),
    userId: uuid('user_id').notNull(),
    email: text('email').notNull(),
    linkedAt: at('linked_at').notNull().defaultNow(),
    lastSignInAt: at('last_sign_in_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.connectionId, t.subject] }),
    index('sso_identities_user_idx').on(t.tenantId, t.userId),
  ],
);

/** A one-time code that proves the owner of an existing account before a subject is linked. */
export const ssoLinkCodes = tenantSchema.table(
  'sso_link_codes',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    subject: text('subject').notNull(),
    userId: uuid('user_id').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.id] })],
);

/** Assertion ids already seen, kept until they expire (replay protection). */
export const ssoReplay = tenantSchema.table(
  'sso_replay',
  {
    tenantId: uuid('tenant_id').notNull(),
    assertionId: text('assertion_id').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.assertionId] })],
);

/** A bearer token of the directory feed; only its hash is stored. */
export const scimTokens = tenantSchema.table(
  'scim_tokens',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    lastUsedAt: at('last_used_at'),
    revokedAt: at('revoked_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    uniqueIndex('scim_tokens_hash_key').on(t.tenantId, t.tokenHash),
  ],
);

/** The tenant's copy of a person the directory feeds; `deletedAt` marks a tombstone. */
export const directoryUsers = tenantSchema.table(
  'directory_users',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    externalId: text('external_id'),
    userName: text('user_name').notNull(),
    active: boolean('active').notNull().default(true),
    givenName: text('given_name'),
    familyName: text('family_name'),
    displayName: text('display_name'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    deletedAt: at('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    uniqueIndex('directory_users_user_key').on(t.tenantId, t.userId),
    index('directory_users_user_name_idx').on(t.tenantId, t.userName),
  ],
);

export const directoryGroups = tenantSchema.table(
  'directory_groups',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    externalId: text('external_id'),
    displayName: text('display_name').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.id] })],
);

export const directoryGroupMembers = tenantSchema.table(
  'directory_group_members',
  {
    tenantId: uuid('tenant_id').notNull(),
    groupId: uuid('group_id').notNull(),
    directoryUserId: uuid('directory_user_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.groupId, t.directoryUserId] })],
);

/** What a directory group gives its members: a role, an org unit or a user group. */
export const directoryGroupMap = tenantSchema.table(
  'directory_group_map',
  {
    tenantId: uuid('tenant_id').notNull(),
    groupId: uuid('group_id').notNull(),
    targetKind: text('target_kind').notNull(),
    targetId: uuid('target_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.groupId, t.targetKind, t.targetId] }),
    check(
      'directory_group_map_target_kind_check',
      sql`${t.targetKind} in ('role', 'org_unit', 'user_group')`,
    ),
  ],
);

/**
 * Where a workspace sends its events (docs/design/part-09.md §3.2, 0930_webhooks). `secretBox`
 * holds the signing secrets sealed; `urlSince` is when `url` last changed.
 */
export const webhookEndpoints = tenantSchema.table(
  'webhook_endpoints',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    host: text('host').notNull(),
    events: text('events').array().notNull(),
    typeIds: uuid('type_ids').array(),
    roleId: uuid('role_id').notNull(),
    secretBox: jsonb('secret_box').notNull(),
    previousUntil: at('previous_until'),
    status: text('status').notNull().default('active'),
    pausedReason: text('paused_reason'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    version: integer('version').notNull().default(1),
    urlSince: at('url_since').notNull().defaultNow(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('webhook_endpoints_name_length', sql`char_length(${t.name}) between 1 and 100`),
    check(
      'webhook_endpoints_url_check',
      sql`${t.url} ~ '^https://' and char_length(${t.url}) <= 2000`,
    ),
    check('webhook_endpoints_events_count', sql`cardinality(${t.events}) between 1 and 20`),
    check('webhook_endpoints_status_check', sql`${t.status} in ('active', 'paused', 'disabled')`),
    check(
      'webhook_endpoints_paused_reason_check',
      sql`${t.pausedReason} in ('failing', 'role_gone')`,
    ),
    index('webhook_endpoints_active_idx').on(t.tenantId).where(sql`${t.status} = 'active'`),
  ],
);

/** One row per event and endpoint (docs/design/part-09.md §3.2, 0930_webhooks, 0931). */
export const webhookDeliveries = tenantSchema.table(
  'webhook_deliveries',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    endpointId: uuid('endpoint_id').notNull(),
    eventId: uuid('event_id').notNull(),
    topic: text('topic').notNull(),
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    status: text('status').notNull().default('queued'),
    attempts: smallint('attempts').notNull().default(0),
    nextAt: at('next_at'),
    outboxId: uuid('outbox_id'),
    lastStatus: integer('last_status'),
    lastCode: text('last_code'),
    lastMs: integer('last_ms'),
    payloadBytes: integer('payload_bytes'),
    createdAt: at('created_at').notNull().defaultNow(),
    finishedAt: at('finished_at'),
    deliveredAt: at('delivered_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check(
      'webhook_deliveries_status_check',
      sql`${t.status} in ('queued', 'held', 'delivered', 'failed', 'skipped', 'expired')`,
    ),
    check('webhook_deliveries_attempts_check', sql`${t.attempts} <= 7`),
    uniqueIndex('webhook_deliveries_once_idx').on(t.tenantId, t.endpointId, t.eventId),
    index('webhook_deliveries_list_idx').on(t.tenantId, t.endpointId, t.createdAt.desc(), t.id),
    index('webhook_deliveries_age_idx').on(t.tenantId, t.createdAt),
    index('webhook_deliveries_record_idx')
      .on(t.tenantId, t.endpointId, t.recordId)
      .where(sql`${t.deliveredAt} is not null`),
    index('webhook_deliveries_due_idx')
      .on(t.tenantId, t.nextAt, t.id)
      .where(sql`${t.status} = 'queued'`),
  ],
);

const totalsKey = sql`tenant.totals_key(k1, k2, k3, k4)`;
const totalsDim = (name: string) => jsonb(name).notNull().default(sql`'null'`);

// Stored totals (track TS9B, migration 3200; docs/design/part-32.md 3.1): the definitions and their
// state, the totals, and the record versions they counted. Rows and members are derived copies of
// record data.
export const totalsRollups = tenantSchema.table(
  'totals_rollups',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    typeId: uuid('type_id').notNull(),
    dateField: text('date_field'),
    grain: text('grain').notNull(),
    dims: text('dims').array().notNull().default(sql`'{}'::text[]`),
    measures: text('measures').array().notNull().default(sql`'{}'::text[]`),
    defHash: text('def_hash').notNull(),
    source: text('source').notNull(),
    state: text('state').notNull().default('building'),
    reason: text('reason'),
    epoch: integer('epoch').notNull().default(1),
    cursorTxid: bigint('cursor_txid', { mode: 'bigint' }).notNull(),
    syncedAt: at('synced_at'),
    backfillAfter: uuid('backfill_after'),
    rowCount: bigint('row_count', { mode: 'number' }).notNull().default(0),
    memberCount: bigint('member_count', { mode: 'number' }).notNull().default(0),
    unneededSince: at('unneeded_since'),
    checkedAt: at('checked_at'),
    checkAfter: uuid('check_after'),
    checkBucket: at('check_bucket'),
    checkKh: bytea('check_kh'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    uniqueIndex('totals_rollups_active_idx')
      .on(t.tenantId, t.typeId, t.defHash)
      .where(sql`${t.state} in ('building', 'live')`),
    check('totals_rollups_grain_check', sql`${t.grain} in ('day', 'hour', 'none')`),
    check('totals_rollups_date_check', sql`(${t.grain} = 'none') = (${t.dateField} is null)`),
    check('totals_rollups_dims_check', sql`cardinality(${t.dims}) <= 4`),
    check('totals_rollups_measures_check', sql`cardinality(${t.measures}) <= 10`),
    check('totals_rollups_source_check', sql`${t.source} in ('plan', 'staff')`),
    check(
      'totals_rollups_state_check',
      sql`${t.state} in ('building', 'live', 'disabled', 'failed')`,
    ),
  ],
);

export const totalsRollupRows = tenantSchema.table(
  'totals_rollup_rows',
  {
    tenantId: uuid('tenant_id').notNull(),
    rollupId: uuid('rollup_id').notNull(),
    bucket: at('bucket').notNull(),
    k1: totalsDim('k1'),
    k2: totalsDim('k2'),
    k3: totalsDim('k3'),
    k4: totalsDim('k4'),
    kh: bytea('kh').notNull().generatedAlwaysAs(totalsKey),
    n: bigint('n', { mode: 'number' }).notNull(),
    v: jsonb('v').notNull().default(sql`'{}'`),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.rollupId, t.bucket, t.kh] })],
);

export const totalsRollupMembers = tenantSchema.table(
  'totals_rollup_members',
  {
    tenantId: uuid('tenant_id').notNull(),
    rollupId: uuid('rollup_id').notNull(),
    recordId: uuid('record_id').notNull(),
    version: integer('version').notNull(),
    bucket: at('bucket').notNull(),
    k1: totalsDim('k1'),
    k2: totalsDim('k2'),
    k3: totalsDim('k3'),
    k4: totalsDim('k4'),
    kh: bytea('kh').notNull().generatedAlwaysAs(totalsKey),
    v: jsonb('v').notNull().default(sql`'{}'`),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.rollupId, t.recordId] }),
    index('totals_rollup_members_key_idx').on(t.tenantId, t.rollupId, t.bucket, t.kh),
  ],
);

// The closed periods of each legal entity (part 15, migration 1511_period_locks); the guards of
// posted documents read them.
export const periodLocks = tenantSchema.table(
  'period_locks',
  {
    tenantId: uuid('tenant_id').notNull(),
    legalEntityId: uuid('legal_entity_id').notNull(),
    area: text('area').notNull(),
    lockedThrough: date('locked_through').notNull(),
    reason: text('reason').notNull().default(''),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.legalEntityId, t.area] }),
    check('period_locks_area_check', sql`${t.area} ~ '^[a-z][a-z_]{0,19}$'`),
    check('period_locks_reason_length', sql`char_length(${t.reason}) <= 500`),
    check('period_locks_version_check', sql`${t.version} >= 1`),
  ],
);

const taxRate = customType<{ data: string; driverData: string }>({
  dataType: () => 'numeric(7,4)',
});

// Invoices, their lines and their tax rows (part 15, migration 1512_invoicing_tables), and the
// stored files of posted documents (1513_document_renders). Triggers guard the first three: a
// posted invoice, its lines and its tax rows never change, but for the operational columns.
export const rtInvoice = tenantSchema.table(
  'rt_invoice',
  {
    ...systemColumns,
    kind: text('kind').notNull().default('invoice'),
    status: text('status').notNull().default('draft'),
    number: text('number'),
    legalEntityId: uuid('legal_entity_id'),
    customerId: uuid('customer_id'),
    creditsId: uuid('credits_id'),
    issueDate: date('issue_date'),
    deliveryDate: date('delivery_date'),
    dueDate: date('due_date'),
    currency: text('currency'),
    buyerReference: text('buyer_reference'),
    orderReference: text('order_reference'),
    note: text('note'),
    buyerName: text('buyer_name'),
    buyerVatNumber: text('buyer_vat_number'),
    buyerRegistrationNumber: text('buyer_registration_number'),
    buyerCountry: text('buyer_country'),
    buyerPeppolId: text('buyer_peppol_id'),
    buyerAddress: text('buyer_address'),
    buyerEmail: text('buyer_email'),
    sellerName: text('seller_name'),
    sellerVatNumber: text('seller_vat_number'),
    sellerRegistrationNumber: text('seller_registration_number'),
    sellerCountry: text('seller_country'),
    sellerPeppolId: text('seller_peppol_id'),
    paymentAccount: text('payment_account'),
    paymentReference: text('payment_reference'),
    sellerAddress: text('seller_address'),
    exchangeRate: rate('exchange_rate'),
    netTotal: bigint('net_total', { mode: 'number' }),
    netTotalCurrency: text('net_total_currency'),
    taxTotal: bigint('tax_total', { mode: 'number' }),
    taxTotalCurrency: text('tax_total_currency'),
    total: bigint('total', { mode: 'number' }),
    totalCurrency: text('total_currency'),
    netTotalBase: bigint('net_total_base', { mode: 'number' }),
    netTotalBaseCurrency: text('net_total_base_currency'),
    taxTotalBase: bigint('tax_total_base', { mode: 'number' }),
    taxTotalBaseCurrency: text('tax_total_base_currency'),
    totalBase: bigint('total_base', { mode: 'number' }),
    totalBaseCurrency: text('total_base_currency'),
    paidAmount: bigint('paid_amount', { mode: 'number' }),
    paidAmountCurrency: text('paid_amount_currency'),
    creditedAmount: bigint('credited_amount', { mode: 'number' }),
    creditedAmountCurrency: text('credited_amount_currency'),
    openAmount: bigint('open_amount', { mode: 'number' }),
    openAmountCurrency: text('open_amount_currency'),
    paymentState: text('payment_state'),
    renderState: text('render_state'),
    deliveryState: text('delivery_state'),
    postedAt: at('posted_at'),
    postedBy: uuid('posted_by'),
    extra: jsonb('extra').notNull().default({}),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('rt_invoice_version_min', sql`${t.version} >= 1`),
    check('rt_invoice_extra_object', sql`jsonb_typeof(${t.extra}) = 'object'`),
    check('rt_invoice_kind_check', sql`${t.kind} in ('invoice', 'credit_note')`),
    check('rt_invoice_status_check', sql`${t.status} in ('draft', 'posted', 'reversed')`),
    check('rt_invoice_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('rt_invoice_payment_state_check', sql`${t.paymentState} in ('open', 'partial', 'paid')`),
    check('rt_invoice_render_state_check', sql`${t.renderState} in ('pending', 'done', 'failed')`),
    check(
      'rt_invoice_delivery_state_check',
      sql`${t.deliveryState} in ('sending', 'sent', 'delivered', 'failed')`,
    ),
    check(
      'rt_invoice_net_total_pair',
      sql`(${t.netTotal} is null) = (${t.netTotalCurrency} is null)`,
    ),
    check(
      'rt_invoice_tax_total_pair',
      sql`(${t.taxTotal} is null) = (${t.taxTotalCurrency} is null)`,
    ),
    check('rt_invoice_total_pair', sql`(${t.total} is null) = (${t.totalCurrency} is null)`),
    check(
      'rt_invoice_net_total_base_pair',
      sql`(${t.netTotalBase} is null) = (${t.netTotalBaseCurrency} is null)`,
    ),
    check(
      'rt_invoice_tax_total_base_pair',
      sql`(${t.taxTotalBase} is null) = (${t.taxTotalBaseCurrency} is null)`,
    ),
    check(
      'rt_invoice_total_base_pair',
      sql`(${t.totalBase} is null) = (${t.totalBaseCurrency} is null)`,
    ),
    check(
      'rt_invoice_paid_amount_pair',
      sql`(${t.paidAmount} is null) = (${t.paidAmountCurrency} is null)`,
    ),
    check(
      'rt_invoice_credited_amount_pair',
      sql`(${t.creditedAmount} is null) = (${t.creditedAmountCurrency} is null)`,
    ),
    check(
      'rt_invoice_open_amount_pair',
      sql`(${t.openAmount} is null) = (${t.openAmountCurrency} is null)`,
    ),
    index('rt_invoice_type_idx').on(t.tenantId, t.typeId, t.id).where(sql`${t.deletedAt} is null`),
    index('rt_invoice_owner_idx')
      .on(t.tenantId, t.typeId, t.ownerId)
      .where(sql`${t.deletedAt} is null`),
    uniqueIndex('rt_invoice_number_key')
      .on(t.tenantId, t.legalEntityId, t.number)
      .where(sql`${t.number} is not null`),
    index('rt_invoice_credits_idx')
      .on(t.tenantId, t.creditsId)
      .where(sql`${t.creditsId} is not null`),
    index('rt_invoice_open_idx')
      .on(t.tenantId, t.legalEntityId, t.dueDate)
      .where(sql`${t.status} = 'posted' and ${t.deletedAt} is null`),
    index('rt_invoice_posted_idx')
      .on(t.tenantId, t.postedAt, t.id)
      .where(sql`${t.status} <> 'draft'`),
  ],
);

export const rtInvoiceLine = tenantSchema.table(
  'rt_invoice_line',
  {
    ...systemColumns,
    invoiceId: uuid('invoice_id'),
    position: numeric('position'),
    productId: uuid('product_id'),
    description: text('description'),
    quantity: numeric('quantity'),
    unit: text('unit'),
    unitPrice: bigint('unit_price', { mode: 'number' }),
    unitPriceCurrency: text('unit_price_currency'),
    discountPercent: numeric('discount_percent'),
    taxCode: text('tax_code'),
    supply: text('supply').default('services'),
    netAmount: bigint('net_amount', { mode: 'number' }),
    netAmountCurrency: text('net_amount_currency'),
    netBase: bigint('net_base', { mode: 'number' }),
    netBaseCurrency: text('net_base_currency'),
    taxCategory: text('tax_category'),
    taxRate: taxRate('tax_rate'),
    /** The code the line was posted with; `tax_code` is the one a person chose (1514). */
    postedTaxCode: text('posted_tax_code'),
    /** Where a service is performed (1516). */
    servicePlace: text('service_place').notNull().default('supplier'),
    extra: jsonb('extra').notNull().default({}),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('rt_invoice_line_version_min', sql`${t.version} >= 1`),
    check('rt_invoice_line_extra_object', sql`jsonb_typeof(${t.extra}) = 'object'`),
    check(
      'rt_invoice_line_unit_check',
      sql`${t.unit} in ('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH')`,
    ),
    check('rt_invoice_line_supply_check', sql`${t.supply} in ('goods', 'services')`),
    check(
      'rt_invoice_line_service_place_check',
      sql`${t.servicePlace} in ('supplier', 'customer')`,
    ),
    check(
      'rt_invoice_line_unit_price_pair',
      sql`(${t.unitPrice} is null) = (${t.unitPriceCurrency} is null)`,
    ),
    check(
      'rt_invoice_line_net_amount_pair',
      sql`(${t.netAmount} is null) = (${t.netAmountCurrency} is null)`,
    ),
    check(
      'rt_invoice_line_net_base_pair',
      sql`(${t.netBase} is null) = (${t.netBaseCurrency} is null)`,
    ),
    index('rt_invoice_line_type_idx')
      .on(t.tenantId, t.typeId, t.id)
      .where(sql`${t.deletedAt} is null`),
    index('rt_invoice_line_owner_idx')
      .on(t.tenantId, t.typeId, t.ownerId)
      .where(sql`${t.deletedAt} is null`),
    index('rt_invoice_line_parent_idx')
      .on(t.tenantId, t.invoiceId)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const rtInvoiceTax = tenantSchema.table(
  'rt_invoice_tax',
  {
    ...systemColumns,
    invoiceId: uuid('invoice_id'),
    taxCode: text('tax_code'),
    category: text('category'),
    rate: taxRate('rate'),
    taxable: bigint('taxable', { mode: 'number' }),
    taxableCurrency: text('taxable_currency'),
    tax: bigint('tax', { mode: 'number' }),
    taxCurrency: text('tax_currency'),
    taxableBase: bigint('taxable_base', { mode: 'number' }),
    taxableBaseCurrency: text('taxable_base_currency'),
    taxBase: bigint('tax_base', { mode: 'number' }),
    taxBaseCurrency: text('tax_base_currency'),
    exemptionCode: text('exemption_code'),
    exemptionText: text('exemption_text'),
    extra: jsonb('extra').notNull().default({}),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('rt_invoice_tax_version_min', sql`${t.version} >= 1`),
    check('rt_invoice_tax_extra_object', sql`jsonb_typeof(${t.extra}) = 'object'`),
    check(
      'rt_invoice_tax_taxable_pair',
      sql`(${t.taxable} is null) = (${t.taxableCurrency} is null)`,
    ),
    check('rt_invoice_tax_tax_pair', sql`(${t.tax} is null) = (${t.taxCurrency} is null)`),
    check(
      'rt_invoice_tax_taxable_base_pair',
      sql`(${t.taxableBase} is null) = (${t.taxableBaseCurrency} is null)`,
    ),
    check(
      'rt_invoice_tax_tax_base_pair',
      sql`(${t.taxBase} is null) = (${t.taxBaseCurrency} is null)`,
    ),
    index('rt_invoice_tax_type_idx')
      .on(t.tenantId, t.typeId, t.id)
      .where(sql`${t.deletedAt} is null`),
    index('rt_invoice_tax_owner_idx')
      .on(t.tenantId, t.typeId, t.ownerId)
      .where(sql`${t.deletedAt} is null`),
    index('rt_invoice_tax_parent_idx')
      .on(t.tenantId, t.invoiceId)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const documentRenders = tenantSchema.table(
  'document_renders',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    typeId: uuid('type_id').notNull(),
    documentId: uuid('document_id').notNull(),
    kind: text('kind').notNull(),
    fileId: uuid('file_id').notNull(),
    contentType: text('content_type').notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    pdfa: boolean('pdfa'),
    usedFieldIds: uuid('used_field_ids').array().notNull().default(sql`'{}'::uuid[]`),
    issues: jsonb('issues').notNull().default([]),
    renderedBy: uuid('rendered_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    unique('document_renders_document_kind_key').on(t.tenantId, t.documentId, t.kind),
    check('document_renders_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_]{0,19}$'`),
    check('document_renders_bytes_check', sql`${t.bytes} >= 0`),
  ],
);

// Invoicing settings, one row per legal entity (part 15, design 3.3, migration
// 1521_invoicing_settings). An entity without a row has the defaults.
export const invoicingSettings = tenantSchema.table(
  'invoicing_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    legalEntityId: uuid('legal_entity_id').notNull(),
    paymentTermsDays: smallint('payment_terms_days').notNull().default(30),
    accounts: jsonb('accounts').notNull().default(sql`'[]'::jsonb`),
    ocr: boolean('ocr').notNull().default(false),
    peppolId: text('peppol_id').notNull().default(''),
    printPageId: uuid('print_page_id'),
    emailPageId: uuid('email_page_id'),
    senderId: text('sender_id').notNull().default(''),
    footer: jsonb('footer').notNull().default(sql`'{}'::jsonb`),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.legalEntityId] }),
    check('invoicing_settings_terms_check', sql`${t.paymentTermsDays} between 0 and 365`),
    check(
      'invoicing_settings_accounts_check',
      sql`case when jsonb_typeof(${t.accounts}) = 'array' then jsonb_array_length(${t.accounts}) <= 3 else false end`,
    ),
    check('invoicing_settings_peppol_length', sql`char_length(${t.peppolId}) <= 64`),
    check('invoicing_settings_sender_length', sql`char_length(${t.senderId}) <= 200`),
    check('invoicing_settings_footer_check', sql`jsonb_typeof(${t.footer}) = 'object'`),
    check('invoicing_settings_version_check', sql`${t.version} >= 1`),
  ],
);

// Payments of invoices (part 15, design 3.3, migration 1520_invoicing_payments). Triggers allow one
// update of a row, its void, and no write on a day of a locked period; the app roles hold no DELETE.
export const invoicingPayments = tenantSchema.table(
  'invoicing_payments',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    documentId: uuid('document_id').notNull(),
    legalEntityId: uuid('legal_entity_id').notNull(),
    paidOn: date('paid_on').notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    method: text('method').notNull(),
    reference: text('reference').notNull().default(''),
    note: text('note').notNull().default(''),
    voidedAt: at('voided_at'),
    voidedBy: uuid('voided_by'),
    voidReason: text('void_reason').notNull().default(''),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('invoicing_payments_amount_check', sql`${t.amount} <> 0`),
    check('invoicing_payments_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('invoicing_payments_method_check', sql`${t.method} in ('bank', 'card', 'cash', 'other')`),
    check('invoicing_payments_reference_length', sql`char_length(${t.reference}) <= 500`),
    check('invoicing_payments_note_length', sql`char_length(${t.note}) <= 500`),
    check('invoicing_payments_void_reason_length', sql`char_length(${t.voidReason}) <= 500`),
    check(
      'invoicing_payments_void_check',
      sql`(${t.voidedAt} is null) = (${t.voidReason} = '') and (${t.voidedBy} is null or ${t.voidedAt} is not null)`,
    ),
    index('invoicing_payments_document_idx').on(t.tenantId, t.documentId),
  ],
);

/**
 * Kept voice recordings (migration 4620, track TAS3; autobuild/SPEC.md Q46.77): one row per
 * recording a workspace chose to keep, with its speaker and the file of the sound; it ends 30 days
 * after it was made.
 */
export const voiceRecordings = tenantSchema.table(
  'voice_recordings',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    fileId: uuid('file_id').notNull(),
    seconds: integer('seconds').notNull(),
    language: text('language').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull().default(sql`now() + interval '30 days'`),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('voice_recordings_seconds_check', sql`${t.seconds} between 0 and 600`),
    check('voice_recordings_language_len', sql`char_length(${t.language}) <= 35`),
    index('voice_recordings_user_idx').on(t.tenantId, t.userId, t.createdAt.desc(), t.id),
    index('voice_recordings_expiry_idx').on(t.tenantId, t.expiresAt),
  ],
);

/** The figures of a test per goal, stage, version and source; `sum` and `squares` are exact. */
export const experimentTotals = tenantSchema.table(
  'experiment_totals',
  {
    tenantId: uuid('tenant_id').notNull(),
    testId: uuid('test_id').notNull(),
    goal: text('goal').notNull(),
    stage: integer('stage').notNull(),
    version: text('version').notNull(),
    source: text('source').notNull(),
    n: bigint('n', { mode: 'number' }).notNull(),
    sum: numeric('sum').notNull(),
    squares: numeric('squares').notNull(),
    hits: bigint('hits', { mode: 'number' }).notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull().default(0),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.testId, t.goal, t.stage, t.version, t.source] }),
    check('experiment_totals_goal_len', sql`char_length(${t.goal}) between 1 and 80`),
    check('experiment_totals_stage_check', sql`${t.stage} >= 1`),
    check('experiment_totals_version_check', sql`${t.version} in ('a', 'b', 'c', 'd')`),
    check('experiment_totals_source_len', sql`char_length(${t.source}) between 1 and 60`),
    check('experiment_totals_n_check', sql`${t.n} >= 0`),
    check('experiment_totals_hits_check', sql`${t.hits} between 0 and greatest(${t.n}, 0)`),
    check('experiment_totals_sum_check', sql`${t.sum} >= 0`),
    check('experiment_totals_squares_check', sql`${t.squares} >= 0`),
    check('experiment_totals_sum_finite', sql`${t.sum} < 'Infinity'::numeric`),
    check('experiment_totals_squares_finite', sql`${t.squares} < 'Infinity'::numeric`),
    check('experiment_totals_seq_check', sql`${t.seq} >= 0`),
  ],
);

/**
 * A user's own settings of the assistant (track TAS8, migration 4600); no row means the defaults
 * (ask before saving, do not speak).
 */
export const assistantSettings = tenantSchema.table(
  'assistant_settings',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    askBeforeSaving: boolean('ask_before_saving').notNull().default(true),
    speakAnswers: boolean('speak_answers').notNull().default(false),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] })],
);

/**
 * Shared screens (track TAS5, migration 4640): one row per screen a member shared, as a link or
 * as a PDF copy by e-mail. `screen` holds references, filters and the sender's own texts, never
 * record data; `note` and `recipients` are emptied after sending.
 */
export const sharedScreens = tenantSchema.table(
  'shared_screens',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    kind: text('kind').notNull(),
    title: text('title'),
    note: text('note'),
    screen: jsonb('screen').notNull(),
    permissionsVersion: integer('permissions_version'),
    lang: text('lang').notNull(),
    timeZone: text('time_zone').notNull().default('UTC'),
    state: text('state').notNull(),
    code: text('code'),
    recipients: jsonb('recipients').notNull().default(sql`'[]'`),
    commandId: uuid('command_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    sentAt: at('sent_at'),
    expiresAt: at('expires_at').notNull(),
    revokedAt: at('revoked_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('shared_screens_kind_check', sql`${t.kind} in ('link', 'copy')`),
    check('shared_screens_title_len', sql`char_length(${t.title}) <= 120`),
    check('shared_screens_note_len', sql`char_length(${t.note}) <= 500`),
    check('shared_screens_screen_size', sql`octet_length(${t.screen}::text) <= 65536`),
    check(
      'shared_screens_permissions_version_copy',
      sql`${t.kind} <> 'copy' or ${t.permissionsVersion} is not null`,
    ),
    check('shared_screens_lang_len', sql`char_length(${t.lang}) <= 35`),
    check('shared_screens_time_zone_len', sql`char_length(${t.timeZone}) <= 64`),
    check(
      'shared_screens_state_check',
      sql`${t.state} in ('ready', 'queued', 'done', 'rights_changed', 'failed')`,
    ),
    check('shared_screens_code_len', sql`char_length(${t.code}) <= 60`),
    check('shared_screens_recipients_array', sql`jsonb_typeof(${t.recipients}) = 'array'`),
    check('shared_screens_recipients_size', sql`octet_length(${t.recipients}::text) <= 8192`),
    uniqueIndex('shared_screens_command_idx').on(t.tenantId, t.commandId),
    index('shared_screens_owner_idx').on(t.tenantId, t.ownerId, t.createdAt.desc(), t.id),
    index('shared_screens_expiry_idx').on(t.tenantId, t.expiresAt),
    index('shared_screens_queued_idx')
      .on(t.tenantId, t.createdAt)
      .where(sql`${t.state} = 'queued'`),
    index('shared_screens_recipients_idx')
      .on(t.tenantId, t.createdAt)
      .where(sql`${t.recipients} <> '[]'::jsonb`),
  ],
);

/** The first time a person opened a shared screen on a UTC day (migration 4640). */
export const sharedScreenOpens = tenantSchema.table(
  'shared_screen_opens',
  {
    tenantId: uuid('tenant_id').notNull(),
    shareId: uuid('share_id').notNull(),
    userId: uuid('user_id').notNull(),
    openedOn: date('opened_on').notNull(),
    openedAt: at('opened_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.shareId, t.userId, t.openedOn] })],
);

/**
 * What each version of an automation did, per case unit (migration 4402): ids, codes, counts and
 * figures, no text. `trialId` is the zero id outside a trial; every write sets `updatedAt`.
 */
export const automationUnits = tenantSchema.table(
  'automation_units',
  {
    tenantId: uuid('tenant_id').notNull(),
    key: text('key').notNull(),
    unit: text('unit').notNull(),
    number: integer('number').notNull(),
    trialId: uuid('trial_id').notNull().default('00000000-0000-0000-0000-000000000000'),
    arm: text('arm'),
    stage: smallint('stage').notNull().default(0),
    share: smallint('share'),
    beganAt: at('began_at').notNull().defaultNow(),
    runs: integer('runs').notNull().default(0),
    failures: integer('failures').notNull().default(0),
    touches: integer('touches').notNull().default(0),
    mosts: integer('mosts').notNull().default(0),
    quiet: text('quiet').array().notNull().default([]),
    tokens: bigint('tokens', { mode: 'number' }).notNull().default(0),
    // Per figure key: `{ value: number | null, at, raw? }`.
    figures: jsonb('figures').notNull().default({}),
    lastRun: uuid('last_run'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.key, t.unit, t.number, t.trialId] }),
    check('automation_units_key_check', sql`char_length(${t.key}) between 1 and 60`),
    check('automation_units_unit_check', sql`char_length(${t.unit}) between 1 and 120`),
    check('automation_units_number_check', sql`${t.number} >= 1`),
    check('automation_units_arm_check', sql`${t.arm} in ('new', 'old')`),
    check(
      'automation_units_arm_trial_check',
      sql`${t.arm} is null or ${t.trialId} <> '00000000-0000-0000-0000-000000000000'`,
    ),
    check('automation_units_stage_check', sql`${t.stage} between 0 and 4`),
    check('automation_units_share_check', sql`${t.share} between 0 and 100`),
    check(
      'automation_units_counts_check',
      sql`${t.runs} >= 0 and ${t.failures} >= 0 and ${t.touches} >= 0 and ${t.mosts} >= 0 and ${t.tokens} >= 0`,
    ),
    check('automation_units_quiet_check', sql`cardinality(${t.quiet}) <= 2`),
    check('automation_units_figures_check', sql`jsonb_typeof(${t.figures}) = 'object'`),
    check('automation_units_figures_size', sql`octet_length(${t.figures}::text) <= 4096`),
    uniqueIndex('automation_units_arm_key')
      .on(t.tenantId, t.key, t.trialId, t.unit, t.arm)
      .where(sql`${t.arm} is not null`),
    index('automation_units_began_idx').on(t.tenantId, t.key, t.beganAt),
    index('automation_units_updated_idx').on(t.tenantId, t.key, t.updatedAt),
    index('automation_units_old_idx').on(t.tenantId, t.beganAt),
  ],
);

/**
 * Which users have a layer of their own over their role's app (track TUP5, part 47, migration
 * 4700). A member without a row has no layer.
 */
export const personalUsers = tenantSchema.table(
  'personal_users',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    hasLayout: boolean('has_layout').notNull().default(false),
    hasFields: boolean('has_fields').notNull().default(false),
    hasPages: boolean('has_pages').notNull().default(false),
    nameLater: boolean('name_later').notNull().default(false),
    goneSince: at('gone_since'),
    sweptAt: at('swept_at'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId] }),
    index('personal_users_sweep_idx').on(t.tenantId, t.sweptAt.asc().nullsFirst(), t.userId),
  ],
);

/**
 * How a user arranged the app for themselves (track TUP1, part 47, migration 4710): one row per
 * target, `navigation` or a page id; `previous` is what undo goes back to.
 */
export const personalLayouts = tenantSchema.table(
  'personal_layouts',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    target: text('target').notNull(),
    layout: jsonb('layout').notNull(),
    previous: jsonb('previous'),
    version: integer('version').notNull().default(1),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId, t.target] })],
);

/**
 * The pages users made for themselves (track TUP3, part 47, migration 4730). A statement on it
 * stands in `packages/server/src/personal/` and goes by `ownRows` or `ownColumns`.
 */
export const personalPages = tenantSchema.table(
  'personal_pages',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    title: text('title').notNull(),
    screen: jsonb('screen').notNull(),
    position: integer('position').notNull(),
    version: integer('version').notNull().default(1),
    commandId: uuid('command_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('personal_pages_title_len', sql`char_length(${t.title}) between 1 and 120`),
    check('personal_pages_position_check', sql`${t.position} >= 0`),
    check('personal_pages_screen_size', sql`octet_length(${t.screen}::text) <= 65536`),
    uniqueIndex('personal_pages_command_idx').on(t.tenantId, t.userId, t.commandId),
    index('personal_pages_user_idx').on(t.tenantId, t.userId, t.position),
  ],
);

// ---------- websites (TWS1, migrations 4502 to 4509) ----------
//
// The triggers `tenant_fn.sites_guard`, `site_versions_guard`, `site_approvals_guard` and
// `site_flags_guard` refuse what is not allowed with SQLSTATE 42501 and one of the words
// SITE_NO_YES, SITE_STOPPED, SITE_FLAGGED, SITE_ROW_FIXED, SITE_STAFF_ONLY, SITE_PERSON_ONLY,
// SITE_VERSION_LIVE.

/** A website. `liveApprovalId` names the yes whose version visitors see; the trigger checks it. */
export const sites = tenantSchema.table(
  'sites',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('new'),
    liveApprovalId: uuid('live_approval_id'),
    previousApprovalId: uuid('previous_approval_id'),
    /** Set exactly while the site is `stopped`. */
    stoppedCode: text('stopped_code'),
    rev: integer('rev').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    check('sites_name_len', sql`char_length(${t.name}) between 1 and 120`),
    check('sites_status_check', sql`${t.status} in ('new', 'live', 'paused', 'stopped')`),
    check('sites_live_approval', sql`${t.status} <> 'live' or ${t.liveApprovalId} is not null`),
    check(
      'sites_stopped_code_set',
      sql`(${t.status} = 'stopped') = (${t.stoppedCode} is not null)`,
    ),
    check('sites_stopped_code_check', sql`${t.stoppedCode} ~ '^[a-z][a-z0-9_]{0,63}$'`),
    check('sites_rev_check', sql`${t.rev} >= 1`),
  ],
);

/** A whole website as one document; never changed. `sha256` is the hash a yes names. */
export const siteVersions = tenantSchema.table(
  'site_versions',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    number: integer('number').notNull(),
    origin: text('origin').notNull(),
    doc: jsonb('doc').notNull(),
    sha256: text('sha256').notNull(),
    /** The version this one was made from, which may be deleted. */
    basedOn: uuid('based_on'),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_versions_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    unique('site_versions_number_key').on(t.tenantId, t.siteId, t.number),
    check('site_versions_number_check', sql`${t.number} >= 1`),
    check('site_versions_origin_check', sql`${t.origin} in ('automation', 'person', 'test')`),
    check('site_versions_doc_check', sql`jsonb_typeof(${t.doc}) = 'object'`),
    check('site_versions_doc_size', sql`octet_length(${t.doc}::text) <= 1048576`),
    check('site_versions_sha256_hex', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/** A decision about a version; only added. The trigger sets `at`: later than every one before. */
export const siteApprovals = tenantSchema.table(
  'site_approvals',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    versionId: uuid('version_id').notNull(),
    /** With a `yes` only, and equal to the version's. */
    sha256: text('sha256'),
    decision: text('decision').notNull(),
    purpose: text('purpose'),
    feedback: text('feedback'),
    userId: uuid('user_id'),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_approvals_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    foreignKey({
      name: 'site_approvals_version_fkey',
      columns: [t.tenantId, t.versionId],
      foreignColumns: [siteVersions.tenantId, siteVersions.id],
    }),
    check(
      'site_approvals_decision_check',
      sql`${t.decision} in ('yes', 'feedback', 'withdrawn', 'staff_cleared')`,
    ),
    check('site_approvals_purpose_check', sql`${t.purpose} in ('go_live', 'test')`),
    check('site_approvals_sha256_hex', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('site_approvals_feedback_len', sql`char_length(${t.feedback}) between 1 and 4000`),
    check('site_approvals_yes_purpose', sql`(${t.decision} = 'yes') = (${t.purpose} is not null)`),
    check('site_approvals_yes_sha256', sql`(${t.decision} = 'yes') = (${t.sha256} is not null)`),
    check('site_approvals_yes_user', sql`${t.decision} <> 'yes' or ${t.userId} is not null`),
    check(
      'site_approvals_feedback_text',
      sql`(${t.decision} = 'feedback') = (${t.feedback} is not null)`,
    ),
    index('site_approvals_site_idx').on(t.tenantId, t.siteId, t.at),
    index('site_approvals_version_idx').on(t.tenantId, t.versionId, t.at),
  ],
);

/** A private link to one version; only the hash of its token is stored. */
export const sitePreviews = tenantSchema.table(
  'site_previews',
  {
    tenantId: uuid('tenant_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    versionId: uuid('version_id').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.tokenHash] }),
    check('site_previews_token_hash_hex', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    index('site_previews_version_idx').on(t.tenantId, t.versionId),
  ],
);

/** What a visit led to, one row per form, booking, order or chat (`via`, `sourceId`). */
export const siteOutcomes = tenantSchema.table(
  'site_outcomes',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    versionId: uuid('version_id').notNull(),
    pageKey: text('page_key').notNull(),
    sectionId: text('section_id').notNull(),
    via: text('via').notNull(),
    sourceId: uuid('source_id').notNull(),
    kind: text('kind').notNull(),
    at: at('at').notNull().defaultNow(),
    visitorId: uuid('visitor_id'),
    /** Null for a sale: `recordId` is then the id of the order. */
    typeId: uuid('type_id'),
    recordId: uuid('record_id'),
    leadTypeId: uuid('lead_type_id'),
    leadRecordId: uuid('lead_record_id'),
    amountMinor: bigint('amount_minor', { mode: 'number' }),
    currency: text('currency'),
    landing: text('landing'),
    consent: text('consent').notNull(),
    state: text('state').notNull().default('counted'),
    customerAt: at('customer_at'),
    customerMinor: bigint('customer_minor', { mode: 'number' }),
    customerCurrency: text('customer_currency'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_outcomes_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    unique('site_outcomes_source_key').on(t.tenantId, t.via, t.sourceId),
    check('site_outcomes_page_key_len', sql`char_length(${t.pageKey}) between 1 and 100`),
    check('site_outcomes_section_id_len', sql`char_length(${t.sectionId}) between 1 and 100`),
    check('site_outcomes_via_check', sql`${t.via} in ('form', 'booking', 'shop', 'chat')`),
    check('site_outcomes_kind_check', sql`${t.kind} in ('lead', 'booking', 'sale')`),
    check('site_outcomes_consent_check', sql`${t.consent} in ('granted', 'denied', 'unknown')`),
    check('site_outcomes_state_check', sql`${t.state} in ('counted', 'taken_back')`),
    check('site_outcomes_landing_len', sql`char_length(${t.landing}) <= 2000`),
    check('site_outcomes_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('site_outcomes_customer_currency_check', sql`${t.customerCurrency} ~ '^[A-Z]{3}$'`),
    check('site_outcomes_amount', sql`(${t.amountMinor} is null) = (${t.currency} is null)`),
    check(
      'site_outcomes_customer_amount',
      sql`(${t.customerMinor} is null) = (${t.customerCurrency} is null)`,
    ),
    index('site_outcomes_site_idx').on(t.tenantId, t.siteId, t.at),
    index('site_outcomes_record_idx').on(t.tenantId, t.typeId, t.recordId),
    index('site_outcomes_lead_idx').on(t.tenantId, t.leadTypeId, t.leadRecordId),
    index('site_outcomes_visitor_idx').on(t.tenantId, t.visitorId),
  ],
);

/** A picture of a website, once per site under the hash of its content. */
export const siteImages = tenantSchema.table(
  'site_images',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** The stored files: a list of `{ width, fileId, bytes }`. */
    sizes: jsonb('sizes').notNull(),
    source: text('source').notNull(),
    sourceUrl: text('source_url'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_images_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    unique('site_images_sha256_key').on(t.tenantId, t.siteId, t.sha256),
    check('site_images_sha256_hex', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('site_images_width_check', sql`${t.width} >= 1`),
    check('site_images_height_check', sql`${t.height} >= 1`),
    check('site_images_sizes_check', sql`jsonb_typeof(${t.sizes}) = 'array'`),
    check('site_images_source_check', sql`${t.source} ~ '^[a-z][a-z_]{0,39}$'`),
    check('site_images_source_url_len', sql`char_length(${t.sourceUrl}) between 1 and 2000`),
  ],
);

/** What the look at suspicious websites found in a version; only added. */
export const siteFlags = tenantSchema.table(
  'site_flags',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    versionId: uuid('version_id').notNull(),
    codes: text('codes').array().notNull(),
    source: text('source').notNull(),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_flags_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    foreignKey({
      name: 'site_flags_version_fkey',
      columns: [t.tenantId, t.versionId],
      foreignColumns: [siteVersions.tenantId, siteVersions.id],
    }),
    check(
      'site_flags_codes_check',
      sql`cardinality(${t.codes}) >= 1 and array_position(${t.codes}, null) is null`,
    ),
    check('site_flags_codes_size', sql`octet_length(array_to_string(${t.codes}, ',')) <= 4000`),
    check('site_flags_source_check', sql`${t.source} in ('saved', 'nightly')`),
    index('site_flags_site_idx').on(t.tenantId, t.siteId, t.at),
    index('site_flags_version_idx').on(t.tenantId, t.versionId, t.at),
  ],
);

// ---------- consent and visits of websites (TWS3, migrations 4520 to 4525) ----------
//
// `tenant_fn.site_consents_guard` and `site_beacons_guard` refuse what is not allowed with SQLSTATE
// 42501 and the word SITE_ROW_FIXED. Nothing but the site is a foreign key.

/** Who said yes on a website, or was not asked; a deleted row takes everything back. */
export const siteVisitors = tenantSchema.table(
  'site_visitors',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    basis: text('basis').notNull(),
    /** Answered by our script; without it no page view comes. */
    scripted: boolean('scripted').notNull(),
    marketing: boolean('marketing').notNull(),
    landing: text('landing'),
    referrerHost: text('referrer_host'),
    /** The time of the answer. */
    landedAt: at('landed_at').notNull().defaultNow(),
    country: text('country'),
    /** The stage reached, by the id of a test. */
    stage: jsonb('stage').notNull().default({}),
    skipped: jsonb('skipped').notNull().default([]),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_visitors_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    unique('site_visitors_token_hash_key').on(t.tenantId, t.siteId, t.tokenHash),
    check('site_visitors_token_hash_hex', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('site_visitors_basis_check', sql`${t.basis} in ('yes', 'yes_over_signal', 'not_asked')`),
    check('site_visitors_landing_len', sql`char_length(${t.landing}) <= 2000`),
    check('site_visitors_referrer_host_len', sql`char_length(${t.referrerHost}) between 1 and 253`),
    check('site_visitors_country_check', sql`${t.country} ~ '^[A-Z]{2}$'`),
    check('site_visitors_stage_check', sql`jsonb_typeof(${t.stage}) = 'object'`),
    check('site_visitors_stage_size', sql`octet_length(${t.stage}::text) <= 4000`),
    check('site_visitors_skipped_check', sql`jsonb_typeof(${t.skipped}) = 'array'`),
    check('site_visitors_skipped_size', sql`octet_length(${t.skipped}::text) <= 4000`),
    index('site_visitors_created_idx').on(t.tenantId, t.createdAt),
  ],
);

/** An answer to the question, as proof; only added, and kept 25 months by the trigger. */
export const siteConsents = tenantSchema.table(
  'site_consents',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    /** Null for a refusal by somebody who was no visitor. */
    visitorId: uuid('visitor_id'),
    at: at('at').notNull().defaultNow(),
    basis: text('basis').notNull(),
    statistics: boolean('statistics').notNull(),
    marketing: boolean('marketing').notNull(),
    wording: integer('wording').notNull(),
    language: text('language').notNull(),
    country: text('country'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_consents_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    check(
      'site_consents_basis_check',
      sql`${t.basis} in ('yes', 'yes_over_signal', 'no', 'not_asked', 'signal', 'on_request')`,
    ),
    check('site_consents_marketing_check', sql`${t.statistics} or not ${t.marketing}`),
    check('site_consents_wording_check', sql`${t.wording} >= 1`),
    check('site_consents_language_len', sql`char_length(${t.language}) between 1 and 35`),
    check('site_consents_country_check', sql`${t.country} ~ '^[A-Z]{2}$'`),
    index('site_consents_site_idx').on(t.tenantId, t.siteId, t.at),
    index('site_consents_at_idx').on(t.tenantId, t.at),
  ],
);

/** A page view that waits to be made a visit of, at most 25 hours; added by `insertBeacon` alone. */
export const siteBeacons = tenantSchema.table(
  'site_beacons',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    visitorId: uuid('visitor_id').notNull(),
    versionId: uuid('version_id').notNull(),
    pageKey: text('page_key').notNull(),
    at: at('at').notNull().defaultNow(),
    events: jsonb('events').notNull(),
    /** `{ from, ref }`, or null. */
    source: jsonb('source'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_beacons_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    check('site_beacons_page_key_len', sql`char_length(${t.pageKey}) between 1 and 100`),
    check('site_beacons_events_check', sql`jsonb_typeof(${t.events}) = 'array'`),
    check('site_beacons_events_size', sql`octet_length(${t.events}::text) <= 4000`),
    check('site_beacons_source_check', sql`jsonb_typeof(${t.source}) = 'object'`),
    check('site_beacons_source_size', sql`octet_length(${t.source}::text) <= 14000`),
    index('site_beacons_at_idx').on(t.tenantId, t.at),
    index('site_beacons_visitor_idx').on(t.tenantId, t.visitorId),
  ],
);

/** A visit, made of page views by the job `sites.visits`. */
export const siteVisits = tenantSchema.table(
  'site_visits',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    siteId: uuid('site_id').notNull(),
    visitorId: uuid('visitor_id').notNull(),
    startedAt: at('started_at').notNull(),
    endedAt: at('ended_at').notNull(),
    pages: integer('pages').notNull().default(0),
    firstPage: text('first_page').notNull(),
    /** Of the first page. */
    versionId: uuid('version_id').notNull(),
    /** A path. */
    landingPage: text('landing_page'),
    /** The whole address; only with consent to advertising. */
    landing: text('landing'),
    /** What this visit has added to `site_days` already; emptied when it is a day old. */
    counted: jsonb('counted').notNull().default({}),
    utm: jsonb('utm').notNull().default({}),
    platform: text('platform'),
    channel: text('channel'),
    referrerHost: text('referrer_host'),
    /** What it led to first. */
    outcome: text('outcome'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_visits_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    check('site_visits_ended_check', sql`${t.endedAt} >= ${t.startedAt}`),
    check('site_visits_pages_check', sql`${t.pages} >= 0`),
    check('site_visits_first_page_len', sql`char_length(${t.firstPage}) between 1 and 100`),
    check('site_visits_landing_page_len', sql`char_length(${t.landingPage}) <= 2000`),
    check('site_visits_landing_len', sql`char_length(${t.landing}) <= 2000`),
    check('site_visits_counted_check', sql`jsonb_typeof(${t.counted}) = 'object'`),
    check('site_visits_counted_size', sql`octet_length(${t.counted}::text) <= 65536`),
    check('site_visits_utm_check', sql`jsonb_typeof(${t.utm}) = 'object'`),
    check('site_visits_utm_size', sql`octet_length(${t.utm}::text) <= 6500`),
    check('site_visits_platform_len', sql`char_length(${t.platform}) between 1 and 40`),
    check(
      'site_visits_channel_check',
      sql`${t.channel} in ('ads', 'campaign', 'search', 'link', 'direct')`,
    ),
    check('site_visits_referrer_host_len', sql`char_length(${t.referrerHost}) between 1 and 253`),
    check(
      'site_visits_outcome_check',
      sql`${t.outcome} in ('lead', 'booking', 'sale', 'signup', 'first_use', 'payment', 'renewal', 'cancelled')`,
    ),
    index('site_visits_visitor_idx').on(t.tenantId, t.visitorId, t.startedAt),
    index('site_visits_started_idx').on(t.tenantId, t.startedAt),
  ],
);

/** The sums of a day (UTC), a row per version, page, kind and ref; no person is in it. */
export const siteDays = tenantSchema.table(
  'site_days',
  {
    tenantId: uuid('tenant_id').notNull(),
    siteId: uuid('site_id').notNull(),
    day: date('day').notNull(),
    versionId: uuid('version_id').notNull(),
    pageKey: text('page_key').notNull(),
    kind: text('kind').notNull(),
    /** A channel, section, depth, link or way of an outcome; empty for none. */
    ref: text('ref').notNull().default(''),
    n: bigint('n', { mode: 'number' }).notNull().default(0),
  },
  (t) => [
    primaryKey({
      columns: [t.tenantId, t.siteId, t.day, t.versionId, t.pageKey, t.kind, t.ref],
    }),
    foreignKey({
      name: 'site_days_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    check('site_days_page_key_len', sql`char_length(${t.pageKey}) between 1 and 100`),
    check(
      'site_days_kind_check',
      sql`${t.kind} in ('visit', 'arrival', 'view', 'seen', 'depth', 'click', 'form', 'sent', 'outcome')`,
    ),
    check('site_days_ref_len', sql`char_length(${t.ref}) <= 100`),
    check('site_days_n_check', sql`${t.n} >= 0`),
  ],
);

/** What becomes of somebody after the website; once for each kind and `sourceId`. */
export const siteSteps = tenantSchema.table(
  'site_steps',
  {
    tenantId: uuid('tenant_id').notNull(),
    id: uuid('id').notNull(),
    kind: text('kind').notNull(),
    sourceId: uuid('source_id').notNull(),
    /** Who signed up. */
    subjectId: uuid('subject_id').notNull(),
    /** Null for a signup that came by no website of ours. */
    siteId: uuid('site_id'),
    visitorId: uuid('visitor_id'),
    visitId: uuid('visit_id'),
    versionId: uuid('version_id'),
    at: at('at').notNull().defaultNow(),
    amountMinor: bigint('amount_minor', { mode: 'number' }),
    currency: text('currency'),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.id] }),
    foreignKey({
      name: 'site_steps_site_fkey',
      columns: [t.tenantId, t.siteId],
      foreignColumns: [sites.tenantId, sites.id],
    }),
    unique('site_steps_source_key').on(t.tenantId, t.kind, t.sourceId),
    check(
      'site_steps_kind_check',
      sql`${t.kind} in ('signup', 'first_use', 'payment', 'renewal', 'cancelled')`,
    ),
    check('site_steps_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('site_steps_amount', sql`(${t.amountMinor} is null) = (${t.currency} is null)`),
    index('site_steps_subject_idx').on(t.tenantId, t.subjectId, t.at),
    index('site_steps_visitor_idx').on(t.tenantId, t.visitorId),
  ],
);
