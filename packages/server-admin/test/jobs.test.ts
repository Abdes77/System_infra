// T02AS13: `jobs.overview`, `jobs.failures`, `jobs.retry` and `jobs.discard` of the staff API. The
// permission rows (owner, support, no session for each procedure), the overview of a heartbeat,
// queue counts and pointers, filtered and paged failures, a job that failed for good retried and
// run again, a discard, a scheduled job refused, and all four without the queue's login. The
// procedures run on scratch queues (`setJobsQueueOpener`); the failures table is the real one, so
// a failure written by `runJobsUntilIdle` is listed. The merge over several tenant databases
// (`failuresAcross`) is also proved on lists held in memory, so it runs in every mode. The last
// block needs the tenant databases `main` and `b`: those of `pnpm test:split`, in an ordinary run
// those of the target `multi`.
import { randomBytes } from 'node:crypto';
import type { Actor, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, failEvent, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  dispatchDatabaseIds,
  type FailureInput,
  type FailureRow,
  type FailureState,
  type ListFailuresOptions,
  type Queue,
} from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { defineJob, onEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDbEnv, localDbEnv } from '../../db/src/env.ts';
import { resetRegistryCaches } from '../../db/src/registry.ts';
import { credentialAad, loadRoleKeys, sealSecret } from '../../db/src/seal.ts';
import { failuresAcross, setJobsQueueOpener } from '../src/procedures/jobs.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const unique = () => newId().replaceAll('-', '');
const split = tenantDatabases().length > 1;
const staff = staffApp();

interface FailureOut {
  id: string;
  queue: string;
  job: string;
  tenantId: string | null;
  outboxId: string | null;
  attempts: number;
  code: string;
  message: string;
  failedAt: string;
  state: string;
}
interface FailuresPage {
  rows: FailureOut[];
  nextCursor: string | null;
}
interface Overview {
  workers: { id: string; kind: string; queues: string[]; build: string | null; seenAt: string }[];
  queues: { name: string; queued: number; active: number; oldestQueuedSeconds: number }[];
  due: { count: number; oldestSeconds: number };
  openFailures: number;
}

/** What the cases stand on in one platform database and its tenant databases. */
interface World {
  owner: StaffTestSession;
  support: StaffTestSession;
  plan: string;
  tenants: TestTenant[];
  scratch: Map<string, ScratchQueue>;
  workerIds: { databaseId: string; id: string }[];
}
let owner: StaffTestSession;
let support: StaffTestSession;
let plan: string;
let tenants: TestTenant[] = [];
let scratch = new Map<string, ScratchQueue>();
let workerIds: { databaseId: string; id: string }[] = [];
const useWorld = (world: World): void => {
  ({ owner, support, plan, tenants, scratch, workerIds } = world);
};

const queueOf = (databaseId: string): Queue => {
  const s = scratch.get(databaseId);
  if (!s) throw new Error(`no scratch queue for ${databaseId}`);
  return s.queue;
};
const databaseOf = (t: TestTenant): string =>
  t.target === 'tenant' ? 'main' : String(t.target).replace(/^tenant:/, '');

async function newTenant(database?: string): Promise<TestTenant> {
  const t = await createTestTenant({ planKey: plan, ...(database ? { database } : {}) });
  tenants.push(t);
  return t;
}

/** One outbox row of `topic` in tenant `t`, written by `commitChange`; resolves to its id. */
function write(t: TestTenant, topic: string): Promise<string> {
  const actor: Actor = { userId: null, staffId: newId(), requestId: newId() };
  return commitChange(getTenantDb(t.tenantId), {
    actor,
    action: 'jobstest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx: TenantWriteTx) => writeEvent(tx, { topic, payload: {} }),
    audit: () => ({}),
    events: () => [{ topic: 'jobstest.noise', payload: {} }],
  });
}

/** A row of `jobs.failures` in the database of tenant `t`; resolves to its id. */
async function addFailure(
  t: TestTenant,
  row: Partial<FailureInput> & { outboxId: string | null },
): Promise<string> {
  const id = newId();
  await queueOf(databaseOf(t)).failures.add({
    id,
    queue: 'interactive',
    job: 'jobstest.made',
    tenantId: t.tenantId,
    attempts: 5,
    code: 'internal',
    message: 'it failed',
    ...row,
  });
  return id;
}

/** An open failure of an event of tenant `t`. */
async function failedEvent(t: TestTenant, job = 'jobstest.made'): Promise<string> {
  const outboxId = await write(t, `jobstest.${unique()}.made`);
  return addFailure(t, { outboxId, job });
}

/** Runs `sql` as erp_admin inside tenant `t` (read only, rolled back). */
function inTenant<R extends Record<string, unknown>>(
  t: TestTenant,
  sql: string,
  params: unknown[],
) {
  return withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(sql, params);
    await c.query('rollback');
    return rows;
  });
}

async function outboxRow(t: TestTenant, id: string) {
  const [row] = await inTenant<{ processed_at: Date | null; attempts: number }>(
    t,
    'select processed_at, attempts from tenant.outbox where id = $1::uuid',
    [id],
  );
  return row;
}

const doneJobs = async (t: TestTenant, outboxId: string): Promise<string[]> =>
  (
    await inTenant<{ job: string }>(
      t,
      'select job from tenant.jobs_done where outbox_id = $1::uuid order by job',
      [outboxId],
    )
  ).map((r) => r.job);

const pointers = (t: TestTenant, outboxId: string) =>
  withConn('dispatch', t.target, (c) =>
    c.query<{ topic: string }>(
      'select topic from jobs.due where tenant_id = $1::uuid and outbox_id = $2::uuid',
      [t.tenantId, outboxId],
    ),
  );

const staffAudit = (staffId: string, action: string, target?: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ action: string; target: string | null }>(
      `select action, target from platform.staff_audit
        where staff_id = $1::uuid and action = $2 and ($3::text is null or target = $3)`,
      [staffId, action, target ?? null],
    ),
  );

const failureState = async (t: TestTenant, id: string) =>
  (await queueOf(databaseOf(t)).failures.get(id))?.state;

/** Every page of `jobs.failures` with `input`, followed by its cursor. */
async function allPages(input: Record<string, unknown>): Promise<FailuresPage[]> {
  const pages: FailuresPage[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < 1000; n++) {
    const res = await staff.call(
      'jobs.failures',
      { ...input, ...(cursor ? { cursor } : {}) },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const page = res.data as FailuresPage;
    pages.push(page);
    if (!page.nextCursor) return pages;
    cursor = page.nextCursor;
  }
  throw new Error('jobs.failures: paging did not end');
}

/** Makes a world in the databases the environment names now. */
async function openWorld(): Promise<void> {
  [tenants, scratch, workerIds] = [[], new Map(), []];
  plan = `jobstestplan${unique().slice(0, 12)}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
      [plan],
    );
  });
  for (const databaseId of dispatchDatabaseIds()) {
    scratch.set(databaseId, await scratchQueue({ databaseId }));
  }
  owner = await signInStaff('owner');
  support = await signInStaff('support');
}

async function closeWorld(): Promise<void> {
  for (const t of tenants) {
    await withConn('dispatch', t.target, async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [t.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]);
    });
  }
  for (const { databaseId, id } of workerIds) {
    await withConn('dispatch', databaseId === 'main' ? 'tenant' : `tenant:${databaseId}`, (c) =>
      c.query('delete from jobs.workers where id = $1::uuid', [id]),
    );
  }
  for (const s of scratch.values()) await s.drop();
  for (const t of tenants) await purgeTenant(t.tenantId);
}

beforeAll(async () => {
  await openWorld();
  setJobsQueueOpener(async (databaseId) => queueOf(databaseId));
}, 60_000);

afterAll(async () => {
  setJobsQueueOpener(null);
  await closeJobsHarness();
  await closeWorld();
}, 60_000);

afterEach(() => {
  resetJobs();
  vi.unstubAllEnvs();
});

describe('the permission rows of jobs.*', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await newTenant();
  });

  const inputOf = async (procedure: string): Promise<unknown> => {
    if (procedure === 'jobs.overview') return undefined;
    if (procedure === 'jobs.failures') return { tenantId: tenant.tenantId };
    return { id: await failedEvent(tenant) };
  };
  const cookieOf = (who: string) =>
    who === 'owner' ? owner.cookie : who === 'support' ? support.cookie : '';
  const rows: [string, string, number][] = [
    ['jobs.overview', 'owner', 200],
    ['jobs.overview', 'support', 200],
    ['jobs.overview', 'no session', 401],
    ['jobs.failures', 'owner', 200],
    ['jobs.failures', 'support', 200],
    ['jobs.failures', 'no session', 401],
    ['jobs.retry', 'owner', 200],
    ['jobs.retry', 'support', 403],
    ['jobs.retry', 'no session', 401],
    ['jobs.discard', 'owner', 200],
    ['jobs.discard', 'support', 403],
    ['jobs.discard', 'no session', 401],
  ];
  for (const [procedure, who, status] of rows) {
    it(`${procedure}: ${who} answers ${status}`, async () => {
      const input = await inputOf(procedure);
      const res = await staff.call(procedure, input, cookieOf(who));
      expect(res.status, JSON.stringify(res.data)).toBe(status);
      const id = (input as { id?: string } | undefined)?.id;
      if (id && status !== 200) {
        // Refused before anything was touched: the failure is still open.
        expect(await failureState(tenant, id)).toBe('open');
      }
      if (who === 'support') {
        // A read leaves no row either; a refused change leaves none.
        expect(await staffAudit(support.staffId, procedure)).toEqual([]);
      }
      if (who === 'owner' && id) {
        expect(await staffAudit(owner.staffId, procedure, `job_failure:${id}`)).toHaveLength(1);
      }
    });
  }
});

describe('jobs.overview', () => {
  it('reports a heartbeat, the queue counts and the waiting pointers of the tenant', async () => {
    const tenant = await newTenant();
    const queue = queueOf('main');
    const worker = newId();
    workerIds.push({ databaseId: 'main', id: worker });
    const at = new Date(Date.now() - 5_000);
    await queue.beat(
      { id: worker, kind: 'worker', queues: ['interactive'], build: 'jobstest' },
      { at },
    );
    // One job in the scratch queue `pdf`, not ready for an hour.
    const sent = await queue.send(
      'pdf',
      { v: 1, job: 'jobstest.pdf', tenantId: tenant.tenantId, ref: null, n: 0 },
      { startAfter: new Date(Date.now() + 3_600_000) },
    );
    expect(sent).not.toBeNull();
    // Three events of the tenant: three pointers wait in `jobs.due` (the events and their noise).
    for (let i = 0; i < 3; i++) await write(tenant, `jobstest.${unique()}.waiting`);
    const own = await withConn('dispatch', tenant.target, (c) =>
      c.query<{ n: number }>('select count(*)::int as n from jobs.due where tenant_id = $1::uuid', [
        tenant.tenantId,
      ]),
    );
    expect(own[0]?.n).toBe(6);
    await addFailure(tenant, { outboxId: null });

    const res = await staff.call('jobs.overview', undefined, support.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const overview = res.data as Overview;
    expect(overview.workers).toContainEqual({
      id: worker,
      kind: 'worker',
      queues: ['interactive'],
      build: 'jobstest',
      seenAt: at.toISOString(),
    });
    expect(overview.queues.map((q) => q.name).sort()).toEqual(
      ['bulk', 'dead', 'interactive', 'pdf', 'staff', 'automation', 'webhooks'].sort(),
    );
    const pdf = overview.queues.find((q) => q.name === 'pdf');
    expect(pdf).toEqual({ name: 'pdf', queued: 1, active: 0, oldestQueuedSeconds: 0 });
    for (const q of overview.queues.filter((x) => x.name !== 'pdf')) {
      expect([q.queued, q.active]).toEqual([0, 0]);
    }
    // `jobs.due` and `jobs.failures` are shared by the tests running at the same time.
    expect(overview.due.count).toBeGreaterThanOrEqual(6);
    expect(overview.due.oldestSeconds).toBeGreaterThanOrEqual(0);
    expect(overview.openFailures).toBeGreaterThanOrEqual(1);
  });
});

describe('jobs.failures', () => {
  it('filters by state and tenant, and pages newest first with the cursor', async () => {
    const tenant = await newTenant();
    const other = await newTenant();
    const base = Date.now() - 60_000;
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push(await addFailure(tenant, { outboxId: null, failedAt: new Date(base + i * 1000) }));
    }
    const elsewhere = await addFailure(other, { outboxId: null });
    await queueOf('main').failures.resolve(ids[1] as string, 'discarded', owner.staffId);
    const newestFirst = [...ids].reverse();

    const pages = await allPages({ tenantId: tenant.tenantId, limit: 2 });
    expect(pages.map((p) => p.rows.length)).toEqual([2, 2, 1]);
    const listed = pages.flatMap((p) => p.rows);
    expect(listed.map((r) => r.id)).toEqual(newestFirst);
    expect(listed[0]).toEqual({
      id: ids[4],
      queue: 'interactive',
      job: 'jobstest.made',
      tenantId: tenant.tenantId,
      outboxId: null,
      attempts: 5,
      code: 'internal',
      message: 'it failed',
      failedAt: new Date(base + 4000).toISOString(),
      state: 'open',
    });
    expect(listed.some((r) => r.id === elsewhere)).toBe(false);

    if (!split) {
      // One database: the answer is the plain page of `failures.list`.
      const res = await staff.call(
        'jobs.failures',
        { tenantId: tenant.tenantId, limit: 2 },
        owner.cookie,
      );
      const plain = await queueOf('main').failures.list({ tenantId: tenant.tenantId, limit: 2 });
      expect(res.data).toEqual({
        rows: plain.rows.map((r) => ({ ...r, failedAt: r.failedAt.toISOString() })),
        nextCursor: plain.nextCursor,
      });
    }

    const open = (await allPages({ tenantId: tenant.tenantId, state: 'open' })).flatMap(
      (p) => p.rows,
    );
    expect(open.map((r) => r.id)).toEqual(newestFirst.filter((id) => id !== ids[1]));
    const discarded = (await allPages({ tenantId: tenant.tenantId, state: 'discarded' })).flatMap(
      (p) => p.rows,
    );
    expect(discarded.map((r) => [r.id, r.state])).toEqual([[ids[1], 'discarded']]);

    const bad = await staff.call('jobs.failures', { cursor: 'nonsense' }, owner.cookie);
    expect(bad.status).toBe(422);
    expect(bad.data).toMatchObject({ code: 'VALIDATION' });
    const badTenant = await staff.call('jobs.failures', { tenantId: 'x' }, owner.cookie);
    expect(badTenant.status).toBe(422);
    const badLimit = await staff.call('jobs.failures', { limit: 101 }, owner.cookie);
    expect(badLimit.status).toBe(400);
  });
});

describe('jobs.retry and jobs.discard', () => {
  it('retries a job that failed for good: the event runs it again, once', async () => {
    const tenant = await newTenant();
    let failing = true;
    const runs: string[] = [];
    const job = defineJob({
      name: `jobstest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        runs.push(ctx.event?.id ?? '');
        if (failing) throw new Error('not yet');
      },
    });
    const topic = `jobstest.${unique()}.retry`;
    onEvent(topic, job);
    const outboxId = await write(tenant, topic);
    await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    expect(runs.length).toBeGreaterThan(1);
    expect((await outboxRow(tenant, outboxId))?.attempts).toBe(10);

    const listed = await staff.call(
      'jobs.failures',
      { tenantId: tenant.tenantId, state: 'open' },
      owner.cookie,
    );
    const [failure] = (listed.data as FailuresPage).rows;
    expect(failure).toMatchObject({ job: job.name, outboxId, tenantId: tenant.tenantId });
    const id = (failure as FailureOut).id;

    const res = await staff.call('jobs.retry', { id }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect((await outboxRow(tenant, outboxId))?.attempts).toBe(0);
    expect((await pointers(tenant, outboxId)).map((p) => p.topic)).toContain(`job.${job.name}`);
    expect(await failureState(tenant, id)).toBe('retried');
    expect(await staffAudit(owner.staffId, 'jobs.retry', `job_failure:${id}`)).toHaveLength(1);
    const audit = await inTenant<{ actor_staff_id: string; object_kind: string }>(
      tenant,
      `select actor_staff_id::text, object_kind from tenant.audit_log
        where action = 'job.retry' and object_id = $1`,
      [outboxId],
    );
    expect(audit).toEqual([{ actor_staff_id: owner.staffId, object_kind: 'job' }]);

    failing = false;
    runs.length = 0;
    const ran = await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    expect(ran.filter((r) => r.job === job.name).map((r) => r.outcome)).toEqual(['done']);
    expect(runs).toEqual([outboxId]);
    expect(await doneJobs(tenant, outboxId)).toEqual([job.name]);

    const again = await staff.call('jobs.retry', { id }, owner.cookie);
    expect(again.status).toBe(409);
    expect(again.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'not_open' } });
    expect(await staffAudit(owner.staffId, 'jobs.retry', `job_failure:${id}`)).toHaveLength(1);
  });

  it('discards a failure: the job is recorded done, processed_at stays as it was', async () => {
    const tenant = await newTenant();
    const job = defineJob({
      name: `jobstest.${unique()}`,
      queue: 'interactive',
      feature: 'core',
      async handler() {
        throw new Error('always');
      },
    });
    const topic = `jobstest.${unique()}.discard`;
    onEvent(topic, job);
    const outboxId = await write(tenant, topic);
    await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    const before = await outboxRow(tenant, outboxId);
    expect(before?.processed_at).toBeNull();
    const { rows } = await queueOf('main').failures.list({ tenantId: tenant.tenantId });
    const id = rows.find((r) => r.outboxId === outboxId)?.id as string;
    expect(id).toBeDefined();

    const res = await staff.call('jobs.discard', { id }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await doneJobs(tenant, outboxId)).toEqual([job.name]);
    expect((await outboxRow(tenant, outboxId))?.processed_at).toEqual(before?.processed_at);
    expect(await failureState(tenant, id)).toBe('discarded');
    expect(await staffAudit(owner.staffId, 'jobs.discard', `job_failure:${id}`)).toHaveLength(1);

    const again = await staff.call('jobs.discard', { id }, owner.cookie);
    expect(again.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'not_open' } });
  });

  it('answers not_open, with no staff audit row, when somebody else resolved the failure in between', async () => {
    const tenant = await newTenant();
    const real = queueOf('main');
    const colleague = newId();
    try {
      for (const procedure of ['jobs.retry', 'jobs.discard']) {
        const id = await failedEvent(tenant);
        // The failure is read as open; before this request resolves it, a colleague discards it.
        const raced = {
          ...real,
          failures: {
            ...real.failures,
            async get(failureId: string) {
              const failure = await real.failures.get(failureId);
              if (failureId === id) await real.failures.resolve(id, 'discarded', colleague);
              return failure;
            },
          },
        } as Queue;
        setJobsQueueOpener(async (databaseId) =>
          databaseId === 'main' ? raced : queueOf(databaseId),
        );
        const res = await staff.call(procedure, { id }, owner.cookie);
        expect(res.status, procedure).toBe(409);
        expect(res.data, procedure).toMatchObject({
          code: 'CONFLICT',
          data: { reason: 'not_open' },
        });
        expect(await staffAudit(owner.staffId, procedure, `job_failure:${id}`), procedure).toEqual(
          [],
        );
        const after = await real.failures.get(id);
        expect([after?.state, after?.resolvedBy], procedure).toEqual(['discarded', colleague]);
      }
    } finally {
      setJobsQueueOpener(async (databaseId) => queueOf(databaseId));
    }
  });

  it('refuses to retry a scheduled job, and answers NOT_FOUND for an unknown failure id', async () => {
    const tenant = await newTenant();
    const id = await addFailure(tenant, { outboxId: null });
    const res = await staff.call('jobs.retry', { id }, owner.cookie);
    expect(res.status).toBe(409);
    expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'scheduled' } });
    expect(await failureState(tenant, id)).toBe('open');
    expect(await staffAudit(owner.staffId, 'jobs.retry', `job_failure:${id}`)).toEqual([]);
    // A scheduled job may be given up.
    const discard = await staff.call('jobs.discard', { id }, owner.cookie);
    expect(discard.status).toBe(200);
    expect(await failureState(tenant, id)).toBe('discarded');

    for (const procedure of ['jobs.retry', 'jobs.discard']) {
      const missing = await staff.call(procedure, { id: newId() }, owner.cookie);
      expect(missing.status, procedure).toBe(404);
      expect(missing.data, procedure).toMatchObject({ code: 'NOT_FOUND' });
      const malformed = await staff.call(procedure, { id: 'not-an-id' }, owner.cookie);
      expect(malformed.status, procedure).toBe(422);
      expect(malformed.data, procedure).toMatchObject({ code: 'VALIDATION' });
    }
  });

  it('answers tenant_gone for a failure of a tenant that is gone, and still discards it', async () => {
    const tenant = await newTenant();
    // A failure naming a tenant the platform does not know (deleted since).
    const goneTenant = newId();
    const retryId = await addFailure(tenant, { tenantId: goneTenant, outboxId: newId() });
    const res = await staff.call('jobs.retry', { id: retryId }, owner.cookie);
    expect(res.status).toBe(409);
    expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'tenant_gone' } });
    expect(await failureState(tenant, retryId)).toBe('open');
    expect(await staffAudit(owner.staffId, 'jobs.retry', `job_failure:${retryId}`)).toEqual([]);
    const discard = await staff.call('jobs.discard', { id: retryId }, owner.cookie);
    expect(discard.status).toBe(200);
    expect(await failureState(tenant, retryId)).toBe('discarded');
    await withConn('dispatch', tenant.target, (c) =>
      c.query('delete from jobs.failures where id = $1::uuid', [retryId]),
    );
  });

  it('writes nothing in another tenant when a failure pairs tenant A with an event of tenant B', async () => {
    const a = await newTenant();
    const b = await newTenant();
    // An event of B that failed for good there, and a failure row that names it for tenant A:
    // the tenant of a retry or discard is the row's tenant, so B's event is out of reach.
    const outboxId = await write(b, `jobstest.${unique()}.foreign`);
    await failEvent(getTenantDb(b.tenantId), outboxId);
    const eventOfB = async () =>
      (
        await inTenant<{ attempts: number; available_at: Date; processed_at: Date | null }>(
          b,
          'select attempts, available_at, processed_at from tenant.outbox where id = $1::uuid',
          [outboxId],
        )
      )[0];
    const pointersOfEvent = () =>
      withConn('dispatch', b.target, (c) =>
        c.query<{ tenant_id: string; topic: string }>(
          `select tenant_id::text as tenant_id, topic from jobs.due
            where outbox_id = $1::uuid order by seq`,
          [outboxId],
        ),
      );
    const retryAudit = (t: TestTenant) =>
      inTenant(t, `select 1 from tenant.audit_log where action = 'job.retry' and object_id = $1`, [
        outboxId,
      ]);
    const before = await eventOfB();
    expect(before?.attempts).toBe(10);
    const pointersBefore = await pointersOfEvent();
    expect(pointersBefore.every((p) => p.tenant_id === b.tenantId)).toBe(true);
    const id = await addFailure(a, { outboxId });

    const retry = await staff.call('jobs.retry', { id }, owner.cookie);
    expect(retry.status, JSON.stringify(retry.data)).toBe(409);
    expect(retry.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'event_gone' } });
    expect(await eventOfB()).toEqual(before);
    expect(await pointersOfEvent()).toEqual(pointersBefore);
    expect(await retryAudit(a)).toEqual([]);
    expect(await retryAudit(b)).toEqual([]);
    expect(await failureState(a, id)).toBe('open');
    expect(await staffAudit(owner.staffId, 'jobs.retry', `job_failure:${id}`)).toEqual([]);

    // Giving the failure up marks nothing in B either: its event and its done jobs stay as they were.
    const discard = await staff.call('jobs.discard', { id }, owner.cookie);
    expect(discard.status, JSON.stringify(discard.data)).toBe(200);
    expect(await doneJobs(b, outboxId)).toEqual([]);
    expect(await eventOfB()).toEqual(before);
    expect(await pointersOfEvent()).toEqual(pointersBefore);
    expect(await failureState(a, id)).toBe('discarded');
  });

  it("only-workers: overview, failures, retry and discard without the queue's login", async () => {
    const tenant = await newTenant();
    const retried = await failedEvent(tenant);
    const discarded = await failedEvent(tenant, 'jobstest.discarded');
    // As in a staff project after go-live: no variable of the queue's login, and the product's opener.
    for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
      vi.stubEnv(name, '');
    }
    setJobsQueueOpener(null);
    const ask = async (procedure: string, input: unknown) => {
      const res = await staff.call(procedure, input, owner.cookie);
      expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
      return res.data;
    };
    try {
      const overview = (await ask('jobs.overview', undefined)) as Overview;
      expect(overview.queues).toHaveLength(7);
      expect(overview.openFailures).toBeGreaterThanOrEqual(2);
      const page = (await ask('jobs.failures', { tenantId: tenant.tenantId })) as FailuresPage;
      expect(page.rows.map((r) => r.id).sort()).toEqual([retried, discarded].sort());
      await ask('jobs.retry', { id: retried });
      await ask('jobs.discard', { id: discarded });
    } finally {
      setJobsQueueOpener(async (databaseId) => queueOf(databaseId));
    }
    const read = queueOf(databaseOf(tenant)).failures;
    expect(await read.get(retried)).toMatchObject({ state: 'retried', resolvedBy: owner.staffId });
    expect(await read.get(discarded)).toMatchObject({
      state: 'discarded',
      resolvedBy: owner.staffId,
    });
  });
});

describe('the failures of several tenant databases in one list (failuresAcross)', () => {
  /** A queue whose `failures.list` pages `rows` like the real one: newest first, by cursor. */
  function listQueue(databaseId: string, rows: FailureRow[]): Queue {
    const before = (x: FailureRow, y: { failedAt: number; id: string }) =>
      x.failedAt.getTime() !== y.failedAt ? x.failedAt.getTime() > y.failedAt : x.id > y.id;
    return {
      databaseId,
      failures: {
        async list(options: ListFailuresOptions = {}) {
          const limit = options.limit ?? 50;
          let after: { failedAt: number; id: string } | null = null;
          if (options.cursor !== undefined) {
            if (!options.cursor.startsWith(`${databaseId}|`)) throw new TypeError('not my cursor');
            const [, failedAt, id] = options.cursor.split('|');
            after = { failedAt: Number(failedAt), id: String(id) };
          }
          const all = rows
            .filter((r) => options.state === undefined || r.state === options.state)
            .filter((r) => after === null || !before(r, after))
            .filter((r) => after === null || r.id !== after.id)
            .sort((x, y) => (before(x, { failedAt: y.failedAt.getTime(), id: y.id }) ? -1 : 1));
          const page = all.slice(0, limit);
          const last = page[page.length - 1];
          return {
            rows: page.map((r) => ({ ...r })),
            nextCursor:
              all.length > limit && last
                ? `${databaseId}|${last.failedAt.getTime()}|${last.id}`
                : null,
          };
        },
      },
    } as unknown as Queue;
  }

  /** `count` open failures; many share a millisecond, also with the other databases. */
  const rowsOf = (count: number, base = 1_700_000_000_000): FailureRow[] =>
    Array.from({ length: count }, (_, i) => ({
      id: newId(),
      queue: 'interactive',
      job: 'jobstest.made',
      tenantId: null,
      outboxId: null,
      attempts: 5,
      code: 'internal',
      message: 'it failed',
      failedAt: new Date(base + ((i * 37) % 61)),
      state: 'open' as FailureState,
    }));

  /** Every page from the start; `between` runs after each page with its rows. */
  async function pagesOf(
    queues: Queue[],
    limit: number,
    filter: { state?: FailureState } = {},
    between: (rows: FailureRow[]) => void = () => {},
  ): Promise<FailureRow[][]> {
    const pages: FailureRow[][] = [];
    let cursor: string | undefined;
    for (let n = 0; n < 2000; n++) {
      const page = await failuresAcross(queues, filter, limit, cursor);
      pages.push(page.rows);
      if (page.nextCursor === null) return pages;
      between(page.rows);
      cursor = page.nextCursor;
    }
    throw new Error('failuresAcross: paging did not end');
  }

  it('pages hold every failure once, newest first, with full pages until the last', async () => {
    for (const sizes of [
      [250, 130],
      [100, 100, 7],
      [0, 205],
      [3, 0],
      [0, 0],
    ]) {
      const data = sizes.map((n) => rowsOf(n));
      const queues = data.map((rows, i) => listQueue(`db${i}`, rows));
      const total = sizes.reduce((a, b) => a + b, 0);
      for (const limit of [1, 7, 50, 100]) {
        const what = `${sizes.join('+')} rows, limit ${limit}`;
        const pages = await pagesOf(queues, limit);
        const rows = pages.flat();
        expect(rows, what).toHaveLength(total);
        expect(new Set(rows.map((r) => r.id)).size, what).toBe(total);
        for (const page of pages.slice(0, -1)) expect(page, what).toHaveLength(limit);
        for (let i = 1; i < rows.length; i++) {
          const [prev, row] = [rows[i - 1] as FailureRow, rows[i] as FailureRow];
          expect(prev.failedAt.getTime() >= row.failedAt.getTime(), what).toBe(true);
        }
      }
    }
  });

  it('skips and repeats no open failure when every listed one is resolved before the next page', async () => {
    const data = [rowsOf(23), rowsOf(17)];
    const queues = data.map((rows, i) => listQueue(`db${i}`, rows));
    const all = data.flat();
    const pages = await pagesOf(queues, 4, { state: 'open' }, (rows) => {
      for (const listed of rows) {
        const row = all.find((r) => r.id === listed.id) as FailureRow;
        row.state = 'discarded';
      }
    });
    const ids = pages.flat().map((r) => r.id);
    expect(ids).toHaveLength(40);
    expect(new Set(ids).size).toBe(40);
  });

  it('keeps its place when failures are added between two pages', async () => {
    const data = [rowsOf(9), rowsOf(8)];
    const queues = data.map((rows, i) => listQueue(`db${i}`, rows));
    const old = new Set(data.flat().map((r) => r.id));
    const pages = await pagesOf(queues, 3, {}, () => {
      // One newer failure in each database after every page.
      for (const rows of data) rows.push(...rowsOf(1, Date.now()));
    });
    const ids = pages.flat().map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => old.has(id))).toHaveLength(17);
  });

  it('refuses a cursor it did not return', async () => {
    const queues = [listQueue('db0', rowsOf(5)), listQueue('db1', rowsOf(5))];
    const first = await failuresAcross(queues, {}, 2);
    expect(first.nextCursor).not.toBeNull();
    const encode = (v: unknown) => Buffer.from(JSON.stringify(v), 'utf8').toString('base64url');
    for (const cursor of [
      'nonsense',
      encode(['2026-01-01T00:00:00.000000Z', newId()]),
      encode({ v: 1, p: { elsewhere: null } }),
      encode({ v: 1, p: { db0: 5 } }),
      encode({ v: 1, p: { db0: 'db1|0|x' } }),
      encode({ v: 2, p: {} }),
    ]) {
      await expect(failuresAcross(queues, {}, 2, cursor), cursor).rejects.toBeInstanceOf(TypeError);
    }
  });

  it('keeps the position of a known database that is not in the list, and reads the others', async () => {
    const [one, two] = [listQueue('db0', rowsOf(5)), listQueue('db1', rowsOf(5))];
    const first = await failuresAcross([one, two], {}, 2);
    const positions = (cursor: string | null) =>
      JSON.parse(Buffer.from(cursor as string, 'base64url').toString('utf8')).p;
    const kept = positions(first.nextCursor);
    const second = await failuresAcross([one], {}, 2, first.nextCursor as string, ['db1']);
    expect(second.rows).toHaveLength(2);
    expect(positions(second.nextCursor).db1).toBe(kept.db1);
    // With no database left, the page is empty and the positions stay.
    const none = await failuresAcross([], {}, 2, first.nextCursor as string, ['db0', 'db1']);
    expect(none.rows).toEqual([]);
    expect(positions(none.nextCursor)).toEqual(kept);
  });
});

describe('several tenant databases (pnpm test:split)', () => {
  let a: TestTenant;
  let b: TestTenant;
  // An ordinary run has one tenant database, so there the block works on the target `multi`, which
  // the global setup migrates for every run: a platform database and the tenant databases `main`
  // and `b`, with a plan, a staff member and scratch queues of its own (`openWorld`).
  const toBoth = () => {
    if (split) return;
    for (const [name, value] of Object.entries(localDbEnv('multi'))) vi.stubEnv(name, value);
    resetRegistryCaches();
  };
  let before: World | undefined;
  beforeEach(toBoth);
  afterAll(async () => {
    if (!before) return;
    toBoth();
    await closeWorld();
    vi.unstubAllEnvs();
    resetRegistryCaches();
    useWorld(before);
  }, 60_000);
  beforeAll(async () => {
    if (!split) {
      before = { owner, support, plan, tenants, scratch, workerIds };
      toBoth();
      await openWorld();
    }
    a = await newTenant();
    b = await newTenant('b');
  }, 60_000);

  it('only-workers: shows a registry database with a sealed dispatch credential without the ring of the queue', async () => {
    const tenant = await newTenant('b');
    const mine = await failedEvent(tenant);
    const ring = () => `k1:${randomBytes(32).toString('base64')}`;
    const rings = { DATABASE_SECRET_KEYS: ring(), DATABASE_DISPATCH_SECRET_KEYS: ring() };
    const urls = {
      admin: String(loadDbEnv('admin').tenantUrls.b),
      dispatch: String(loadDbEnv('dispatch').tenantUrls.b),
    };
    const onRegistry = (text: string, args: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, args));
    try {
      for (const [role, url] of Object.entries(urls)) {
        const sealed = sealSecret(url, credentialAad('b', role), loadRoleKeys(role, rings));
        await onRegistry(
          `insert into platform.database_credentials (database_id, role, sealed, key_id)
           values ('b', $1, $2, 'k1')`,
          [role, sealed],
        );
      }
      // A staff project after go-live, whose environment does not name the database.
      for (const name of Object.keys(process.env)) {
        if (name.startsWith('DISPATCH_') || name.endsWith('TENANT_DATABASE_URL_B')) {
          vi.stubEnv(name, undefined);
        }
      }
      vi.stubEnv('DATABASE_SECRET_KEYS', rings.DATABASE_SECRET_KEYS);
      vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', undefined);
      resetRegistryCaches();
      setJobsQueueOpener(null);
      const overview = await staff.call('jobs.overview', undefined, owner.cookie);
      expect(overview.status, JSON.stringify(overview.data)).toBe(200);
      expect((overview.data as Overview).openFailures).toBeGreaterThan(0);
      const page = await staff.call('jobs.failures', { tenantId: tenant.tenantId }, owner.cookie);
      expect(page.status, JSON.stringify(page.data)).toBe(200);
      expect((page.data as FailuresPage).rows.map((r) => r.id)).toEqual([mine]);
      const discarded = await staff.call('jobs.discard', { id: mine }, owner.cookie);
      expect(discarded.status, JSON.stringify(discarded.data)).toBe(200);
    } finally {
      setJobsQueueOpener(async (databaseId) => queueOf(databaseId));
      vi.unstubAllEnvs();
      toBoth();
      await onRegistry(
        `delete from platform.database_credentials where database_id = $1 and key_id = 'k1'`,
        ['b'],
      );
      resetRegistryCaches();
    }
  });

  it('lists the failures of every database in one list, newest first, each once', async () => {
    const base = Date.now() - 30_000;
    const mine: string[] = [];
    // Interleaved: a, b, a, b, ... one second apart.
    for (let i = 0; i < 6; i++) {
      const t = i % 2 === 0 ? a : b;
      mine.push(await addFailure(t, { outboxId: null, failedAt: new Date(base + i * 1000) }));
    }
    for (const limit of [1, 2, 3, 50]) {
      const rows = (await allPages({ state: 'open', limit })).flatMap((p) => p.rows);
      const ids = rows.map((r) => r.id);
      expect(new Set(ids).size, `limit ${limit}`).toBe(ids.length);
      expect(
        ids.filter((id) => mine.includes(id)),
        `limit ${limit}`,
      ).toEqual([...mine].reverse());
      for (let i = 1; i < rows.length; i++) {
        const prev = rows[i - 1] as FailureOut;
        const row = rows[i] as FailureOut;
        expect(Date.parse(prev.failedAt) >= Date.parse(row.failedAt), `limit ${limit}`).toBe(true);
      }
    }
    // The tenant filter keeps to that tenant, wherever it lives.
    const ofB = (await allPages({ tenantId: b.tenantId, limit: 2 })).flatMap((p) => p.rows);
    expect(ofB.map((r) => r.id)).toEqual([mine[5], mine[3], mine[1]]);
  });

  it('skips no open failure when the listed ones are resolved before the next page', async () => {
    const base = Date.now() - 20_000;
    const mine: string[] = [];
    const home = new Map<string, TestTenant>();
    for (let i = 0; i < 8; i++) {
      const t = i % 2 === 0 ? a : b;
      const id = await addFailure(t, { outboxId: null, failedAt: new Date(base + i * 1000) });
      mine.push(id);
      home.set(id, t);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let n = 0; n < 1000; n++) {
      const res = await staff.call(
        'jobs.failures',
        { state: 'open', limit: 2, ...(cursor ? { cursor } : {}) },
        owner.cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as FailuresPage;
      // Staff work through the page: each of these failures is given up before the next page.
      for (const row of page.rows) {
        const t = home.get(row.id);
        if (!t) continue;
        seen.push(row.id);
        expect(
          await queueOf(databaseOf(t)).failures.resolve(row.id, 'discarded', owner.staffId),
        ).toBe(true);
      }
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual([...mine].reverse());
  });

  it("retries and discards a failure of database b in b's queue", async () => {
    const retryId = await failedEvent(b);
    const discardId = await failedEvent(b, 'jobstest.discarded');
    expect(await queueOf('main').failures.get(retryId)).toBeNull();

    const retried = await staff.call('jobs.retry', { id: retryId }, owner.cookie);
    expect(retried.status, JSON.stringify(retried.data)).toBe(200);
    const failure = await queueOf('b').failures.get(retryId);
    expect(failure?.state).toBe('retried');
    expect(failure?.resolvedBy).toBe(owner.staffId);
    const outboxId = failure?.outboxId as string;
    expect((await outboxRow(b, outboxId))?.attempts).toBe(0);
    expect((await pointers(b, outboxId)).map((p) => p.topic)).toContain('job.jobstest.made');

    const discarded = await staff.call('jobs.discard', { id: discardId }, owner.cookie);
    expect(discarded.status, JSON.stringify(discarded.data)).toBe(200);
    const gone = await queueOf('b').failures.get(discardId);
    expect(gone?.state).toBe('discarded');
    expect(await doneJobs(b, gone?.outboxId as string)).toEqual(['jobstest.discarded']);
  });

  it('jobs.overview counts both databases', async () => {
    for (const [databaseId, t] of [
      ['main', a],
      ['b', b],
    ] as const) {
      const id = newId();
      workerIds.push({ databaseId, id });
      await queueOf(databaseId).beat({ id, kind: 'drain', queues: ['staff'] });
      await queueOf(databaseId).send(
        'bulk',
        { v: 1, job: 'jobstest.bulk', tenantId: t.tenantId, ref: null, n: 0 },
        { startAfter: new Date(Date.now() + 3_600_000) },
      );
    }
    const res = await staff.call('jobs.overview', undefined, owner.cookie);
    expect(res.status).toBe(200);
    const overview = res.data as Overview;
    const ids = workerIds.map((w) => w.id).slice(-2);
    for (const id of ids) expect(overview.workers.map((w) => w.id)).toContain(id);
    expect(overview.queues.find((q) => q.name === 'bulk')?.queued).toBe(2);
    const separate = await Promise.all(['main', 'b'].map((d) => queueOf(d).stats()));
    expect(overview.openFailures).toBeGreaterThanOrEqual(
      Math.min(...separate.map((s) => s.openFailures)),
    );
  });
});

it('a staff job cannot settle for a closed workspace (step TWS9F1S01)', () => {
  expect(() =>
    defineJob({
      name: 'staff.jobstest.settles',
      queue: 'staff',
      feature: 'core',
      account: 'settles',
      handler: async () => {},
    }),
  ).toThrow(/a staff job does not settle/);
});
