// What the tests of own fields and own values share (track TUP2): two members of one role on the
// real record store over the sample types, refusals as one text to compare, and the rows as the
// owner of the tables reads them.
import { PERSONAL_LIMITS } from '@erp/config';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  type PersonalUser,
  personalUser,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  type AccessPolicy,
  type AccessRule,
  createPersonalValues,
  createRecordStore,
  type FieldValue,
  type PersonalValueLimits,
  type PersonalValues,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '@erp/records';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { expect, vi } from 'vitest';
import {
  type CreateFieldInput,
  createField,
  forgetFields,
  type OwnField,
} from '../../src/personal/fields.ts';
import { rowsOf } from '../notifications/support.ts';
import { emptyPart } from './sweep-support.ts';

const SCHEMA = sampleSchema();
const [TYPE_DEF, OTHER_DEF] = SCHEMA.types as [RecordTypeDef, RecordTypeDef];
/** The type the own fields of these tests are on, and one more the role can read. */
export const TYPE = TYPE_DEF.id;
export const OTHER = OTHER_DEF.id;
const TEXT = TYPE_DEF.fields.find((field) => field.key === 'text')?.id as string;
/** The text of a record the role with the condition cannot read. */
export const HIDDEN = 'hidden';

const ALLOW: AccessRule = { allow: true };
const rule = (read: AccessRule): TypePolicy => ({
  read,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
});
/** The one role of both members: every record of the two types but those that say `HIDDEN`. */
export const ROLE: AccessPolicy = {
  types: {
    [TYPE]: rule({
      allow: true,
      when: { v: 1, root: { op: 'ne', left: { field: TEXT }, right: { value: HIDDEN } } },
    }),
    [OTHER]: rule(ALLOW),
  },
};
/** The role after `TYPE` was taken from it. */
export const ROLE_WITHOUT: AccessPolicy = { types: { [OTHER]: rule(ALLOW) } };
/** The configuration after `TYPE` was taken out of it. */
export const SCHEMA_WITHOUT: SchemaView = { types: [OTHER_DEF] };

export const LIMITS: PersonalValueLimits = {
  valueBytes: PERSONAL_LIMITS.valueBytes,
  valueRecords: PERSONAL_LIMITS.valueRecords,
};

export interface OwnTenant {
  tenantId: string;
  db: TenantDb;
}
const made: string[] = [];
export async function ownTenant(): Promise<OwnTenant> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  return { tenantId, db: getTenantDb(tenantId) };
}
/** For `afterAll` of a file that made tenants. */
export async function purgeOwnTenants(): Promise<void> {
  for (const id of made.splice(0)) await purgeTenant(id);
}

export interface Desk {
  t: OwnTenant;
  userId: string;
  who: PersonalUser;
  actor: Actor;
}
/** A member of the tenant: somebody new at each call, unless their id is given. */
export function member(t: OwnTenant, userId: string = newId()): Desk {
  return {
    t,
    userId,
    who: personalUser(t.tenantId, userId),
    actor: { userId, staffId: null, requestId: 'own-tests' },
  };
}

export const storeOf = (desk: Desk, policy = ROLE, schema = SCHEMA): RecordStore =>
  createRecordStore({ db: desk.t.db, schema, policy, actor: desk.actor });

export const valuesOf = (
  desk: Desk,
  over: Partial<Parameters<typeof createPersonalValues>[0]> = {},
): PersonalValues =>
  createPersonalValues({
    db: desk.t.db,
    store: storeOf(desk),
    who: desk.who,
    actor: desk.actor,
    limits: LIMITS,
    ...over,
  });

/** A record of `TYPE`, or of `typeId`. */
export async function record(t: OwnTenant, text = 'seen', typeId = TYPE): Promise<string> {
  const values: Record<string, FieldValue> = typeId === TYPE ? { [TEXT]: text } : {};
  return (await insertRawRecord(t.db, typeId, values)).id;
}

export const addField = (
  desk: Desk,
  over: Partial<CreateFieldInput> = {},
  readable = true,
): Promise<OwnField> =>
  createField(
    desk.t.db,
    desk.actor,
    desk.who,
    { typeId: TYPE, label: 'My note', type: 'longText', commandId: newId(), ...over },
    readable,
  );

/** A change of the test's own, which nothing of the personal layer is part of. */
export const seed = <T>(t: OwnTenant, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(t.db, {
    actor: { userId: null, staffId: null, requestId: 'own-seed' },
    action: 'test.seed',
    object: { kind: 'test', id: 'seed' },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.seeded', payload: {} }],
  });
export const sql = (t: OwnTenant, text: string, params: unknown[] = []): Promise<unknown> =>
  seed(t, (tx) => tx.query(text, params));

/** Deletes every own field and own value of the user, so that a case starts with none. */
export const dropOwn = (desk: Desk) =>
  seed(desk.t, async (tx) => {
    for (const table of ['personal_values', 'personal_fields']) {
      await tx.query(
        `delete from tenant.${table} where tenant_id = $1::uuid and user_id = $2::uuid`,
        [desk.t.tenantId, desk.userId],
      );
    }
  });

/** `count` rows of own fields of the user, in use or taken away at `removedAt`. */
export const seedFields = (
  desk: Desk,
  count: number,
  { typeId = TYPE, removedAt = null }: { typeId?: string; removedAt?: Date | null } = {},
) =>
  sql(
    desk.t,
    `insert into tenant.personal_fields
       (tenant_id, id, user_id, type_id, label, field_type, position, removed_at, command_id)
     select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, 'Seeded', 'text', n - 1,
            $5::timestamptz, gen_random_uuid()
       from generate_series(1, $4::int) n`,
    [desk.t.tenantId, desk.userId, typeId, count, removedAt?.toISOString() ?? null],
  );

export interface ValueRow {
  record_id: string;
  data: Record<string, unknown>;
  lost_since: Date | null;
}
/** The rows of values of the user, whatever they can reach. */
export const valueRows = (desk: Desk): Promise<ValueRow[]> =>
  rowsOf<ValueRow>(
    desk.t.tenantId,
    `select record_id, data, lost_since from tenant.personal_values
      where tenant_id = $1::uuid and user_id = $2::uuid order by type_id, record_id`,
    [desk.t.tenantId, desk.userId],
  );
export interface FieldRow {
  id: string;
  label: string;
  position: number;
  removed_at: Date | null;
}
export const fieldRows = (desk: Desk): Promise<FieldRow[]> =>
  rowsOf<FieldRow>(
    desk.t.tenantId,
    `select id, label, position, removed_at from tenant.personal_fields
      where tenant_id = $1::uuid and user_id = $2::uuid order by type_id, position, id`,
    [desk.t.tenantId, desk.userId],
  );
/** The marks of the user's row; none without one. */
export const markRows = (desk: Desk): Promise<{ has_fields: boolean }[]> =>
  rowsOf(
    desk.t.tenantId,
    `select has_fields from tenant.personal_users
      where tenant_id = $1::uuid and user_id = $2::uuid`,
    [desk.t.tenantId, desk.userId],
  );

/** What the user's changes left in the three logs, oldest first. */
export async function tracesOf(desk: Desk) {
  const { tenantId } = desk.t;
  const audit = await rowsOf(
    tenantId,
    `select a.actor_user_id, a.actor_staff_id, a.action, a.object_kind, a.object_id, a.detail,
            a.request_id
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and (a.actor_user_id = $2::uuid or a.object_id = $2::uuid::text)
      order by a.id`,
    [tenantId, desk.userId],
  );
  const events = await rowsOf(
    tenantId,
    `select o.topic, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.payload->>'userId' = $2 order by o.id`,
    [tenantId, desk.userId],
  );
  const feed = await rowsOf(
    tenantId,
    `select type_id, record_id, subject, user_id, kind, version from tenant.change_log
      where tenant_id = $1::uuid and user_id = $2::uuid order by id`,
    [tenantId, desk.userId],
  );
  return { audit, events, feed };
}
/** Exactly what `count` changes of the user leave behind, and nothing else. */
export async function expectTraces(desk: Desk, count: number): Promise<void> {
  const { userId } = desk;
  const times = <T>(row: T): T[] => Array(count).fill(row);
  expect(await tracesOf(desk)).toEqual({
    audit: times({
      actor_user_id: userId,
      actor_staff_id: null,
      action: 'personal.changed',
      object_kind: 'personal',
      object_id: userId,
      detail: {},
      request_id: 'own-tests',
    }),
    events: times({ topic: 'personal.changed', payload: { userId } }),
    feed: times({
      type_id: null,
      record_id: null,
      subject: 'personal',
      user_id: userId,
      kind: 'subject',
      version: null,
    }),
  });
}
/** Every row of the three logs of the tenant, as one text. */
export async function logText(t: OwnTenant): Promise<string> {
  const all = await Promise.all(
    [
      `select a::text as row from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid`,
      `select o::text as row from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid`,
      'select c::text as row from tenant.change_log c where c.tenant_id = $1::uuid',
    ].map((text) => rowsOf<{ row: string }>(t.tenantId, text, [t.tenantId])),
  );
  return all
    .flat()
    .map(({ row }) => row)
    .join('\n');
}

/** Everything a refusal says, its stack aside, as one text; fails when nothing was refused. */
export async function refusal(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    const { name, message, cause } = error as Error;
    return JSON.stringify({ name, message, cause, ...(error as object) });
  }
  throw new Error('nothing was refused');
}
export const NOT_FOUND = JSON.stringify({
  name: 'NotFoundError',
  message: 'not found',
  code: 'NOT_FOUND',
});
/** A refusal with exactly these issues. */
export const invalid = (...issues: { path: string; code: string }[]): string =>
  JSON.stringify({
    name: 'ValidationError',
    message: 'validation failed',
    code: 'VALIDATION',
    issues,
  });

/** Runs `fn` with the console silent; what was written there, as one text. */
export async function logged(fn: () => Promise<unknown>): Promise<string> {
  const spies = (['log', 'info', 'warn', 'error'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  );
  try {
    await fn();
    return JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

/** The part `fields` as forget.ts walks it. */
export const FIELDS_PART = [{ ...emptyPart('fields'), forget: forgetFields }];
