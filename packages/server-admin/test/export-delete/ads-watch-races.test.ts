// A tenant is deleted while the platform's job looks at its closed account, or while that account is
// closed (TADMS05c, platform migration 4126): the real `deleteTenant` on one connection and the
// function, as erp_client, on another, each of the two first. Both always end, no place keeps the
// tenant, and the account goes on being watched. Nothing sleeps: each side is seen waiting, or
// over, before the other goes on. At tiktok, where no other file asks for the account that is next.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

const RUN = newId().slice(-12);
const T0 = '2027-02-01T10:00:00.000Z';
const NOW = '2027-03-01T10:00:00.000Z';
/** Closed longer than any account of another file, so `ads_watch_next` answers it first. */
const LONG_AGO = '2000-01-01T00:00:00.000Z';
const sql: Query = (text, params = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

// After each test: the account that was closed first must be the one of the test.
afterEach(async () => {
  await sql(`delete from platform.ads_tasks where subject like '%-' || $1`, [RUN]);
  await sql(`delete from platform.ads_slots where external_id like '%-' || $1`, [RUN]);
});

interface Place {
  tenantId: string;
  slotId: string;
  id: string;
  /** A place of the same tenant whose id comes before. */
  lower: string;
}
async function tenantWithPlaces(closedAt: string | null): Promise<Place> {
  const key = newId().replaceAll('-', '').slice(-12);
  const { tenantId } = await seedTenant({
    subdomain: `xw${key}`,
    plan: 'standard',
    users: [`xw${key}@example.test`],
  });
  const p = {
    tenantId,
    slotId: newId(),
    id: `${key}-${RUN}`,
    lower: `00000000-0000-7000-8000-${key}`,
  };
  await sql(
    `insert into platform.ads_slots
       (id, platform, tenant_id, state, asked_at, seen_at, taken_at, external_id, closed_at)
     values ($1::uuid, 'tiktok', $3::uuid, 'used', $4, $4, $4, $5, $6::text::timestamptz),
            ($2::uuid, 'google', $3::uuid, 'held', $4, $4, $4, null, null)`,
    [p.slotId, p.lower, tenantId, T0, p.id, closedAt],
  );
  return p;
}

const pidOf = async (query: Query): Promise<number> =>
  Number((await query('select pg_backend_pid() as pid'))[0]?.pid);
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

interface Case {
  closedAt: string | null;
  call: (query: Query, p: Place) => Promise<Record<string, unknown>[]>;
  /** Its answer when it comes first, and when the deletion has the place already. */
  first: (p: Place) => unknown;
  last: unknown;
  /** Spending and tasks (`tenant_id`, `count`) that are left when the deletion was first. */
  left: { spent: number; tasks: unknown[] };
}
const CASES: Record<string, Case> = {
  ads_watch_note: {
    closedAt: LONG_AGO,
    call: (q, p) =>
      q(
        `select platform_api.ads_watch_note($1::uuid, $2::timestamptz, true, '{"2027-03-01": 100}', 0,
           true, null, false, false, null, null, null)::text as a`,
        [p.slotId, NOW],
      ),
    first: () => '',
    last: '',
    left: { spent: 100, tasks: [{ tenant_id: null, count: 1 }] },
  },
  ads_watch_next: {
    closedAt: LONG_AGO,
    // Held by the deletion it is passed over; an account of another file is not leased for good.
    call: (q) =>
      q(
        `select (select w.external_id from platform_api.ads_watch_next('tiktok', $1::timestamptz) w
                  where w.closed_at = $2::timestamptz) as a`,
        [NOW, LONG_AGO],
      ),
    first: (p) => p.id,
    last: null,
    left: { spent: 0, tasks: [] },
  },
  ads_slot_closed: {
    closedAt: null,
    call: (q, p) =>
      q(`select platform_api.ads_slot_closed('tiktok', $1::uuid, $2, $3::timestamptz) as a`, [
        p.tenantId,
        p.id,
        NOW,
      ]),
    first: () => true,
    last: false,
    left: { spent: 0, tasks: [] },
  },
};

async function expectGone(p: Place, left: Case['left']): Promise<void> {
  expect(
    await sql(
      `select 1 as one from platform.ads_slots where tenant_id = $1::uuid
       union all select 1 from platform.ads_tasks where tenant_id = $1::uuid
       union all select 1 from platform.tenants where id = $1::uuid`,
      [p.tenantId],
    ),
  ).toEqual([]);
  expect(
    await sql(
      `select s.state, s.closed_at is not null as closed, s.ended_at, s.new_minor::int as spent
         from platform.ads_slots s join platform.ads_slots_watched w on w.slot_id = s.id
        where s.external_id = $1`,
      [p.id],
    ),
  ).toEqual([{ state: 'used', closed: true, ended_at: null, spent: left.spent }]);
  expect(
    await sql('select tenant_id, count from platform.ads_tasks where subject = $1', [p.id]),
  ).toEqual(left.tasks);
}

describe.each(Object.entries(CASES))('%s and the deletion of its tenant', (_name, c) => {
  it('the function first: the deletion waits for it and removes what it wrote of the tenant', async () => {
    const p = await tenantWithPlaces(c.closedAt);
    await withConn('client', 'platform', async (conn) => {
      const pid = await pidOf(conn.query);
      await conn.query('begin');
      expect((await c.call(conn.query, p))[0]?.a).toBe(c.first(p));
      const deletion = deleteTenant(p.tenantId).then(
        () => 'deleted',
        (e: Error) => e,
      );
      await expect.poll(() => waitingFor(pid)).toBeGreaterThan(0);
      await conn.query('commit');
      expect(await deletion).toBe('deleted');
    });
    await expectGone(p, { spent: c.left.spent, tasks: [] });
  });

  // Two places at which the deletion is stopped: with the tenant's row but not yet the account's
  // place, and with both.
  it.each(['row', 'places'])(
    'the deletion first, with the tenant’s %s in its hands: none deadlocks',
    async (where) => {
      const p = await tenantWithPlaces(c.closedAt);
      const run = newId();
      await sql(
        `insert into platform.tenant_restore_runs (id, tenant_id, at, dry_run, reason, requested_by, via, state)
         values ($1::uuid, $2::uuid, $3, true, 'watch race', $4::uuid, 'api', 'done')`,
        [run, p.tenantId, T0, newId()],
      );
      const [table, held] = where === 'row' ? ['ads_slots', p.lower] : ['tenant_restore_runs', run];
      await withConn('migrator', 'platform', (blocker) =>
        withConn('client', 'platform', async (conn) => {
          const [holder, pid] = [await pidOf(blocker.query), await pidOf(conn.query)];
          await blocker.query('begin');
          await blocker.query(
            `select 1 as one from platform.${table} where id = $1::uuid for update`,
            [held],
          );
          const deletion = deleteTenant(p.tenantId).then(
            () => 'deleted',
            (e: Error) => e,
          );
          await expect.poll(() => waitingFor(holder)).toBe(1);
          let over = false;
          await conn.query('begin');
          const call = c
            .call(conn.query, p)
            .then(
              async (rows) => {
                // What it was given of another file goes back; its own work stays.
                await conn.query(rows[0]?.a === null ? 'rollback' : 'commit');
                return rows[0]?.a;
              },
              (e: Error) => e,
            )
            .finally(() => {
              over = true;
            });
          await expect.poll(async () => over || (await isWaiting(pid))).toBe(true);
          await blocker.query('commit');
          expect(await deletion).toBe('deleted');
          // One that locks only the place gets it before the deletion does.
          expect(await call).toBe(where === 'row' ? c.first(p) : c.last);
        }),
      );
      await expectGone(p, c.left);
    },
  );
});
