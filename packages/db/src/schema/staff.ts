// Drizzle definitions of the tables of schema `staff`: the staff sign-in instance and its roles
// (docs/ARCHITECTURE.md section 3). The migrations in packages/db/migrations/platform are the
// source of the real tables; this file only describes them. Only packages/db/src/schema,
// packages/server/src/auth, packages/server/src/billing and packages/server-admin/src/auth may
// import it (`pnpm check`, auth-imports). Only the admin role has any privilege on these tables.

import { sql } from 'drizzle-orm';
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

export const staffSchema = pgSchema('staff');

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const roles = staffSchema.table('roles', {
  key: text('key').primaryKey(),
  permissions: text('permissions').array().notNull().default([]),
  /** The name staff see; migration 1200 sets `Owner` and `Support`. */
  name: text('name').notNull().default(''),
  description: text('description').notNull().default(''),
  /** Counts saves; a save names the version it read (optimistic check). */
  version: integer('version').notNull().default(1),
  updatedAt: at('updated_at').notNull().defaultNow(),
  /** The staff user who saved last (`staff.user.id`); null for a seeded row. */
  updatedBy: uuid('updated_by'),
});

export const user = staffSchema.table(
  'user',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
    twoFactorEnabled: boolean('two_factor_enabled').default(false),
    /** The admin plugin's own role column; the product uses `roleKey`. */
    role: text('role'),
    banned: boolean('banned').default(false),
    banReason: text('ban_reason'),
    banExpires: at('ban_expires'),
    /** The staff role, a key of `staff.roles`. */
    roleKey: text('role_key').references(() => roles.key),
    /** Until when the emailed code alone may lead to enrolling an authenticator (migration 1290). */
    enrolUntil: at('enrol_until').default(sql`now() + interval '3 days'`),
  },
  (t) => [index('user_role_key_idx').on(t.roleKey)],
);

export const session = staffSchema.table(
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
    impersonatedBy: text('impersonated_by'),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
);

export const account = staffSchema.table(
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

export const verification = staffSchema.table(
  'verification',
  {
    id: uuid('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

export const twoFactor = staffSchema.table(
  'two_factor',
  {
    id: uuid('id').primaryKey(),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id),
    verified: boolean('verified').default(true),
    failedVerificationCount: integer('failed_verification_count').default(0),
    lockedUntil: at('locked_until'),
  },
  (t) => [
    index('two_factor_secret_idx').on(t.secret),
    index('two_factor_user_id_idx').on(t.userId),
  ],
);

/** The passkey plugin's credentials of staff (migration 0500); `credentialID` is `credential_id`. */
export const passkey = staffSchema.table(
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
