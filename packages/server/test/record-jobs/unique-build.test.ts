// The job `records.unique.build { fieldId }` (step T03S08; docs/design/part-03.md D10 and 4.6):
// defined once on queue `bulk` with feature `core`, started by `enqueueJob` (topic
// `job.records.unique.build`), it builds the keys of a newly unique field in pages of 500 until the
// field is `active` or `failed`, or deletes the keys of a field without a state row, continuing
// with `again` once its slice of work is spent. Run twice for one event it changes nothing more.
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
  enqueueJob,
  type JobContext,
  jobByName,
  registeredJobs,
  subscribersOf,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  createRecordStore,
  type RecordTypeDef,
  reconcileFieldSettings,
  type SchemaView,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  buildUniqueField,
  registerRecordJobs,
  UNIQUE_BUILD_JOB,
  UNIQUE_BUILD_PAGE,
  UNIQUE_BUILD_SLICE_MS,
} from '../../src/jobs/record-jobs.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const suffix = newId().replaceAll('-', '').slice(-12);

/** A plan with the feature `core`, which the job names. */
async function corePlan(): Promise<string> {
  const plan = `uniquetestplan${suffix}`;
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
/** The sample schema without and with `unique` on the `text` field of the table type. */
const plain: SchemaView = base;
const unique: SchemaView = {
  types: base.types.map((t) =>
    t.id === TABLE.id
      ? { ...t, fields: t.fields.map((f) => (f.id === TEXT ? { ...f, unique: true } : f)) }
      : t,
  ),
};

/** Runs `sql` inside tenant `t` as the admin role and commits. */
const inTenant = <T>(t: TestTenant, sql: string, params: unknown[] = []) =>
  withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

const stateOf = async (t: TestTenant) =>
  (
    await inTenant<{ state: string; duplicates: number }>(
      t,
      `select state, duplicates from tenant.record_unique_fields where field_id = $1::uuid`,
      [TEXT],
    )
  )[0];
const keyCount = async (t: TestTenant) =>
  (
    await inTenant<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.record_unique_keys where field_id = $1::uuid`,
      [TEXT],
    )
  )[0]?.n;
/** The system writes of the job in tenant `t`: how many audit rows it wrote. */
const jobWrites = async (t: TestTenant) =>
  (
    await inTenant<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.audit_log
       where actor_user_id is null and request_id like $1`,
      [`${UNIQUE_BUILD_JOB}:%`],
    )
  )[0]?.n;

/** `n` records of the table type with the given texts, made while `text` is not unique. */
async function seed(db: TenantDb, texts: string[]): Promise<string[]> {
  const store = createRecordStore({
    db,
    schema: plain,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.unique-build' },
  });
  const ids: string[] = [];
  for (const text of texts) {
    ids.push((await store.create(TABLE.id, { values: { [TEXT]: text } })).id);
  }
  return ids;
}

describe('the job records.unique.build', () => {
  afterAll(() => {
    resetJobs();
  });

  it('is defined once on queue bulk with feature core and is started by enqueueJob', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerRecordJobs();
    const job = jobByName(UNIQUE_BUILD_JOB);
    expect(job).toMatchObject({ name: UNIQUE_BUILD_JOB, queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === UNIQUE_BUILD_JOB)).toHaveLength(1);
    expect(subscribersOf(`job.${UNIQUE_BUILD_JOB}`)).toEqual([job]);
    for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
      expect(subscribersOf(topic)).not.toContain(job);
    }
    expect([UNIQUE_BUILD_PAGE, UNIQUE_BUILD_SLICE_MS]).toEqual([500, 15_000]);
  });
});

describe('the handler of records.unique.build', () => {
  let tenant: TestTenant;
  let db: TenantDb;

  /** A context as the runner gives it, for the event `job.records.unique.build` of `payload`. */
  const contextOf = (
    payload: Json,
    over: { db?: TenantDb; signal?: AbortSignal } = {},
  ): JobContext => {
    const eventId = newId();
    const d = over.db ?? db;
    return {
      job: UNIQUE_BUILD_JOB,
      tenantId: tenant.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: over.signal ?? new AbortController().signal,
      remainingMs: () => 20_000,
      db: d,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event: { id: eventId, topic: `job.${UNIQUE_BUILD_JOB}`, payload, createdAt: new Date() },
      idempotencyKey: `${UNIQUE_BUILD_JOB}:${eventId}`,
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

  it('run twice for one event, builds the keys once and the second run changes nothing', async () => {
    await seed(db, ['a', 'b', 'c']);
    await reconcileFieldSettings({ db, schema: unique });
    expect(await stateOf(tenant)).toMatchObject({ state: 'building' });
    const ctx = contextOf({ fieldId: TEXT });
    expect(await buildUniqueField(ctx, { schemaOf: schemaOf(unique) })).toBeUndefined();
    expect(await stateOf(tenant)).toMatchObject({ state: 'active', duplicates: 0 });
    expect(await keyCount(tenant)).toBe(3);
    const writes = await jobWrites(tenant);
    expect(writes).toBe(1);
    // The same delivery again: nothing more is written.
    expect(await buildUniqueField(ctx, { schemaOf: schemaOf(unique) })).toBeUndefined();
    expect(await jobWrites(tenant)).toBe(writes);
    expect(await keyCount(tenant)).toBe(3);
  });

  it('ends a slice with again once its time is spent, and goes on in the next run', async () => {
    await seed(db, ['d', 'e', 'f', 'g']);
    // The field stops being unique, and is unique again: a new build over all seven records.
    await reconcileFieldSettings({ db, schema: plain });
    await reconcileFieldSettings({ db, schema: unique });
    const ctx = contextOf({ fieldId: TEXT });
    const options = { schemaOf: schemaOf(unique), page: 3, sliceMs: 0 };
    const results: unknown[] = [];
    for (let n = 0; n < 6; n++) {
      const result = await buildUniqueField(ctx, options);
      results.push(result);
      if (result === undefined) break;
    }
    // Pages of 3 over 7 records: two slices that continue, then the last one.
    expect(results).toEqual([
      { again: { afterSeconds: 0 } },
      { again: { afterSeconds: 0 } },
      undefined,
    ]);
    expect(await stateOf(tenant)).toMatchObject({ state: 'active' });
    expect(await keyCount(tenant)).toBe(7);
    // A run that is cut off writes nothing.
    await reconcileFieldSettings({ db, schema: plain });
    const cut = new AbortController();
    cut.abort();
    const refused = await buildUniqueField(contextOf({ fieldId: TEXT }, { signal: cut.signal }), {
      schemaOf: schemaOf(plain),
    }).then(
      () => 'no error',
      (e: unknown) => (e as Error).message,
    );
    expect(refused).toBe('records.unique.build: run cut off');
    expect(await keyCount(tenant)).toBe(7);
    // Without a state row the job deletes the keys.
    expect(
      await buildUniqueField(contextOf({ fieldId: TEXT }), { schemaOf: schemaOf(plain) }),
    ).toBeUndefined();
    expect(await keyCount(tenant)).toBe(0);
    expect(await stateOf(tenant)).toBeUndefined();
  });

  it('a payload that names no field ends before the schema is loaded', async () => {
    let loaded = 0;
    const counted = async () => {
      loaded++;
      return unique;
    };
    for (const payload of [{}, { fieldId: 'x' }, { fieldId: 7 }, [1], null]) {
      expect(
        await buildUniqueField(contextOf(payload as Json), { schemaOf: counted }),
      ).toBeUndefined();
    }
    expect(loaded).toBe(0);
  });
});

describe('records.unique.build run by the queue', () => {
  let tenant: TestTenant;
  let other: TestTenant;

  beforeAll(async () => {
    resetJobs();
    // A small page and no slice, so the job continues with `again` after every page.
    registerRecordJobs({ unique: { schemaOf: async () => unique, page: 2, sliceMs: 0 } });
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

  it('runs from the queued event to failed with the duplicates counted, twice changes nothing', async () => {
    const db = getTenantDb(tenant.tenantId);
    await seed(db, ['x', 'X', 'y', 'z', 'Z']);
    await seed(getTenantDb(other.tenantId), ['x', 'x']);
    const jobs = await reconcileFieldSettings({ db, schema: unique });
    // Queue the jobs the reconcile returned, as the publish does (T03S09).
    const queue: Change<null> = {
      actor: { userId: null, staffId: null, requestId: 'test.unique-build' },
      action: 'test.unique.queue',
      object: { kind: 'test', id: tenant.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        for (const job of jobs) await enqueueJob(tx, job.job, { fieldId: job.fieldId });
        return null;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.unique.queued', payload: {} }],
    };
    await commitChange(db, queue);

    const ran = await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    const runs = ran.filter((r) => r.job === UNIQUE_BUILD_JOB);
    expect(runs.every((r) => r.tenantId === tenant.tenantId)).toBe(true);
    // Five records in pages of 2 (three pages), then one page that deletes the keys of the
    // failed field; each page ends its run with `again` but the last.
    expect(runs.map((r) => r.outcome)).toEqual(['again', 'again', 'again', 'done']);
    expect(await stateOf(tenant)).toMatchObject({ state: 'failed', duplicates: 2 });
    expect(await keyCount(tenant)).toBe(0);
    // Every event is done: running again finds nothing.
    expect(await runJobsUntilIdle({ tenantIds: [tenant.tenantId] })).toEqual([]);
    // The other tenant is untouched: no state row, no keys, no audit row of the job.
    expect(await stateOf(other)).toBeUndefined();
    expect(await keyCount(other)).toBe(0);
    expect(await jobWrites(other)).toBe(0);
  }, 60_000);
});
