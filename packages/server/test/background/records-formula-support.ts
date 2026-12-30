// Helpers of the tests of the jobs `formula.reconcile` and `formula.recalc` (step T07DS08;
// records-formula-reconcile.test.ts and records-formula-recalc.test.ts). A tenant on a plan with
// the feature `core`, the sample schema of `@erp/records/testing` with computed fields added to
// one of its two types (`json`: values in `data`; `table`: on `rt_sample`, the computed `text`
// field in its column `c_text` and the added fields in `extra`), records written by plain SQL as
// the migrator into the table of the run's layout, and readers of what the jobs left behind. The
// jobs take the schema from `schemaOf` (the published schema in the product), so a "publish" here
// is the schema the test sets and the event `config.published`.
import {
  type Change,
  commitChange,
  getTenantDb,
  type Json,
  type TenantDb,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import {
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema, testIndexTable, testRecordTable } from '@erp/records/testing';
import { indexColumnOf } from '../../../records/src/store/index-entries.ts';

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

const base = sampleSchema();
/** The sample type of `storage`. */
export const sampleType = (storage: Storage): RecordTypeDef =>
  base.types.find((t) => t.storage === storage) as RecordTypeDef;
const sampleField = (storage: Storage, key: string): string =>
  (sampleType(storage).fields.find((f) => f.key === key) as FieldDef).id;

/** The ids of the fields a case works with on the type of its storage. */
export interface Fields {
  /** The sample `number` field: the input of every formula (column `c_numeric` on the table). */
  number: string;
  /** The sample `text` field (column `c_text` on the table). */
  text: string;
  /** Added number fields `x_a`, `x_b`, `x_c` (in `data` or `extra`). */
  a: string;
  b: string;
  c: string;
}

export const fieldsOf = (storage: Storage): Fields => ({
  number: sampleField(storage, 'number'),
  text: sampleField(storage, 'text'),
  a: newId(),
  b: newId(),
  c: newId(),
});

/**
 * The formulas of a version: per field, its formula, or `null` for a plain field; a key that is
 * absent leaves the added field out of the type (`text` stays a plain sample field).
 */
export interface Formulas {
  text?: string | null;
  a?: string | null;
  b?: string | null;
  c?: string | null;
}

/**
 * The sample schema where the type of `storage` has the formulas `f` (the other type stays as it
 * is). `indexed` flags `x_a` `indexed`.
 */
export function schemaWith(
  storage: Storage,
  ids: Fields,
  f: Formulas,
  opts: { indexed?: boolean } = {},
): SchemaView {
  const computed = (formula: string | null | undefined) =>
    formula ? { computed: { formula } } : {};
  return {
    types: base.types.map((t): RecordTypeDef => {
      if (t.storage !== storage) return t;
      const fields = t.fields.map(
        (field): FieldDef =>
          field.id === ids.text && f.text ? { ...field, ...computed(f.text) } : field,
      );
      const added: FieldDef[] = [];
      if (f.a !== undefined) {
        added.push({
          id: ids.a,
          key: 'x_a',
          type: 'number',
          ...computed(f.a),
          ...(opts.indexed ? { indexed: true } : {}),
        });
      }
      if (f.b !== undefined)
        added.push({ id: ids.b, key: 'x_b', type: 'number', ...computed(f.b) });
      if (f.c !== undefined)
        added.push({ id: ids.c, key: 'x_c', type: 'number', ...computed(f.c) });
      return { ...t, fields: [...fields, ...added] };
    }),
  };
}

const suffix = newId().replaceAll('-', '').slice(-12);

/** A plan with the feature `core`, which both jobs name. */
export async function corePlan(): Promise<string> {
  const plan = `formulatestplan${suffix}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1) on conflict do nothing', [
      plan,
    ]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')
       on conflict do nothing`,
      [plan],
    );
  });
  return plan;
}

/** One tenant of a case, with the schema its jobs see now (`current`). */
export interface Case {
  tenant: TestTenant;
  db: TenantDb;
  storage: Storage;
  type: RecordTypeDef;
  ids: Fields;
  current: SchemaView;
}

/** A new tenant on `planKey` for a case on `storage`; `current` is the plain sample schema. */
export async function newCase(planKey: string, storage: Storage): Promise<Case> {
  const tenant = await createTestTenant({ planKey });
  return {
    tenant,
    db: getTenantDb(tenant.tenantId),
    storage,
    type: sampleType(storage),
    ids: fieldsOf(storage),
    current: base,
  };
}

/** Plain SQL as `role` with the tenant of `t` set; committed. */
export function inTenant<T>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
  role: 'admin' | 'migrator' = 'admin',
): Promise<T[]> {
  return withConn(role, t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** The table of the case's type in the run's layout. */
export const tableOfCase = (k: Case): string =>
  k.storage === 'json' ? testRecordTable() : 'tenant.rt_sample';

/** A record written by `insertRecords`: its id and its `number`. */
export interface Inserted {
  id: string;
  n: number;
}

/**
 * Writes `count` live records of the case's type by plain SQL as the migrator (no computed value,
 * no index entry, no search row, no event): the `i`-th has `number` = `i`. Returns them in id
 * order.
 */
export async function insertRecords(k: Case, count: number): Promise<Inserted[]> {
  const ids = Array.from({ length: count }, () => newId());
  const numbers = ids.map((_, i) => i);
  const t = k.tenant;
  if (k.storage === 'json') {
    await inTenant(
      t,
      `insert into ${testRecordTable()} (tenant_id, id, type_id, data)
       select $1::uuid, r.id, $2::uuid, jsonb_build_object($3::text, r.n)
         from unnest($4::uuid[], $5::int[]) as r(id, n)`,
      [t.tenantId, k.type.id, k.ids.number, ids, numbers],
      'migrator',
    );
  } else {
    await inTenant(
      t,
      `insert into tenant.rt_sample (tenant_id, id, type_id, c_numeric)
       select $1::uuid, r.id, $2::uuid, r.n from unnest($3::uuid[], $4::int[]) as r(id, n)`,
      [t.tenantId, k.type.id, ids, numbers],
      'migrator',
    );
  }
  return ids.map((id, n) => ({ id, n })).sort((x, y) => (x.id < y.id ? -1 : 1));
}

/** The store of the case's tenant over `schema`, with every right. */
export const storeOf = (k: Case, schema: SchemaView = k.current): RecordStore =>
  createRecordStore({
    db: k.db,
    schema,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.formula' },
  });

/** What a recalculation must leave as it is: `<id>|<version>|<updated_at>|<updated_by>`, in id order. */
export async function metaOf(k: Case): Promise<string[]> {
  const rows = await inTenant<{ m: string }>(
    k.tenant,
    `select r.id::text || '|' || r.version || '|' || r.updated_at::text || '|'
            || coalesce(r.updated_by::text, '-') as m
       from ${tableOfCase(k)} r
      where r.type_id = $1::uuid and r.deleted_at is null order by r.id`,
    [k.type.id],
  );
  return rows.map((r) => r.m);
}

/** The stored values of `fieldIds` of every live record, read without the store, in id order. */
export async function storedOf(k: Case, fieldIds: string[]): Promise<Record<string, unknown>[]> {
  const columns: Record<string, string> = { [k.ids.number]: 'c_numeric', [k.ids.text]: 'c_text' };
  const select = fieldIds
    .map((id, i) => {
      if (k.storage === 'table' && columns[id]) return `r.${columns[id]} as f${i}`;
      const bag = k.storage === 'json' ? 'data' : 'extra';
      return `r.${bag} -> '${id}' as f${i}`;
    })
    .join(', ');
  const rows = await inTenant<Record<string, unknown>>(
    k.tenant,
    `select ${select} from ${tableOfCase(k)} r
      where r.type_id = $1::uuid and r.deleted_at is null order by r.id`,
    [k.type.id],
  );
  return rows.map((r) =>
    Object.fromEntries(
      fieldIds.map((id, i) => {
        const v = r[`f${i}`];
        return [id, typeof v === 'string' && id !== k.ids.text ? Number(v) : (v ?? null)];
      }),
    ),
  );
}

export interface StateRow {
  field_id: string;
  formula_hash: string;
  state: string;
  cursor: string | null;
  done: number;
  total: number | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

/** The rows of `tenant.computed_fields` of the tenant, by field id. */
export async function statesOf(k: Case): Promise<Map<string, StateRow>> {
  const rows = await inTenant<StateRow>(
    k.tenant,
    `select field_id::text as field_id, formula_hash, state, cursor::text as cursor,
            done::int as done, total::int as total, error, started_at::text as started_at,
            finished_at::text as finished_at
       from tenant.computed_fields order by field_id`,
  );
  return new Map(rows.map((r) => [r.field_id, r]));
}

/** The audit rows of `action` in the tenant, oldest first, with their detail. */
export const auditOf = (k: Case, action: string) =>
  inTenant<{ detail: Record<string, unknown>; request_id: string }>(
    k.tenant,
    `select detail, request_id from tenant.audit_log where action = $1 order by at, id`,
    [action],
  );

/** The events of the tenant whose topic is like `pattern`, oldest first. */
export const eventsOf = (k: Case, pattern: string) =>
  inTenant<{ topic: string; payload: Record<string, unknown> }>(
    k.tenant,
    `select topic, payload from tenant.outbox where topic like $1 order by created_at, id`,
    [pattern],
  );

/** The history rows of the tenant (`record_versions`). */
export const historyCount = async (k: Case): Promise<number> =>
  (
    await inTenant<{ n: number }>(k.tenant, 'select count(*)::int as n from tenant.record_versions')
  )[0]?.n ?? 0;

/** The record index entries of number field `fieldId`: `<record id>=<value>` in id order. */
export async function indexEntriesOf(k: Case, fieldId: string): Promise<string[]> {
  const field = schemaFieldOf(k, fieldId);
  const column = indexColumnOf(field) as string;
  const rows = await inTenant<{ e: string }>(
    k.tenant,
    `select i.record_id::text || '=' || (i.${column})::text as e from ${testIndexTable()} i
      where i.type_id = $1::uuid and i.field_id = $2::uuid order by i.record_id`,
    [k.type.id, fieldId],
  );
  return rows.map((r) => r.e);
}

const schemaFieldOf = (k: Case, fieldId: string): FieldDef => {
  const type = k.current.types.find((t) => t.id === k.type.id) as RecordTypeDef;
  return type.fields.find((f) => f.id === fieldId) as FieldDef;
};

/** A publish as the config store reports it: the event `config.published` of the tenant. */
export async function publishEvent(k: Case, version = 2): Promise<void> {
  const change: Change<null> = {
    actor: { userId: null, staffId: null, requestId: 'test.formula' },
    action: 'config.publish',
    object: { kind: 'config', id: k.tenant.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic: 'config.published', payload: { version, source: 'publish' } }],
  };
  await commitChange(k.db, change);
}

/** A job context of the case's tenant for a direct call of a handler. */
export function contextOf(
  k: Case,
  job: string,
  topic: string,
  payload: Json,
  over: Partial<Pick<JobContext, 'attempt' | 'lastAttempt' | 'signal'>> = {},
): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: k.tenant.tenantId,
    attempt: over.attempt ?? 1,
    lastAttempt: over.lastAttempt ?? false,
    signal: over.signal ?? new AbortController().signal,
    remainingMs: () => 20_000,
    db: k.db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event: { id: eventId, topic, payload, createdAt: new Date() },
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(k.db, change),
  };
}

/** Removes the tenants and what the job queue keeps of them. */
export async function dropTenants(tenantIds: readonly string[]): Promise<void> {
  if (tenantIds.length === 0) return;
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenantIds]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenantIds]);
  });
  for (const id of tenantIds) await purgeTenant(id);
}
