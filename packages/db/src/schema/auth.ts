// Drizzle definitions of the tables of schema `auth`: the client sign-in instance
// (docs/contracts/tenancy.md §1.3, docs/ARCHITECTURE.md section 3). The migrations in
// packages/db/migrations/platform are the source of the real tables; this file only describes
// them. Only packages/db/src/schema, packages/server/src/auth, packages/server/src/billing and
// packages/server-admin/src/auth may import it (`pnpm check`, auth-imports).

import {
  bigint,
  boolean,
  index,
  integer,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const authSchema = pgSchema('auth');

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const user = authSchema.table('user', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
  stripeCustomerId: text('stripe_customer_id'),
  /** The two-factor plugin's flag (migration 0500). */
  twoFactorEnabled: boolean('two_factor_enabled').default(false),
});

export const session = authSchema.table(
  'session',
  {
    id: uuid('id').primaryKey(),
    expiresAt: at('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    activeOrganizationId: uuid('active_organization_id'),
    /** The tenant the session was issued for; null on `app.<domain>` (§6.1). */
    tenantId: uuid('tenant_id'),
    supportStaffId: uuid('support_staff_id'),
    handoffId: uuid('handoff_id'),
    /** The address the session was issued on; null for sessions older than migration 0100. */
    host: text('host'),
    // Migration 0500 (docs/design/part-05.md 3.1); a null reads as the value in brackets.
    /** How the person proved who they are (`{email-code}`). */
    methods: text('methods').array(),
    /** When (`created_at`). */
    authenticatedAt: at('authenticated_at'),
    /** "Stay signed in" (true). */
    remember: boolean('remember'),
    /** The idle limit in seconds (2592000). */
    idleSeconds: integer('idle_seconds'),
    /** The total limit (set at the first touch). */
    absoluteExpiresAt: at('absolute_expires_at'),
    /** `second-factor` while the session may only enrol (none). */
    pending: text('pending'),
    /** The session the sign-in in this browser began with (migration 1291); null: support, older. */
    browserId: uuid('browser_id'),
  },
  (t) => [
    index('session_user_id_idx').on(t.userId),
    index('session_tenant_user_idx').on(t.tenantId, t.userId),
  ],
);

export const account = authSchema.table(
  'account',
  {
    id: uuid('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: at('access_token_expires_at'),
    refreshTokenExpiresAt: at('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
);

export const verification = authSchema.table(
  'verification',
  {
    id: uuid('id').primaryKey(),
    identifier: text('identifier').notNull(),
    /** The hash of a sign-in code, never the code. */
    value: text('value').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

export const organization = authSchema.table('organization', {
  /** The tenant id. */
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  createdAt: at('created_at').notNull(),
  metadata: text('metadata'),
  stripeCustomerId: text('stripe_customer_id'),
});

export const member = authSchema.table(
  'member',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id),
    role: text('role').notNull().default('member'),
    createdAt: at('created_at').notNull(),
  },
  (t) => [
    unique('member_organization_user_key').on(t.organizationId, t.userId),
    index('member_user_id_idx').on(t.userId),
  ],
);

export const invitation = authSchema.table(
  'invitation',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').notNull().default('pending'),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    inviterId: uuid('inviter_id')
      .notNull()
      .references(() => user.id),
  },
  (t) => [
    index('invitation_organization_id_idx').on(t.organizationId),
    index('invitation_email_idx').on(t.email),
  ],
);

/** The Stripe plugin's subscriptions; each belongs to an organization (= tenant). */
export const subscription = authSchema.table(
  'subscription',
  {
    id: uuid('id').primaryKey(),
    plan: text('plan').notNull(),
    /** The organization (tenant) id. */
    referenceId: uuid('reference_id')
      .notNull()
      .references(() => organization.id),
    stripeCustomerId: text('stripe_customer_id'),
    stripeSubscriptionId: text('stripe_subscription_id'),
    status: text('status').notNull().default('incomplete'),
    periodStart: at('period_start'),
    periodEnd: at('period_end'),
    trialStart: at('trial_start'),
    trialEnd: at('trial_end'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false),
    cancelAt: at('cancel_at'),
    canceledAt: at('canceled_at'),
    endedAt: at('ended_at'),
    /** The quantity of the per-seat price. */
    seats: integer('seats'),
    billingInterval: text('billing_interval'),
    stripeScheduleId: text('stripe_schedule_id'),
  },
  (t) => [
    index('subscription_reference_id_idx').on(t.referenceId),
    unique('subscription_stripe_subscription_id_key').on(t.stripeSubscriptionId),
  ],
);

/** The two-factor plugin's authenticators and backup codes (migration 0500). */
export const twoFactor = authSchema.table(
  'two_factor',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    verified: boolean('verified').notNull().default(true),
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: at('locked_until'),
  },
  (t) => [unique('two_factor_user_id_key').on(t.userId)],
);

/** The passkey plugin's credentials (migration 0500); `credentialID` is `credential_id`. */
export const passkey = authSchema.table(
  'passkey',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    credentialId: text('credential_id').notNull(),
    counter: bigint('counter', { mode: 'number' }).notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    transports: text('transports'),
    aaguid: text('aaguid'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('passkey_credential_id_key').on(t.credentialId),
    index('passkey_user_id_idx').on(t.userId),
  ],
);
