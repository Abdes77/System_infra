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
