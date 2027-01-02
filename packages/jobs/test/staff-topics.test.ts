// F-A1: the client role cannot start a staff job through the outbox (migration
// 1124_jobs_staff_topics.sql). The admin rebuild points at every open row of topic `job.staff.*`,
// so what the client role may do to such a row is held here on both outbox tables, beside the
// writers that must go on: staff code, the admin role's replay, the worker that ends a dead staff
// job (`failEvent` as the client role) and the daily sweep of old rows.
import {
  type Change,
  commitChange,
  type DbRole,
  failEvent,
  getTenantDb,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  sweepOldLogs,
  type TenantWriteTx,
  updateOutboxRow,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rebuildPointers } from '../src/index.ts';

const DENIED = '42501';
const STAFF = `job.staff.wall.${newId().slice(-8)}`;
let t: TestTenant;

beforeAll(async () => {
  t = await createTestTenant();
}, 60_000);
afterAll(async () => {
  if (!t) return;
  await withConn('dispatch', t.target, (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
  );
  await purgeTenant(t.tenantId);
}, 60_000);

/** Plain SQL as `role` with the tenant set, committed: the number of rows, or the SQLSTATE. */
const sql = (role: 'client' | 'admin', text: string, params: unknown[]) =>
  withConn(role, t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const done = await c.query(`${text} returning 1`, params).then(
      (rows) => rows.length,
      (e: { code?: string }) => String(e.code),
    );
    await c.query(typeof done === 'number' ? 'commit' : 'rollback');
    return done;
  });
const insert = (role: 'client' | 'admin', table: string, id: string, topic: string, old = false) =>
  sql(
    role,
    `insert into ${table} (tenant_id, id, topic, payload, created_at)
     values ($1::uuid, $2::uuid, $3, '{"planted":true}', now() - make_interval(days => $4::int))`,
    [t.tenantId, id, topic, old ? 40 : 0],
  );
const onRow = (role: 'client' | 'admin', text: string, id: string) =>
  sql(role, `${text} where tenant_id = $1::uuid and id = $2::uuid`, [t.tenantId, id]);
const rowOf = (id: string) =>
  getTenantDb(t.tenantId, 'admin').read(async (tx) => {
    const rows = await tx.query<{ topic: string; attempts: number; open: boolean }>(
      `select topic, attempts, processed_at is null as open from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    );
    return rows[0] ?? null;
  });
const pointersOf = (id: string) =>
  withConn('dispatch', t.target, (c) =>
    c.query('select topic from jobs.due where tenant_id = $1::uuid and outbox_id = $2::uuid', [
      t.tenantId,
      id,
    ]),
  );
const change = <T>(apply: (tx: TenantWriteTx) => Promise<T>): Change<T> => ({
  actor: { userId: null, staffId: null, requestId: 'staff-topics' },
  action: 'stafftopics.write',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events: () => [{ topic: 'stafftopics.noise', payload: {} }],
});
const written = (role: DbRole, topic: string) =>
  commitChange(
    getTenantDb(t.tenantId, role),
    change((tx) => writeEvent(tx, { topic, payload: {} })),
  );

describe.each(OUTBOX_TABLES)('%s', (table) => {
  it('takes no staff row from the client role, so a rebuild finds none to point at', async () => {
    const id = newId();
    expect(await insert('client', table, id, STAFF)).toBe(DENIED);
    await rebuildPointers({ tenantId: t.tenantId, role: 'admin', topics: 'staff' });
    expect(await pointersOf(id)).toEqual([]);
    expect(await rowOf(id)).toBeNull();
  });

  it('lets the client role neither make a row a staff row nor change, reopen or remove one', async () => {
    const own = newId();
    expect(await insert('client', table, own, 'job.wall.own')).toBe(1);
    expect(await onRow('client', `update ${table} set topic = '${STAFF}'`, own)).toBe(DENIED);
    expect(await onRow('client', `update ${table} set payload = '{}'`, own)).toBe(1);

    const staff = newId();
    expect(await insert('admin', table, staff, STAFF)).toBe(1);
    for (const set of [
      `payload = '{"runId":"other"}'`,
      `topic = 'job.wall.own'`,
      'available_at = now()',
      'processed_at = now()',
      'attempts = 1',
      `attempts = 10, payload = '{}'`,
    ]) {
      expect(await onRow('client', `update ${table} set ${set}`, staff), set).toBe(DENIED);
    }
    expect(await onRow('client', `delete from ${table}`, staff)).toBe(DENIED);

    // Finished, it cannot be opened again.
    expect(await onRow('admin', `update ${table} set processed_at = now()`, staff)).toBe(1);
    expect(await onRow('client', `update ${table} set processed_at = null`, staff)).toBe(DENIED);
    expect(await rowOf(staff)).toEqual({ topic: STAFF, attempts: 0, open: false });
  });

  it('lets the worker end a dead staff job for good and staff start it again', async () => {
    const id = newId();
    expect(await insert('admin', table, id, STAFF)).toBe(1);
    // `consumeDead` runs in the worker, as the client role.
    await failEvent(getTenantDb(t.tenantId, 'client'), id);
    expect(await rowOf(id)).toEqual({ topic: STAFF, attempts: 10, open: true });
    expect(await onRow('client', `update ${table} set attempts = 0`, id)).toBe(DENIED);
    // `jobs.retry` of the staff API.
    const again = change((tx) => updateOutboxRow(tx, id, { attempts: 0, availableAt: 'now' }));
    expect(await commitChange(getTenantDb(t.tenantId, 'admin'), again)).toBe(true);
    expect(await rowOf(id)).toEqual({ topic: STAFF, attempts: 0, open: true });
    await rebuildPointers({ tenantId: t.tenantId, role: 'admin', topics: 'staff' });
    expect(await pointersOf(id)).toContainEqual({ topic: STAFF });
  });
});

it('staff code queues a staff job through the write path; the client role is refused there', async () => {
  const id = await written('admin', STAFF);
  expect(await rowOf(id)).toEqual({ topic: STAFF, attempts: 0, open: true });
  expect(await pointersOf(id)).toEqual([{ topic: STAFF }]);
  await expect(written('client', STAFF)).rejects.toMatchObject({ code: DENIED });
});

it('the daily sweep of the client role still removes old staff rows that ended, and only those', async () => {
  const [done, failed, open] = [newId(), newId(), newId()];
  for (const id of [done, failed, open]) await insert('admin', 'tenant.outbox', id, STAFF, true);
  await onRow('admin', 'update tenant.outbox set processed_at = now()', done);
  await onRow('admin', 'update tenant.outbox set attempts = 10', failed);
  const sweep = change((tx) => sweepOldLogs(tx, { limit: 1000 }));
  await commitChange(getTenantDb(t.tenantId, 'client'), sweep);
  expect([await rowOf(done), await rowOf(failed)]).toEqual([null, null]);
  expect(await rowOf(open)).toEqual({ topic: STAFF, attempts: 0, open: true });
});

it('every part of the dated outbox has the three triggers', async () => {
  const parts = await withConn('migrator', t.target, (c) =>
    c.query<{ part: string; n: number }>(
      `select i.inhrelid::regclass::text as part,
              (select count(*)::int from pg_trigger g where g.tgrelid = i.inhrelid
                 and g.tgname like 'outbox_staff_topics_%' and g.tgenabled = 'O') as n
         from pg_inherits i where i.inhparent = 'tenant.outbox_v2'::regclass`,
    ),
  );
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.filter((p) => p.n !== 3)).toEqual([]);
});
