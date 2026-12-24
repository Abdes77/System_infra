// Drizzle definitions of the tables of schema `platform` (docs/ARCHITECTURE.md section 3).
// Used by the admin role only: the client role has no privilege on these tables and reaches
// them through the functions of `platform_api` (`platformApi()`). The migrations in
// packages/db/migrations/platform are the source of the real tables; this file only describes
// them to the query builder.

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const platformSchema = pgSchema('platform');

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// The registry of tenant databases (migration 3000, docs/design/part-30.md 3.1).
export const databases = platformSchema.table(
  'databases',
  {
    id: text('id').primaryKey(),
    region: text('region').notNull(),
    note: text('note'),
    kind: text('kind', { enum: ['shared', 'dedicated', 'restore'] })
      .notNull()
      .default('shared'),
    host: text('host', { enum: ['neon', 'postgres', 'local'] })
      .notNull()
      .default('postgres'),
    state: text('state', { enum: ['preparing', 'active', 'draining', 'disabled', 'retired'] })
      .notNull()
      .default('active'),
    acceptsNew: boolean('accepts_new').notNull().default(true),
    maxTenants: integer('max_tenants').notNull().default(2000),
    maxBytes: bigint('max_bytes', { mode: 'number' }).notNull().default(1099511627776),
    providerRef: jsonb('provider_ref').notNull().default({}),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    sizeMeasuredAt: at('size_measured_at'),
    touchedAt: at('touched_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('databases_kind_check', sql`${t.kind} in ('shared', 'dedicated', 'restore')`),
    check('databases_host_check', sql`${t.host} in ('neon', 'postgres', 'local')`),
    check(
      'databases_state_check',
      sql`${t.state} in ('preparing', 'active', 'draining', 'disabled', 'retired')`,
    ),
    check('databases_max_tenants_check', sql`${t.maxTenants} > 0`),
    check('databases_max_bytes_check', sql`${t.maxBytes} > 0`),
    check('databases_provider_ref_check', sql`jsonb_typeof(${t.providerRef}) = 'object'`),
  ],
);

// The sealed connection URL of each (database, role). Owned and read by the migrator; erp_admin
// holds nothing on it and every role reads its own row through `platform_api.database_endpoint`.
export const databaseCredentials = platformSchema.table(
  'database_credentials',
  {
    databaseId: text('database_id')
      .notNull()
      .references(() => databases.id),
    role: text('role').notNull(),
    sealed: text('sealed').notNull(),
    keyId: text('key_id').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.databaseId, t.role] }),
    check('database_credentials_role_check', sql`${t.role} ~ '^[a-z]{2,16}$'`),
  ],
);

export const features = platformSchema.table('features', {
  key: text('key').primaryKey(),
  description: text('description'),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const plans = platformSchema.table('plans', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  stripePriceId: text('stripe_price_id').unique(),
  limits: jsonb('limits').notNull().default({}),
});

export const planFeatures = platformSchema.table(
  'plan_features',
  {
    planKey: text('plan_key')
      .notNull()
      .references(() => plans.key),
    featureKey: text('feature_key')
      .notNull()
      .references(() => features.key),
  },
  (t) => [primaryKey({ columns: [t.planKey, t.featureKey] })],
);

export const tenants = platformSchema.table(
  'tenants',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    subdomain: text('subdomain').notNull(),
    status: text('status', { enum: ['active', 'closed'] })
      .notNull()
      .default('active'),
    region: text('region').notNull(),
    databaseId: text('database_id')
      .notNull()
      .references(() => databases.id),
    planKey: text('plan_key')
      .notNull()
      .references(() => plans.key),
    branding: jsonb('branding').notNull().default({}),
    createdAt: at('created_at').notNull().defaultNow(),
    closedAt: at('closed_at'),
  },
  (t) => [
    unique('tenants_subdomain_key').on(t.subdomain),
    check('tenants_status_check', sql`${t.status} in ('active', 'closed')`),
  ],
);

export const tenantDomains = platformSchema.table(
  'tenant_domains',
  {
    hostname: text('hostname').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    kind: text('kind', { enum: ['subdomain', 'custom'] }).notNull(),
    status: text('status', { enum: ['active', 'pending'] }).notNull(),
    verifiedAt: at('verified_at'),
  },
  (t) => [check('tenant_domains_hostname_lower', sql`${t.hostname} = lower(${t.hostname})`)],
);

export const tenantOverrides = platformSchema.table(
  'tenant_overrides',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id),
    features: jsonb('features').notNull().default({}),
    limits: jsonb('limits').notNull().default({}),
    graceDays: integer('grace_days'),
    graceUntil: at('grace_until'),
    /** The named settings preset staff assigned to the tenant (track TSET, migration 3791). */
    settingPreset: text('setting_preset'),
  },
  (t) => [
    check(
      'tenant_overrides_setting_preset_check',
      sql`${t.settingPreset} ~ '^[a-z][a-z0-9_-]{0,39}$'`,
    ),
  ],
);

export const tenantBilling = platformSchema.table('tenant_billing', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  billingUserId: uuid('billing_user_id'),
  pastDueSince: at('past_due_since'),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const signups = platformSchema.table('signups', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  userId: uuid('user_id'),
  companyName: text('company_name').notNull(),
  subdomain: text('subdomain').notNull(),
  planKey: text('plan_key')
    .notNull()
    .references(() => plans.key),
  seats: integer('seats').notNull(),
  status: text('status', { enum: ['started', 'paid', 'provisioned'] })
    .notNull()
    .default('started'),
  tenantId: uuid('tenant_id').references(() => tenants.id),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const funnelEvents = platformSchema.table(
  'funnel_events',
  {
    id: uuid('id').primaryKey(),
    signupId: uuid('signup_id')
      .notNull()
      .references(() => signups.id),
    tenantId: uuid('tenant_id'),
    event: text('event', {
      enum: ['signup_started', 'payment_completed', 'workspace_first_opened'],
    }).notNull(),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [unique('funnel_events_signup_event_key').on(t.signupId, t.event)],
);

export const handoffs = platformSchema.table('handoffs', {
  id: uuid('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  kind: text('kind', { enum: ['self', 'support'] }).notNull(),
  userId: uuid('user_id').notNull(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  staffId: uuid('staff_id'),
  expiresAt: at('expires_at').notNull(),
  usedAt: at('used_at'),
});

export const usageDaily = platformSchema.table(
  'usage_daily',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    day: date('day', { mode: 'string' }).notNull(),
    metric: text('metric').notNull(),
    value: bigint('value', { mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.day, t.metric] })],
);

export const templates = platformSchema.table('templates', {
  id: uuid('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
});

export const templateVersions = platformSchema.table(
  'template_versions',
  {
    templateId: uuid('template_id')
      .notNull()
      .references(() => templates.id),
    version: integer('version').notNull(),
    status: text('status', { enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    doc: jsonb('doc').notNull(),
    publishedAt: at('published_at'),
    publishedBy: uuid('published_by'),
  },
  (t) => [primaryKey({ columns: [t.templateId, t.version] })],
);

export const staffAudit = platformSchema.table('staff_audit', {
  id: uuid('id').primaryKey(),
  at: at('at').notNull().defaultNow(),
  staffId: uuid('staff_id'),
  action: text('action').notNull(),
  target: text('target'),
  detail: jsonb('detail'),
});

export const jobCursors = platformSchema.table('job_cursors', {
  name: text('name').primaryKey(),
  cursor: text('cursor'),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

/** The payment events processed once each (`platform_api.billing_event_once`). */
export const billingEvents = platformSchema.table('billing_events', {
  eventId: text('event_id').primaryKey(),
  receivedAt: at('received_at').notNull().defaultNow(),
});

/**
 * The platform's default design pack (migration 0060, QDSN.3): one row at most (`id` is always
 * true); no row means `default`. `updatedBy` is the staff id of the last change.
 */
export const designSettings = platformSchema.table(
  'design_settings',
  {
    id: boolean('id').primaryKey().default(true),
    pack: text('pack').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    check('design_settings_id_check', sql`${t.id}`),
    check('design_settings_pack_check', sql`${t.pack} ~ '^[a-z][a-z0-9-]{1,39}$'`),
  ],
);

/**
 * A provider's account id held by one tenant's inbox channel (track TINB, migration 3600):
 * reached by erp_client only through `platform_api.inbox_route_*`.
 */
export const inboxRoutes = platformSchema.table(
  'inbox_routes',
  {
    kind: text('kind').notNull(),
    externalId: text('external_id').notNull(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    channelId: uuid('channel_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.externalId] }),
    check('inbox_routes_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_]{0,39}$'`),
    check('inbox_routes_external_id_len', sql`char_length(${t.externalId}) between 1 and 320`),
    index('inbox_routes_tenant_idx').on(t.tenantId),
  ],
);

/**
 * Staff-authored scripts (docs/design/part-19.md 3.1, migration 1900). The tenant side reads them
 * only through platform functions that never return code. Deleted with the tenant (cascade).
 */
export const scripts = platformSchema.table(
  'scripts',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    purpose: text('purpose').notNull(),
    activeVersionId: uuid('active_version_id'),
    killedAt: at('killed_at'),
    killedBy: uuid('killed_by'),
    killReason: text('kill_reason'),
    version: integer('version').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by').notNull(),
  },
  (t) => [
    unique().on(t.tenantId, t.key),
    check('scripts_key_check', sql`${t.key} ~ '^[a-z][a-z0-9_]{1,39}$'`),
    check('scripts_name_check', sql`char_length(${t.name}) between 1 and 100`),
    check('scripts_purpose_check', sql`char_length(${t.purpose}) between 1 and 1000`),
    check('scripts_version_check', sql`${t.version} >= 1`),
  ],
);

/** One version of a script (docs/design/part-19.md 3.1); `member_id` is the staff member. */
export const scriptVersions = platformSchema.table(
  'script_versions',
  {
    id: uuid('id').primaryKey(),
    scriptId: uuid('script_id')
      .notNull()
      .references(() => scripts.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').notNull(),
    number: integer('number').notNull(),
    state: text('state').notNull(),
    source: text('source').notNull(),
    compiled: text('compiled'),
    sha256: text('sha256'),
    diagnostics: jsonb('diagnostics').notNull().default(sql`'[]'`),
    sdkVersion: integer('sdk_version').notNull().default(1),
    roleKey: text('role_key'),
    roleId: uuid('role_id'),
    roleHash: text('role_hash'),
    connections: jsonb('connections').notNull().default(sql`'[]'`),
    limits: jsonb('limits').notNull().default(sql`'{}'`),
    authorId: uuid('author_id').notNull(),
    authorName: text('author_name').notNull(),
    memberId: uuid('member_id'),
    submittedAt: at('submitted_at'),
    approval: text('approval'),
    approvedBy: uuid('approved_by'),
    approvedName: text('approved_name'),
    approvedAt: at('approved_at'),
    flagged: boolean('flagged').notNull().default(false),
    activatedAt: at('activated_at'),
    refusedCode: text('refused_code'),
    refusedDetail: jsonb('refused_detail'),
    restoredFrom: uuid('restored_from'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.scriptId, t.number),
    check('script_versions_number_check', sql`${t.number} >= 1`),
    check(
      'script_versions_state_check',
      sql`${t.state} in ('draft', 'submitted', 'approved', 'active', 'superseded', 'refused', 'withdrawn')`,
    ),
    check('script_versions_source_check', sql`octet_length(${t.source}) <= 102400`),
    check(
      'script_versions_compiled_check',
      sql`${t.compiled} is null or octet_length(${t.compiled}) <= 204800`,
    ),
    check('script_versions_approval_check', sql`${t.approval} in ('second_staff', 'step_up')`),
    uniqueIndex('script_versions_open_idx')
      .on(t.scriptId)
      .where(sql`${t.state} in ('draft', 'submitted', 'approved')`),
    index('script_versions_tenant_idx').on(t.tenantId, t.scriptId),
  ],
);

/** The staff block on a tenant's scripts (docs/design/part-19.md 3.1). */
export const scriptTenantPolicy = platformSchema.table(
  'script_tenant_policy',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    blocked: boolean('blocked').notNull(),
    reason: text('reason').notNull(),
    setBy: uuid('set_by').notNull(),
    setAt: at('set_at').notNull().defaultNow(),
  },
  (t) => [check('script_tenant_policy_reason_check', sql`length(btrim(${t.reason})) >= 10`)],
);

/** One row, `(1, null)`: when the two-person rule began (docs/design/part-19.md 3.1). */
export const scriptSettings = platformSchema.table(
  'script_settings',
  {
    id: integer('id').primaryKey(),
    twoPersonSince: at('two_person_since'),
  },
  (t) => [check('script_settings_id_check', sql`${t.id} = 1`)],
);

/** Sandbox copies of active versions; no foreign key, it outlives a deleted tenant. */
export const scriptDeployments = platformSchema.table(
  'script_deployments',
  {
    name: text('name').primaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    versionId: uuid('version_id').notNull(),
    deployedAt: at('deployed_at').notNull().defaultNow(),
    removedAt: at('removed_at'),
  },
  (t) => [index('script_deployments_live_idx').on(t.deployedAt).where(sql`${t.removedAt} is null`)],
);

/** Queued work on scripts: activation, test runs, notices; no foreign key (design 3.1). */
export const scriptOperations = platformSchema.table(
  'script_operations',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    scriptId: uuid('script_id'),
    versionId: uuid('version_id'),
    kind: text('kind').notNull(),
    state: text('state').notNull().default('queued'),
    requestedBy: uuid('requested_by').notNull(),
    payload: jsonb('payload').notNull().default(sql`'{}'`),
    cursor: jsonb('cursor').notNull().default(sql`'{}'`),
    result: jsonb('result'),
    errorCode: text('error_code'),
    attempts: integer('attempts').notNull().default(0),
    leaseUntil: at('lease_until'),
    createdAt: at('created_at').notNull().defaultNow(),
    startedAt: at('started_at'),
    finishedAt: at('finished_at'),
  },
  (t) => [
    check('script_operations_kind_check', sql`${t.kind} in ('activate', 'test', 'notice')`),
    check(
      'script_operations_state_check',
      sql`${t.state} in ('queued', 'running', 'done', 'failed')`,
    ),
    check(
      'script_operations_result_check',
      sql`${t.result} is null or octet_length(${t.result}::text) <= 131072`,
    ),
    index('script_operations_due_idx').on(t.state, t.createdAt),
    index('script_operations_tenant_idx').on(t.tenantId, t.createdAt.desc()),
  ],
);

/**
 * OAuth flows in progress (track TOAU, migration 3741): the SHA-256 of a one-time state and the
 * sealed PKCE verifier, ten minutes long; reached by erp_client only through
 * `platform_api.oauth_state_*`.
 */
export const oauthStates = platformSchema.table(
  'oauth_states',
  {
    stateHash: text('state_hash').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    connectionId: uuid('connection_id').notNull(),
    codeVerifierBox: jsonb('code_verifier_box').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    check('oauth_states_hash_check', sql`${t.stateHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'oauth_states_box_check',
      sql`jsonb_typeof(${t.codeVerifierBox}) = 'object' and octet_length(${t.codeVerifierBox}::text) <= 2048`,
    ),
    index('oauth_states_tenant_idx').on(t.tenantId, t.createdAt),
  ],
);

/**
 * The use of one API key in one UTC hour (track T09A, migration 0901); reached by erp_client only
 * through `platform_api.api_key_usage_*`.
 */
export const apiKeyHours = platformSchema.table(
  'api_key_hours',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    keyId: uuid('key_id').notNull(),
    hour: at('hour').notNull(),
    calls: integer('calls').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    addresses: text('addresses').array().notNull().default(sql`'{}'::text[]`),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.keyId, t.hour] })],
);

/**
 * One setting of a preset (track TSET, migration 3791): `plan:<plan key>` or a named preset,
 * written by staff; reached by erp_client only through `platform_api.module_setting_presets_of`.
 */
export const moduleSettingPresets = platformSchema.table(
  'module_setting_presets',
  {
    preset: text('preset').notNull(),
    module: text('module').notNull(),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by'),
  },
  (t) => [
    primaryKey({ columns: [t.preset, t.module, t.key] }),
    check(
      'module_setting_presets_preset_check',
      sql`${t.preset} ~ '^plan:[!-~]{1,64}$' or ${t.preset} ~ '^[a-z][a-z0-9_-]{0,39}$'`,
    ),
    check('module_setting_presets_module_check', sql`${t.module} ~ '^[a-z][a-z0-9_]{0,39}$'`),
    check(
      'module_setting_presets_key_check',
      sql`char_length(${t.key}) <= 64 and ${t.key} ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$'`,
    ),
    check('module_setting_presets_value_size', sql`octet_length(${t.value}::text) <= 32768`),
  ],
);

/**
 * One version of a segment's industry playbook (track TKNW2, migration 3711), written by staff;
 * reached by erp_client only through `platform_api.knowledge_playbook_published`.
 */
export const knowledgePlaybooks = platformSchema.table(
  'knowledge_playbooks',
  {
    segment: text('segment').notNull(),
    version: integer('version').notNull(),
    status: text('status').notNull(),
    origin: text('origin').notNull(),
    /** What staff asked for; a generation whose lease was lost starts again from it. */
    brief: jsonb('brief').notNull().default({}),
    document: jsonb('document'),
    sources: jsonb('sources').notNull().default([]),
    errorCode: text('error_code'),
    tokens: bigint('tokens', { mode: 'number' }).notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    leaseUntil: at('lease_until'),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    publishedAt: at('published_at'),
    publishedBy: uuid('published_by'),
  },
  (t) => [
    primaryKey({ columns: [t.segment, t.version] }),
    check('knowledge_playbooks_segment_check', sql`${t.segment} ~ '^[a-z][a-z0-9-]{0,39}$'`),
    check('knowledge_playbooks_version_check', sql`${t.version} >= 1`),
    check(
      'knowledge_playbooks_status_check',
      sql`${t.status} in ('generating', 'draft', 'published', 'retired', 'failed')`,
    ),
    check('knowledge_playbooks_origin_check', sql`${t.origin} in ('generated', 'edited')`),
    check(
      'knowledge_playbooks_document_check',
      sql`(${t.document} is not null) = (${t.status} in ('draft', 'published', 'retired'))`,
    ),
    check(
      'knowledge_playbooks_error_check',
      sql`(${t.errorCode} is not null) = (${t.status} = 'failed')`,
    ),
    check('knowledge_playbooks_error_code_check', sql`${t.errorCode} ~ '^[a-z][a-z0-9_]{0,63}$'`),
    check(
      'knowledge_playbooks_published_check',
      sql`${t.publishedAt} is not null or ${t.status} not in ('published', 'retired')`,
    ),
    check('knowledge_playbooks_tokens_check', sql`${t.tokens} >= 0`),
    check('knowledge_playbooks_attempts_check', sql`${t.attempts} >= 0`),
    check('knowledge_playbooks_document_size', sql`octet_length(${t.document}::text) <= 262144`),
    check('knowledge_playbooks_brief_size', sql`octet_length(${t.brief}::text) <= 4096`),
    uniqueIndex('knowledge_playbooks_published_idx')
      .on(t.segment)
      .where(sql`${t.status} = 'published'`),
    uniqueIndex('knowledge_playbooks_generating_idx')
      .on(t.segment)
      .where(sql`${t.status} = 'generating'`),
    index('knowledge_playbooks_lease_idx').on(t.status, t.leaseUntil),
  ],
);

/**
 * A Calendly route key held by one tenant's scheduling connection (track TSCH, migration 3722):
 * reached by erp_client only through `platform_api.schedule_route_*`.
 */
export const scheduleHookRoutes = platformSchema.table(
  'schedule_hook_routes',
  {
    kind: text('kind').notNull(),
    externalId: text('external_id').notNull(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    connectionId: uuid('connection_id').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.externalId] }),
    check('schedule_hook_routes_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_]{0,39}$'`),
    check(
      'schedule_hook_routes_external_id_len',
      sql`char_length(${t.externalId}) between 1 and 320`,
    ),
    index('schedule_hook_routes_tenant_idx').on(t.tenantId),
  ],
);

const AUTOMATION_KEY = "'^[a-z]+([.][a-z_]+)+$'";

/**
 * An automation and which of its versions is in use (track TSI1, migration 4400). Every move is one
 * update with a compare on `rev`; erp_admin may not delete a row.
 */
export const automations = platformSchema.table(
  'automations',
  {
    key: text('key').primaryKey(),
    inUse: integer('in_use'),
    previous: integer('previous'),
    base: integer('base'),
    replacedAt: at('replaced_at'),
    calmUntil: at('calm_until'),
    burstLeast: integer('burst_least'),
    burstAll: boolean('burst_all').notNull().default(false),
    burstPutInUse: integer('burst_put_in_use'),
    burstReturned: integer('burst_returned'),
    burstLastAt: at('burst_last_at'),
    obstacle: text('obstacle'),
    improverRestUntil: at('improver_rest_until'),
    /** The hash of the base (the text of the code) last seen in a running process. */
    baseSeen: text('base_seen'),
    baseSeenSince: at('base_seen_since'),
    releasedAt: at('released_at'),
    releasedBy: uuid('released_by'),
    rev: integer('rev').notNull().default(0),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'automations_key_check',
      sql`${t.key} ~ ${sql.raw(AUTOMATION_KEY)} and char_length(${t.key}) <= 60`,
    ),
    check(
      'automations_numbers_check',
      sql`${t.inUse} >= 1 and ${t.previous} >= 1 and ${t.base} >= 1`,
    ),
    check(
      'automations_burst_check',
      sql`${t.burstLeast} >= 0 and ${t.burstPutInUse} >= 0 and ${t.burstReturned} >= 0`,
    ),
    check('automations_obstacle_check', sql`char_length(${t.obstacle}) <= 500`),
    check('automations_base_seen_check', sql`${t.baseSeen} ~ '^[0-9a-f]{64}$'`),
    check('automations_rev_check', sql`${t.rev} >= 0`),
  ],
);

/**
 * One version of an automation (migration 4400). erp_admin inserts it and may update only `state`,
 * `setAside`, `attempt`, `limitsRev` and `lastInUseAt`: a content never changes.
 */
export const automationVersions = platformSchema.table(
  'automation_versions',
  {
    key: text('key')
      .notNull()
      .references(() => automations.key),
    number: integer('number').notNull(),
    parent: integer('parent'),
    origin: text('origin').notNull(),
    fork: boolean('fork').notNull().default(false),
    format: integer('format').notNull(),
    content: jsonb('content').notNull(),
    sha256: text('sha256').notNull(),
    state: text('state').notNull(),
    setAside: boolean('set_aside').notNull().default(false),
    attempt: integer('attempt').notNull().default(0),
    limitsRev: integer('limits_rev'),
    /** Set by every move, on the version that goes and on the one that comes. */
    lastInUseAt: at('last_in_use_at'),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.number] }),
    unique('automation_versions_content_key').on(t.key, t.format, t.sha256),
    check('automation_versions_number_check', sql`${t.number} >= 1`),
    check('automation_versions_parent_check', sql`${t.parent} >= 1`),
    check('automation_versions_origin_check', sql`${t.origin} in ('code', 'improver', 'staff')`),
    check('automation_versions_format_check', sql`${t.format} >= 1`),
    check('automation_versions_content_check', sql`jsonb_typeof(${t.content}) = 'object'`),
    check('automation_versions_content_size', sql`octet_length(${t.content}::text) <= 98304`),
    check('automation_versions_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check(
      'automation_versions_state_check',
      sql`${t.state} in ('written', 'checking', 'refused', 'ready', 'trial', 'in_use', 'kept', 'returned', 'no_better', 'undecided', 'waits_for_staff')`,
    ),
    check('automation_versions_attempt_check', sql`${t.attempt} >= 0`),
    check('automation_versions_limits_rev_check', sql`${t.limitsRev} >= 0`),
    index('automation_versions_returned_idx')
      .on(t.key)
      .where(sql`${t.setAside} or ${t.state} in ('returned', 'refused')`),
  ],
);

/**
 * What happened to an automation (migration 4400): insert only, also for erp_admin, and never with
 * a tenant's id in it. Key `''`: about all automations.
 */
export const automationEvents = platformSchema.table(
  'automation_events',
  {
    id: uuid('id').primaryKey(),
    key: text('key').notNull(),
    number: integer('number'),
    event: text('event').notNull(),
    code: text('code'),
    detail: jsonb('detail').notNull().default({}),
    staffId: uuid('staff_id'),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'automation_events_key_check',
      sql`${t.key} = '' or (${t.key} ~ ${sql.raw(AUTOMATION_KEY)} and char_length(${t.key}) <= 60)`,
    ),
    check('automation_events_number_check', sql`${t.number} >= 1`),
    check('automation_events_event_check', sql`${t.event} ~ '^[a-z][a-z_]{0,39}$'`),
    check('automation_events_code_check', sql`char_length(${t.code}) <= 64`),
    check('automation_events_detail_check', sql`jsonb_typeof(${t.detail}) = 'object'`),
    check('automation_events_detail_size', sql`octet_length(${t.detail}::text) <= 4096`),
    index('automation_events_key_idx').on(t.key, t.at.desc(), t.id.desc()),
    index('automation_events_at_idx').on(t.at.desc(), t.id.desc()),
  ],
);

/**
 * The switches of staff (migration 4400): for all automations, one automation, one tenant (key
 * `''`), or one tenant and automation; the zero id stands for "no tenant". `autoBase*` is the
 * tick's own switch, never touched by staff's calls.
 */
export const automationSwitches = platformSchema.table(
  'automation_switches',
  {
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    freeze: boolean('freeze').notNull().default(false),
    base: boolean('base').notNull().default(false),
    rev: integer('rev').notNull().default(0),
    setBy: uuid('set_by'),
    at: at('at').notNull().defaultNow(),
    autoBaseFor: integer('auto_base_for'),
    autoBaseUntil: at('auto_base_until'),
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.key, t.tenantId] }),
    check(
      'automation_switches_key_check',
      sql`${t.key} = '' or (${t.key} ~ ${sql.raw(AUTOMATION_KEY)} and char_length(${t.key}) <= 60)`,
    ),
    check(
      'automation_switches_scope_check',
      sql`case ${t.scope}
        when 'all' then ${t.key} = '' and ${t.tenantId} = '00000000-0000-0000-0000-000000000000'
        when 'automation' then ${t.key} <> '' and ${t.tenantId} = '00000000-0000-0000-0000-000000000000'
        when 'tenant' then ${t.tenantId} <> '00000000-0000-0000-0000-000000000000'
        else false end`,
    ),
    check('automation_switches_rev_check', sql`${t.rev} >= 0`),
    check('automation_switches_auto_base_for_check', sql`${t.autoBaseFor} >= 1`),
    index('automation_switches_tenant_idx').on(t.tenantId),
  ],
);

/**
 * What a version did for one tenant on one UTC day (migration 4401): set as a whole by
 * `platform_api.automation_totals_put`, counts and figures only. `trialId` is the zero id outside
 * a trial.
 */
export const automationTotals = platformSchema.table(
  'automation_totals',
  {
    key: text('key').notNull(),
    number: integer('number').notNull(),
    trialId: uuid('trial_id').notNull(),
    stage: integer('stage').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    day: date('day').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    units: integer('units').notNull(),
    counted: integer('counted').notNull(),
    runs: integer('runs').notNull(),
    failures: integer('failures').notNull(),
    touches: integer('touches').notNull(),
    mosts: integer('mosts').notNull(),
    quiet: jsonb('quiet').notNull(),
    dueAt: at('due_at'),
    pairs: integer('pairs').notNull().default(0),
    figures: jsonb('figures').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.number, t.trialId, t.stage, t.tenantId, t.day] }),
    check(
      'automation_totals_key_check',
      sql`${t.key} ~ ${sql.raw(AUTOMATION_KEY)} and char_length(${t.key}) <= 60`,
    ),
    check('automation_totals_number_check', sql`${t.number} >= 1`),
    check('automation_totals_stage_check', sql`${t.stage} between 0 and 4`),
    check(
      'automation_totals_counts_check',
      sql`${t.units} >= 0 and ${t.counted} >= 0 and ${t.runs} >= 0 and ${t.failures} >= 0 and ${t.touches} >= 0 and ${t.mosts} >= 0`,
    ),
    check('automation_totals_pairs_check', sql`${t.pairs} between 0 and 5`),
    check('automation_totals_quiet_check', sql`jsonb_typeof(${t.quiet}) = 'object'`),
    check('automation_totals_figures_check', sql`jsonb_typeof(${t.figures}) = 'object'`),
    index('automation_totals_tenant_idx').on(t.tenantId),
    index('automation_totals_day_idx').on(t.day),
    index('automation_totals_due_idx')
      .on(t.dueAt)
      .where(sql`${t.dueAt} is not null and ${t.counted} > 0`),
  ],
);
