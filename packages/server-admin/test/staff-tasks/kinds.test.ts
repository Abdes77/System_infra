// The kinds of staff task of the product (T12HS07b), each over its row in `kind-inputs.ts`: it does its
// work by the reach of the database, after one row in the log of its tenant, and an id of another tenant
// is not found. Then `jobs.retry` and `jobs.discard` as the staff API answers them: a runner that dies
// halfway, a repeated call, a deletion of the tenant.
import { readFileSync } from 'node:fs';
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { openQueue, type Queue } from '@erp/db/queue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { procedures } from '../../src/procedures/index.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { staffTaskKinds } from '../../src/staff-tasks/index.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import {
  type StaffTenantAccessEntry,
  setStaffTenantAccessForTests,
} from '../../src/tenant-access.ts';
import { KIND_INPUTS } from './kind-inputs.ts';
import { type Answer, gate, lines, makeTasks, type Tasks, WORLD_MS } from './tasks.ts';

const KINDS = Object.entries(KIND_INPUTS);
let t: Tasks;
let owner = '';
let a = '';
let b = '';
let queues: Record<string, Queue> = {};
let ask: (procedure: string, input: unknown, headers?: Record<string, string>) => Promise<Answer>;
/** The touches of a tenant that began. */
let opened: StaffTenantAccessEntry[] = [];

/** Opens the queues as they are, but that of `b` with other calls for its failures. */
const useQueues = (failures: Partial<Queue['failures']> = {}): void =>
  setJobsQueueOpener(async (id) => {
    const queue = queues[id];
    if (!queue) throw new Error(`no queue of ${id}`);
    return id === 'b' ? { ...queue, failures: { ...queue.failures, ...failures } } : queue;
  });

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  a = await t.tenant();
  b = await t.tenant();
  queues = {
    main: await openQueue({ databaseId: 'main' }),
    b: await openQueue({ databaseId: 'b' }),
  };
  const call = t.app({ router: procedures });
  ask = (procedure, input, headers) => call(owner, procedure, input as never, headers);
}, WORLD_MS);

beforeEach(async () => {
  lines();
  await t.clear();
  opened = [];
  setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
  useQueues();
  t.be(true);
});

afterEach(() => setStaffTenantAccessForTests(null));
afterAll(async () => {
  await passesEnded();
  setJobsQueueOpener(null);
  for (const queue of Object.values(queues)) await queue.close({ timeoutMs: 1_000 });
  await t?.drop();
}, WORLD_MS);

/** What a kind asks about in `tenantId`, planted by the tenant's own side. */
async function planted(name: string, tenantId: string): Promise<{ id: string }> {
  t.world.prepare();
  const input = await KIND_INPUTS[name]?.input(tenantId);
  t.be(true);
  return input as { id: string };
}
const queued = (kind: string, tenantId: string, input: unknown) =>
  queueTask({ kind, tenantId, staffId: owner, input: JSON.stringify(input) }, `req-${newId()}`);
const accessRows = async (tenantId: string) =>
  (await t.log(tenantId)).filter((r) => String(r.action).startsWith('staff_access.'));

/** Every row a kind could change of a tenant, as text. */
async function rowsOf(tenantId: string): Promise<unknown[]> {
  const tables = ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2', 'jobs_done']
    .map((name) => `tenant.${name}`)
    .concat('jobs.failures', 'jobs.due');
  return t.world.owner(
    'b',
    tables
      .map((of) => `select '${of}' as of, r::text as row from ${of} r where tenant_id = $1::uuid`)
      .join(' union all ')
      .concat(' order by 1, 2'),
    [tenantId],
    tenantId,
  );
}

it('every kind of the product has its input, the permission of its procedure and a line in the documents', () => {
  const kinds = staffTaskKinds().filter((kind) => !kind.name.startsWith('test.'));
  expect(kinds.map((kind) => kind.name).sort()).toEqual(Object.keys(KIND_INPUTS).sort());
  const contract = new Map(
    contractToJson(adminContract).procedures.map((p) => [p.path, p.meta] as const),
  );
  const doc = readFileSync(
    new URL('../../../../docs/ARCHITECTURE.md', import.meta.url),
    'utf8',
  ).split('\n');
  for (const { name, permission, access } of kinds) {
    expect(contract.get(name), name).toMatchObject({ permission });
    expect(access, name).toBe(KIND_INPUTS[name]?.access);
    // The table writes the first procedure of a group in full and the others by their name.
    const row = doc.find((line) => line.startsWith(`| \`${access}\` |`));
    expect(row, name).toMatch(new RegExp(`\`(\\w+\\.)?${name.split('.').at(-1)}\``));
  }
});

describe.each(KINDS)('%s', (kind, { access }) => {
  it('works by the reach after one row in the log of its tenant, and none in another', async () => {
    const input = await planted(kind, a);
    const before = (await accessRows(a)).length;
    const other = await rowsOf(b);
    const id = await queued(kind, a, input);
    expect((await t.pass()).tasks).toEqual({ done: 1 });
    expect(await t.row(id)).toMatchObject({ state: 'done', input: null, error: null });
    // The procedure and the staff member's name (`owner`): no input, no email address.
    expect((await accessRows(a)).slice(before)).toEqual([
      {
        action: `staff_access.${access}`,
        staff: owner,
        detail: { procedure: kind, staffName: 'owner' },
      },
    ]);
    expect(opened).toMatchObject([{ tenantId: a, access, role: 'reach', staffId: owner }]);
    expect(await rowsOf(b)).toEqual(other);
  });

  it('an id of tenant B in a task for A is not found, and B stays as it was', async () => {
    const input = await planted(kind, b);
    const before = { a: await rowsOf(a), b: await rowsOf(b) };
    const id = await queued(kind, a, input);
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect((await t.row(id))?.error).toMatchObject({ type: 'contract', code: 'NOT_FOUND' });
    expect(opened).toEqual([]);
    expect({ a: await rowsOf(a), b: await rowsOf(b) }).toEqual(before);
  });

  it('a failure that names tenant B once the work begins is not found: A’s log has the row, B stays as it was', async () => {
    const own = await planted(kind, a);
    const foreign = await planted(kind, b);
    const before = await rowsOf(b);
    let reads = 0;
    useQueues({
      get: async (failureId) => {
        reads += 1;
        // The runner read the tenant of the failure for the log row; now the work reads it again.
        return (await queues.b?.failures.get(reads === 2 ? foreign.id : failureId)) ?? null;
      },
    });
    const id = await queued(kind, a, own);
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect(reads).toBe(2);
    expect((await t.row(id))?.error).toMatchObject({ type: 'contract', code: 'NOT_FOUND' });
    // The one tenant whose log says so is the one that could have been opened.
    expect(opened).toMatchObject([{ tenantId: a, access }]);
    expect(await rowsOf(b)).toEqual(before);
    expect(await queues.b?.failures.get(own.id)).toMatchObject({ state: 'open' });
  });

  it('while a deletion of the tenant runs: refused, no task, no row, nothing opened', async () => {
    const input = await planted(kind, a);
    const before = await rowsOf(a);
    const operation = newId();
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
       values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')`,
      [operation, a],
    );
    try {
      expect(await ask(kind, input)).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason: 'deletion_running' } },
      });
    } finally {
      await t.sql('delete from platform.tenant_operations where id = $1::uuid', [operation]);
    }
    expect(await t.taskIds()).toEqual([]);
    expect(opened).toEqual([]);
    expect(await rowsOf(a)).toEqual(before);
  });
});

describe.each([
  ['jobs.retry', 'retried'],
  ['jobs.discard', 'discarded'],
] as const)('%s, as the staff API answers it', (procedure, state) => {
  const failureOf = async (id: string) => queues.b?.failures.get(id);
  /** The row of the request in `platform.staff_audit`. */
  const audited = async (id: string) =>
    (await t.audits(`job_failure:${id}`)).filter((r) => r.action === procedure);
  /** Whether the tenant's change is there: the event waits again, or the job counts as done. */
  async function changed(id: string): Promise<boolean> {
    const outboxId = (await failureOf(id))?.outboxId;
    const [row] = await t.world.owner(
      'b',
      procedure === 'jobs.retry'
        ? `select 1 from tenant.outbox where id = $1::uuid and attempts = 0
           union all select 1 from tenant.outbox_v2 where id = $1::uuid and attempts = 0`
        : 'select 1 from tenant.jobs_done where outbox_id = $1::uuid',
      [outboxId],
      a,
    );
    return row !== undefined;
  }

  /** The end of a deletion: the platform knows the tenant no more. */
  async function goes(tenantId: string): Promise<void> {
    for (const [table, column] of [
      ['tenant_domains', 'tenant_id'],
      ['tenants', 'id'],
    ]) {
      await t.sql(`delete from platform.${table} where ${column} = $1::uuid`, [tenantId]);
    }
  }

  it('killed between the tenant’s change and the failure row: still open, and the repeat ends it', async () => {
    const { id } = await planted(procedure, a);
    expect(await changed(id)).toBe(false);
    const begun = gate();
    const late = gate();
    useQueues({
      resolve: async (...args) => {
        begun.open();
        await late.passed;
        return (await queues.b?.failures.resolve(...args)) ?? false;
      },
    });
    try {
      const first = ask(procedure, { id });
      await begun.passed;
      // The runner is never heard of again: its lease ends.
      const [task = ''] = await t.taskIds();
      await t.age(task, 2);
      await t.pass();
      expect(await first).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason: 'task_interrupted' } },
      });
      expect(await changed(id)).toBe(true);
      expect(await failureOf(id)).toMatchObject({ state: 'open' });
      expect(await audited(id)).toEqual([]);

      useQueues();
      expect(await ask(procedure, { id })).toMatchObject({ status: 200, data: { ok: true } });
      expect(await failureOf(id)).toMatchObject({ state, resolvedBy: owner });
      expect(await audited(id)).toMatchObject([{ staff: owner }]);
    } finally {
      late.open();
    }
    await passesEnded();
    expect(await audited(id)).toHaveLength(1);
  });

  it('a repeated call gets the answer of its task, though the failure is no longer open', async () => {
    const { id } = await planted(procedure, a);
    expect(await ask(procedure, { id })).toMatchObject({ status: 200, data: { ok: true } });
    const [task = ''] = await t.taskIds();
    expect(await ask(procedure, { id }, { 'x-staff-task': task })).toMatchObject({
      status: 200,
      data: { ok: true },
    });
    expect(await ask(procedure, { id })).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'not_open' } },
    });
    expect(await t.taskIds()).toEqual([task]);
  });

  it('a failed deletion that closed the tenant: deletion_begun, event and failure as they were', async () => {
    const { id } = await planted(procedure, a);
    const before = await rowsOf(a);
    const operation = newId();
    const setHosting = (to: string) =>
      t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [a, to]);
    await setHosting('read_only');
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
       values ($1::uuid, $2::uuid, 'delete', 'failed', '{"phase": "purge"}')`,
      [operation, a],
    );
    try {
      expect(await ask(procedure, { id })).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason: 'deletion_begun' } },
      });
    } finally {
      await t.sql('delete from platform.tenant_operations where id = $1::uuid', [operation]);
      await setHosting('active');
    }
    expect(await rowsOf(a)).toEqual(before);
    expect(await failureOf(id)).toMatchObject({ state: 'open' });
    expect(await audited(id)).toEqual([]);
  });

  it('a tenant that goes while the task waits is answered as one that was gone', async () => {
    const gone = await t.tenant();
    const { id } = await planted(procedure, gone);
    let reads = 0;
    useQueues({
      get: async (failureId) => {
        reads += 1;
        // The request read the failure; now the runner does.
        if (reads === 2) await goes(gone);
        return (await queues.b?.failures.get(failureId)) ?? null;
      },
    });
    const res = await ask(procedure, { id });
    expect(opened).toEqual([]);
    if (procedure === 'jobs.retry') {
      expect(res).toMatchObject({
        status: 409,
        data: { code: 'CONFLICT', data: { reason: 'tenant_gone' } },
      });
      expect(await failureOf(id)).toMatchObject({ state: 'open' });
      expect(await audited(id)).toEqual([]);
    } else {
      // There is nothing left to mark; the failure is still given up.
      expect(res).toMatchObject({ status: 200, data: { ok: true } });
      expect(await failureOf(id)).toMatchObject({ state, resolvedBy: owner });
      expect(await audited(id)).toHaveLength(1);
    }
  });
});
