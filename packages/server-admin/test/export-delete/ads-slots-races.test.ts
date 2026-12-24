// A tenant is deleted while a function of its places at the advertising platforms runs (TADMS04,
// platform migration 4121): the real `deleteTenant` on one connection and the function, as
// erp_client, on another, each of the two first. Both always end, no place keeps the tenant, and
// an account id that is known stays blocked. Nothing sleeps: each side is seen waiting before the
// other goes on.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

const RUN = newId().slice(-12);
const T0 = '2027-02-01T10:00:00.000Z';
const NOW = '2027-03-01T10:00:00.000Z';
const sql: Query = (text, params = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

// A slot with an account id is never deleted, and the test database lives on.
afterAll(async () => {
  await sql(`delete from platform.ads_slots where external_id like '%-' || $1`, [RUN]);
});

/** A tenant with a held place at google and an account at meta. */
async function tenantWithPlaces(): Promise<{ tenantId: string; id: string; fresh: string }> {
  const key = newId().replaceAll('-', '').slice(-12);
  const { tenantId } = await seedTenant({
    subdomain: `xr${key}`,
    plan: 'standard',
    users: [`xr${key}@example.test`],
  });
  const id = `${key}-${RUN}`;
  await sql(
    `insert into platform.ads_slots
       (id, platform, tenant_id, state, asked_at, seen_at, taken_at, external_id)
     values ($1::uuid, 'google', $3::uuid, 'held', $4, $4, $4, null),
            ($2::uuid, 'meta', $3::uuid, 'used', $4, $4, $4, $5)`,
    [newId(), newId(), tenantId, T0, id],
  );
  return { tenantId, id, fresh: `new${id}` };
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

type Places = Awaited<ReturnType<typeof tenantWithPlaces>>;
interface Case {
  call: (query: Query, p: Places) => Promise<Record<string, unknown>[]>;
  /** The answer and the state of the known ids when the function comes first. */
  first: [unknown, (p: Places) => Record<string, string>];
  /** The same when the deletion comes first; an Error is what the function raises. */
  last: [unknown, (p: Places) => Record<string, string>];
}
const accountStays = (p: Places) => ({ [p.id]: 'used' });
const CASES: Record<string, Case> = {
  ads_slot_take: {
    // By hand, so that it writes the held row.
    call: (q, p) =>
      q(`select platform_api.ads_slot_take('google', $1::uuid, true, $2::timestamptz) as a`, [
        p.tenantId,
        NOW,
      ]),
    first: ['taken', accountStays],
    last: [new Error('TENANT_NOT_FOUND'), accountStays],
  },
  ads_slot_used: {
    call: (q, p) =>
      q(
        `select platform_api.ads_slot_used('google', $1::uuid, $2, null, null, null,
           $3::timestamptz) as a`,
        [p.tenantId, p.fresh, NOW],
      ),
    first: [true, (p) => ({ [p.id]: 'used', [p.fresh]: 'used' })],
    last: [false, accountStays],
  },
  ads_slot_free: {
    call: (q, p) =>
      q(`select platform_api.ads_slot_free('meta', $1::uuid, $2::timestamptz)::text as a`, [
        p.tenantId,
        NOW,
      ]),
    first: ['', (p) => ({ [p.id]: 'freed' })],
    last: ['', accountStays],
  },
  ads_slot_extra: {
    call: (q, p) =>
      q(`select platform_api.ads_slot_extra('meta', $1, null, null, null, $2::timestamptz) as a`, [
        p.id,
        NOW,
      ]),
    first: [false, accountStays],
    last: [false, accountStays],
  },
};

/** What is left: no row names the tenant; the state of each known id, all closed. */
async function expectGone(p: Places, states: Record<string, string>): Promise<void> {
  expect(
    await sql(
      `select 1 as one from platform.ads_slots where tenant_id = $1::uuid
       union all select 1 from platform.tenants where id = $1::uuid`,
      [p.tenantId],
    ),
  ).toEqual([]);
  const rows = await sql(
    `select external_id, state, tenant_id, closed_at is not null as closed
       from platform.ads_slots where external_id = any($1::text[]) order by external_id`,
    [[p.id, p.fresh]],
  );
  expect(rows).toEqual(
    Object.entries(states)
      .sort(([x], [y]) => (x < y ? -1 : 1))
      .map(([external_id, state]) => ({ external_id, state, tenant_id: null, closed: true })),
  );
}

describe.each(Object.entries(CASES))('%s and the deletion of its tenant', (_name, c) => {
  it('the function first: the deletion waits for it and removes what it wrote', async () => {
    const p = await tenantWithPlaces();
    const [answer, states] = c.first;
    await withConn('client', 'platform', async (conn) => {
      const pid = await pidOf(conn.query);
      await conn.query('begin');
      expect((await c.call(conn.query, p))[0]?.a).toBe(answer);
      let ended = false;
      const deletion = deleteTenant(p.tenantId).finally(() => {
        ended = true;
      });
      // A function that wrote nothing holds nobody up.
      await expect.poll(async () => ended || (await waitingFor(pid)) > 0).toBe(true);
      await conn.query('commit');
      await deletion;
    });
    await expectGone(p, states(p));
  });

  it('the deletion first, its last row still to come: the function waits for it and finds no tenant', async () => {
    const p = await tenantWithPlaces();
    const [answer, states] = c.last;
    // A finished restore run that somebody holds stops the deletion after the places and before
    // the tenant's own row.
    const restoreRun = newId();
    await sql(
      `insert into platform.tenant_restore_runs (id, tenant_id, at, dry_run, reason, requested_by, via, state)
       values ($1::uuid, $2::uuid, $3, true, 'slots race', $4::uuid, 'api', 'done')`,
      [restoreRun, p.tenantId, T0, newId()],
    );
    await withConn('migrator', 'platform', (blocker) =>
      withConn('client', 'platform', async (conn) => {
        const [holder, pid] = [await pidOf(blocker.query), await pidOf(conn.query)];
        await blocker.query('begin');
        await blocker.query(
          'select 1 as one from platform.tenant_restore_runs where id = $1::uuid for update',
          [restoreRun],
        );
        const deletion = deleteTenant(p.tenantId).then(
          () => 'deleted',
          (e: Error) => e,
        );
        await expect.poll(() => waitingFor(holder)).toBe(1);
        const call = c.call(conn.query, p).then(
          (rows) => rows[0]?.a,
          (e: Error) => e,
        );
        await expect.poll(() => isWaiting(pid)).toBe(true);
        await blocker.query('commit');
        expect(await deletion).toBe('deleted');
        const got = await call;
        if (answer instanceof Error) expect(got).toMatchObject({ message: answer.message });
        else expect(got).toBe(answer);
      }),
    );
    await expectGone(p, states(p));
  });
});

it('the deletion locks the places in the order of their ids', async () => {
  const { tenantId, id } = await tenantWithPlaces();
  // Ids against the order in which the rows were written, which is the order of a plain update.
  const low = `00000000-0000-7000-8000-${newId().slice(-12)}`;
  await sql(
    `insert into platform.ads_slots
       (id, platform, tenant_id, state, asked_at, taken_at, freed_at, closed_at, external_id)
     values ($1::uuid, 'google', $2::uuid, 'freed', $3, $3, $3, $3, $4)`,
    [low, tenantId, T0, `low${id}`],
  );
  await withConn('migrator', 'platform', async (blocker) => {
    const holder = await pidOf(blocker.query);
    await blocker.query('begin');
    await blocker.query('select 1 as one from platform.ads_slots where id = $1::uuid for update', [
      low,
    ]);
    const deletion = deleteTenant(tenantId);
    await expect.poll(() => waitingFor(holder)).toBe(1);
    const free = await sql(
      'select id from platform.ads_slots where tenant_id = $1::uuid for update skip locked',
      [tenantId],
    );
    await blocker.query('commit');
    await deletion;
    expect(free).toHaveLength(2);
  });
});
