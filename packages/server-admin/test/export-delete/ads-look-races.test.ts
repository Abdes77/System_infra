// A tenant is deleted while the daily look over its platform ends (TADMS05b, platform migration
// 4123): the real `deleteTenant` on one connection and `ads_look_end`, as erp_client, on another,
// each of the two first. Both lock the tenant's row, then its places by id, then its tasks, so none
// ends in a deadlock. Nothing sleeps: each side is seen waiting before the other goes on. At
// linkedin, where no other file has an account that a look finds: the look writes for good.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, expect, it } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

const RUN = newId().slice(-12);
const T0 = '2027-02-01T10:00:00.000Z';
const NOW = '2027-03-01T10:00:00.000Z';
const sql: Query = (text, params = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const settled = <T>(p: Promise<T>): Promise<T | Error> => p.catch((e: Error) => e);

const created: string[] = [];
afterAll(async () => {
  for (const tenantId of created) await deleteTenant(tenantId);
  await sql(`delete from platform.ads_tasks where subject like '%-' || $1`, [RUN]);
  await sql(`delete from platform.ads_slots where external_id like '%-' || $1`, [RUN]);
});

const tenant = async (): Promise<string> => {
  const key = newId().replaceAll('-', '').slice(-12);
  const { tenantId } = await seedTenant({
    subdomain: `xl${key}`,
    plan: 'standard',
    users: [`xl${key}@example.test`],
  });
  created.push(tenantId);
  return tenantId;
};
/** The place of a tenant with an account that no list has; `rank` orders the ids of the places. */
const slot = async (tenantId: string, platform: string, rank: number) => {
  const tail = newId().slice(-12);
  const row = { id: `00000000-0000-7000-800${rank}-${tail}`, externalId: `${tail}-${RUN}` };
  await sql(
    `insert into platform.ads_slots
       (id, platform, tenant_id, state, asked_at, seen_at, taken_at, external_id)
     values ($1::uuid, $2, $3::uuid, 'used', $4, $4, $4, $5)`,
    [row.id, platform, tenantId, T0, row.externalId],
  );
  return row;
};
const pidOf = async (query: Query): Promise<number> =>
  Number((await query('select pg_backend_pid() as pid'))[0]?.pid);
/** The connections that wait for a lock that `pid` holds. */
const waitingFor = async (pid: number): Promise<number[]> =>
  (
    await sql(
      'select distinct pid from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))',
      [pid],
    )
  ).map((r) => Number(r.pid));
const lookEnd = (query: Query) =>
  settled(query(`select * from platform_api.ads_look_end('linkedin', $1::timestamptz)`, [NOW]));
const HOLD = 'select 1 as one from platform.ads_slots where id = $1::uuid for update';
const placesOf = (ids: string[]) =>
  sql(
    `select x.external_id as id, x.tenant_id, x.closed_at is not null as closed,
            x.missing_since is not null as missing
       from platform.ads_slots x where x.external_id = any($1::text[]) order by x.id`,
    [ids],
  );
const tasksOf = (ids: string[]) =>
  sql(
    `select x.subject, x.tenant_id, x.code from platform.ads_tasks x
      where x.subject = any($1::text[]) order by 1`,
    [ids],
  );

it('the look first, with the place of the tenant in its hands: the deletion waits for it and removes the task', async () => {
  const [gone, stays] = [await tenant(), await tenant()];
  const mine = await slot(gone, 'linkedin', 1);
  const other = await slot(stays, 'linkedin', 2);
  await withConn('migrator', 'platform', (blocker) =>
    withConn('client', 'platform', async (conn) => {
      const [holder, pid] = [await pidOf(blocker.query), await pidOf(conn.query)];
      await blocker.query('begin');
      await blocker.query(HOLD, [other.id]);
      // It has the first place and waits for the second.
      const look = lookEnd(conn.query);
      await expect.poll(() => waitingFor(holder)).toEqual([pid]);
      const deletion = settled(deleteTenant(gone));
      await expect.poll(() => waitingFor(pid)).toHaveLength(1);
      await blocker.query('commit');
      expect(await look).toEqual([{ gone: 2, used: expect.any(Number) }]);
      expect(await deletion).not.toBeInstanceOf(Error);
    }),
  );
  const ids = [mine.externalId, other.externalId];
  expect(await placesOf(ids)).toEqual([
    { id: mine.externalId, tenant_id: null, closed: true, missing: true },
    { id: other.externalId, tenant_id: stays, closed: false, missing: true },
  ]);
  expect(await tasksOf(ids)).toEqual([
    { subject: other.externalId, tenant_id: stays, code: 'account_gone' },
  ]);
  await deleteTenant(stays);
});

it('the deletion first, with the tenant’s row but not yet its place in its hands: the look waits for it and finds a closed account of nobody', async () => {
  const [gone, stays] = [await tenant(), await tenant()];
  const first = await slot(gone, 'google', 1);
  const mine = await slot(gone, 'linkedin', 2);
  const other = await slot(stays, 'linkedin', 3);
  await withConn('migrator', 'platform', (blocker) =>
    withConn('client', 'platform', async (conn) => {
      const [holder, pid] = [await pidOf(blocker.query), await pidOf(conn.query)];
      await blocker.query('begin');
      await blocker.query(HOLD, [first.id]);
      const deletion = settled(deleteTenant(gone));
      await expect.poll(() => waitingFor(holder)).toHaveLength(1);
      const [deleter] = await waitingFor(holder);
      const look = lookEnd(conn.query);
      await expect.poll(() => waitingFor(Number(deleter))).toEqual([pid]);
      await blocker.query('commit');
      expect(await deletion).not.toBeInstanceOf(Error);
      expect(await look).toEqual([{ gone: 1, used: expect.any(Number) }]);
    }),
  );
  const ids = [mine.externalId, other.externalId];
  expect(await placesOf(ids)).toEqual([
    { id: mine.externalId, tenant_id: null, closed: true, missing: true },
    { id: other.externalId, tenant_id: stays, closed: false, missing: true },
  ]);
  expect(await tasksOf(ids)).toEqual([
    { subject: other.externalId, tenant_id: stays, code: 'account_gone' },
  ]);
});

it('the deletion first, on its way through the tasks of the tenant: a look that only ends some of them waits for the tenant, not for a task', async () => {
  const gone = await tenant();
  // No account of the tenant is missing, so the look needs its tasks and nothing else. It locks them
  // by id; the deletion takes them as they were written. The one in the middle holds it up.
  const [last, first] = [`b-${RUN}`, `a-${RUN}`];
  await sql(
    `insert into platform.ads_tasks
       (id, tenant_id, platform, "for", code, subject, opened_at, last_at)
     select x.id::uuid, $1::uuid, 'linkedin', 'staff', x.code, x.subject, $2, $2
       from (values (1, $3, 'account_gone', $5), (2, $6, 'link_tiktok', ''),
                    (3, $4, 'account_gone', $7)) as x(n, id, code, subject)
      order by x.n`,
    [
      gone,
      T0,
      `00000000-0000-7000-8009-${newId().slice(-12)}`,
      `00000000-0000-7000-8001-${newId().slice(-12)}`,
      last,
      newId(),
      first,
    ],
  );
  await withConn('migrator', 'platform', (blocker) =>
    withConn('client', 'platform', async (conn) => {
      const [holder, pid] = [await pidOf(blocker.query), await pidOf(conn.query)];
      await blocker.query('begin');
      await blocker.query(
        `select 1 as one from platform.ads_tasks
          where tenant_id = $1::uuid and code = 'link_tiktok' for update`,
        [gone],
      );
      const deletion = settled(deleteTenant(gone));
      await expect.poll(() => waitingFor(holder)).toHaveLength(1);
      const [deleter] = await waitingFor(holder);
      const look = lookEnd(conn.query);
      await expect.poll(() => waitingFor(Number(deleter))).toEqual([pid]);
      await blocker.query('commit');
      expect(await deletion).not.toBeInstanceOf(Error);
      expect(await look).toEqual([{ gone: expect.any(Number), used: expect.any(Number) }]);
    }),
  );
  expect(await tasksOf([last, first])).toEqual([]);
});
