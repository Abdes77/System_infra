// A tenant is deleted while a function of its tasks runs (TADMS05a, platform migration 4122): the
// real `deleteTenant` on one connection and a transaction of erp_client on another, each of the two
// first. Both always end, without a deadlock, and no task of the tenant is left. A transaction
// writes several tasks, or a task and then a place, because that is where the order of the locks
// decides: the tenant's row, its places, its tasks. Nothing sleeps: each side is seen waiting
// before the other goes on.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { describe, expect, it } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

const T0 = '2027-02-01T10:00:00.000Z';
const NOW = '2027-03-01T10:00:00.000Z';
const NO_TENANT = 'TENANT_NOT_FOUND';
const sql: Query = (text, params = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A tenant with an open task (`refused`) and a held place, both at google. */
async function tenantWithTask(): Promise<string> {
  const key = newId().replaceAll('-', '').slice(-12);
  const { tenantId } = await seedTenant({
    subdomain: `xt${key}`,
    plan: 'standard',
    users: [`xt${key}@example.test`],
  });
  await sql(
    `insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at, taken_at)
     values ($1::uuid, 'google', $2::uuid, 'held', $3, $3, $3)`,
    [newId(), tenantId, T0],
  );
  await sql(
    `insert into platform.ads_tasks (id, platform, tenant_id, "for", code, opened_at, last_at)
     values ($1::uuid, 'google', $2::uuid, 'staff', 'refused', $3, $3)`,
    [newId(), tenantId, T0],
  );
  return tenantId;
}

const pidOf = async (query: Query): Promise<number> =>
  Number((await query('select pg_backend_pid() as pid'))[0]?.pid);
/** How many connections wait for a lock that `pid` holds. */
const waitingFor = async (pid: number): Promise<number> =>
  Number(
    (
      await sql(
        'select count(*)::int as n from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))',
        [pid],
      )
    )[0]?.n,
  );
const isWaiting = async (pid: number): Promise<boolean> =>
  (await sql('select 1 as one from pg_locks where not granted and pid = $1', [pid])).length > 0;

type Call = (query: Query, tenantId: string) => Promise<unknown>;
const put =
  (code: string): Call =>
  async (q, t) => {
    await q(
      `select platform_api.ads_task_put('google', $1::uuid, 'staff', $2, null, '', $3::timestamptz)`,
      [t, code, NOW],
    );
    return 'put';
  };
const end: Call = async (q, t) =>
  (
    await q(
      `select platform_api.ads_task_end('google', $1::uuid, 'refused', null, '', $2::timestamptz) as a`,
      [t, NOW],
    )
  )[0]?.a;
const take: Call = async (q, t) =>
  (
    await q(`select platform_api.ads_slot_take('google', $1::uuid, true, $2::timestamptz) as a`, [
      t,
      NOW,
    ])
  )[0]?.a;

/** What each transaction calls, its answers when it comes first, and when the deletion does. */
const CASES: [string, Call[], unknown[], unknown[]][] = [
  ['a put of a new task', [put('our_mistake')], ['put'], [NO_TENANT]],
  ['a put of the open task', [put('refused')], ['put'], [NO_TENANT]],
  ['an end', [end], [true], [false]],
  [
    'a put of the open task, then of a new one',
    [put('refused'), put('our_mistake')],
    ['put', 'put'],
    [NO_TENANT],
  ],
  ['an end, then a put of the same task', [end, put('refused')], [true, 'put'], [false, NO_TENANT]],
  ['a put of the open task, then a place', [put('refused'), take], ['put', 'taken'], [NO_TENANT]],
  ['an end, then a place', [end, take], [true, 'taken'], [false, NO_TENANT]],
];

/** Calls in one transaction up to the first error: the answers, the error's message last. */
async function inTransaction(query: Query, tenantId: string, calls: Call[]): Promise<unknown[]> {
  const answers: unknown[] = [];
  await query('begin');
  try {
    for (const call of calls) answers.push(await call(query, tenantId));
    await query('commit');
  } catch (e) {
    answers.push((e as Error).message);
    await query('rollback');
  }
  return answers;
}

async function expectGone(tenantId: string): Promise<void> {
  expect(
    await sql(
      `select 'task' as left_over from platform.ads_tasks where tenant_id = $1::uuid
       union all select 'slot' from platform.ads_slots where tenant_id = $1::uuid
       union all select 'tenant' from platform.tenants where id = $1::uuid`,
      [tenantId],
    ),
  ).toEqual([]);
}

describe.each(CASES)('%s and the deletion of the tenant', (_name, calls, first, last) => {
  it('the calls first: the deletion waits for them and removes what they wrote', async () => {
    const tenantId = await tenantWithTask();
    await withConn('client', 'platform', async (conn) => {
      const pid = await pidOf(conn.query);
      await conn.query('begin');
      const answers = [await calls[0]?.(conn.query, tenantId)];
      const deletion = deleteTenant(tenantId).then(
        () => 'deleted',
        (e: Error) => e.message,
      );
      await expect.poll(() => waitingFor(pid)).toBe(1);
      // The next call meets a deletion that waits already.
      for (const call of calls.slice(1)) answers.push(await call(conn.query, tenantId));
      await conn.query('commit');
      expect(answers).toEqual(first);
      expect(await deletion).toBe('deleted');
    });
    await expectGone(tenantId);
  });

  // The deletion is held by a row that somebody else has locked: a place, so that it has the
  // tenant's row and its tasks are still to come, or a finished restore run, after the tasks and
  // before the tenant's own row.
  it.each(['ads_slots', 'tenant_restore_runs'])(
    'the deletion first, held at %s: the calls wait for it and find no tenant',
    async (table) => {
      const tenantId = await tenantWithTask();
      await sql(
        `insert into platform.tenant_restore_runs (id, tenant_id, at, dry_run, reason, requested_by, via, state)
         values ($1::uuid, $2::uuid, $3, true, 'tasks race', $4::uuid, 'api', 'done')`,
        [newId(), tenantId, T0, newId()],
      );
      await withConn('migrator', 'platform', (blocker) =>
        withConn('client', 'platform', async (conn) => {
          const [holder, pid] = [await pidOf(blocker.query), await pidOf(conn.query)];
          await blocker.query('begin');
          await blocker.query(
            `select 1 as one from platform.${table} where tenant_id = $1::uuid for update`,
            [tenantId],
          );
          const deletion = deleteTenant(tenantId).then(
            () => 'deleted',
            (e: Error) => e.message,
          );
          await expect.poll(() => waitingFor(holder)).toBe(1);
          const answers = inTransaction(conn.query, tenantId, calls);
          await expect.poll(() => isWaiting(pid)).toBe(true);
          await blocker.query('commit');
          expect(await deletion).toBe('deleted');
          expect(await answers).toEqual(last);
        }),
      );
      await expectGone(tenantId);
    },
  );
});
