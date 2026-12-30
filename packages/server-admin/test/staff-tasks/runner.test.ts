// The runner of the staff tasks (T12HS07a): one execution whatever the number of runners, what comes
// before the work, what a runner that died leaves behind, and what is cleared when.
import { TenantMovedError } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AdminContext } from '../../src/procedures/base.ts';
import { registerStaffTaskKind } from '../../src/staff-tasks/kinds.ts';
import { runStaffTask } from '../../src/staff-tasks/request.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import {
  type StaffTenantAccessEntry,
  setStaffTenantAccessForTests,
} from '../../src/tenant-access.ts';
import { act, change, runs } from './fixtures/kinds.ts';
import { gate, lines, makeTasks, type Tasks, WORLD_MS } from './tasks.ts';

let t: Tasks;
let owner = '';
let tenantId = '';
let said: () => string;
/** The touches of a tenant that began. */
let opened: StaffTenantAccessEntry[] = [];

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  tenantId = await t.tenant();
}, WORLD_MS);

beforeEach(async () => {
  said = lines();
  await t.clear();
  opened = [];
  setStaffTenantAccessForTests({ opened: (entry) => void opened.push(entry) });
  await t.world.bInState('B');
  t.be(true);
});

afterEach(() => setStaffTenantAccessForTests(null));
afterAll(async () => {
  await t?.drop();
}, WORLD_MS);

const actions = async (of = tenantId) => (await t.log(of)).map((r) => r.action);
/** The entries in the tenant's log since `before`. */
const since = async (before: unknown[]) => (await actions()).slice(before.length);
const setHosting = (state: string) =>
  t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [tenantId, state]);
const plantDeletion = async (state: 'running' | 'failed'): Promise<() => Promise<unknown>> => {
  const id = newId();
  await t.sql(
    `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor, lease_until)
     values ($1::uuid, $2::uuid, 'delete', $3, '{"phase": "purge"}',
             case when $3 = 'running' then now() + interval '1 day' end)`,
    [id, tenantId, state],
  );
  return () => t.sql('delete from platform.tenant_operations where id = $1::uuid', [id]);
};
const CONFLICT = (reason: string) => ({ type: 'contract', code: 'CONFLICT', data: { reason } });

describe('one execution', () => {
  it('two runners at once: the work is done once, as erp_ops, after one row in the tenant’s log', async () => {
    const before = await actions();
    const id = await t.queue('write', owner, { tenantId });
    const passes = await Promise.all([t.pass(), t.pass(), t.pass()]);
    expect(runs).toEqual([{ kind: 'write', taskId: id, role: 'erp_ops' }]);
    expect(passes.map((p) => p.tasks.done ?? 0).sort()).toEqual([0, 0, 1]);
    expect(await since(before)).toEqual(['staff_access.totals_write', 'test.staff_write']);
    const row = (await t.log(tenantId)).at(-2);
    expect(row).toMatchObject({ staff: owner, detail: { procedure: 'test.write' } });
    expect(await t.row(id)).toMatchObject({ state: 'done', input: null, error: null });
    expect(await t.audits(`task:${id}`)).toMatchObject([
      {
        action: 'staff_task.queued',
        staff: owner,
        detail: {
          kind: 'test.write',
          tenantId,
          inputHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        },
      },
      { action: 'staff_task.ended', staff: owner, detail: { state: 'done' } },
    ]);
  });

  it('a runner that died after its write: interrupted, never run again, and its late end changes nothing', async () => {
    const wrote = gate();
    const late = gate();
    act.write = async (input, context) => {
      await change(input, context);
      wrote.open();
      await late.passed;
      return { output: 'late' };
    };
    const before = await actions();
    const id = await t.queue('write', owner, { tenantId });
    const dead = t.pass();
    await wrote.passed;
    // Its lease holds: nobody touches the task.
    expect((await t.pass()).tasks).toEqual({});
    await t.age(id, 2);
    expect((await t.pass()).tasks).toEqual({ interrupted: 1 });
    expect((await t.pass()).tasks).toEqual({});
    const ended = await t.row(id);
    expect(ended).toMatchObject({ state: 'failed', error: { type: 'interrupted' }, input: null });
    late.open();
    expect((await dead).tasks).toEqual({ lost: 1 });
    expect(await t.row(id)).toEqual(ended);
    expect(runs).toHaveLength(1);
    expect(await since(before)).toEqual(['staff_access.totals_write', 'test.staff_write']);
    expect((await t.audits(`task:${id}`)).map((r) => r.action)).toEqual([
      'staff_task.queued',
      'staff_task.ended',
    ]);
  });

  it('a lease that ran out ends nothing, also when nobody took the task over', async () => {
    const begun = gate();
    const late = gate();
    act.write = async () => {
      begun.open();
      await late.passed;
      return { output: 'late' };
    };
    const id = await t.queue('write', owner, { tenantId });
    const slow = t.pass();
    await begun.passed;
    await t.age(id, 2);
    late.open();
    expect((await slow).tasks).toEqual({ lost: 1 });
    expect(await t.row(id)).toMatchObject({ state: 'running', result: null });
  });

  it('a read whose runner died runs again', async () => {
    const begun = gate();
    const late = gate();
    act.read = async () => {
      begun.open();
      await late.passed;
      return { output: 'late' };
    };
    const id = await t.queue('read', owner, { tenantId });
    const dead = t.pass();
    await begun.passed;
    delete act.read;
    await t.age(id, 2);
    expect((await t.pass()).tasks).toEqual({ done: 1 });
    late.open();
    expect((await dead).tasks).toEqual({ lost: 1 });
    expect(JSON.parse(String((await t.row(id))?.result)).output).toMatchObject({ role: 'erp_ops' });
  });

  it('begins nothing its budget has no time for', async () => {
    const id = await t.queue('read', owner, { tenantId });
    expect((await t.pass({ budgetMs: 5_500 })).tasks).toEqual({});
    expect(await t.row(id)).toMatchObject({ state: 'queued' });
    expect((await t.pass({ budgetMs: 6_500 })).tasks).toEqual({ done: 1 });
    const slow = {
      name: 'test.slow',
      permission: 'tenants.read',
      access: null,
      mode: 'read',
      takesMs: 60_000,
      tenantOf: () => null,
      run: async () => ({ output: null }),
    } as const;
    expect(() => registerStaffTaskKind(slow)).toThrow(/at most/);
  });
});

describe('before the work', () => {
  it('the permission was taken away while the task waited: refused, nothing opened', async () => {
    const before = await actions();
    for (const lose of [
      `update staff."user" set role_key = 'support' where id = $1::uuid`,
      `update staff."user" set banned = true where id = $1::uuid`,
    ]) {
      const staffId = await t.staff();
      t.be(true);
      const id = await t.queue('write', staffId, { tenantId });
      await t.sql(lose, [staffId]);
      const told: unknown[] = [];
      expect((await t.pass({ report: (e) => void told.push(e) })).tasks).toEqual({ failed: 1 });
      expect(await t.row(id)).toMatchObject({
        state: 'failed',
        error: { type: 'contract', code: 'FORBIDDEN' },
      });
      expect(told).toEqual([]);
    }
    expect(runs).toEqual([]);
    expect(opened).toEqual([]);
    expect(await since(before)).toEqual([]);
  });

  it('the log row cannot be written: nothing is read, and the failure is reported once', async () => {
    const before = await actions();
    setStaffTenantAccessForTests({
      write: () => Promise.reject(new Error('no row')),
      opened: (entry) => void opened.push(entry),
    });
    const id = await t.queue('read', owner, { tenantId });
    const told: { error: unknown; requestId: string }[] = [];
    expect((await t.pass({}, told)).tasks).toEqual({ failed: 1 });
    expect(await t.row(id)).toMatchObject({ state: 'failed', error: { type: 'internal' } });
    expect(told).toHaveLength(1);
    expect(String(told[0]?.error)).not.toContain('no row');
    expect(runs).toEqual([]);
    expect(opened).toEqual([]);
    expect(await since(before)).toEqual([]);
  });

  it('a tenant that takes no writes: deletion_begun after a failed deletion, else a hosting refusal', async () => {
    const before = await actions();
    await setHosting('read_only');
    try {
      const moving = await t.queue('read', owner, { tenantId });
      const told: unknown[] = [];
      await t.pass({ report: (e) => void told.push(e) });
      expect((await t.row(moving))?.error).toEqual({
        type: 'hosting',
        code: 'TENANT_MOVING',
        retryAfterSeconds: 30,
      });
      const undo = await plantDeletion('failed');
      try {
        const begun = await t.queue('read', owner, { tenantId });
        await t.pass({ report: (e) => void told.push(e) });
        expect((await t.row(begun))?.error).toMatchObject(CONFLICT('deletion_begun'));
      } finally {
        await undo();
      }
      expect(told).toEqual([]);
    } finally {
      await setHosting('active');
    }
    expect(runs).toEqual([]);
    expect(await since(before)).toEqual([]);
  });

  it('a hosting refusal of the work itself is stored as one, and reported nowhere', async () => {
    act.read = async () => {
      throw new Error('wrapped', { cause: new TenantMovedError(tenantId, 'b', 'main') });
    };
    const id = await t.queue('read', owner, { tenantId });
    const told: unknown[] = [];
    await t.pass({ report: (e) => void told.push(e) });
    expect((await t.row(id))?.error).toMatchObject({ type: 'hosting', retryAfterSeconds: 30 });
    expect(told).toEqual([]);
  });

  it('a deletion that runs: refused before the log row, and again when it began meanwhile', async () => {
    const before = await actions();
    const first = await t.queue('read', owner, { tenantId });
    let undo = await plantDeletion('running');
    await t.pass();
    await undo();
    expect((await t.row(first))?.error).toMatchObject(CONFLICT('deletion_running'));
    expect(await since(before)).toEqual([]);

    setStaffTenantAccessForTests({
      write: async () => {
        undo = await plantDeletion('running');
      },
      opened: (entry) => void opened.push(entry),
    });
    const second = await t.queue('read', owner, { tenantId });
    await t.pass();
    await undo();
    expect((await t.row(second))?.error).toMatchObject(CONFLICT('deletion_running'));
    expect(await since(before)).toEqual(['staff_access.storage_read']);
    expect(runs).toEqual([]);
    expect(opened).toEqual([]);
  });
});

describe('the reach', () => {
  it('state A without OPS_*: the work is done as erp_admin', async () => {
    await t.world.bInState('A');
    t.be(false);
    const id = await t.queue('write', owner, { tenantId });
    expect((await t.pass()).tasks).toEqual({ done: 1 });
    expect(runs).toEqual([{ kind: 'write', taskId: id, role: 'erp_admin' }]);
  });

  it('a task of a database no host reaches waits, keeps its time and is expired and empty after 10 minutes', async () => {
    t.be(false);
    const waiting = await t.queue('write', owner, { tenantId, word: 'kestrel' });
    // Another one behind it, in a database this host reaches, is not held up.
    const own = await t.tenant('main');
    t.be(false);
    const other = await t.queue('read', owner, { tenantId: own });
    expect(await t.pass()).toMatchObject({ tasks: { done: 1 }, unreached: ['b'] });
    expect(await t.row(other)).toMatchObject({ state: 'done' });
    expect(await t.row(waiting)).toMatchObject({ state: 'queued', started_at: null });
    await t.age(waiting, 9);
    expect((await t.pass()).tasks).toEqual({});
    await t.age(waiting, 1);
    // Any host's pass, also one with no task to take.
    expect((await t.pass()).tasks).toEqual({ expired: 1 });
    expect(await t.row(waiting)).toMatchObject({ state: 'expired', input: null, result: null });
    t.be(true);
    expect((await t.pass()).tasks).toEqual({});
    expect(runs.map((r) => r.kind)).toEqual(['read']);
    expect((await t.audits(`task:${waiting}`)).at(-1)).toMatchObject({
      action: 'staff_task.ended',
      staff: null,
      detail: { state: 'expired' },
    });
  });

  it('a kind that names its databases itself is taken only by a host that reaches them all', async () => {
    registerStaffTaskKind<{ databases: string[] }, unknown>({
      name: 'test.named',
      permission: 'tenants.read',
      access: null,
      mode: 'read',
      tenantOf: () => null,
      databasesOf: (input) => input.databases,
      run: async (input) => ({ output: { named: input.databases.length } }),
    });
    const context = {
      requestId: `req-${newId()}`,
      staff: { staffId: owner },
      audit: { record: async () => {} },
    } as unknown as AdminContext;
    const before = await actions();
    t.be(false);
    // No host reaches `b`: the request makes no task for it.
    await expect(
      runStaffTask(context, 'test.named', null, { databases: ['main', 'B'] }),
    ).rejects.toMatchObject({ code: 'CONFLICT', data: { reason: 'background_off' } });
    expect(await t.taskIds()).toEqual([]);
    // One that is there all the same waits for a host that reaches both, with the time it had.
    const id = await queueTask(
      {
        kind: 'test.named',
        tenantId: null,
        staffId: owner,
        input: JSON.stringify({ databases: ['main', 'B'] }),
      },
      context.requestId,
    );
    expect(await t.pass()).toMatchObject({ tasks: {}, unreached: ['b'] });
    expect(await t.row(id)).toMatchObject({ state: 'queued', started_at: null });
    t.be(true);
    expect(await runStaffTask(context, 'test.named', null, { databases: ['main', 'B'] })).toEqual({
      named: 2,
    });
    await passesEnded();
    expect(await t.taskIds()).toEqual([id]);
    expect(await t.row(id)).toMatchObject({ state: 'done', input: null });
    // A kind without a log row of a tenant leaves none.
    expect(opened).toEqual([]);
    expect(await since(before)).toEqual([]);
  });

  it('a database that stops being reached after the claim: the task waits for another host', async () => {
    t.be(false);
    const before = await actions();
    const id = await t.queue('write', owner, { tenantId });
    const summary = await t.pass({ reachOf: async () => ({ role: 'ops' }) });
    expect(summary).toMatchObject({ tasks: { unreached: 1 }, unreached: ['b'] });
    expect(await t.row(id)).toMatchObject({ state: 'queued', lease_owner: null, started_at: null });
    expect(await since(before)).toEqual([]);
    t.be(true);
    expect((await t.pass()).tasks).toEqual({ done: 1 });
  });
});

describe('what stays behind', () => {
  const kept = (word: string) => async (id: string) => {
    const row = await t.row(id);
    return { input: String(row?.input).includes(word), row };
  };

  it('the input goes with the end, the result 10 minutes later, the row after 24 hours', async () => {
    const look = kept('kestrel');
    const id = await t.queue('read', owner, { tenantId, word: 'kestrel' });
    expect((await look(id)).input).toBe(true);
    await t.pass();
    expect((await look(id)).row).toMatchObject({ state: 'done', input: null });
    expect(String((await t.row(id))?.result)).toContain('kestrel');
    await t.age(id, 9);
    await t.pass();
    expect(String((await t.row(id))?.result)).toContain('kestrel');
    await t.age(id, 2);
    await t.pass();
    expect(await t.row(id)).toMatchObject({ state: 'done', result: null });
    await t.age(id, 23 * 60);
    await t.pass();
    expect(await t.row(id)).toBeDefined();
    await t.age(id, 60);
    await t.pass();
    expect(await t.row(id)).toBeUndefined();
  });

  it('a running task that no host’s kinds know ends after 10 minutes as well', async () => {
    const id = await t.queue('write', owner, { tenantId });
    await t.sql(
      `update platform.staff_tenant_tasks set kind = 'test.gone', state = 'running',
         lease_owner = $2::uuid, lease_until = now() - interval '1 second' where id = $1::uuid`,
      [id, newId()],
    );
    expect((await t.pass()).tasks).toEqual({});
    await t.age(id, 11);
    expect((await t.pass()).tasks).toEqual({ interrupted: 1 });
    expect(await t.row(id)).toMatchObject({ state: 'failed', input: null });
  });

  it('no word of a tenant in a log line, an audit row, a report or an error', async () => {
    act.write = async () => {
      throw new Error('the record says kestrel');
    };
    const id = await t.queue('write', owner, { tenantId, word: 'kestrel' });
    const told: { error: unknown }[] = [];
    await t.pass({}, told as never);
    expect(told).toHaveLength(1);
    const { error } = told[0] as { error: Error };
    expect(`${error.message} ${error.stack}`).not.toContain('kestrel');
    expect(said()).toContain('staff task: test.write failed: Error');
    expect(said()).not.toContain('kestrel');
    expect(JSON.stringify(await t.row(id))).not.toContain('kestrel');
    expect(JSON.stringify(await t.audits(`task:${id}`))).not.toContain('kestrel');
  });
});
