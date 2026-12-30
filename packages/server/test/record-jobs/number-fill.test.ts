// The job `records.number.fill { fieldId }` (step T03S10; docs/design/part-03.md D11 and 4.6):
// defined once on queue `bulk` with feature `core`, started by `enqueueJob` (topic
// `job.records.number.fill`) and by every `config.published` through `records.fields.reconcile`.
// It numbers the records of a field with `autoNumber` that have no value, oldest first, in pages of
// 200, and continues with `again` once its slice of work is spent. Run twice it changes nothing.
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
import {
  configureJobs,
  type JobContext,
  jobByName,
  registeredJobs,
  subscribersOf,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type RecordTypeDef, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  fillNumberField,
  NUMBER_FILL_JOB,
  NUMBER_FILL_PAGE,
  NUMBER_FILL_SLICE_MS,
  registerRecordJobs,
} from '../../src/jobs/record-jobs.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const suffix = newId().replaceAll('-', '').slice(-12);

/** A plan with the feature `core`, which the job names. */
async function corePlan(): Promise<string> {
  const plan = `numbertestplan${suffix}`;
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

const base = sampleSchema();
const TABLE = base.types.find((t) => t.storage === 'table') as RecordTypeDef;
const TEXT = (TABLE.fields.find((f) => f.key === 'text') as { id: string }).id;
/** The sample schema without and with `autoNumber` on the `text` field of the table type. */
const plain: SchemaView = base;
const numbered: SchemaView = {
  types: base.types.map((t) =>
    t.id === TABLE.id
      ? {
          ...t,
          fields: t.fields.map((f) =>
            f.id === TEXT ? { ...f, autoNumber: { prefix: 'N-', digits: 4 } } : f,
          ),
        }
      : t,
  ),
};

const inTenant = <T>(t: TestTenant, sql: string, params: unknown[] = []) =>
  withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/** The stored values of the field in creation order. */
const valuesOf = async (t: TestTenant) =>
  (
    await inTenant<{ v: string | null }>(
      t,
      `select c_text as v from tenant.rt_sample where type_id = $1::uuid
       order by created_at, id`,
      [TABLE.id],
    )
  ).map((r) => r.v);
/** The system writes of the job in tenant `t`: how many audit rows it wrote. */
const jobWrites = async (t: TestTenant) =>
  (
    await inTenant<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.audit_log
       where actor_user_id is null and request_id like $1`,
      [`${NUMBER_FILL_JOB}:%`],
    )
  )[0]?.n;

async function seed(db: TenantDb, schema: SchemaView, n: number): Promise<void> {
  const store = createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.number-fill' },
  });
  for (let i = 0; i < n; i++) await store.create(TABLE.id, { values: {} });
}

/** A publish, as `tenant-store.ts` reports it: the event `config.published`. */
async function publishEvent(db: TenantDb, version: number): Promise<void> {
  const change: Change<null> = {
    actor: { userId: null, staffId: null, requestId: 'test.number-fill' },
    action: 'config.publish',
    object: { kind: 'config', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic: 'config.published', payload: { version, source: 'publish' } }],
  };
  await commitChange(db, change);
}

describe('the job records.number.fill', () => {
  afterAll(() => {
    resetJobs();
  });

  it('is defined once on queue bulk with feature core and is started by enqueueJob', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerRecordJobs();
    registerRecordJobs();
    const job = jobByName(NUMBER_FILL_JOB);
    expect(job).toMatchObject({ name: NUMBER_FILL_JOB, queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === NUMBER_FILL_JOB)).toHaveLength(1);
    expect(subscribersOf(`job.${NUMBER_FILL_JOB}`)).toEqual([job]);
    for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
      expect(subscribersOf(topic)).not.toContain(job);
    }
    expect([NUMBER_FILL_PAGE, NUMBER_FILL_SLICE_MS]).toEqual([200, 15_000]);
  });
});

describe('the handler of records.number.fill', () => {
  let tenant: TestTenant;
  let db: TenantDb;

  const contextOf = (
    payload: Json,
    over: { db?: TenantDb; signal?: AbortSignal } = {},
  ): JobContext => {
    const eventId = newId();
    const d = over.db ?? db;
    return {
      job: NUMBER_FILL_JOB,
      tenantId: tenant.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: over.signal ?? new AbortController().signal,
      remainingMs: () => 20_000,
      db: d,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event: { id: eventId, topic: `job.${NUMBER_FILL_JOB}`, payload, createdAt: new Date() },
      idempotencyKey: `${NUMBER_FILL_JOB}:${eventId}`,
      commit: (change) => commitChange(d, change),
    };
  };
  const schemaOf = (schema: SchemaView) => async () => schema;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('numbers the records once, and a second run for the same event changes nothing', async () => {
    await seed(db, plain, 3);
    const ctx = contextOf({ fieldId: TEXT });
    expect(await fillNumberField(ctx, { schemaOf: schemaOf(numbered) })).toBeUndefined();
    expect(await valuesOf(tenant)).toEqual(['N-0001', 'N-0002', 'N-0003']);
    expect(await jobWrites(tenant)).toBe(3);
    expect(await fillNumberField(ctx, { schemaOf: schemaOf(numbered) })).toBeUndefined();
    expect(await jobWrites(tenant)).toBe(3);
    expect(await valuesOf(tenant)).toEqual(['N-0001', 'N-0002', 'N-0003']);
  });

  it('ends a slice with again once its time is spent, and goes on in the next run', async () => {
    await seed(db, plain, 5);
    const ctx = contextOf({ fieldId: TEXT });
    const options = { schemaOf: schemaOf(numbered), page: 2, sliceMs: 0 };
    const results: unknown[] = [];
    for (let n = 0; n < 6; n++) {
      const result = await fillNumberField(ctx, options);
      results.push(result);
      if (result === undefined) break;
    }
    // Pages of 2 over 5 records: two slices that continue, then the last one.
    expect(results).toEqual([
      { again: { afterSeconds: 0 } },
      { again: { afterSeconds: 0 } },
      undefined,
    ]);
    expect((await valuesOf(tenant)).slice(3)).toEqual([
      'N-0004',
      'N-0005',
      'N-0006',
      'N-0007',
      'N-0008',
    ]);
    // A run that is cut off writes nothing.
    await seed(db, plain, 1);
    const cut = new AbortController();
    cut.abort();
    const refused = await fillNumberField(contextOf({ fieldId: TEXT }, { signal: cut.signal }), {
      schemaOf: schemaOf(numbered),
    }).then(
      () => 'no error',
      (e: unknown) => (e as Error).message,
    );
    expect(refused).toBe('records.number.fill: run cut off');
    expect((await valuesOf(tenant)).at(-1)).toBeNull();
  });

  it('ends at once for a field that is gone or has no autoNumber, and for a bad payload', async () => {
    const before = await valuesOf(tenant);
    expect(
      await fillNumberField(contextOf({ fieldId: TEXT }), { schemaOf: schemaOf(plain) }),
    ).toBeUndefined();
    expect(
      await fillNumberField(contextOf({ fieldId: newId() }), { schemaOf: schemaOf(numbered) }),
    ).toBeUndefined();
    let loaded = 0;
    const counted = async () => {
      loaded++;
      return numbered;
    };
    for (const payload of [{}, { fieldId: 'x' }, { fieldId: 7 }, [1], null]) {
      expect(
        await fillNumberField(contextOf(payload as Json), { schemaOf: counted }),
      ).toBeUndefined();
    }
    expect(loaded).toBe(0);
    expect(await valuesOf(tenant)).toEqual(before);
  });
});

describe('records.number.fill run by the queue', () => {
  let tenant: TestTenant;
  let other: TestTenant;
  let current: SchemaView = plain;

  beforeAll(async () => {
    resetJobs();
    const schema = async () => current;
    registerRecordJobs({
      fields: { schemaOf: schema },
      numbers: { schemaOf: schema, page: 2, sliceMs: 0 },
    });
    const planKey = await corePlan();
    tenant = await createTestTenant({ planKey });
    other = await createTestTenant({ planKey });
  }, 60_000);

  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
    await closeJobsHarness();
    resetJobs();
  }, 30_000);

  const run = (t: TestTenant) => runJobsUntilIdle({ tenantIds: [t.tenantId] });

  it('a publish that adds autoNumber numbers the old records, and a later publish changes nothing', async () => {
    const db = getTenantDb(tenant.tenantId);
    await seed(db, plain, 5);
    await seed(getTenantDb(other.tenantId), plain, 2);
    current = numbered;
    await publishEvent(db, 2);
    const ran = await run(tenant);
    expect(ran.filter((r) => r.job === 'records.fields.reconcile').map((r) => r.outcome)).toEqual([
      'done',
    ]);
    const fills = ran.filter((r) => r.job === NUMBER_FILL_JOB);
    expect(fills.every((r) => r.tenantId === tenant.tenantId)).toBe(true);
    // Five records in pages of 2: three pages, the last one ends the run.
    expect(fills.map((r) => r.outcome)).toEqual(['again', 'again', 'done']);
    expect(await valuesOf(tenant)).toEqual(['N-0001', 'N-0002', 'N-0003', 'N-0004', 'N-0005']);
    // A second publish queues the fill again; it ends at once and writes nothing.
    const writes = await jobWrites(tenant);
    await publishEvent(db, 3);
    const again = await run(tenant);
    expect(again.filter((r) => r.job === NUMBER_FILL_JOB).map((r) => r.outcome)).toEqual(['done']);
    expect(await jobWrites(tenant)).toBe(writes);
    // The other tenant is untouched.
    expect(await valuesOf(other)).toEqual([null, null]);
    expect(await jobWrites(other)).toBe(0);
  }, 60_000);
});
