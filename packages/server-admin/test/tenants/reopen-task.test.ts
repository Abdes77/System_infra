// What `tenants.reopen` leaves to the staff task of its name (T12HS09a): the events that waited in the
// workspace are sent by the reach of its database, here one that only `erp_ops` reaches. The answer waits
// for none of it, and the workspace is open whatever comes of it.
import { type Change, commitChange, getTenantDb, withTickReach, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import { procedures } from '../../src/procedures/index.ts';
import { passesEnded, passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

const CASE_MS = 60_000;
const TOPICS = ['job.staff.waited', 'test.waited'];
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
  startPassesBy(passHere);
  t.be(true);
});
afterAll(async () => {
  startPassesBy(passHere);
  await t?.drop();
}, WORLD_MS);

const asDispatcher = (text: string, tenantId: string) =>
  on(t.world.address('DISPATCH', 'b'), (q) => q.unsafe(text, [tenantId]));
const pointers = async (tenantId: string) =>
  (
    await asDispatcher(
      'select topic from jobs.due where tenant_id = $1::uuid order by topic',
      tenantId,
    )
  )
    .map(({ topic }) => String(topic))
    .filter((topic) => TOPICS.includes(topic));
const event = (topic: string): Change<void> => ({
  actor: { userId: null, staffId: null, requestId: newId() },
  action: 'test.write',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply: async (tx) => {
    await writeEvent(tx, { topic, payload: {} });
  },
  audit: () => ({}),
  events: () => [{ topic: 'test.noise', payload: {} }],
});
/** A closed workspace of `b` in which one event of each side waits without a pointer. */
async function closed() {
  const tenantId = await t.tenant('b');
  t.be(true);
  await withTickReach(async () => {
    for (const topic of TOPICS) await commitChange(getTenantDb(tenantId), event(topic));
  });
  await asDispatcher('delete from jobs.due where tenant_id = $1::uuid', tenantId);
  const [row] = await t.sql(
    `update platform.tenants set status = 'closed', closed_at = date_trunc('milliseconds', now())
      where id = $1::uuid returning closed_at`,
    [tenantId],
  );
  const expectedClosedAt = new Date(row?.closed_at as string | Date).toISOString();
  const input = { tenantId, reason: 'They asked us to go on', expectedClosedAt };
  return {
    tenantId,
    reopen: () => call(owner, 'tenants.reopen', input as never),
  };
}
const statusOf = async (tenantId: string) =>
  (await t.sql('select status from platform.tenants where id = $1::uuid', [tenantId]))[0]?.status;

it(
  'a workspace whose database only erp_ops reaches gets its events, and no row says that staff read it',
  async () => {
    const { tenantId, reopen } = await closed();
    const res = await reopen();
    expect(res, JSON.stringify(res.data)).toMatchObject({ status: 200, data: { id: tenantId } });
    await passesEnded();
    expect(await pointers(tenantId)).toEqual(TOPICS);
    const log = await t.log(tenantId);
    expect(log.filter((r) => String(r.action).startsWith('staff_access.'))).toEqual([]);
    expect(log.filter((r) => r.action === 'jobs.rebuild').map((r) => r.detail)).toEqual([
      // The change that wrote the two wrote an event of its own each time, which waits too.
      { pointers: 3, role: 'ops', topics: 'tenant' },
      { pointers: 1, role: 'ops', topics: 'staff' },
    ]);
  },
  CASE_MS,
);

it(
  'the answer does not wait for the task, and each opening has one of its own',
  async () => {
    const { tenantId, reopen } = await closed();
    startPassesBy(() => {});
    expect(await reopen()).toMatchObject({ status: 200 });
    expect(await pointers(tenantId)).toEqual([]);
    const [task = ''] = await t.taskIds();
    expect(await t.row(task)).toMatchObject({ state: 'queued' });
    expect((await t.pass()).tasks).toEqual({ done: 1 });
    expect(await pointers(tenantId)).toEqual(TOPICS);
  },
  CASE_MS,
);

it(
  'a task nobody ran in its time leaves the line in the log that names the workspace',
  async () => {
    const { tenantId, reopen } = await closed();
    startPassesBy(() => {});
    expect(await reopen()).toMatchObject({ status: 200 });
    const [task = ''] = await t.taskIds();
    await t.age(task, 11);
    expect(said()).not.toContain('tenants.reopen_events_failed');
    expect((await t.pass()).tasks).toEqual({ expired: 1 });
    expect(said()).toContain('tenants.reopen_events_failed');
    expect(await statusOf(tenantId)).toBe('active');
    expect(await pointers(tenantId)).toEqual([]);
  },
  CASE_MS,
);

it(
  'a task whose runner died leaves that line too, and is not run again',
  async () => {
    const { tenantId, reopen } = await closed();
    startPassesBy(() => {});
    expect(await reopen()).toMatchObject({ status: 200 });
    const [task = ''] = await t.taskIds();
    await t.sql(
      `update platform.staff_tenant_tasks
          set state = 'running', started_at = now(), lease_owner = gen_random_uuid(),
              lease_until = now() - interval '1 second'
        where id = $1::uuid`,
      [task],
    );
    expect(said()).not.toContain('tenants.reopen_events_failed');
    expect((await t.pass()).tasks).toEqual({ interrupted: 1 });
    expect(said()).toContain('tenants.reopen_events_failed');
    expect(await t.row(task)).toMatchObject({
      ...{ state: 'failed', input: null, error: { type: 'interrupted' } },
    });
    expect(await statusOf(tenantId)).toBe('active');
    // Once: the next pass finds nothing to end.
    const before = said();
    expect((await t.pass()).tasks).toEqual({});
    expect(said()).toBe(before);
    // One whose row is not that of its request takes nothing back.
    const other = await closed();
    expect(await other.reopen()).toMatchObject({ status: 200 });
    await t.sql(
      `update platform.staff_tenant_tasks
          set state = 'running', started_at = now(), lease_owner = gen_random_uuid(),
              lease_until = now() - interval '1 second', audit_id = gen_random_uuid()
        where state = 'queued'`,
    );
    expect((await t.pass()).tasks).toEqual({ interrupted: 1 });
    expect(said()).toBe(before);
  },
  CASE_MS,
);

it(
  'no host reaches its database: it opens all the same, and the log names what was not done',
  async () => {
    const { tenantId, reopen } = await closed();
    t.be(false);
    expect(await reopen()).toMatchObject({ status: 200, data: { id: tenantId } });
    expect(await statusOf(tenantId)).toBe('active');
    expect(await t.taskIds()).toEqual([]);
    expect(said()).toContain('tenants.reopen_events_failed');
  },
  CASE_MS,
);
