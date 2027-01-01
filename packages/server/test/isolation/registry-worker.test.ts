// K1, what the worker's functions tell (track TS6C; docs/THREAT_MODEL.md, rows CF-TS6C-<n>): the
// functions of `platform_api` a worker follows the tenant databases with, called as the app roles.
// A case is named `s6c-<n>:`; later steps of the track add theirs here.
//
// The last two (TS6CS13) run the product's worker and drain pass against databases of their own
// (packages/jobs/test/fixtures/registry-databases.ts): a platform with the tenant database `main`,
// and the tenant database `y`, which every address reaches through a server that counts connections.
import './faults.ts';
import {
  commitChange,
  getTenantDb,
  type OutboxEvent,
  platformApi,
  type SqlRunner,
  setDbRole,
  withoutTouch,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import {
  type DrainOptions,
  defineJob,
  defineSchedule,
  drainOnce,
  jobEvent,
  type StartWorkerOptions,
  startWorker,
  type WorkerHandle,
} from '@erp/jobs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { endTenantPools } from '../../../db/src/tenant-db.ts';
import { resetTouches } from '../../../db/src/touch.ts';
import { superuserOnPlatform } from '../../../db/test/superuser.ts';
import {
  type Counter,
  createRegistryDatabases,
  type RegistryDatabases,
  Y,
} from '../../../jobs/test/fixtures/registry-databases.ts';

const run = newId().replaceAll('-', '').slice(-12);

describe('s6c-1: database_tenants names the active tenants of one database', () => {
  const tenants: TestTenant[] = [];
  let a: TestTenant;
  let closed: TestTenant;
  let b: TestTenant;

  beforeAll(async () => {
    a = await createTestTenant();
    closed = await createTestTenant({ status: 'closed' });
    b = await createTestTenant();
    tenants.push(a, closed, b);
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  it.each(['client', 'admin'] as const)(
    's6c-1: erp_%s gets the active tenants of `main`, no closed one, and none for an unknown id',
    async (role) => {
      const api = platformApi(role);
      // From this file's first tenant on: the pages up to its last one.
      const found: string[] = [];
      const first = [a, closed, b].map((t) => t.tenantId).sort()[0] as string;
      let after: string | null = `${first.slice(0, 24)}000000000000`;
      while (!found.includes(b.tenantId)) {
        const page: string[] = await api.database_tenants('main', after, 100);
        if (page.length === 0) break;
        found.push(...page);
        after = page.at(-1) ?? null;
      }
      expect(found).toContain(a.tenantId);
      expect(found).toContain(b.tenantId);
      expect(found).not.toContain(closed.tenantId);
      for (const unknown of [`none${run}`, '', '%', 'MAIN', "main' or '1'='1"]) {
        expect(await api.database_tenants(unknown, null, 1000), unknown).toEqual([]);
      }
      expect(await api.database_tenants(null as unknown as string, null, 1000)).toEqual([]);
    },
  );

  it('s6c-1: with two databases, each app role gets the active tenants of the one it names; erp_dispatch cannot call it', async () => {
    // Rolled back: an active tenant of a database this run does not have would fail the files that
    // walk every tenant.
    await superuserOnPlatform(async (c: SqlRunner) => {
      const [one, two] = [`one${run}`, `two${run}`];
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [one]);
      const ids: Record<string, string[]> = {};
      for (const database of [one, two]) {
        await c.query(
          `insert into platform.databases (id, region, note) values ($1, 'eu', 'test')`,
          [database],
        );
        ids[database] = [];
        for (const status of ['active', 'closed', 'active']) {
          const id = newId();
          await c.query(
            `insert into platform.tenants
               (id, name, subdomain, status, region, database_id, plan_key, closed_at)
             values ($1::uuid, 's6c', $2, $3, 'eu', $4, $5,
                     case when $3 = 'closed' then now() end)`,
            [id, `t${id.replaceAll('-', '').slice(-14)}`, status, database, one],
          );
          if (status === 'active') ids[database].push(id);
        }
        ids[database].sort();
      }
      const text = 'select id::text from platform_api.database_tenants($1, null, 1000) as id';
      for (const role of ['erp_client', 'erp_admin']) {
        await c.query(`set local role ${role}`);
        for (const database of [one, two]) {
          const rows = await c.query(text, [database]);
          expect(
            rows.map((r) => String(r.id)),
            `${role} ${database}`,
          ).toEqual(ids[database]);
        }
        expect(await c.query(text, [`none${run}`])).toEqual([]);
        await c.query('reset role');
      }

      // erp_dispatch lacks the schema and the function: with the schema given, still refused.
      const refused = async (): Promise<string> => {
        await c.query('savepoint dispatch');
        await c.query('set local role erp_dispatch');
        const code = await c.query(text, [one]).then(
          () => 'ok',
          (e: { code?: string }) => String(e.code),
        );
        await c.query('rollback to savepoint dispatch');
        return code;
      };
      expect(await refused()).toBe('42501');
      await c.query('grant usage on schema platform_api to erp_dispatch');
      expect(await refused()).toBe('42501');
    });
    // The product's own path refuses the role before any connection.
    await expect(
      (async () => platformApi('dispatch').database_tenants('main', null, 1))(),
    ).rejects.toThrow();
  });
});

describe('s6c-2: database_touch notes the use of a dedicated database, and nothing else', () => {
  it('s6c-2: as erp_client and erp_admin no row changes on a shared, a restore and an unknown id; on a dedicated one `touched_at` and nothing else; erp_dispatch cannot call it', async () => {
    // Rolled back: no other file sees these rows.
    await superuserOnPlatform(async (c: SqlRunner) => {
      // One snapshot for the whole case: it compares every row of the table, and other files commit theirs meanwhile.
      await c.query('set transaction isolation level repeatable read');
      const ids = { shared: `s${run}`, restore: `r${run}`, dedicated: `d${run}`, other: `o${run}` };
      for (const [name, id] of Object.entries(ids)) {
        await c.query(
          `insert into platform.databases (id, region, note, kind, touched_at, updated_at)
           values ($1, 'eu', 'test', $2, $3::timestamptz, '2026-01-01T00:00:00Z')`,
          // The dedicated ones start apart: one never touched, one with an old time.
          [
            id,
            name === 'other' ? 'dedicated' : name,
            name === 'dedicated' ? null : '2026-01-02T00:00:00Z',
          ],
        );
      }
      const table = async (): Promise<Map<string, Record<string, unknown>>> => {
        const rows = await c.query<{ id: string; row: Record<string, unknown> }>(
          'select id, to_jsonb(d) as row from platform.databases d',
        );
        return new Map(rows.map((r) => [r.id, r.row]));
      };
      const text = 'select platform_api.database_touch($1)';
      const touchAs = async (role: string, id: string | null): Promise<void> => {
        await c.query(`set local role ${role}`);
        const rows = await c.query(text, [id]);
        await c.query('reset role');
        // `void`: the answer tells nothing of the row.
        expect(rows.map((r) => String(r.database_touch ?? ''))).toEqual(['']);
      };
      const [stamp] = await c.query<{ now: string }>('select to_jsonb(now()) as now');
      for (const role of ['erp_client', 'erp_admin']) {
        await c.query('savepoint role');
        const before = await table();
        for (const id of [ids.shared, ids.restore, `none${run}`, '', '%', 'main', null]) {
          await touchAs(role, id);
        }
        expect(await table(), role).toEqual(before);

        await touchAs(role, ids.dedicated);
        const after = await table();
        const row = before.get(ids.dedicated);
        expect(after.get(ids.dedicated), role).toEqual({ ...row, touched_at: stamp?.now });
        after.delete(ids.dedicated);
        before.delete(ids.dedicated);
        expect(after, role).toEqual(before);
        await c.query('rollback to savepoint role');
      }

      // erp_dispatch lacks the schema and the function: with the schema given, still refused.
      const refused = async (): Promise<string> => {
        await c.query('savepoint dispatch');
        await c.query('set local role erp_dispatch');
        const code = await c.query(text, [ids.dedicated]).then(
          () => 'ok',
          (e: { code?: string }) => String(e.code),
        );
        await c.query('rollback to savepoint dispatch');
        return code;
      };
      expect(await refused()).toBe('42501');
      await c.query('grant usage on schema platform_api to erp_dispatch');
      expect(await refused()).toBe('42501');
    });
    await expect((async () => platformApi('dispatch').database_touch('main'))()).rejects.toThrow();
  });

  it('s6c-2: through platformApi both app roles may call it; `main` keeps its row', async () => {
    const read = async () =>
      (await platformApi('client').databases_list()).find((d) => d.id === 'main');
    const before = await read();
    for (const role of ['client', 'admin'] as const) {
      expect(await platformApi(role).database_touch('main')).toBeUndefined();
      expect(await platformApi(role).database_touch(`none${run}`)).toBeUndefined();
    }
    expect(await read()).toEqual(before);
  });
});

describe('s6c-3: dispatch_endpoint answers the sealed `dispatch` credential, and no other', () => {
  const ROLES = ['client', 'admin', 'migrator', 'backup', 'dispatch'];

  it('s6c-3: through platformApi both app roles get the dispatch row only, nothing for a restore database or an unknown id; the role dispatch is refused', async () => {
    // Retired rows, as in client-functions.test.ts: they take no tenant and no list names them.
    const [db, copy, bare] = [`e${run}`, `f${run}`, `g${run}`];
    const sealed = (id: string, role: string): string => `v1.k1.${id}.${role}`;
    await withConn('migrator', 'platform', async (c) => {
      for (const [id, kind, roles] of [
        [db, 'shared', ROLES],
        [copy, 'restore', ROLES],
        [bare, 'dedicated', ROLES.filter((r) => r !== 'dispatch')],
      ] as const) {
        await c.query(
          `insert into platform.databases (id, region, note, kind, state, accepts_new)
           values ($1, 'eu', 'test', $2, 'retired', false)`,
          [id, kind],
        );
        for (const role of roles) {
          await c.query(
            `insert into platform.database_credentials (database_id, role, sealed, key_id)
             values ($1, $2, $3, 'k1')`,
            [id, role, sealed(id, role)],
          );
        }
      }
    });
    try {
      for (const role of ['client', 'admin'] as const) {
        const api = platformApi(role);
        expect(await api.dispatch_endpoint(db), role).toBe(sealed(db, 'dispatch'));
        const others = [copy, bare, `none${run}`, '', '%', db.toUpperCase(), `${db}:admin`];
        for (const id of [...others, `${db}' or '1'='1`, null as unknown as string]) {
          expect(await api.dispatch_endpoint(id), `${role} ${id}`).toBeNull();
        }
        // The other door still answers the role's own row, and never this one.
        expect(await api.database_endpoint(db), role).toBe(sealed(db, role));
      }
      await expect((async () => platformApi('dispatch').dispatch_endpoint(db))()).rejects.toThrow();
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        const ids = [db, copy, bare];
        await c.query('delete from platform.database_credentials where database_id = any($1)', [
          ids,
        ]);
        await c.query('delete from platform.databases where id = any($1)', [ids]);
      });
    }
  });

  it("s6c-3: erp_dispatch and PUBLIC can run none of the registry's functions, also with the schema given", async () => {
    // Rolled back: the grants and the role of this case are seen by nobody else.
    await superuserOnPlatform(async (c: SqlRunner) => {
      const nobody = `s6c_${run}`;
      await c.query(`create role ${nobody}`);
      const code = async (role: string, text: string): Promise<string> => {
        await c.query('savepoint call');
        await c.query(`set local role ${role}`);
        const said = await c.query(text).then(
          () => 'ok',
          (e: { code?: string }) => String(e.code),
        );
        await c.query('rollback to savepoint call');
        return said;
      };
      const calls = [
        'select * from platform_api.databases_list()',
        "select platform_api.database_endpoint('main')",
        "select platform_api.database_touch('main')",
        "select platform_api.dispatch_endpoint('main')",
      ];
      for (const text of calls) expect(await code('erp_dispatch', text), text).toBe('42501');
      await c.query(`grant usage on schema platform_api to erp_dispatch, ${nobody}`);
      for (const text of calls) {
        for (const role of ['erp_dispatch', nobody]) {
          expect(await code(role, text), `${role}: ${text}`).toBe('42501');
        }
        expect(await code('erp_client', text), text).toBe('ok');
      }
    });
  });
});

describe('the worker and the drain pass over the registry', () => {
  const MINUTE = 60_000;
  const JOB = 's6ctest.run';
  const TICK = 's6ctest.tick';
  let at: RegistryDatabases;
  let toY: Counter;
  let a: TestTenant;
  let clock = 0;
  /** Every run of a job: what it was asked to do, for whom, and where it really was. */
  const runs: { tag: string; tenant: string; seesTenant: string; database: string }[] = [];
  const lines: string[] = [];
  const workers: WorkerHandle[] = [];

  const ran = (tag: string) => runs.filter((r) => r.tag === tag);
  const wrote = (event: string) =>
    lines.filter((l) => l.startsWith(`${event} `) && l.includes(`"databaseId":"${Y}"`)).length;
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const until = async (what: string, probe: () => boolean | Promise<boolean>): Promise<void> => {
    const end = performance.now() + 4_000;
    while (!(await probe())) {
      if (performance.now() > end) throw new Error(`${what}: not in time\n${lines.join('\n')}`);
      await pause(10);
    }
  };
  /** The two sides as their processes run them; `clock` is the time idling is counted by. */
  const side = (staff: boolean) =>
    ({
      role: staff ? 'admin' : 'client',
      kind: staff ? 'staff' : 'worker',
      queues: staff ? ['staff'] : ['interactive', 'automation'],
      dispatch: !staff,
    }) as const;
  /** The databases of this file have no generated table for the sample type of `pnpm test:moved`. */
  const own = { placement: 'shared' } as const;
  const start = async (staff = false, options: Partial<StartWorkerOptions> = {}) => {
    const worker = await startWorker({
      ...side(staff),
      build: null,
      stopGraceMs: 1_000,
      refreshMs: 30,
      reopenMs: 40,
      touchPollMs: 20,
      dispatchEveryMs: 50,
      scheduleEveryMs: 50,
      now: () => clock,
      ...options,
    });
    workers.push(worker);
    return worker;
  };
  const drain = (staff = false, options: Partial<DrainOptions> = {}) =>
    drainOnce({ ...side(staff), budgetMs: 10_000, workerIds: [], ...options });
  /** A write of the tenant as the API commits it, with one job per tag. */
  const write = (tenant: TestTenant, tags: readonly string[]) =>
    commitChange(getTenantDb(tenant.tenantId), {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 's6ctest.queue',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: (): OutboxEvent[] => tags.map((tag) => jobEvent(JOB, { tag })),
    });

  beforeAll(async () => {
    at = await createRegistryDatabases('erp_ts6c_isolation_');
    toY = await at.counter();
    await withConn('migrator', 'platform', async (c) => {
      await c.query(`insert into platform.plans (key, name) values ('s6ctest', 's6ctest')`);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(`insert into platform.plan_features values ('s6ctest', 'core')`);
    });
    a = await createTestTenant({ ...own, planKey: 's6ctest' });
    const job = defineJob({
      name: JOB,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        const { tag } = (ctx.event?.payload ?? {}) as { tag?: string };
        const [row] = await ctx.db.read((tx) =>
          tx.query<{ tenant: string; database: string }>(
            `select current_setting('app.tenant_id') as tenant, current_database()::text as database`,
          ),
        );
        runs.push({
          tag: tag ?? 'scheduled',
          tenant: ctx.tenantId,
          seesTenant: String(row?.tenant),
          database: String(row?.database),
        });
      },
    });
    defineSchedule({ name: TICK, job, everySeconds: 7_200, mayWait: true });
  }, 60_000);

  beforeEach(() => {
    clock = Date.now();
    runs.length = 0;
    lines.length = 0;
    resetRegistryCaches();
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
      });
    }
  });

  afterEach(async () => {
    await Promise.all(workers.splice(0).map((w) => w.stop()));
    setDbRole('client');
    resetTouches();
    vi.restoreAllMocks();
    expect(lines.join('\n')).not.toMatch(/postgres(ql)?:\/\//);
  });

  afterAll(async () => {
    await endTenantPools();
    await at?.drop();
    resetRegistryCaches();
  }, 30_000);

  it('s6c-5: no worker, staff worker or drain pass connects to a `restore` database, though a variable names it, a sealed credential exists and its due pointers wait', async () => {
    // The copy holds what A had to do when it was made: running it would do it a second time.
    await write(a, ['once']);
    const pointers = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ due: unknown }>('select to_jsonb(d) as due from jobs.due d where tenant_id = $1', [
        a.tenantId,
      ]),
    );
    expect(pointers).toHaveLength(1);
    const literal = JSON.stringify(pointers[0]?.due).replaceAll("'", "''");
    at.psql(
      `insert into jobs.due overriding system value select * from jsonb_populate_record(null::jobs.due, '${literal}')`,
      at.names.y,
    );
    const waiting = () =>
      at.inY<{ due: unknown }>('select to_jsonb(d) as due from jobs.due d order by 1');
    const before = await waiting();
    expect(before).toEqual(pointers);

    await at.register(Y, { kind: 'restore', through: toY });
    at.nameInEnvironment(Y, toY);
    try {
      // The pass and the worker of each side, with the list the platform gives.
      for (const staff of [false, true]) {
        setDbRole(staff ? 'admin' : 'client');
        resetRegistryCaches();
        await drain(staff);
        const worker = await start(staff);
        // Longer than two looks at the list and two openings.
        await pause(150);
        await worker.stop();
        expect(toY.opened(), staff ? 'staff' : 'client').toBe(0);
      }
      // Without a list only the variable speaks for it, and that is not enough.
      setDbRole('client');
      resetRegistryCaches();
      await at.withoutList(async () => {
        await drain();
        const worker = await start();
        await pause(150);
        await worker.stop();
      });
      expect(toY.opened()).toBe(0);
      // A's work ran once, where A is; the pointer in the copy is as it was.
      expect(ran('once')).toEqual([
        { tag: 'once', tenant: a.tenantId, seesTenant: a.tenantId, database: at.names.main },
      ]);
      expect(await waiting()).toEqual(before);

      // The server does count, and the address is right: as a shared database it is served.
      await at.register(Y, { kind: 'shared', through: toY });
      resetRegistryCaches();
      await drain();
      expect(toY.opened()).toBeGreaterThan(0);
      expect(await waiting()).not.toEqual(before);
    } finally {
      at.nameInEnvironment(Y, null);
      await at.inY('delete from jobs.due; delete from jobs.schedules; delete from pgboss.job');
      await at.forget(Y);
    }
  });

  it("s6c-6: pointers written while B's own database slept run once each, as B, in B's database; A's run meanwhile; a schedule of B's database queues nothing for A", async () => {
    await at.register(Y, { kind: 'dedicated', through: toY });
    const b = await createTestTenant({ ...own, planKey: 's6ctest', database: Y });
    await platformApi().job_cursor_set('jobs.sleep', JSON.stringify({ all: 'on', off: [] }));
    await start();
    await until('y is open', () => wrote('worker.database_opened') === 1);
    // Its schedule is claimed at the opening, and what that sent has run.
    await until('the first schedule of y', () =>
      ran('scheduled').some((r) => r.tenant === b.tenantId),
    );
    // The same schedule in `main` may be due as well: A's run of it is no part of the case.
    const busy = `select 1 from pgboss.job where state in ('created', 'active')`;
    await until('main is quiet', async () => {
      return (await withConn('dispatch', 'tenant', (c) => c.query(busy))).length === 0;
    });
    clock += 11 * MINUTE;
    await until('y sleeps', () => wrote('db.sleep') === 1 && wrote('worker.database_closed') === 1);
    await endTenantPools();
    runs.length = 0;

    // Three writes of B whose touch was lost, and A's work beside them.
    const quiet = toY.opened();
    const direct = async (tag: string) => withoutTouch(Y, () => write(b, [tag]));
    for (const tag of ['b1', 'b2', 'b3']) await direct(tag);
    await endTenantPools();
    const written = toY.opened();
    expect(written).toBeGreaterThan(quiet);
    await write(a, ['a1', 'a2']);
    await until("A's jobs run", () => ran('a1').length + ran('a2').length === 2);
    // Several looks later B's database has still seen nobody, and B's work waits there.
    await pause(150);
    expect([toY.opened(), toY.live(), wrote('db.wake')]).toEqual([written, 0, 0]);
    expect(runs.map((r) => r.tag).sort()).toEqual(['a1', 'a2']);

    // The schedule of B's database is due when it wakes, by one more write that is noted.
    await at.inY(`update jobs.schedules set next_run_at = now() - interval '1 minute'`);
    await write(b, ['b4']);
    const all = ['a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'scheduled'];
    await until('it wakes and all of it runs', () => runs.length >= all.length);
    // Time for a second run of anything, and for a job of the schedule that should not be there.
    await pause(300);
    expect(wrote('db.wake')).toBe(1);
    expect(runs.map((r) => r.tag).sort()).toEqual(all);
    for (const { tag, ...where } of runs) {
      const [tenant, database] = tag.startsWith('a')
        ? [a.tenantId, at.names.main]
        : [b.tenantId, at.names.y];
      expect(where, tag).toEqual({ tenant: tenant, seesTenant: tenant, database });
    }
    // Neither queue ever held a job of the other database's tenant.
    const held = `select distinct data->>'tenantId' as tenant from pgboss.job where data ? 'tenantId'`;
    expect(await at.inY(held)).toEqual([{ tenant: b.tenantId }]);
    expect(await withConn('dispatch', 'tenant', (c) => c.query(held))).toEqual([
      { tenant: a.tenantId },
    ]);
  });
});
