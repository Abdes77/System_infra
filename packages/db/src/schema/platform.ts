// Drizzle definitions of the tables of schema `platform` (docs/ARCHITECTURE.md section 3).
// Used by the admin role only: the client role has no privilege on these tables and reaches
// them through the functions of `platform_api` (`platformApi()`). The migrations in
// packages/db/migrations/platform are the source of the real tables; this file only describes
// them to the query builder.

import { type SQL, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const platformSchema = pgSchema('platform');

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const databases = platformSchema.table('databases', {
  id: text('id').primaryKey(),
  region: text('region').notNull(),
  note: text('note'),
});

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

// The seven tables of the staff side of advertising (track TADO, migration 4180). Null is "not
// known" and never 0. erp_client has no right on them and no function reaches them.
const adsPlatformName = (column: AnyPgColumn) =>
  sql`${column} in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')`;
const adsCode = (column: AnyPgColumn) => sql`${column} ~ '^[a-z][a-z0-9_]{0,59}$'`;
/** A json array of codes; `strict` keeps a nested array from being looked into. */
const adsCodes = (column: AnyPgColumn) =>
  sql`jsonb_typeof(${column}) = 'array' and not jsonb_path_exists(${column}, 'strict $[*] ? (!(@.type() == "string" && @ like_regex "^[a-z][a-z0-9_]{0,59}$"))', '{}', true)`;
/** One check `<table>_<column>_check` per column: a count or an amount is never negative. */
const adsNotNegative = (table: string, columns: readonly AnyPgColumn[]) =>
  columns.map((c) => check(`${table}_${c.name}_check`, sql`${c} >= 0`));
const adsAmount = (name: string) => bigint(name, { mode: 'number' });

/** One row per tenant: the summary the staff pass rewrites (Q41.1901). */
export const adsOverview = platformSchema.table(
  'ads_overview',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    refreshedAt: at('refreshed_at'),
    state: text('state'),
    stoppedBy: text('stopped_by'),
    mode: text('mode'),
    currency: char('currency', { length: 3 }),
    budgetMinor: adsAmount('budget_minor'),
    ceilingMinor: adsAmount('ceiling_minor'),
    ceilingDefault: boolean('ceiling_default'),
    spentMinor: adsAmount('spent_minor'),
    unlistedMinor: adsAmount('unlisted_minor'),
    fundsLeftMinor: adsAmount('funds_left_minor'),
    shareMinor: adsAmount('share_minor'),
    budgetUsdCents: adsAmount('budget_usd_cents'),
    spentUsdCents: adsAmount('spent_usd_cents'),
    worstUsdCents: adsAmount('worst_usd_cents'),
    managed: integer('managed'),
    connected: integer('connected'),
    campaigns: integer('campaigns'),
    proposed: integer('proposed'),
    inDoubt: integer('in_doubt'),
    failedDay: integer('failed_day'),
    openTasks: integer('open_tasks'),
    testsRunning: integer('tests_running'),
    figuresThrough: date('figures_through', { mode: 'string' }),
    health: text('health'),
    healthRank: smallint('health_rank').generatedAlwaysAs(
      (): SQL =>
        sql`case ${adsOverview.health} when 'bad' then 0 when 'watch' then 1 when 'ok' then 2 else 3 end`,
    ),
    reasons: jsonb('reasons').notNull().default(sql`'[]'`),
    indexAt: at('index_at'),
    indexId: uuid('index_id'),
    offAt: at('off_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('ads_overview_state_check', sql`${t.state} in ('off', 'starting', 'on', 'stopping')`),
    check('ads_overview_stopped_by_check', sql`${t.stoppedBy} in ('tenant', 'staff')`),
    check('ads_overview_mode_check', adsCode(t.mode)),
    check('ads_overview_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    ...adsNotNegative('ads_overview', [
      t.budgetMinor,
      t.ceilingMinor,
      t.spentMinor,
      t.unlistedMinor,
      t.fundsLeftMinor,
      t.shareMinor,
      t.budgetUsdCents,
      t.spentUsdCents,
      t.worstUsdCents,
      t.managed,
      t.connected,
      t.campaigns,
      t.proposed,
      t.inDoubt,
      t.failedDay,
      t.openTasks,
      t.testsRunning,
    ]),
    check('ads_overview_health_check', sql`${t.health} in ('ok', 'watch', 'bad')`),
    check('ads_overview_reasons_check', adsCodes(t.reasons)),
    // A sort or a cursor uses these very expressions.
    index('ads_overview_worst_idx').on(
      sql`coalesce(${t.worstUsdCents}, -1) desc`,
      t.tenantId.desc(),
    ),
    index('ads_overview_spent_idx').on(
      sql`coalesce(${t.spentUsdCents}, -1) desc`,
      t.tenantId.desc(),
    ),
    index('ads_overview_health_idx').on(t.healthRank, t.tenantId),
  ],
);

/** The overview of one tenant per platform and origin of the account. */
export const adsOverviewPlatforms = platformSchema.table(
  'ads_overview_platforms',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    origin: text('origin').notNull(),
    accounts: integer('accounts').notNull(),
    paused: integer('paused').notNull(),
    campaigns: integer('campaigns').notNull(),
    spentUsdCents: adsAmount('spent_usd_cents'),
    figuresThrough: date('figures_through', { mode: 'string' }),
    stopCauses: jsonb('stop_causes').notNull().default(sql`'[]'`),
    readAt: at('read_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.platform, t.origin] }),
    check('ads_overview_platforms_platform_check', adsPlatformName(t.platform)),
    check('ads_overview_platforms_origin_check', sql`${t.origin} in ('managed', 'connected')`),
    ...adsNotNegative('ads_overview_platforms', [
      t.accounts,
      t.paused,
      t.campaigns,
      t.spentUsdCents,
    ]),
    check('ads_overview_platforms_stop_causes_check', adsCodes(t.stopCauses)),
    index('ads_overview_platforms_platform_idx').on(t.platform, t.tenantId),
  ],
);

/** The changes of every tenant as codes, times and ids; `made_at` is the change's `created_at`. */
export const adsChangeIndex = platformSchema.table(
  'ads_change_index',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    changeId: uuid('change_id').notNull(),
    accountId: uuid('account_id'),
    platform: text('platform').notNull(),
    kind: text('kind').notNull(),
    basis: text('basis'),
    reason: text('reason'),
    state: text('state').notNull(),
    waitReason: text('wait_reason'),
    raising: boolean('raising').notNull(),
    errorClass: text('error_class'),
    errorCode: text('error_code'),
    undoOf: uuid('undo_of'),
    madeAt: at('made_at').notNull(),
    movedAt: at('moved_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.changeId] }),
    check('ads_change_index_platform_check', adsPlatformName(t.platform)),
    check('ads_change_index_kind_check', adsCode(t.kind)),
    check('ads_change_index_basis_check', adsCode(t.basis)),
    check('ads_change_index_reason_check', adsCode(t.reason)),
    check('ads_change_index_state_check', adsCode(t.state)),
    check('ads_change_index_wait_reason_check', adsCode(t.waitReason)),
    check(
      'ads_change_index_error_class_check',
      sql`${t.errorClass} in ('auth', 'permission', 'rate', 'quota', 'policy', 'billing', 'invalid', 'notFound', 'conflict', 'transient', 'unknown', 'other')`,
    ),
    check('ads_change_index_error_code_check', sql`${t.errorCode} ~ '^[A-Za-z0-9_.:/-]{1,100}$'`),
    index('ads_change_index_made_idx').on(t.madeAt.desc(), t.tenantId.desc(), t.changeId.desc()),
    index('ads_change_index_platform_idx').on(
      t.platform,
      t.madeAt.desc(),
      t.tenantId.desc(),
      t.changeId.desc(),
    ),
    index('ads_change_index_state_idx').on(
      t.state,
      t.madeAt.desc(),
      t.tenantId.desc(),
      t.changeId.desc(),
    ),
    index('ads_change_index_platform_state_idx').on(
      t.platform,
      t.state,
      t.madeAt.desc(),
      t.tenantId.desc(),
      t.changeId.desc(),
    ),
    index('ads_change_index_open_idx')
      .on(t.tenantId, t.updatedAt)
      .where(sql`${t.state} in ('proposed', 'waiting', 'ready', 'sending', 'unknown')`),
  ],
);

/** Requests to one platform in 10 minutes, and the most in one second of them. */
export const adsQuotaSlots = platformSchema.table(
  'ads_quota_slots',
  {
    platform: text('platform').notNull(),
    slot: at('slot').notNull(),
    used: adsAmount('used').notNull(),
    peak: integer('peak').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.slot] }),
    check('ads_quota_slots_platform_check', adsPlatformName(t.platform)),
    ...adsNotNegative('ads_quota_slots', [t.used, t.peak]),
  ],
);

/** What staff know of a platform; the migration inserts five rows, none for `amazon`. */
export const adsPlatformFacts = platformSchema.table(
  'ads_platform_facts',
  {
    platform: text('platform').primaryKey(),
    versionEndsOn: date('version_ends_on', { mode: 'string' }),
    versionFor: text('version_for'),
    versionCheckedAt: at('version_checked_at'),
    dailyLimit: adsAmount('daily_limit'),
    setBy: uuid('set_by'),
    note: text('note'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('ads_platform_facts_platform_check', adsPlatformName(t.platform)),
    check('ads_platform_facts_version_for_check', sql`${t.versionFor} ~ '^[A-Za-z0-9._-]{1,40}$'`),
    ...adsNotNegative('ads_platform_facts', [t.dailyLimit]),
    check('ads_platform_facts_note_check', sql`char_length(${t.note}) <= 500`),
  ],
);

/** One row (`id` 1): the switch of the pass and when a walk last began. */
export const adsOverviewState = platformSchema.table(
  'ads_overview_state',
  {
    id: smallint('id').primaryKey(),
    offAt: at('off_at'),
    offBy: uuid('off_by'),
    reason: text('reason'),
    onSince: at('on_since'),
    lastWalkBeganAt: at('last_walk_began_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('ads_overview_state_id_check', sql`${t.id} = 1`),
    check('ads_overview_state_reason_check', sql`char_length(${t.reason}) <= 500`),
  ],
);

/** What the last reading of a tenant at one platform saw that matters for a stop. */
export const adsStopChecks = platformSchema.table(
  'ads_stop_checks',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    readAt: at('read_at'),
    structureAt: at('structure_at'),
    openAccounts: integer('open_accounts'),
    campaigns: integer('campaigns'),
    inFlight: integer('in_flight'),
    quietSince: at('quiet_since'),
    keyOff: boolean('key_off'),
    problem: text('problem'),
    triedAt: at('tried_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.platform] }),
    check('ads_stop_checks_platform_check', adsPlatformName(t.platform)),
    ...adsNotNegative('ads_stop_checks', [t.openAccounts, t.campaigns, t.inFlight]),
    check('ads_stop_checks_problem_check', sql`${t.problem} in ('unreadable', 'slow')`),
    index('ads_stop_checks_tried_idx').on(t.platform, t.triedAt),
  ],
);
