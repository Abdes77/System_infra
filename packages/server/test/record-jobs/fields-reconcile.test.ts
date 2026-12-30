// The job `records.fields.reconcile` (step T03S09; docs/design/part-03.md D10 and 4.6): defined
// once on queue `bulk` with feature `core`, started by every `config.published`. It loads the
// published schema, calls `reconcileFieldSettings` and queues `records.unique.build` for each
// field it starts or stops in the same commit as the state change. A second run queues nothing.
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
  FIELDS_RECONCILE_JOB,
  reconcileFields,
  registerRecordJobs,
  UNIQUE_BUILD_JOB,
} from '../../src/jobs/record-jobs.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const suffix = newId().replaceAll('-', '').slice(-12);

/** A plan with the feature `core`, which the jobs name. */
async function corePlan(): Promise<string> {
  const plan = `reconciletestplan${suffix}`;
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
const plain: SchemaView = base;
const unique: SchemaView = {
  types: base.types.map((t) =>
    t.id === TABLE.id
      ? { ...t, fields: t.fields.map((f) => (f.id === TEXT ? { ...f, unique: true } : f)) }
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
/** The build jobs queued for the field so far (outbox rows, done or not). */
const queued = async (t: TestTenant) =>
  (
    await inTenant<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.outbox where topic = $1 and payload->>'fieldId' = $2`,
      [`job.${UNIQUE_BUILD_JOB}`, TEXT],
    )
  )[0]?.n;

async function seed(db: TenantDb, texts: string[]): Promise<string[]> {
  const store = createRecordStore({
    db,
    schema: plain,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.fields-reconcile' },
  });
  const ids: string[] = [];
  for (const text of texts) {
    ids.push((await store.create(TABLE.id, { values: { [TEXT]: text } })).id);
  }
  return ids;
}

/** A publish, as `tenant-store.ts` reports it: the event `config.published`. */
async function publishEvent(db: TenantDb, version: number): Promise<void> {
  const change: Change<null> = {
    actor: { userId: null, staffId: null, requestId: 'test.fields-reconcile' },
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

describe('the job records.fields.reconcile', () => {
  afterAll(() => {
    resetJobs();
  });

  it('is defined once on queue bulk with feature core and takes config.published', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerRecordJobs();
    const job = jobByName(FIELDS_RECONCILE_JOB);
    expect(job).toMatchObject({ name: FIELDS_RECONCILE_JOB, queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === FIELDS_RECONCILE_JOB)).toHaveLength(1);
    expect(subscribersOf('config.published')).toContain(job);
    expect(subscribersOf(`job.${FIELDS_RECONCILE_JOB}`)).toEqual([job]);
  });
});

describe('the handler of records.fields.reconcile', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let current: SchemaView = plain;
  const schemaOf = async () => current;

  const contextOf = (payload: Json): JobContext => {
    const eventId = newId();
    return {
      job: FIELDS_RECONCILE_JOB,
      tenantId: tenant.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      remainingMs: () => 20_000,
      db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event: { id: eventId, topic: 'config.published', payload, createdAt: new Date() },
      idempotencyKey: `${FIELDS_RECONCILE_JOB}:${eventId}`,
      commit: (change) => commitChange(db, change),
    };
  };

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('queues the build with the state change in one commit, and a second run queues nothing', async () => {
    current = unique;
    const ctx = contextOf({ version: 2, source: 'publish' });
    await reconcileFields(ctx, { schemaOf });
    expect(await stateOf(tenant)).toMatchObject({ state: 'building' });
    expect(await queued(tenant)).toBe(1);
    // The same delivery again, and a later publish that changes nothing about the field.
    await reconcileFields(ctx, { schemaOf });
    await reconcileFields(contextOf({ version: 3, source: 'rollback' }), { schemaOf });
    expect(await queued(tenant)).toBe(1);
    expect(await stateOf(tenant)).toMatchObject({ state: 'building' });
  });

  it('ignores the payload and stops a field that is no longer unique, queueing the clean-up', async () => {
    current = plain;
    await reconcileFields(contextOf({} as Json), { schemaOf });
    expect(await stateOf(tenant)).toBeUndefined();
    expect(await queued(tenant)).toBe(2);
    await reconcileFields(contextOf([1] as Json), { schemaOf });
    expect(await queued(tenant)).toBe(2);
  });
});

describe('records.fields.reconcile run by the queue', () => {
  let tenant: TestTenant;
  let other: TestTenant;
  let current: SchemaView = plain;

  beforeAll(async () => {
    resetJobs();
    const schema = async () => current;
    registerRecordJobs({
      fields: { schemaOf: schema },
      unique: { schemaOf: schema, page: 2, sliceMs: 0 },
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

  it('a publish that marks a field unique leads to building and then active', async () => {
    const db = getTenantDb(tenant.tenantId);
    await seed(db, ['a', 'b', 'c']);
    current = unique;
    await publishEvent(db, 2);
    const ran = await run(tenant);
    expect(ran.filter((r) => r.job === FIELDS_RECONCILE_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(ran.some((r) => r.job === UNIQUE_BUILD_JOB)).toBe(true);
    expect(await stateOf(tenant)).toMatchObject({ state: 'active', duplicates: 0 });
    expect(await keyCount(tenant)).toBe(3);
    // Delivered again (a second publish of the same schema): nothing queued twice.
    const queuedBefore = await queued(tenant);
    await publishEvent(db, 3);
    await run(tenant);
    expect(await queued(tenant)).toBe(queuedBefore);
    expect(await keyCount(tenant)).toBe(3);
  }, 60_000);

  it('a publish that removes unique ends the enforcement and deletes the keys', async () => {
    const db = getTenantDb(tenant.tenantId);
    current = plain;
    await publishEvent(db, 4);
    await run(tenant);
    expect(await stateOf(tenant)).toBeUndefined();
    expect(await keyCount(tenant)).toBe(0);
    // A save of a value taken before is no longer refused.
    await seed(db, ['a']);
  }, 60_000);

  it('a publish that marks a field with duplicates ends failed, with the keys deleted', async () => {
    const db = getTenantDb(other.tenantId);
    await seed(db, ['x', 'X', 'y']);
    current = unique;
    await publishEvent(db, 2);
    await run(other);
    expect(await stateOf(other)).toMatchObject({ state: 'failed', duplicates: 1 });
    expect(await keyCount(other)).toBe(0);
    // The first tenant is not touched by the other tenant's publish.
    expect(await stateOf(tenant)).toBeUndefined();
    expect(await keyCount(tenant)).toBe(0);
  }, 60_000);
});
