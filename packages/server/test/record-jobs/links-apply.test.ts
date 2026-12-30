// The job `records.links.apply` (step T03S07; docs/design/part-03.md D9 and 4.6): defined once on
// queue `bulk` with feature `core`, it takes `record.deleted` and applies the delete rules of the
// published schema to the deleted record's pointing records in pages, continuing with `again`
// once its slice of work is spent. Run twice for one event it changes nothing more; for a type
// that no link field targets it ends at once, without a query.
import { commitChange, getTenantDb, type Json, type TenantDb, type TestTenant } from '@erp/db';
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
import {
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  applyLinkRules,
  LINKS_APPLY_JOB,
  LINKS_APPLY_PAGE,
  LINKS_APPLY_SLICE_MS,
  registerRecordJobs,
} from '../../src/jobs/record-jobs.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const suffix = newId().replaceAll('-', '').slice(-12);
const USER = newId();

/** A plan with the feature `core`, which the job names. */
async function corePlan(): Promise<string> {
  const plan = `linkstestplan${suffix}`;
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
const typeIn = (schema: SchemaView, storage: 'json' | 'table'): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found;
};
/** The type every link field points at; the `table` type is targeted by no field. */
const TARGET = typeIn(base, 'json');
const TABLE = typeIn(base, 'table');
const OWNER = { json: newId(), table: newId() };
/**
 * The sample schema with `owner` (`reference`, `cascade`) on both types, pointing at the `json`
 * type; the sample field `reference` of both types points there too, with the default rule
 * `clear`. No field points at the table type.
 */
const schema: SchemaView = {
  types: base.types.map((t) => {
    const owner: FieldDef = {
      id: OWNER[t.storage],
      key: 'owner',
      type: 'reference',
      targetTypeId: TARGET.id,
      onDelete: 'cascade',
    };
    return { ...t, fields: [...t.fields, owner] };
  }),
};
const field = (t: RecordTypeDef, key: string): string => {
  const found = schema.types.find((x) => x.id === t.id)?.fields.find((f) => f.key === key);
  if (!found) throw new Error(`no field ${key}`);
  return found.id;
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

/** The system writes of the job in tenant `t`: their audit rows, by action. */
const systemWrites = async (t: TestTenant) =>
  (
    await inTenant<{ action: string; n: number }>(
      t,
      `select action, count(*)::int as n from tenant.audit_log
       where actor_user_id is null and request_id like $1 group by action order by action`,
      [`${LINKS_APPLY_JOB}:%`],
    )
  ).map((r) => [r.action, r.n]);

describe('the job records.links.apply', () => {
  afterAll(() => {
    resetJobs();
  });

  it('is defined once on queue bulk with feature core and takes record.deleted', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerRecordJobs();
    const job = jobByName(LINKS_APPLY_JOB);
    expect(job).toMatchObject({ name: LINKS_APPLY_JOB, queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === LINKS_APPLY_JOB)).toHaveLength(1);
    expect(subscribersOf('record.deleted')).toContain(job);
    expect(subscribersOf(`job.${LINKS_APPLY_JOB}`)).toEqual([job]);
    expect(subscribersOf('record.updated')).not.toContain(job);
    expect([LINKS_APPLY_PAGE, LINKS_APPLY_SLICE_MS]).toEqual([200, 15_000]);
  });
});

describe('the handler of records.links.apply', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;

  /** A context as the runner gives it, for the event `record.deleted` of `payload`. */
  const contextOf = (
    payload: Json,
    over: { db?: TenantDb; signal?: AbortSignal; eventId?: string } = {},
  ): JobContext => {
    const eventId = over.eventId ?? newId();
    const d = over.db ?? db;
    return {
      job: LINKS_APPLY_JOB,
      tenantId: tenant.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: over.signal ?? new AbortController().signal,
      remainingMs: () => 20_000,
      db: d,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event: { id: eventId, topic: 'record.deleted', payload, createdAt: new Date() },
      idempotencyKey: `${LINKS_APPLY_JOB}:${eventId}`,
      commit: (change) => commitChange(d, change),
    };
  };
  const schemaOf = async () => schema;
  const newTarget = async () =>
    (await store.create(TARGET.id, { values: { [field(TARGET, 'text')]: 'target' } })).id;
  const pointAt = async (t: string, key: 'reference' | 'owner', n: number) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      ids.push((await store.create(TABLE.id, { values: { [field(TABLE, key)]: t } })).id);
    }
    return ids;
  };
  const versionsOf = async (ids: string[]) =>
    (
      await inTenant<{ id: string; version: number; deleted: boolean }>(
        tenant,
        `select id::text, version, deleted_at is not null as deleted from tenant."rt_sample"
         where id = any($1::uuid[]) order by id`,
        [ids],
      )
    ).map((r) => [r.version, r.deleted]);

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    store = createRecordStore({
      db,
      schema,
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.links-apply' },
    });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('run twice for one event, the second run changes nothing', async () => {
    const t = await newTarget();
    const cleared = await pointAt(t, 'reference', 3);
    const cascaded = await pointAt(t, 'owner', 2);
    await store.remove(TARGET.id, t, { expectedVersion: 1 });
    const before = await systemWrites(tenant);
    const ctx = contextOf({ typeId: TARGET.id, id: t, version: 2 });
    expect(await applyLinkRules(ctx, { schemaOf })).toBeUndefined();
    const after = await systemWrites(tenant);
    expect(after).not.toEqual(before);
    expect(await versionsOf(cleared)).toEqual(cleared.map(() => [2, false]));
    expect(await versionsOf(cascaded)).toEqual(cascaded.map(() => [2, true]));
    // The same delivery again: nothing more is written.
    expect(await applyLinkRules(ctx, { schemaOf })).toBeUndefined();
    expect(await systemWrites(tenant)).toEqual(after);
    expect(await versionsOf(cleared)).toEqual(cleared.map(() => [2, false]));
    expect(await versionsOf(cascaded)).toEqual(cascaded.map(() => [2, true]));
  });

  it('ends a slice with again once its time is spent, and goes on in the next run', async () => {
    const t = await newTarget();
    const pointing = await pointAt(t, 'reference', 5);
    await store.remove(TARGET.id, t, { expectedVersion: 1 });
    const ctx = contextOf({ typeId: TARGET.id, id: t, version: 2 });
    const options = { schemaOf, page: 2, sliceMs: 0 };
    const results: unknown[] = [];
    for (let n = 0; n < 5; n++) {
      const result = await applyLinkRules(ctx, options);
      results.push(result);
      if (result === undefined) break;
    }
    // Pages of 2 over 5 records: two slices that continue, then the last one.
    expect(results).toEqual([
      { again: { afterSeconds: 0 } },
      { again: { afterSeconds: 0 } },
      undefined,
    ]);
    expect(await versionsOf(pointing)).toEqual(pointing.map(() => [2, false]));
    // A run that is cut off writes nothing and continues.
    const t2 = await newTarget();
    const left = await pointAt(t2, 'reference', 1);
    await store.remove(TARGET.id, t2, { expectedVersion: 1 });
    const cut = new AbortController();
    cut.abort();
    const refused = await applyLinkRules(
      contextOf({ typeId: TARGET.id, id: t2, version: 2 }, { signal: cut.signal }),
      { schemaOf },
    ).then(
      () => 'no error',
      (e: unknown) => (e as Error).message,
    );
    expect(refused).toBe('records.links.apply: run cut off');
    expect(await versionsOf(left)).toEqual([[1, false]]);
  });

  it('starts no page that would end after its slice: slow pages end the run early', async () => {
    const t = await newTarget();
    const pointing = await pointAt(t, 'reference', 6);
    await store.remove(TARGET.id, t, { expectedVersion: 1 });
    const ctx = contextOf({ typeId: TARGET.id, id: t, version: 2 });
    // A clock on which every page takes six seconds: read once at the start, once after a page.
    const slowPages = () => {
      let reads = 0;
      return () => 6_000 * reads++;
    };
    // Two pages are over at 12 s. A third would end at 18 s, after the slice of 15 s, and with
    // pages only a little slower after the runner's limit of 20 s, which fails the run.
    expect(
      await applyLinkRules(ctx, { schemaOf, page: 2, sliceMs: 15_000, clock: slowPages() }),
    ).toEqual({ again: { afterSeconds: 0 } });
    const handled = (await versionsOf(pointing)).filter(([version]) => version === 2);
    expect(handled).toHaveLength(4);
    // The next run finishes the rest.
    expect(
      await applyLinkRules(ctx, { schemaOf, page: 2, sliceMs: 15_000, clock: slowPages() }),
    ).toBeUndefined();
    expect(await versionsOf(pointing)).toEqual(pointing.map(() => [2, false]));
    // Quick pages go on to the end of the slice: five pages of one second, all in one run.
    const t2 = await newTarget();
    const many = await pointAt(t2, 'reference', 10);
    await store.remove(TARGET.id, t2, { expectedVersion: 1 });
    let reads = 0;
    expect(
      await applyLinkRules(contextOf({ typeId: TARGET.id, id: t2, version: 2 }), {
        schemaOf,
        page: 2,
        sliceMs: 15_000,
        clock: () => 1_000 * reads++,
      }),
    ).toBeUndefined();
    expect(await versionsOf(many)).toEqual(many.map(() => [2, false]));
  });

  it('a type that nothing targets ends at once, without a query', async () => {
    const untouchable = {
      tenantId: tenant.tenantId,
      read: () => Promise.reject(new Error('the tenant was read')),
    } as unknown as TenantDb;
    let loaded = 0;
    const counted = async () => {
      loaded++;
      return schema;
    };
    const ctx = contextOf({ typeId: TABLE.id, id: newId(), version: 2 }, { db: untouchable });
    expect(await applyLinkRules(ctx, { schemaOf: counted })).toBeUndefined();
    expect(loaded).toBe(1);
    // A payload that names no record ends before the schema is even loaded.
    for (const payload of [{}, { typeId: 'x', id: newId() }, { typeId: TARGET.id }, [1], null]) {
      expect(
        await applyLinkRules(contextOf(payload as Json, { db: untouchable }), {
          schemaOf: counted,
        }),
      ).toBeUndefined();
    }
    expect(loaded).toBe(1);
  });

  it('a payload naming a record that is not deleted changes nothing', async () => {
    const t = await newTarget();
    const pointing = await pointAt(t, 'owner', 1);
    const before = await systemWrites(tenant);
    expect(
      await applyLinkRules(contextOf({ typeId: TARGET.id, id: t, version: 1 }), { schemaOf }),
    ).toBeUndefined();
    expect(await versionsOf(pointing)).toEqual([[1, false]]);
    expect(await systemWrites(tenant)).toEqual(before);
  });
});

describe('records.links.apply run by the queue', () => {
  let tenant: TestTenant;
  let other: TestTenant;

  beforeAll(async () => {
    resetJobs();
    // A small page and no slice, so the job continues with `again` after every page.
    registerRecordJobs({ links: { schemaOf: async () => schema, page: 2, sliceMs: 0 } });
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

  it('takes record.deleted, continues with again until done, and follows each cascade', async () => {
    const store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: USER, staffId: null, requestId: 'test.links-apply' },
    });
    const t = (await store.create(TARGET.id, { values: {} })).id;
    const cleared: string[] = [];
    for (let i = 0; i < 5; i++) {
      cleared.push(
        (await store.create(TABLE.id, { values: { [field(TABLE, 'reference')]: t } })).id,
      );
    }
    // A cascade chain: `mid` (json) points at `t`, `leaf` (table) points at `mid`.
    const mid = (await store.create(TARGET.id, { values: { [field(TARGET, 'owner')]: t } })).id;
    const leaf = (await store.create(TABLE.id, { values: { [field(TABLE, 'owner')]: mid } })).id;
    await store.remove(TARGET.id, t, { expectedVersion: 1 });

    const ran = await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    const runs = ran.filter((r) => r.job === LINKS_APPLY_JOB);
    expect(runs.every((r) => r.tenantId === tenant.tenantId)).toBe(true);
    // Six pointing records of `t` in pages of 2: two runs with `again`, then done; then one run
    // each for the deleted `mid` and `leaf`.
    expect(runs.map((r) => r.outcome)).toEqual(['again', 'again', 'done', 'done', 'done']);
    const rows = await inTenant<{ id: string; version: number; deleted: boolean; ref: unknown }>(
      tenant,
      `select id::text, version, deleted_at is not null as deleted, c_uuid::text as ref
       from tenant."rt_sample" where id = any($1::uuid[])`,
      [[...cleared, leaf]],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of cleared)
      expect(byId.get(id)).toMatchObject({ version: 2, deleted: false, ref: null });
    expect(byId.get(leaf)).toMatchObject({ version: 2, deleted: true });
    expect(await store.get(TARGET.id, mid)).toBeNull();
    // Every event is done: running again finds nothing.
    expect(await runJobsUntilIdle({ tenantIds: [tenant.tenantId] })).toEqual([]);
    const open = await inTenant(
      tenant,
      `select 1 from tenant.outbox where topic = 'record.deleted' and processed_at is null`,
    );
    expect(open).toEqual([]);
    // The other tenant has no audit row of the job.
    expect(await systemWrites(other)).toEqual([]);
  }, 60_000);
});
