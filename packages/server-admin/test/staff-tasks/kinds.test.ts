// The kinds of staff task of the product (T12HS07b, T12HS08a to T12HS08d), each over its row in `kind-inputs.ts`: it
// does its work by the reach of the database, after one row in the log of its tenant, and an id of
// another tenant is not found; without that row it does nothing. Then `jobs.retry` and `jobs.discard` as
// the staff API answers them: a runner that dies halfway, a repeated call, a deletion of the tenant. Then
// the record of a look at a tenant's own tests.
import { readFileSync, rmSync } from 'node:fs';
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { openQueue, type Queue } from '@erp/db/queue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import { changesSomething } from '../../src/audit.ts';
import { procedures } from '../../src/procedures/index.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { staffTaskKinds } from '../../src/staff-tasks/index.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import {
  type StaffTenantAccessEntry,
  setStaffTenantAccessForTests,
} from '../../src/tenant-access.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { KIND_INPUTS, useStandInApplies, WITHOUT_ROW } from './kind-inputs.ts';
import { type Answer, gate, lines, makeTasks, type Tasks, WORLD_MS } from './tasks.ts';

const KINDS = Object.entries(KIND_INPUTS);
/** The kinds that find their tenant in a row they read, the failure. */
const BY_FAILURE = KINDS.filter(([name]) => name.startsWith('jobs.'));
/** The kinds whose input names a tenant and something in it. */
const NAMING = KINDS.flatMap(([name, { names, access }]) =>
  names ? [[name, { names, access }] as const] : [],
);
/** The kinds that find their tenant in a row of the platform. */
const BY_ROW = KINDS.flatMap(([name, { row, access }]) =>
  row ? [[name, { row, access }] as const] : [],
);
/** The reads of a tenant's tests, and the two moves that say how a test stands. */
const LOOKS = KINDS.filter(([, { access }]) => access === 'tests_read')
  .map(([name]) => name)
  .concat('experiments.decide', 'experiments.undo');
/** The action of the record of a look. */
const LOOK = 'experiments.staff_read';
/** Several staff requests one after the other, each with its task. */
const CASE_MS = 30_000;
let t: Tasks;
let owner = '';
let a = '';
let b = '';
let queues: Record<string, Queue> = {};
let ask: (procedure: string, input: unknown, headers?: Record<string, string>) => Promise<Answer>;
/** The touches of a tenant that began. */
let opened: StaffTenantAccessEntry[] = [];
let undoKinds = () => {};
let stores: ReturnType<typeof stubStores>;

/** Opens the queues as they are, but that of `b` with other calls for its failures. */
const useQueues = (failures: Partial<Queue['failures']> = {}): void =>
  setJobsQueueOpener(async (id) => {
    const queue = queues[id];
    if (!queue) throw new Error(`no queue of ${id}`);
    return id === 'b' ? { ...queue, failures: { ...queue.failures, ...failures } } : queue;
  });

beforeAll(async () => {
  const undo = [useStandInApplies(), useStandInKinds()];
  undoKinds = () => {
    for (const one of undo) one();
  };
  stores = stubStores();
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
  // The inputs of `payments.refunds.*` close them.
  await t.sql(`update platform.tenants set status = 'active', closed_at = null`);
  opened = [];
  setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
  useQueues();
  t.be(true);
});

afterEach(() => setStaffTenantAccessForTests(null));
afterAll(async () => {
  await passesEnded();
  undoKinds();
  setJobsQueueOpener(null);
  for (const queue of Object.values(queues)) await queue.close({ timeoutMs: 1_000 });
  await t?.drop();
  for (const dir of [stores.opsDir, stores.objectsDir])
    rmSync(dir, { recursive: true, force: true });
}, WORLD_MS);

type Input = Record<string, unknown> & { id: string };
/** What a kind asks about in `tenantId`, planted by the tenant's own side. */
async function planted(name: string, tenantId: string): Promise<Input> {
  t.world.prepare();
  const input = await KIND_INPUTS[name]?.input(tenantId);
  t.be(true);
  return input as Input;
}
const queued = (kind: string, tenantId: string, input: unknown) =>
  queueTask({ kind, tenantId, staffId: owner, input: JSON.stringify(input) }, `req-${newId()}`);
const accessRows = async (tenantId: string) =>
  (await t.log(tenantId)).filter((r) => String(r.action).startsWith('staff_access.'));

/** The configuration versions of a tenant, the newest first. */
const versions = async (tenantId: string) =>
  (
    await t.world.owner(
      'b',
      'select version, source from tenant.config_versions where tenant_id = $1::uuid order by version desc',
      [tenantId],
      tenantId,
    )
  ).map((row) => `${row.version} ${row.source}`);

/** What an answer says each time it is given: a link is signed anew. */
const lasting = ({ url: _url, expiresAt: _expiresAt, ...rest }: Record<string, unknown>) => rest;

/** The end of a deletion: the platform knows the tenant no more. */
async function goes(tenantId: string): Promise<void> {
  for (const [table, column] of [
    ['tenant_domains', 'tenant_id'],
    ['tenants', 'id'],
  ]) {
    await t.sql(`delete from platform.${table} where ${column} = $1::uuid`, [tenantId]);
  }
}

/** Every row a kind could change of a tenant, as text. */
async function rowsOf(tenantId: string): Promise<unknown[]> {
  const tables = [
    ...['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2', 'jobs_done', 'notifications'],
    ...['totals_rollups', 'experiments', 'experiment_events', 'experiment_applies'],
    ...['payments', 'payment_refunds'],
    ...['ads_funding', 'ads_funds', 'ads_charges', 'ads_refunds'],
  ]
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
  const all = staffTaskKinds().filter((kind) => !kind.name.startsWith('test.'));
  expect(all.map((kind) => kind.name).sort()).toEqual(
    [...Object.keys(KIND_INPUTS), ...Object.keys(WITHOUT_ROW)].sort(),
  );
  const contract = new Map(
    contractToJson(adminContract).procedures.map((p) => [p.path, p.meta] as const),
  );
  const doc = readFileSync(
    new URL('../../../../docs/ARCHITECTURE.md', import.meta.url),
    'utf8',
  ).split('\n');
  for (const { name, permission, access, mode, again } of all) {
    const { procedure, mode: given } = WITHOUT_ROW[name] ?? {};
    if (!procedure) continue;
    expect({ access, mode }, name).toEqual({ access: null, mode: given });
    expect(contract.get(procedure), name).toMatchObject({ permission });
    expect(again === true, name).toBe(name === 'tenants.provision');
    expect(
      doc.some((line) => line.startsWith(`  - \`${name}\``)),
      name,
    ).toBe(true);
  }
  for (const { name, permission, access, mode, again } of all) {
    if (WITHOUT_ROW[name]) continue;
    expect(again, name).toBeUndefined();
    expect(contract.get(name), name).toMatchObject({ permission });
    // What only reads may run again.
    expect(mode, name).toBe(changesSomething(name) ? 'write' : 'read');
    expect(access, name).toBe(KIND_INPUTS[name]?.access);
    // The table writes the first procedure of a group in full and the others by their name.
    const row = doc.find((line) => line.startsWith(`| \`${access}\` |`));
    const parts = name.split('.');
    const groups = parts.slice(0, -1).map((part) => `(${part}\\.)?`);
    expect(row, name).toMatch(new RegExp(`\`${groups.join('')}${parts.at(-1)}\``));
  }
});

describe.each(KINDS)('%s', (kind, { access, each }) => {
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

  it('is answered through the staff API, and a repeated call with the answer of the same task', async () => {
    const input = await planted(kind, a);
    const first = await ask(kind, input);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const [task = ''] = await t.taskIds();
    const again = await ask(kind, input, { 'x-staff-task': task });
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    if (kind.endsWith('Link')) expect(lasting(again.data)).toEqual(lasting(first.data));
    else expect(again.data).toMatchObject(first.data);
    expect(await t.taskIds()).toEqual([task]);
    expect(opened).toHaveLength(1);
  });

  it('without the row in the log of its tenant nothing is opened and nothing is done', async () => {
    const input = await planted(kind, a);
    const before = await rowsOf(a);
    setStaffTenantAccessForTests({
      write: () => {
        throw new Error('the log row cannot be written (test)');
      },
      opened: (entry) => void opened.push(entry),
    });
    const res = await ask(kind, input);
    // One that answers for each tenant says it of this one.
    expect(res.status).toBe(each ? 200 : 500);
    if (each) expect(each(res.data)).toBe('ERROR');
    expect(JSON.stringify(res.data)).not.toContain('log row');
    expect(opened).toEqual([]);
    expect(await rowsOf(a)).toEqual(before);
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
      const res = await ask(kind, input);
      if (each) expect([res.status, each(res.data)]).toEqual([200, 'CONFLICT']);
      else {
        expect(res).toMatchObject({
          status: 409,
          data: { code: 'CONFLICT', data: { reason: 'deletion_running' } },
        });
      }
    } finally {
      await t.sql('delete from platform.tenant_operations where id = $1::uuid', [operation]);
    }
    // Where the others go on, the task of this one is there, and its runner refused it.
    expect(await t.taskIds()).toHaveLength(each ? 1 : 0);
    expect(opened).toEqual([]);
    expect(await rowsOf(a)).toEqual(before);
  });
});

it('advertisingFunds.funds.compare: lines of A and B, or none, in a task for A are not found, and nothing is opened', async () => {
  const kind = 'advertisingFunds.funds.compare';
  const linesOf = async (tenantId: string) => (await planted(kind, tenantId)).lines as unknown[];
  const [own, foreign] = [await linesOf(a), await linesOf(b)];
  const before = { a: await rowsOf(a), b: await rowsOf(b) };
  for (const lines of [[...own, ...foreign], [...foreign, ...own], []]) {
    const id = await queued(kind, a, { lines });
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect((await t.row(id))?.error).toMatchObject({ type: 'contract', code: 'NOT_FOUND' });
  }
  expect(opened).toEqual([]);
  expect({ a: await rowsOf(a), b: await rowsOf(b) }).toEqual(before);
});

describe.each(BY_FAILURE)('%s', (kind, { access }) => {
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
});

describe.each(BY_ROW)('%s', (kind, { row, access }) => {
  it('a row that names tenant B once the work begins is not found: A’s log has the row, B stays as it was', async () => {
    const input = await planted(kind, a);
    const id = Object.values(input)[0];
    const before = await rowsOf(b);
    setStaffTenantAccessForTests({
      // The runner read the tenant of the row for the log; now the work reads it again.
      write: async () => {
        await t.sql(`update platform.${row} set tenant_id = $2::uuid where id = $1::uuid`, [id, b]);
      },
      opened: (entry) => void opened.push(entry),
    });
    const logged = (await accessRows(a)).length;
    const res = await ask(kind, input);
    expect(res).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    expect(JSON.stringify(res.data)).not.toContain('/api/ops/');
    expect(opened).toMatchObject([{ tenantId: a, access }]);
    expect(await accessRows(a)).toHaveLength(logged + 1);
    expect(await rowsOf(b)).toEqual(before);
  });
});

it('rollouts.rollback: a target that names tenant B once the work begins is not found: A’s log has the row, B stays as it was', async () => {
  const kind = 'rollouts.rollback';
  const input = await planted(kind, a);
  // B has a rollout of its own, whose target could be rolled back.
  await planted(kind, b);
  const before = { a: await versions(a), b: await versions(b), rows: await rowsOf(b) };
  setStaffTenantAccessForTests({
    // The runner has the tenant of the task for the log; now the work reads the target.
    write: async () => {
      await t.sql(
        `update platform.rollout_targets set tenant_id = $3::uuid
          where rollout_id = $1::uuid and tenant_id = $2::uuid`,
        [input.rolloutId, a, b],
      );
    },
    opened: (entry) => void opened.push(entry),
  });
  const res = await ask(kind, input);
  expect(res).toMatchObject({
    status: 200,
    data: { rolledBack: 0, refused: [{ tenantId: a, code: 'NOT_FOUND' }], left: 0 },
  });
  expect(opened).toMatchObject([{ tenantId: a, access: 'upgrade' }]);
  expect({ a: await versions(a), b: await versions(b), rows: await rowsOf(b) }).toEqual(before);
});

describe.each(NAMING)('%s', (kind, { names, access }) => {
  it(`a ${names} of tenant B beside the tenant A is not found: A’s log has the row, B stays as it was`, async () => {
    const own = await planted(kind, a);
    const foreign = await planted(kind, b);
    const before = await rowsOf(b);
    const id = await queued(kind, a, { ...own, [names]: foreign[names] });
    expect((await t.pass()).tasks).toEqual({ failed: 1 });
    expect((await t.row(id))?.error).toMatchObject({ type: 'contract', code: 'NOT_FOUND' });
    expect(opened).toMatchObject([{ tenantId: a, access }]);
    expect(await rowsOf(b)).toEqual(before);
  });
});

describe('the record of a look at a tenant’s own tests', () => {
  /** What `staffId` left in the log of the tenant, and the records of a look in the staff audit. */
  const left = async (tenantId: string) => ({
    tenant: (await t.log(tenantId)).filter((r) => r.staff === owner).map((r) => r.action),
    staff: (await t.audits(`tenant:${tenantId}`)).filter((r) => r.action === LOOK).length,
  });
  const ROW = 'staff_access.tests_read';

  it(
    'stands once per staff member and day after the row of the first task; each task has its row',
    async () => {
      const tenantId = await t.tenant();
      for (const kind of LOOKS) {
        const input = await planted(kind, tenantId);
        expect((await ask(kind, input)).status, kind).toBe(200);
      }
      expect(LOOKS).toHaveLength(8);
      const moves = ['experiments.stop', 'experiments.returned'].flatMap((move) => [
        ...['staff_access.tests_write', move],
      ]);
      const tenant = [ROW, LOOK, ROW, ROW, ROW, ROW, ROW, ...moves];
      expect(await left(tenantId)).toEqual({ tenant, staff: 1 });
    },
    CASE_MS,
  );

  it(
    'is not written when the row of the task cannot be written',
    async () => {
      const tenantId = await t.tenant();
      setStaffTenantAccessForTests({
        write: () => {
          throw new Error('the log row cannot be written (test)');
        },
      });
      for (const kind of LOOKS) {
        const input = await planted(kind, tenantId);
        expect((await ask(kind, input)).status, kind).toBe(500);
      }
      expect(await left(tenantId)).toEqual({ tenant: [], staff: 0 });
      setStaffTenantAccessForTests(null);
      expect((await ask('experiments.list', { tenantId })).status).toBe(200);
      expect(await left(tenantId)).toEqual({ tenant: [ROW, LOOK], staff: 1 });
    },
    CASE_MS,
  );
});

describe('a tenant that changed while the task waited', () => {
  it(
    'without the feature gets no new test and starts none, and the row says that staff came',
    async () => {
      const tenantId = await t.tenant();
      for (const kind of ['experiments.create', 'experiments.start']) {
        const input = await planted(kind, tenantId);
        await t.sql(
          `update platform.tenant_overrides set features = '{}'::jsonb where tenant_id = $1::uuid`,
          [tenantId],
        );
        const id = await queued(kind, tenantId, input);
        await t.pass();
        expect((await t.row(id))?.error, kind).toMatchObject({
          type: 'contract',
          code: 'CONFLICT',
          data: { reason: 'feature_off' },
        });
      }
      expect((await accessRows(tenantId)).map((r) => r.action)).toEqual([
        'staff_access.tests_write',
        'staff_access.tests_write',
      ]);
    },
    CASE_MS,
  );

  it(
    'that is gone is not found, and a repeated call still gets the answer of its task',
    async () => {
      const tenantId = await t.tenant();
      const input = { tenantId };
      const names = ['recordStorage.tenant', 'totalsRollups.tenant', 'experiments.list'];
      const tasks: { name: string; id: string; data: unknown }[] = [];
      for (const name of names) {
        const { status, data } = await ask(name, input);
        expect(status, name).toBe(200);
        tasks.push({ name, id: (await t.taskIds()).at(-1) as string, data });
      }
      await goes(tenantId);
      for (const { name, id, data } of tasks) {
        const again = await ask(name, input, { 'x-staff-task': id });
        expect(again, name).toMatchObject({ status: 200, data: data as object });
        expect(await ask(name, input), name).toMatchObject({ status: 404 });
        const waiting = await queued(name, tenantId, input);
        await t.pass();
        expect((await t.row(waiting))?.error, name).toMatchObject({ code: 'NOT_FOUND' });
      }
    },
    CASE_MS,
  );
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
