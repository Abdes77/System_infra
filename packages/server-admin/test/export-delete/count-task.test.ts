// What `tenants.delete` asks a tenant's database before there is an operation (T12HS09a): how many posted
// documents it has, as the staff task `tenants.postedDocuments`, here in a database that only `erp_ops`
// reaches. Without a clear number nothing is made and nothing is taken over; the count leaves no row in
// the tenant's log. What a deletion does then is not run here (the passes take no operation, and no request
// waits for one): that is `export-delete.test.ts`, `asked.test.ts` and the files of `test/lifecycle`.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { procedures } from '../../src/procedures/index.ts';
import { passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { gate, lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

/** What the count says instead of what it finds. */
const says = vi.hoisted(() => ({ posted: null as (() => Promise<number>) | null }));
vi.mock('../../src/lifecycle/documents.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lifecycle/documents.ts')>();
  return {
    ...real,
    countPosted: (tenantId: string) => says.posted?.() ?? real.countPosted(tenantId),
  };
});
vi.mock('../../src/lifecycle/tick.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lifecycle/tick.ts')>()),
  runAskedOperations: async () => ({ slices: {}, errors: {} }),
}));
vi.mock('../../src/procedures/asked-operation.ts', async () => {
  const { readOperationRow } = await import('../../src/lifecycle/operations.ts');
  return { lookedAfter: (id: string) => readOperationRow(id) };
});

const CASE_MS = 60_000;
const KIND = 'tenants.postedDocuments';
let t: Tasks;
let owner = '';
let call: ReturnType<Tasks['app']>;
let said: () => string;

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  call = t.app({ router: procedures });
}, WORLD_MS);
beforeEach(async () => {
  said = lines();
  await t.clear();
  says.posted = null;
  startPassesBy(passHere);
  t.be(true);
});
afterAll(async () => {
  startPassesBy(passHere);
  await t?.drop();
}, WORLD_MS);

/** A closed tenant of `b`. */
async function closed(): Promise<string> {
  const tenantId = await t.tenant('b');
  await t.sql(
    `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    [tenantId],
  );
  t.be(true);
  return tenantId;
}
async function remove(
  tenantId: string,
  more: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const [row] = await t.sql('select subdomain from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  const input = { tenantId, confirmSubdomain: row?.subdomain, ...more };
  return call(owner, 'tenants.delete', input as never, headers);
}
const operations = (tenantId: string) =>
  t.sql(
    `select id::text as id, state, requested_by::text as by from platform.tenant_operations
      where tenant_id = $1::uuid order by created_at, id`,
    [tenantId],
  );
const audited = async (tenantId: string) =>
  (await t.audits(`tenant:${tenantId}`))
    .filter((r) => r.action === 'tenants.delete')
    .map((r) => r.detail);
const conflict = (reason: string, fields?: string[]) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason, ...(fields ? { fields } : {}) } },
});

it(
  'is counted by the reach, and neither the tenant’s log nor the task says more than the number',
  async () => {
    const tenantId = await closed();
    const before = await t.log(tenantId);
    const reason = 'The file was lost in the spring';
    const res = await remove(tenantId, { acceptLostFiles: { reason, files: 1 } });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [operation] = await operations(tenantId);
    expect(res.data).toEqual({ deleted: false, operationId: operation?.id });
    expect(await t.log(tenantId)).toEqual(before);
    expect(await audited(tenantId)).toMatchObject([
      { operationId: operation?.id, postedDocuments: 0 },
    ]);
    const tasks = await t.sql(
      `select kind, state, tenant_id::text as tenant, r::text as text
         from platform.staff_tenant_tasks r`,
    );
    expect(tasks).toMatchObject([{ kind: KIND, state: 'done', tenant: tenantId }]);
    expect(JSON.stringify(tasks)).not.toContain(reason);
    // The very same question without the reason is the same task.
    const [task = ''] = await t.taskIds();
    await t.sql('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenantId]);
    expect(await remove(tenantId, {}, { 'x-staff-task': task })).toMatchObject({ status: 200 });
    expect(await t.taskIds()).toEqual([task]);
  },
  CASE_MS,
);

it(
  'a number is answered until the request repeats it, and stands in the audit row then',
  async () => {
    const tenantId = await closed();
    says.posted = async () => 3;
    for (const more of [{}, { confirmPostedDocuments: 2 }]) {
      expect(await remove(tenantId, more)).toMatchObject(conflict('posted_documents', ['3']));
      expect(await operations(tenantId)).toEqual([]);
    }
    expect(await remove(tenantId, { confirmPostedDocuments: 3 })).toMatchObject({ status: 200 });
    expect(await audited(tenantId)).toMatchObject([{ postedDocuments: 3 }]);
  },
  CASE_MS,
);

it(
  'no number: refused, nothing is made, a waiting deletion stays as it was, and nobody is alarmed',
  async () => {
    const tenantId = await closed();
    const waiting = newId();
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before)
       values ($1::uuid, $2::uuid, 'delete', 'queued', now() + interval '9 days')`,
      [waiting, tenantId],
    );
    says.posted = () => Promise.reject(new Error('the database is away'));
    expect(await remove(tenantId)).toMatchObject(conflict('posted_unreadable'));
    expect(said()).toContain(`lifecycle: posted_documents.unreadable tenant ${tenantId}`);
    expect(said()).not.toContain('staff task:');
    // A task nobody ran in its time has no number either.
    says.posted = null;
    startPassesBy(() => {});
    const answer = remove(tenantId);
    const task = await vi.waitFor(async () => {
      const id = (await t.taskIds())[1];
      if (!id) throw new Error('no task yet');
      return id;
    }, 7_000);
    await t.age(task, 11);
    expect((await t.pass()).tasks).toEqual({ expired: 1 });
    expect(await answer).toMatchObject(conflict('posted_unreadable'));
    expect(await operations(tenantId)).toEqual([{ id: waiting, state: 'queued', by: null }]);
  },
  CASE_MS,
);

it(
  'a count that takes long is waited for, and the repeated call goes on to the deletion',
  async () => {
    const tenantId = await closed();
    const late = gate();
    says.posted = () => late.passed.then(() => 0);
    const first = await remove(tenantId);
    const [task = ''] = await t.taskIds();
    expect(first).toMatchObject(conflict('task_pending', [task]));
    expect(await operations(tenantId)).toEqual([]);
    late.open();
    expect(await remove(tenantId, {}, { 'x-staff-task': task })).toMatchObject({
      status: 200,
      data: { deleted: false },
    });
    expect(await operations(tenantId)).toHaveLength(1);
  },
  CASE_MS,
);

it(
  'after a deletion that failed past its line, or beside one that runs, it counts and goes on',
  async () => {
    const tenantId = await closed();
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor, finished_at)
       values ($1::uuid, $2::uuid, 'delete', 'failed',
               '{"phase": "purge", "removalStartedAt": "2026-12-01T00:00:00.000Z"}', now())`,
      [newId(), tenantId],
    );
    // Its database takes no write of the tenant any more, so no row in its log either.
    await t.world.owner('b', `select hosting.set_state($1::uuid, 'read_only', null)`, [tenantId]);
    const before = await t.log(tenantId);
    expect(await remove(tenantId)).toMatchObject({ status: 200 });
    expect(await operations(tenantId)).toMatchObject([{ state: 'failed' }, { state: 'queued' }]);
    expect(await t.log(tenantId)).toEqual(before);
    // One that runs is the deletion's own refusal, after the count.
    await t.sql(
      `update platform.tenant_operations set state = 'running', lease_until = now() + interval '1 day'
        where tenant_id = $1::uuid and state = 'queued'`,
      [tenantId],
    );
    expect(await remove(tenantId)).toMatchObject(conflict('operation_open'));
  },
  CASE_MS,
);

it(
  'no host reaches its database: refused, and no task and no operation is made',
  async () => {
    const tenantId = await closed();
    t.be(false);
    expect(await remove(tenantId)).toMatchObject(conflict('background_off'));
    expect(await t.taskIds()).toEqual([]);
    expect(await operations(tenantId)).toEqual([]);
  },
  CASE_MS,
);

it(
  'a tenant that is gone when the task is run is not found',
  async () => {
    const tenantId = await closed();
    startPassesBy(() => {});
    const answer = remove(tenantId);
    await vi.waitFor(async () => expect(await t.taskIds()).toHaveLength(1), 7_000);
    for (const [table, column] of [
      ['tenant_domains', 'tenant_id'],
      ['tenants', 'id'],
    ]) {
      await t.sql(`delete from platform.${table} where ${column} = $1::uuid`, [tenantId]);
    }
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect(await answer).toMatchObject({ status: 404 });
  },
  CASE_MS,
);
