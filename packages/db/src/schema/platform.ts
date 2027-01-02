// Drizzle definitions of the tables of schema `platform` (docs/ARCHITECTURE.md section 3).
// Used by the admin role only: the client role has no privilege on these tables and reaches
// them through the functions of `platform_api` (`platformApi()`). The migrations in
// packages/db/migrations/platform are the source of the real tables; this file only describes
// them to the query builder.

import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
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
    // What `provider_ref` said of a database that was removed (migration 3016); null for any other.
    removedRef: jsonb('removed_ref'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    sizeMeasuredAt: at('size_measured_at'),
    touchedAt: at('touched_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    // `not valid` in the catalog (3115): rows from before it were not read.
    check('databases_id_check', sql`${t.id} ~ '^[a-z][a-z0-9_]{0,30}$'`),
    check('databases_kind_check', sql`${t.kind} in ('shared', 'dedicated', 'restore')`),
    check('databases_host_check', sql`${t.host} in ('neon', 'postgres', 'local')`),
    check(
      'databases_state_check',
      sql`${t.state} in ('preparing', 'active', 'draining', 'disabled', 'retired')`,
    ),
    check('databases_max_tenants_check', sql`${t.maxTenants} > 0`),
    check('databases_max_bytes_check', sql`${t.maxBytes} > 0`),
    check('databases_provider_ref_check', sql`jsonb_typeof(${t.providerRef}) = 'object'`),
    check('databases_removed_ref_check', sql`jsonb_typeof(${t.removedRef}) = 'object'`),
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

// What each registered database has (migration 3010): written by `pnpm db:migrate --all` and
// `--database <id>` as the migrator; erp_admin only reads it.
export const databaseVersions = platformSchema.table('database_versions', {
  databaseId: text('database_id')
    .primaryKey()
    .references(() => databases.id),
  applied: integer('applied').notNull(),
  latest: text('latest').notNull(),
  filesSha256: text('files_sha256').notNull(),
  migratedAt: at('migrated_at').notNull().defaultNow(),
});

// Which databases passed the gate of the registry (migration 3011): written by `setDatabase` as the
// migrator when it opens one; erp_admin only reads it.
export const databaseChecks = platformSchema.table('database_checks', {
  databaseId: text('database_id')
    .primaryKey()
    .references(() => databases.id, { onDelete: 'cascade' }),
  checkedAt: at('checked_at').notNull().defaultNow(),
});

/**
 * The regions (migration 3110): `serving_region` is the region whose deployment serves it. Only
 * the migrator writes here.
 */
export const regions = platformSchema.table(
  'regions',
  {
    id: text('id').primaryKey(),
    servingRegion: text('serving_region')
      .notNull()
      .references((): AnyPgColumn => regions.id),
    open: boolean('open').notNull().default(false),
    hostingRegion: text('hosting_region'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    check('regions_id_check', sql`${t.id} ~ '^[a-z]{2,8}$'`),
    check('regions_hosting_region_check', sql`${t.hostingRegion} ~ '^[a-z]{3}[0-9]$'`),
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
  /** The currency a visitor is shown, kept by `plan_price_use` and `plan_price_stop` (migration 4220). */
  saleCurrency: text('sale_currency'),
  /** The family of the offer a company can go on with once its plan has ended (migration 4247); null: none. */
  nextFamily: uuid('next_family'),
});

/** Who sells (migration 4220): only read; a second company is a second row, by migration. */
export const sellers = platformSchema.table('sellers', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  active: boolean('active').notNull().default(true),
});

/**
 * Every price of a plan as a line (migration 4220): written only through `platform_api.plan_price_*`.
 * The database refuses a change of what a line says, and its removal.
 */
export const planPrices = platformSchema.table(
  'plan_prices',
  {
    id: uuid('id').primaryKey(),
    planKey: text('plan_key')
      .notNull()
      .references(() => plans.key),
    seller: text('seller')
      .notNull()
      .default('us')
      .references(() => sellers.key),
    livemode: boolean('livemode').notNull(),
    currency: text('currency').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    interval: text('interval', { enum: ['month', 'year'] }).notNull(),
    tax: text('tax', { enum: ['exclusive', 'inclusive'] })
      .notNull()
      .default('exclusive'),
    stripePriceId: text('stripe_price_id').unique(),
    inUse: boolean('in_use').notNull().default(false),
    createdBy: uuid('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    usedFrom: at('used_from'),
    usedUntil: at('used_until'),
  },
  (t) => [
    uniqueIndex('plan_prices_in_use_key')
      .on(t.planKey, t.seller, t.livemode, t.currency, t.interval)
      .where(sql`${t.inUse}`),
    index('plan_prices_plan_idx').on(t.planKey, t.livemode),
    check('plan_prices_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('plan_prices_amount_check', sql`${t.amountMinor} between 1 and 9007199254740991`),
    check('plan_prices_interval_check', sql`${t.interval} in ('month', 'year')`),
    check('plan_prices_tax_check', sql`${t.tax} in ('exclusive', 'inclusive')`),
    check('plan_prices_stripe_check', sql`${t.stripePriceId} ~ '^[!-~]{1,255}$'`),
    check(
      'plan_prices_in_use_check',
      sql`not ${t.inUse} or (${t.stripePriceId} is not null and ${t.usedFrom} is not null and ${t.usedUntil} is null)`,
    ),
  ],
);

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
    requestedAt: at('requested_at').notNull().defaultNow(),
    checkedAt: at('checked_at'),
    failingSince: at('failing_since'),
    /** Who takes the name off the hosting, and until when nobody else does (migration 6003). */
    releaseLease: uuid('release_lease'),
    releaseUntil: at('release_until'),
  },
  (t) => [
    check('tenant_domains_hostname_lower', sql`${t.hostname} = lower(${t.hostname})`),
    check('tenant_domains_kind_check', sql`${t.kind} in ('subdomain', 'custom')`),
    check('tenant_domains_status_check', sql`${t.status} in ('active', 'pending')`),
    index('tenant_domains_tenant_idx').on(t.tenantId),
  ],
);

/**
 * The names of the tenants' portals (migration 2002). Reached by erp_client only through
 * `platform_api.portal_domain_*`.
 */
export const portalDomains = platformSchema.table(
  'portal_domains',
  {
    hostname: text('hostname').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    status: text('status', { enum: ['pending', 'active'] }).notNull(),
    requestedAt: at('requested_at').notNull().defaultNow(),
    verifiedAt: at('verified_at'),
    checkedAt: at('checked_at'),
    failingSince: at('failing_since'),
    /** Who takes the name off the hosting, and until when nobody else does (migration 6003). */
    releaseLease: uuid('release_lease'),
    releaseUntil: at('release_until'),
  },
  (t) => [
    check('portal_domains_hostname_check', sql`${t.hostname} = lower(${t.hostname})`),
    check('portal_domains_status_check', sql`${t.status} in ('pending', 'active')`),
    index('portal_domains_tenant_idx').on(t.tenantId),
  ],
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
    /** The workspace counts as gone since this moment at the earliest (migration 5990); no say in access. */
    goneFloor: at('gone_floor'),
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
  /** A copy for staff's lists (migration 4220); it never decides a charge. */
  priceId: uuid('price_id').references(() => planPrices.id),
  /**
   * The hold of a workspace whose subscription is over (migration 5990): open until `endHoldUntil`
   * (infinity: until it was told), for a last paid day up to `endHoldFor`, set at `endHoldAt`.
   */
  endHoldFor: at('end_hold_for'),
  endHoldAt: at('end_hold_at'),
  endHoldUntil: at('end_hold_until'),
  /** When the customer last cancelled, or took that back, while a closing was not settled (migration 5997). */
  endPressedAt: at('end_pressed_at'),
  /**
   * The ids of its subscriptions, all of them over, when it went on with an offer after its plan (migrations 4247
   * and 6190); null: it did not, or bought again since.
   */
  leftSubscriptions: text('left_subscriptions').array(),
});

/**
 * Another price of its plan that staff gave one company (migration 4245), at most one open per company. What
 * was given never changes, and a row goes only with the company: the database refuses both.
 */
export const tenantPrices = platformSchema.table(
  'tenant_prices',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    priceId: uuid('price_id')
      .notNull()
      .references(() => planPrices.id),
    /** The line it held before; null: none, or a price that is no line of ours. */
    wasPriceId: uuid('was_price_id').references(() => planPrices.id),
    /** Null: the company had none that runs, and holds this price since it was given. */
    stripeSubscriptionId: text('stripe_subscription_id'),
    reason: text('reason').notNull(),
    givenBy: uuid('given_by').notNull(),
    givenAt: at('given_at').notNull().defaultNow(),
    notBefore: at('not_before'),
    toldAt: at('told_at'),
    appliedAt: at('applied_at'),
    endedAt: at('ended_at'),
    endedWhy: text('ended_why', {
      enum: ['replaced', 'taken_back', 'plan_changed', 'subscription_over'],
    }),
    /** When the sweep was last handed it, when its price was last seen to be paid, when Stripe was last asked for it, and when the company was told that it does not come (migration 4246). */
    claimedAt: at('claimed_at'),
    notedAt: at('noted_at'),
    sentAt: at('sent_at'),
    backToldAt: at('back_told_at'),
  },
  (t) => [
    uniqueIndex('tenant_prices_open_key')
      .on(t.tenantId)
      .where(sql`${t.appliedAt} is null and ${t.endedAt} is null`),
    index('tenant_prices_tenant_idx').on(t.tenantId, t.givenAt),
    check('tenant_prices_reason_check', sql`char_length(${t.reason}) between 1 and 500`),
    check(
      'tenant_prices_why_check',
      sql`${t.endedWhy} in ('replaced', 'taken_back', 'plan_changed', 'subscription_over')`,
    ),
    check('tenant_prices_ended_check', sql`(${t.endedAt} is null) = (${t.endedWhy} is null)`),
    check('tenant_prices_over_check', sql`${t.appliedAt} is null or ${t.endedAt} is null`),
  ],
);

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
  /** The region its workspace will live in, set by `signup_set_region` (migration 3110). */
  region: text('region').notNull().default('eu'),
  /** The price it was shown and pays (migration 4220). */
  priceId: uuid('price_id').references(() => planPrices.id),
});

/**
 * What each company paid (migration 4312), one row per paid invoice line, refund and dispute:
 * written only through `platform_api.revenue_put`. No foreign key: the rows outlive the company,
 * `tenantId` is null once it is deleted.
 */
export const revenueEntries = platformSchema.table(
  'revenue_entries',
  {
    source: text('source', {
      enum: ['invoice', 'refund', 'refund_failed', 'dispute', 'dispute_won'],
    }).notNull(),
    sourceId: text('source_id').notNull(),
    line: text('line').notNull(),
    tenantId: uuid('tenant_id'),
    userId: uuid('user_id'),
    signedUpAt: at('signed_up_at'),
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    paidAt: at('paid_at').notNull(),
    periodFrom: at('period_from').notNull(),
    periodTo: at('period_to').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.source, t.sourceId, t.line] }),
    index('revenue_entries_user_idx').on(t.userId).where(sql`${t.userId} is not null`),
    index('revenue_entries_tenant_idx').on(t.tenantId).where(sql`${t.tenantId} is not null`),
    index('revenue_entries_paid_idx').on(t.paidAt).where(sql`${t.userId} is not null`),
    check(
      'revenue_entries_source_check',
      sql`${t.source} in ('invoice', 'refund', 'refund_failed', 'dispute', 'dispute_won')`,
    ),
    check('revenue_entries_source_id_check', sql`char_length(${t.sourceId}) between 1 and 255`),
    check('revenue_entries_line_check', sql`char_length(${t.line}) between 1 and 255`),
    check('revenue_entries_amount_check', sql`${t.amountMinor} <> 0`),
    check('revenue_entries_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('revenue_entries_period_check', sql`${t.periodTo} >= ${t.periodFrom}`),
  ],
);

/**
 * When the people of deleted signups signed up (migration 4314); `people` of each moment count
 * nowhere else. Written and read by staff processes only. It holds no id, name or address, but is
 * not anonymous in the strict sense: with staff rights on the database a row can be joined to the
 * deletion's certificate and audit row by the transaction number (`xmin`) the database keeps beside
 * each row. Rows older than 180 days are cleared, except the newest of them, which stays.
 */
export const deletedSignups = platformSchema.table(
  'deleted_signups',
  {
    signedUpAt: at('signed_up_at').primaryKey(),
    people: integer('people').notNull(),
  },
  (t) => [check('deleted_signups_people_check', sql`${t.people} >= 0`)],
);

/**
 * Which names of a customer's own were held (migration 2090), by a keyed hash; reached through
 * `platform_api.hostname_hold` and `hostname_held_by_other` only. The row outlives its tenant on
 * purpose, without the tenant's id.
 */
export const hostnameHolds = platformSchema.table(
  'hostname_holds',
  {
    nameHash: text('name_hash').primaryKey(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    heldAt: at('held_at').notNull().defaultNow(),
  },
  (t) => [
    index('hostname_holds_tenant_idx').on(t.tenantId),
    check('hostname_holds_name_hash_check', sql`${t.nameHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * The calls to the hosting about a customer's name that are under way (migration 6007); written through
 * `platform_api.hosting_call_begin` and `hosting_call_end` only. A standing one keeps the name from
 * every other tenant (a trigger on the three tables of names).
 */
export const hostingCalls = platformSchema.table(
  'hosting_calls',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    hostname: text('hostname').notNull(),
    until: at('until').notNull(),
  },
  (t) => [
    index('hosting_calls_hostname_idx').on(t.hostname),
    index('hosting_calls_tenant_idx').on(t.tenantId),
  ],
);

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

/**
 * The payment events whose work is done. A row is written after the work, with what came of it
 * (`platform_api.billing_event_done`, `billing_event_applied`, `billing_event_older`; then
 * `billing_event_finish` ends the run's claim, migration 0647), or before it by a build that still
 * calls `platform_api.billing_event_once`. `outcome`: `older` for one that was not applied
 * because a later one was, `missing` for one applied although Stripe has no such subscription
 * (migration 5983); null for any other.
 */
export const billingEvents = platformSchema.table('billing_events', {
  eventId: text('event_id').primaryKey(),
  receivedAt: at('received_at').notNull().defaultNow(),
  outcome: text('outcome', { enum: ['older', 'missing'] }),
});

/**
 * The payment events a run took and that are not done yet (migration 0647): `token` and
 * `claimedAt` name the run that holds one and since when, both null when none does; `firstAt`
 * and `tries` say since when and how often it was taken.
 */
export const billingEventClaims = platformSchema.table('billing_event_claims', {
  eventId: text('event_id').primaryKey(),
  token: uuid('token'),
  claimedAt: at('claimed_at'),
  firstAt: at('first_at').notNull().defaultNow(),
  tries: integer('tries').notNull().default(1),
});

/**
 * What is noted about a subscription that ends (migration 5990), by its Stripe id, of no tenant by name:
 * whether nobody paid for its period, whether its end had been asked for, when we first heard that Stripe
 * gave it up, whether a debt clock ran for it, whether the 14 days of that debt have their day for good, when
 * a payment was heard of while it was given up, and when Stripe was asked about an end that is late.
 */
export const billingEndChecks = platformSchema.table('billing_end_checks', {
  stripeSubscriptionId: text('stripe_subscription_id').primaryKey(),
  periodUnpaid: boolean('period_unpaid').notNull().default(false),
  endAsked: boolean('end_asked').notNull().default(false),
  debtHeardAt: at('debt_heard_at'),
  debtKnown: boolean('debt_known').notNull().default(false),
  dayStands: boolean('day_stands').notNull().default(false),
  paidAt: at('paid_at'),
  paidUntil: at('paid_until'),
  backAt: at('back_at'),
  holdFrom: at('hold_from'),
  nowAskedAt: at('now_asked_at'),
  firstAskedAt: at('first_asked_at'),
  askedAt: at('asked_at'),
  answeredAt: at('answered_at'),
  reportedAt: at('reported_at'),
});

/**
 * The end of an older subscription that holds a debt, asked for by a cancellation (migrations 5994 and 5995), by
 * its Stripe id, of no tenant by name: the last paid day, when Stripe was last asked, whether a request may have
 * reached it whose outcome is not known, the end it asked for, and the end Stripe has with the last paid day it was
 * set for and whether it was asked for here (`ours`) or by staff. Gone once the subscription is paid or over.
 */
export const billingEndWishes = platformSchema.table('billing_end_wishes', {
  stripeSubscriptionId: text('stripe_subscription_id').primaryKey(),
  lastDay: at('last_day').notNull(),
  triedAt: at('tried_at').notNull().defaultNow(),
  underWay: boolean('under_way').notNull().default(true),
  setEnd: at('set_end'),
  setFor: at('set_for'),
  ours: boolean('ours').notNull().default(false),
  askedEnd: at('asked_end'),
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
 * The releases of the place catalogue of lead finding (track TLFC, migration 3900): no tenant, at
 * most one `active`. `cleanedAt`: its files are gone. erp_admin only reads it; the switch is
 * `platform_api.finder_catalogue_activate`, erp_client reads `platform_api.finder_catalogue_active`.
 */
export const finderCatalogues = platformSchema.table(
  'finder_catalogues',
  {
    release: text('release').primaryKey(),
    source: text('source').notNull(),
    state: text('state').notNull(),
    places: bigint('places', { mode: 'number' }),
    countries: jsonb('countries').notNull().default({}),
    measured: jsonb('measured').notNull().default({}),
    importedAt: at('imported_at'),
    activatedAt: at('activated_at'),
    cleanedAt: at('cleaned_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'finder_catalogues_release_check',
      sql`${t.release} ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}[.][0-9]{1,3}$'`,
    ),
    check('finder_catalogues_source_check', sql`${t.source} in ('overture')`),
    check(
      'finder_catalogues_state_check',
      sql`${t.state} in ('importing', 'ready', 'active', 'old')`,
    ),
    check('finder_catalogues_places_check', sql`${t.places} >= 0`),
    check('finder_catalogues_countries_check', sql`jsonb_typeof(${t.countries}) = 'object'`),
    check('finder_catalogues_measured_check', sql`jsonb_typeof(${t.measured}) = 'object'`),
    check(
      'finder_catalogues_active_files_check',
      sql`${t.state} <> 'active' or ${t.cleanedAt} is null`,
    ),
    uniqueIndex('finder_catalogues_active_idx').on(t.state).where(sql`${t.state} = 'active'`),
  ],
);

/**
 * Every change of lead finding that holds for all tenants (track TLFC, migration 3901), with what
 * undoes it: no tenant. erp_admin inserts and reads, and never changes a row. `before` and `after`
 * are null for "no value"; `undoOf` names the change this one undid.
 */
export const finderChanges = platformSchema.table(
  'finder_changes',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').notNull(),
    subject: text('subject').notNull(),
    before: jsonb('before'),
    after: jsonb('after'),
    reason: text('reason').notNull(),
    by: uuid('by').notNull(),
    undoOf: uuid('undo_of').references((): AnyPgColumn => finderChanges.id),
    createdAt: at('created_at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check('finder_changes_kind_check', sql`${t.kind} ~ '^[a-z][a-z_]{1,39}$'`),
    check('finder_changes_subject_check', sql`char_length(${t.subject}) between 1 and 200`),
    check('finder_changes_before_check', sql`jsonb_typeof(${t.before}) <> 'null'`),
    check('finder_changes_after_check', sql`jsonb_typeof(${t.after}) <> 'null'`),
    check('finder_changes_reason_check', sql`char_length(${t.reason}) between 1 and 500`),
    unique('finder_changes_undo_of_key').on(t.undoOf),
    index('finder_changes_newest_idx').on(t.createdAt.desc(), t.id.desc()),
  ],
);

/**
 * One row, the id of this database, which the import of the place catalogue writes into the bucket
 * (migration 3902). Only erp_migrator reads it; `platform_api.finder_database_id` gives the id to
 * the import.
 */
export const finderIdentity = platformSchema.table(
  'finder_identity',
  {
    onlyRow: boolean('only_row').primaryKey().default(true),
    id: uuid('id').notNull().default(sql`gen_random_uuid()`),
  },
  (t) => [check('finder_identity_only_row_check', sql`${t.onlyRow}`)],
);

/**
 * The businesses staff took out of the place catalogue (migration 3902): ids and the reason, never a
 * name or an address, and no tenant. erp_admin reads it and writes it through
 * `platform_api.finder_removal_add` and `finder_removal_take_back`; the reader of the catalogue
 * asks `platform_api.finder_removed`. erp_finder_import reads the three columns of ids.
 */
export const finderRemovals = platformSchema.table(
  'finder_removals',
  {
    id: uuid('id').primaryKey(),
    placeId: text('place_id'),
    source: text('source'),
    recordId: text('record_id'),
    reason: text('reason').notNull(),
    by: uuid('by').notNull(),
    at: at('at').notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check(
      'finder_removals_names_check',
      sql`(${t.source} is null) = (${t.recordId} is null) and (${t.placeId} is not null or ${t.source} is not null)`,
    ),
    check('finder_removals_place_id_check', sql`char_length(${t.placeId}) between 1 and 200`),
    check('finder_removals_source_check', sql`char_length(${t.source}) between 1 and 100`),
    check('finder_removals_record_id_check', sql`char_length(${t.recordId}) between 1 and 500`),
    check('finder_removals_reason_check', sql`char_length(${t.reason}) between 3 and 500`),
    unique('finder_removals_place_key').on(t.placeId),
    unique('finder_removals_record_key').on(t.source, t.recordId),
    index('finder_removals_newest_idx').on(t.at.desc(), t.id.desc()),
  ],
);

/**
 * The assistant's stop for everyone (track TAS8, migration 4601): one row at most, set by staff.
 * erp_client reads only its mode, through `platform_api.assistant_mode()`.
 */
export const assistantSwitch = platformSchema.table(
  'assistant_switch',
  {
    id: smallint('id').primaryKey().default(1),
    mode: text('mode').notNull().default('on'),
    reason: text('reason'),
    setBy: uuid('set_by'),
    setAt: at('set_at'),
  },
  (t) => [
    check('assistant_switch_id_check', sql`${t.id} = 1`),
    check(
      'assistant_switch_mode_check',
      sql`${t.mode} in ('on', 'ask_always', 'read_only', 'off')`,
    ),
  ],
);

/**
 * The stop of the personal layer for everyone (track TUP5, migration 4701): one row at most, set by
 * staff. erp_client reads only its four values, through `platform_api.personal_switch()`.
 */
export const personalSwitch = platformSchema.table(
  'personal_switch',
  {
    id: smallint('id').primaryKey().default(1),
    layout: boolean('layout').notNull().default(true),
    fields: boolean('fields').notNull().default(true),
    pages: boolean('pages').notNull().default(true),
    share: boolean('share').notNull().default(true),
    reason: text('reason'),
    setBy: uuid('set_by'),
    setAt: at('set_at'),
  },
  (t) => [check('personal_switch_id_check', sql`${t.id} = 1`)],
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

/**
 * The mode and the hard limits of a kind of test, or the mode of a family (`family:<family>`)
 * (track TAB3, migration 4320); reached by erp_client only through
 * `platform_api.experiment_policy`.
 */
export const experimentKinds = platformSchema.table(
  'experiment_kinds',
  {
    kind: text('kind').primaryKey(),
    mode: text('mode'),
    limits: jsonb('limits').notNull().default(sql`'{}'`),
    limitsRev: integer('limits_rev').notNull().default(0),
    confirmedAt: at('confirmed_at'),
    confirmedBy: uuid('confirmed_by'),
    rev: integer('rev').notNull().default(0),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'experiment_kinds_kind_check',
      sql`char_length(${t.kind}) <= 80 and ${t.kind} ~ '^[a-z][a-z0-9_.:]*$'`,
    ),
    check(
      'experiment_kinds_family_check',
      sql`${t.kind} not like 'family:%' or ${t.kind} in ('family:plan', 'family:price', 'family:offer', 'family:text', 'family:site', 'family:automation')`,
    ),
    check('experiment_kinds_mode_check', sql`${t.mode} in ('staff_first', 'ai_applies')`),
    check('experiment_kinds_limits_check', sql`jsonb_typeof(${t.limits}) = 'object'`),
    check('experiment_kinds_limits_size', sql`octet_length(${t.limits}::text) <= 16384`),
    check(
      'experiment_kinds_confirmed_check',
      sql`(${t.confirmedAt} is null) = (${t.confirmedBy} is null)`,
    ),
    check(
      'experiment_kinds_family_limits_check',
      sql`${t.kind} not like 'family:%' or (${t.limits} = '{}'::jsonb and ${t.limitsRev} = 0 and ${t.confirmedAt} is null and ${t.confirmedBy} is null)`,
    ),
  ],
);

/** Every saved list of limits of a kind (track TAB3, migration 4320); insert only. */
export const experimentLimitHistory = platformSchema.table(
  'experiment_limit_history',
  {
    kind: text('kind').notNull(),
    limitsRev: integer('limits_rev').notNull(),
    limits: jsonb('limits').notNull(),
    by: uuid('by').notNull(),
    reason: text('reason').notNull(),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.limitsRev] }),
    check(
      'experiment_limit_history_kind_check',
      sql`char_length(${t.kind}) <= 80 and ${t.kind} ~ '^[a-z][a-z0-9_.:]*$'`,
    ),
    check('experiment_limit_history_limits_check', sql`jsonb_typeof(${t.limits}) = 'object'`),
    check('experiment_limit_history_limits_size', sql`octet_length(${t.limits}::text) <= 16384`),
    check('experiment_limit_history_reason_len', sql`char_length(${t.reason}) between 3 and 500`),
  ],
);

/** What a test, or staff without one, put into use on the platform (track TAB3, migration 4320). */
export const experimentApplies = platformSchema.table(
  'experiment_applies',
  {
    id: uuid('id').primaryKey(),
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
    uniqueIndex('experiment_applies_test_idx').on(t.testId).where(sql`${t.testId} is not null`),
    index('experiment_applies_subject_idx').on(t.kind, t.subject, t.at.desc()),
    index('experiment_applies_refused_idx')
      .on(t.undoRefusedAt)
      .where(sql`${t.undoneAt} is null and ${t.undoRefusedAt} is not null`),
    index('experiment_applies_list_idx').on(t.at.desc(), t.id.desc()),
  ],
);

/**
 * How often a limit refused an act of a version, per day (track TAB3, migration 4320); erp_client
 * reads its own tenant's counts through `platform_api.experiment_touch_counts`.
 */
export const experimentTouches = platformSchema.table(
  'experiment_touches',
  {
    kind: text('kind').notNull(),
    testId: uuid('test_id').notNull(),
    version: text('version').notNull(),
    code: text('code').notNull(),
    day: date('day').notNull(),
    tenantId: uuid('tenant_id'),
    count: bigint('count', { mode: 'number' }).notNull(),
    lastAt: at('last_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.testId, t.version, t.code, t.day] }),
    check(
      'experiment_touches_kind_check',
      sql`char_length(${t.kind}) <= 80 and ${t.kind} ~ '^[a-z][a-z0-9_.:]*$'`,
    ),
    check('experiment_touches_version_check', sql`${t.version} in ('a', 'b', 'c', 'd')`),
    check('experiment_touches_code_len', sql`char_length(${t.code}) between 1 and 80`),
    check('experiment_touches_count_check', sql`${t.count} >= 1`),
    index('experiment_touches_tenant_idx').on(t.tenantId).where(sql`${t.tenantId} is not null`),
    index('experiment_touches_last_idx').on(t.lastAt),
  ],
);

/**
 * The advertising fee of a plan in basis points (track TADY, migration 4106); no row, no fee set.
 * Reached by erp_client only through `platform_api.ads_fee_of`.
 */
export const adsFees = platformSchema.table(
  'ads_fees',
  {
    planKey: text('plan_key')
      .primaryKey()
      .references(() => plans.key),
    feeBp: integer('fee_bp').notNull(),
    setBy: uuid('set_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [check('ads_fees_fee_bp_check', sql`${t.feeBp} between 0 and 10000`)],
);

/**
 * Every payment account a tenant ever had, and what it may do (track TWS9, migration 4530); at most
 * one a tenant is not `closed`. Reached by erp_client only through
 * `platform_api.payment_account_*`.
 */
export const paymentAccounts = platformSchema.table(
  'payment_accounts',
  {
    accountId: text('account_id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    provider: text('provider').notNull(),
    state: text('state').notNull(),
    checkedAt: at('checked_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('payment_accounts_provider_check', sql`${t.provider} in ('stripe')`),
    check(
      'payment_accounts_account_id_check',
      sql`char_length(${t.accountId}) between 1 and 100 and ${t.accountId} ~ '^[A-Za-z0-9_]+$'`,
    ),
    check(
      'payment_accounts_state_check',
      sql`${t.state} in ('open', 'ready', 'limited', 'closed')`,
    ),
    uniqueIndex('payment_accounts_current_idx').on(t.tenantId).where(sql`${t.state} <> 'closed'`),
    index('payment_accounts_tenant_idx').on(t.tenantId),
  ],
);

/**
 * The counters of strangers and the used tickets of the public sites' door (track TWS18, migrations
 * 4578 and 4579): a key is a counter's hash or a ticket's id, so a row names no person and no tenant. No
 * role holds a privilege on it: erp_client reaches it only through `platform_api.door_*`.
 */
export const doorMarks = platformSchema.table(
  'door_marks',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [index('door_marks_expires_idx').on(t.expiresAt)],
);

// Tests with real visitors, companies or cases (track TAB1, migration 4300, docs/design/part-43.md):
// the tests about things of the platform; schema `tenant` has the same three tables. The database
// refuses a change of what is tested after the start.
export const experiments = platformSchema.table(
  'experiments',
  {
    id: uuid('id').primaryKey(),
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
    unique('experiments_key_key').on(t.key),
    uniqueIndex('experiments_open_idx')
      .on(t.kind, t.subject)
      .where(sql`${t.state} in ('running', 'waits', 'watching')`),
    index('experiments_list_idx').on(t.createdAt.desc(), t.id.desc()),
    index('experiments_ended_idx').on(t.endedAt).where(sql`${t.endedAt} is not null`),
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
export const experimentUnits = platformSchema.table(
  'experiment_units',
  {
    testId: uuid('test_id').notNull(),
    unit: text('unit').notNull(),
    version: text('version').notNull(),
    stage: integer('stage').notNull(),
    share: integer('share').notNull(),
    counted: boolean('counted').notNull().default(true),
    userId: uuid('user_id'),
    seenAt: at('seen_at').notNull(),
    goalsDone: integer('goals_done').notNull().default(0),
    dueAt: at('due_at'),
  },
  (t) => [
    primaryKey({ columns: [t.testId, t.unit] }),
    index('experiment_units_due_idx').on(t.testId, t.dueAt).where(sql`${t.dueAt} is not null`),
    index('experiment_units_user_idx').on(t.userId).where(sql`${t.userId} is not null`),
    check('experiment_units_unit_len', sql`char_length(${t.unit}) between 1 and 120`),
    check('experiment_units_version_check', sql`${t.version} in ('a', 'b', 'c', 'd')`),
    check('experiment_units_stage_check', sql`${t.stage} >= 1`),
    check('experiment_units_share_check', sql`${t.share} between 0 and 10000`),
    check('experiment_units_goals_done_check', sql`${t.goalsDone} >= 0`),
  ],
);

/** What happened to a test: rows are only added, the database refuses a change. */
export const experimentEvents = platformSchema.table(
  'experiment_events',
  {
    id: uuid('id').primaryKey(),
    testId: uuid('test_id').notNull(),
    event: text('event').notNull(),
    detail: jsonb('detail').notNull().default({}),
    origin: text('origin').notNull(),
    staffId: uuid('staff_id'),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    index('experiment_events_test_idx').on(t.testId, t.at, t.id),
    check('experiment_events_event_check', sql`${t.event} ~ '^[a-z_]+$'`),
    check('experiment_events_event_len', sql`char_length(${t.event}) <= 40`),
    check('experiment_events_detail_check', sql`jsonb_typeof(${t.detail}) = 'object'`),
    check('experiment_events_detail_len', sql`octet_length(${t.detail}::text) <= 4096`),
    check('experiment_events_origin_check', sql`${t.origin} in ('ai', 'staff', 'kind', 'watch')`),
  ],
);

/** The figures of a test per goal, stage, version and source; `sum` and `squares` are exact. */
export const experimentTotals = platformSchema.table(
  'experiment_totals',
  {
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
    primaryKey({ columns: [t.testId, t.goal, t.stage, t.version, t.source] }),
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

/** Where testing is switched off: scope `all`, `kind:<kind>` or `tenant:<id>`. */
export const experimentSwitches = platformSchema.table(
  'experiment_switches',
  {
    scope: text('scope').primaryKey(),
    tenantId: uuid('tenant_id'),
    off: boolean('off').notNull(),
    reason: text('reason').notNull(),
    setBy: uuid('set_by').notNull(),
    at: at('at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'experiment_switches_scope_check',
      sql`${t.scope} = 'all' or (${t.scope} ~ '^kind:[a-z][a-z0-9_.:]*$' and char_length(${t.scope}) <= 85) or ${t.scope} ~ '^tenant:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'`,
    ),
    check(
      'experiment_switches_tenant_check',
      sql`case when ${t.scope} like 'tenant:%' then ${t.tenantId} is not null and ${t.scope} = 'tenant:' || ${t.tenantId}::text else ${t.tenantId} is null end`,
    ),
    check('experiment_switches_reason_len', sql`char_length(${t.reason}) between 3 and 500`),
  ],
);

/** One row per test of a tenant, so that staff find it; the truth is the tenant's own row. */
export const experimentIndex = platformSchema.table(
  'experiment_index',
  {
    tenantId: uuid('tenant_id').notNull(),
    testId: uuid('test_id').notNull(),
    kind: text('kind').notNull(),
    state: text('state').notNull(),
    outcome: text('outcome'),
    rev: integer('rev').notNull(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.testId] }),
    unique('experiment_index_test_key').on(t.testId),
    index('experiment_index_open_idx')
      .on(t.tenantId)
      .where(sql`${t.state} in ('running', 'waits', 'watching')`),
    index('experiment_index_list_idx').on(t.updatedAt.desc(), t.testId),
    check('experiment_index_kind_check', sql`${t.kind} ~ '^[a-z][a-z0-9_.:]*$'`),
    check('experiment_index_kind_len', sql`char_length(${t.kind}) <= 80`),
    check(
      'experiment_index_state_check',
      sql`${t.state} in ('draft', 'running', 'waits', 'watching', 'ended')`,
    ),
    check(
      'experiment_index_outcome_check',
      sql`${t.outcome} in ('applied', 'returned', 'no_better', 'no_difference', 'undecided', 'broken', 'declined', 'stopped')`,
    ),
  ],
);

/**
 * The names of the tenants' websites (track TWS1, migration 4500): a hostname is a workspace
 * (`tenant_domains`), a portal (`platform.portal_domains`) or a website, never two of them. Reached
 * by erp_client only through `platform_api.site_domain_*` and `platform_api.site_host`.
 */
export const siteDomains = platformSchema.table(
  'site_domains',
  {
    hostname: text('hostname').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** The site in `tenant.sites` of the tenant's database. */
    siteId: uuid('site_id').notNull(),
    kind: text('kind', { enum: ['subdomain', 'custom'] }).notNull(),
    status: text('status', { enum: ['pending', 'active'] }).notNull(),
    requestedAt: at('requested_at').notNull().defaultNow(),
    verifiedAt: at('verified_at'),
    checkedAt: at('checked_at'),
    failingSince: at('failing_since'),
    /** Who takes the name off the hosting, and until when nobody else does (migration 6003). */
    releaseLease: uuid('release_lease'),
    releaseUntil: at('release_until'),
  },
  (t) => [
    check('site_domains_hostname_check', sql`${t.hostname} = lower(${t.hostname})`),
    check('site_domains_kind_check', sql`${t.kind} in ('subdomain', 'custom')`),
    check('site_domains_status_check', sql`${t.status} in ('pending', 'active')`),
    index('site_domains_tenant_idx').on(t.tenantId),
    uniqueIndex('site_domains_subdomain_key')
      .on(t.tenantId, t.siteId)
      .where(sql`${t.kind} = 'subdomain'`),
  ],
);

const ADS_PLATFORM_KEYS = sql.raw(
  "('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')",
);

/**
 * Requests our whole app sent to an advertising platform, per bucket and window (track TADH,
 * migration 4100): reached by erp_client only through `platform_api.ads_pace_take`.
 */
export const adsPace = platformSchema.table(
  'ads_pace',
  {
    platform: text('platform').notNull(),
    bucket: text('bucket').notNull(),
    windowStart: at('window_start').notNull(),
    used: integer('used').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.bucket, t.windowStart] }),
    check('ads_pace_platform_check', sql`${t.platform} in ${ADS_PLATFORM_KEYS}`),
    check('ads_pace_bucket_check', sql`char_length(${t.bucket}) between 1 and 120`),
    check('ads_pace_used_check', sql`${t.used} >= 0`),
    // On the expression: the clean-up alone uses it, never a statement that names a row.
    index('ads_pace_window_idx').on(sql`(${t.windowStart} at time zone 'UTC')`),
  ],
);

/** One tenant's part of the requests to a platform in a window, of no bucket (migration 4100). */
export const adsPaceTenants = platformSchema.table(
  'ads_pace_tenants',
  {
    platform: text('platform').notNull(),
    windowStart: at('window_start').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    used: integer('used').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.windowStart, t.tenantId] }),
    check('ads_pace_tenants_platform_check', sql`${t.platform} in ${ADS_PLATFORM_KEYS}`),
    check('ads_pace_tenants_used_check', sql`${t.used} >= 0`),
    index('ads_pace_tenants_window_idx').on(sql`(${t.windowStart} at time zone 'UTC')`),
  ],
);

/**
 * A learned import profile (track TIMPL1, migration 4030): made by staff from offers, it names no
 * workspace; read by erp_client only through `platform_api.intake_profiles_by_signature`.
 */
export const intakeProfiles = platformSchema.table(
  'intake_profiles',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    version: integer('version').notNull().default(1),
    state: text('state').notNull(),
    signatures: text('signatures').array().notNull(),
    body: jsonb('body'),
    publishedBy: uuid('published_by'),
    publishedAt: at('published_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('intake_profiles_name_check', sql`char_length(${t.name}) between 1 and 80`),
    check('intake_profiles_version_check', sql`${t.version} >= 1`),
    check('intake_profiles_state_check', sql`${t.state} in ('published', 'retired', 'withdrawn')`),
    check('intake_profiles_signatures_check', sql`platform.intake_signatures_ok(${t.signatures})`),
    check('intake_profiles_body_gone', sql`(${t.body} is null) = (${t.state} = 'withdrawn')`),
    check(
      'intake_profiles_body_check',
      sql`jsonb_typeof(${t.body}) = 'object' and octet_length(${t.body}::text) <= 65536`,
    ),
    index('intake_profiles_signatures_idx')
      .using('gin', t.signatures)
      .where(sql`${t.state} = 'published'`),
  ],
);

/**
 * The one switch of every website (track TWS1, migration 4501), a single row: staff change it,
 * erp_client reads it only through `platform_api.site_switch`.
 */
export const siteSwitch = platformSchema.table(
  'site_switch',
  {
    id: smallint('id').primaryKey().default(1),
    on: boolean('on').notNull(),
    changedAt: at('changed_at').notNull().defaultNow(),
    /** The staff user of the last change; null at first. */
    changedBy: uuid('changed_by'),
  },
  (t) => [check('site_switch_one_row', sql`${t.id} = 1`)],
);

/**
 * What the list of staff shows of every website (track TWS12, migration 4566), a copy of the
 * tenant's rows: erp_client writes it only through `platform_api.site_state_put` and
 * `platform_api.site_look_note`. Whether a website is shown is never read from it.
 */
export const siteStates = platformSchema.table(
  'site_states',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** The site in `tenant.sites` of the tenant's database. */
    siteId: uuid('site_id').notNull(),
    status: text('status', { enum: ['new', 'live', 'paused', 'stopped'] }).notNull(),
    stoppedCode: text('stopped_code'),
    flagged: boolean('flagged').notNull(),
    liveAt: at('live_at'),
    changedAt: at('changed_at').notNull().defaultNow(),
    /** By the clock of the tenant's database. */
    readAt: at('read_at').notNull(),
    lookedOn: date('looked_on'),
    lookAfter: uuid('look_after'),
    lookFailed: integer('look_failed').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.siteId] }),
    check('site_states_status_check', sql`${t.status} in ('new', 'live', 'paused', 'stopped')`),
    check(
      'site_states_stopped_code_set',
      sql`(${t.status} = 'stopped') = (${t.stoppedCode} is not null)`,
    ),
    check('site_states_stopped_code_check', sql`${t.stoppedCode} ~ '^[a-z][a-z0-9_]{0,63}$'`),
    check('site_states_look_failed_check', sql`${t.lookFailed} >= 0`),
    index('site_states_changed_idx').on(t.changedAt.desc(), t.siteId),
    index('site_states_tenant_idx').on(t.tenantId, t.changedAt.desc(), t.siteId),
    index('site_states_flagged_idx').on(t.changedAt.desc(), t.siteId).where(sql`${t.flagged}`),
  ],
);

/**
 * What visitors report of a website (migration 4565), for staff alone: erp_client writes it through
 * `platform_api.site_report_put` and can read none. Nothing of the sender but what was typed.
 */
export const siteReports = platformSchema.table(
  'site_reports',
  {
    id: uuid('id').primaryKey(),
    /** `command` of the door's ticket. */
    commandId: uuid('command_id').notNull(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** The site and its version in the tenant's database. */
    siteId: uuid('site_id').notNull(),
    versionId: uuid('version_id').notNull(),
    private: boolean('private').notNull(),
    /** The key of the page, never an address. */
    page: text('page').notNull(),
    reason: text('reason', {
      enum: [
        'false_identity',
        'asks_for_secrets',
        'fraud',
        'illegal',
        'harmful',
        'copied',
        'other',
      ],
    }).notNull(),
    text: text('text').notNull(),
    email: text('email'),
    suspect: boolean('suspect').notNull(),
    newSender: boolean('new_sender').notNull(),
    state: text('state', { enum: ['open', 'done'] })
      .notNull()
      .default('open'),
    at: at('at').notNull().defaultNow(),
    doneAt: at('done_at'),
    doneBy: uuid('done_by'),
    note: text('note'),
  },
  (t) => [
    unique('site_reports_command_key').on(t.commandId),
    check('site_reports_page_check', sql`${t.page} ~ '^[A-Za-z0-9._-]{1,80}$'`),
    check(
      'site_reports_reason_check',
      sql`${t.reason} in (
        'false_identity', 'asks_for_secrets', 'fraud', 'illegal', 'harmful', 'copied', 'other'
      )`,
    ),
    check('site_reports_text_check', sql`char_length(${t.text}) between 1 and 2000`),
    check('site_reports_email_check', sql`char_length(${t.email}) between 3 and 254`),
    check('site_reports_state_check', sql`${t.state} in ('open', 'done')`),
    check(
      'site_reports_done_check',
      sql`(${t.state} = 'done') = (${t.doneAt} is not null) and (${t.doneAt} is null) = (${t.doneBy} is null)`,
    ),
    check('site_reports_note_check', sql`${t.note} is null or ${t.state} = 'done'`),
    index('site_reports_state_idx').on(t.state, t.at.desc(), t.id),
    index('site_reports_site_idx').on(t.tenantId, t.siteId, t.at.desc(), t.id),
  ],
);

/**
 * How the websites do, as numbers by website and hour, kept 72 hours (migration 4568): erp_client
 * adds to it through `platform_api.site_measures_add`.
 */
export const siteMeasures = platformSchema.table(
  'site_measures',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** The site in `tenant.sites` of the tenant's database. */
    siteId: uuid('site_id').notNull(),
    hour: at('hour').notNull(),
    kind: text('kind', {
      enum: ['requests', 'errors', 'slow', 'refused', 'failed_entries'],
    }).notNull(),
    count: bigint('count', { mode: 'number' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.siteId, t.hour, t.kind] }),
    check(
      'site_measures_kind_check',
      sql`${t.kind} in ('requests', 'errors', 'slow', 'refused', 'failed_entries')`,
    ),
    check('site_measures_count_check', sql`${t.count} > 0`),
    index('site_measures_hour_idx').on(t.hour),
  ],
);

/**
 * The stop of an account at an advertising platform, or of the whole platform (account `*`), over
 * all processes (migration 4100): reached by erp_client only through `platform_api.ads_hold_*`.
 */
export const adsHolds = platformSchema.table(
  'ads_holds',
  {
    platform: text('platform').notNull(),
    account: text('account').notNull(),
    until: at('until').notNull(),
    safetyUntil: at('safety_until').notNull(),
    streak: smallint('streak').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.account] }),
    check('ads_holds_platform_check', sql`${t.platform} in ${ADS_PLATFORM_KEYS}`),
    check('ads_holds_account_check', sql`char_length(${t.account}) between 1 and 100`),
    check('ads_holds_streak_check', sql`${t.streak} >= 0`),
  ],
);

/**
 * How often a code happened to a tenant on a day (UTC), the count behind the staff alarm
 * (migration 4100): written by erp_client only through `platform_api.ads_alarm_note`. Under the
 * platform `stripe` it counts the alarms of prepaid advertising money (migration 4173), with the nil
 * tenant id for an invoice that leads to no tenant.
 */
export const adsAlarms = platformSchema.table(
  'ads_alarms',
  {
    platform: text('platform').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    day: date('day').notNull(),
    code: text('code').notNull(),
    count: integer('count').notNull().default(1),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.tenantId, t.day, t.code] }),
    index('ads_alarms_tenant_idx').on(t.tenantId, t.day),
    check(
      'ads_alarms_platform_check',
      sql`${t.platform} in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon', 'stripe')`,
    ),
    check(
      'ads_alarms_code_check',
      sql`case when ${t.platform} = 'stripe'
        then ${t.code} in ('invoice_mismatch', 'paid_without_money', 'refund_failed', 'dispute',
                           'fee_missing', 'share_open')
        else ${t.code} in ('wrong_account') end`,
    ),
    check('ads_alarms_count_check', sql`${t.count} >= 1`),
  ],
);

/**
 * When a vendor last refused the platform's own OAuth client at a refresh, one row per connector
 * type (migration 3742): written by erp_client only through `oauth_client_refusal_note`.
 */
export const oauthClientRefusals = platformSchema.table(
  'oauth_client_refusals',
  {
    connector: text('connector').primaryKey(),
    code: text('code').notNull(),
    refusedAt: at('refused_at').notNull().defaultNow(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    check('oauth_client_refusals_connector_check', sql`${t.connector} ~ '^[a-z][a-z0-9_]{0,59}$'`),
    check('oauth_client_refusals_code_check', sql`${t.code} ~ '^[a-z][a-z0-9_]{0,59}$'`),
  ],
);

/**
 * When a refresh of a connector type last worked (`refreshed`) and when it was last refused with a
 * code nobody listed (migration 3743): written by erp_client only through
 * `oauth_refresh_outcome_note`.
 */
export const oauthRefreshOutcomes = platformSchema.table(
  'oauth_refresh_outcomes',
  {
    connector: text('connector').notNull(),
    outcome: text('outcome').notNull(),
    seenAt: at('seen_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.connector, t.outcome] }),
    check('oauth_refresh_outcomes_connector_check', sql`${t.connector} ~ '^[a-z][a-z0-9_]{0,59}$'`),
    check('oauth_refresh_outcomes_outcome_check', sql`${t.outcome} ~ '^[a-z][a-z0-9_]{0,59}$'`),
  ],
);

/**
 * Our manager credential at each advertising platform, one row each (track TADH, migration 4101):
 * encrypted for the client side in `inbox`, sealed by it in `box`, never plain. Staff write the
 * row; erp_client reaches it only through `platform_api.ads_manager_*`.
 */
export const adsManagers = platformSchema.table(
  'ads_managers',
  {
    platform: text('platform').primaryKey(),
    externalId: text('external_id').notNull(),
    billingId: text('billing_id'),
    box: jsonb('box'),
    inbox: text('inbox'),
    expiresAt: at('expires_at'),
    leaseId: uuid('lease_id'),
    leaseUntil: at('lease_until'),
    state: text('state').notNull(),
    lastError: text('last_error'),
    setBy: uuid('set_by'),
    setAt: at('set_at'),
    verifiedAt: at('verified_at'),
    checkRequestedAt: at('check_requested_at'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('ads_managers_platform_check', sql`${t.platform} in ${ADS_PLATFORM_KEYS}`),
    check('ads_managers_external_id_check', sql`char_length(${t.externalId}) between 1 and 100`),
    check('ads_managers_billing_id_check', sql`char_length(${t.billingId}) between 1 and 100`),
    check(
      'ads_managers_box_check',
      sql`jsonb_typeof(${t.box}) = 'object' and octet_length(${t.box}::text) <= 65536`,
    ),
    check('ads_managers_inbox_check', sql`char_length(${t.inbox}) between 1 and 32768`),
    check('ads_managers_lease_check', sql`(${t.leaseId} is null) = (${t.leaseUntil} is null)`),
    check('ads_managers_state_check', sql`${t.state} in ('received', 'ready', 'failed')`),
    check(
      'ads_managers_last_error_check',
      sql`${t.lastError} in ('inbox_mismatch', 'inbox_unreadable', 'sign_in_again', 'bad_shape', 'secrets_unavailable')`,
    ),
  ],
);

/**
 * A workspace's offer to that shelf (migration 4030); a row without `offered_by` is a withdrawal
 * that came before its offer. Reached by erp_client only through `platform_api.intake_profile_*`.
 */
export const intakeProfileOffers = platformSchema.table(
  'intake_profile_offers',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    offeredBy: uuid('offered_by'),
    offeredAt: at('offered_at').notNull().defaultNow(),
    state: text('state').notNull(),
    signatures: text('signatures').array().notNull(),
    body: jsonb('body'),
    unfamiliar: text('unfamiliar').array().notNull().default(sql`'{}'`),
    profileId: uuid('profile_id'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: at('reviewed_at'),
    reason: text('reason'),
  },
  (t) => [
    check(
      'intake_profile_offers_state_check',
      sql`${t.state} in ('offered', 'published', 'rejected', 'withdrawn')`,
    ),
    check(
      'intake_profile_offers_signatures_check',
      sql`case when ${t.offeredBy} is null
            then ${t.state} = 'withdrawn' and cardinality(${t.signatures}) = 0
            else platform.intake_signatures_ok(${t.signatures}) end`,
    ),
    check(
      'intake_profile_offers_body_gone',
      sql`(${t.body} is null) = (${t.state} in ('rejected', 'withdrawn'))`,
    ),
    check(
      'intake_profile_offers_body_check',
      sql`jsonb_typeof(${t.body}) = 'object' and octet_length(${t.body}::text) <= 65536`,
    ),
    check(
      'intake_profile_offers_unfamiliar_check',
      sql`platform.intake_headers_ok(${t.unfamiliar})
            and (${t.body} is not null or cardinality(${t.unfamiliar}) = 0)`,
    ),
    check(
      'intake_profile_offers_reason_check',
      sql`${t.reason} in ('not_a_known_system', 'looks_like_data', 'duplicate', 'wrong_mapping')`,
    ),
    index('intake_profile_offers_tenant_idx').on(t.tenantId, t.offeredAt),
    index('intake_profile_offers_profile_idx')
      .on(t.profileId)
      .where(sql`${t.profileId} is not null`),
    index('intake_profile_offers_state_idx')
      .on(t.state, t.offeredAt, t.id)
      .where(sql`${t.offeredBy} is not null`),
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
