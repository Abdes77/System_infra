// K1, who may reach the job queue (docs/design/part-02.md section 5, T02A attacks 1, 2, 8 and
// 10), in every tenant database of the run. `erp_dispatch` holds the queue and nothing of any
// tenant; the app roles may only insert a pointer for the tenant set for their transaction; the
// cron route of the admin API opens with its secret only and reads no session; the client role
// cannot start a staff job by any path (the pointer, `enqueueJob`, an event, the rebuild).
import './faults.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { Readable } from 'node:stream';
import {
  commitChange,
  getTenantDb,
  InvalidChangeError,
  type SqlRunner,
  setDbRole,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue } from '@erp/db/queue';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  scratchQueue,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { drainOnce, enqueueJob, jobEvent, rebuildPointers } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { main as databasesCommand } from '../../../../tools/db/databases.mjs';
import { databaseUrl } from '../../../db/src/registry.ts';
import { createAdminApp } from '../../../server-admin/src/app.ts';
import { ADMIN_TEST_HOST, adminTestApp } from '../../../server-admin/src/testing.ts';
import { testApp } from '../../src/testing.ts';

const DENIED = '42501';
const DBS = tenantDatabases();
const STAFF_TOPIC = 'job.staff.x';

/** 'ok' or the SQLSTATE of `fn` as `role`, in one transaction that is rolled back. */
function attempt(
  role: 'client' | 'admin' | 'migrator' | 'dispatch',
  target: TestTenant['target'],
  tenantId: string | null,
  fn: (conn: SqlRunner) => Promise<unknown>,
): Promise<string> {
  return withConn(role, target, async (conn) => {
    await conn.query('begin');
    if (tenantId !== null) {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    }
    const result = await fn(conn).then(
      () => 'ok',
      (e: { code?: string }) => e.code ?? String(e),
    );
    await conn.query('rollback');
    return result;
  });
}

const pointer = (tenantId: string, topic = 'k1queue.created') =>
  `insert into jobs.due (tenant_id, outbox_id, topic)
   values ('${tenantId}', '${randomUUID()}', '${topic}')`;

// Everything granted to erp_dispatch outside the system schemas and the scratch queue schemas
// of tests (`pgboss_t_*`): on schemas, tables, sequences, columns and functions, and defaults.
const PRIVILEGES = `
  with me as (select oid as id from pg_roles where rolname = 'erp_dispatch'),
       ns as (select oid, nspname::text as name from pg_namespace
               where nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
                 and nspname !~ '^pgboss_t_')
  select a.privilege_type || ' on schema ' || ns.name as privilege
    from me, ns join pg_namespace n on n.oid = ns.oid,
         aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
   where a.grantee = me.id
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname
    from me, pg_class c join ns on ns.oid = c.relnamespace,
         aclexplode(coalesce(c.relacl, acldefault(
           (case c.relkind when 'S' then 'S' else 'r' end)::"char", c.relowner))) a
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee = me.id
  union select a.privilege_type || ' on ' || ns.name || '.' || c.relname || '.' || t.attname
    from me, pg_attribute t join pg_class c on c.oid = t.attrelid
         join ns on ns.oid = c.relnamespace, aclexplode(t.attacl) a
   where a.grantee = me.id
  union select a.privilege_type || ' on ' || ns.name || '.' || p.proname
    from me, pg_proc p join ns on ns.oid = p.pronamespace,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where a.grantee = me.id
  union select 'default ' || d.defaclobjtype::text || ' ' || a.privilege_type
    from me, pg_default_acl d, aclexplode(d.defaclacl) a
   where a.grantee = me.id`;

// The queue: usage on `jobs` and `pgboss`, the four verbs on their tables, their sequences and
// pg-boss's functions. Nothing else.
const QUEUE_ONLY = `
  select 'USAGE on schema ' || s as privilege from unnest(array['jobs', 'pgboss']) s
  union select v || ' on ' || n.nspname || '.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) v
   where n.nspname in ('jobs', 'pgboss') and c.relkind in ('r', 'p')
  union select 'USAGE on pgboss.' || c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'pgboss' and c.relkind = 'S'
  union select 'EXECUTE on pgboss.' || p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pgboss'`;

const OWNED = `
  select (select count(*)::int from pg_class c where c.relowner = r.oid)
           + (select count(*)::int from pg_proc p where p.proowner = r.oid)
           + (select count(*)::int from pg_namespace n where n.nspowner = r.oid)
           + (select count(*)::int from pg_type t where t.typowner = r.oid) as owned,
         r.rolsuper as superuser, r.rolbypassrls as bypassrls,
         (select count(*)::int from pg_auth_members m where m.member = r.oid) as member_of
    from pg_roles r where r.rolname = 'erp_dispatch'`;

/** Every table and view of the given schemas, by the catalog, with a column and whether DML applies. */
const TABLES = `
  select format('%I.%I', n.nspname, c.relname) as name, c.relkind in ('r', 'p') as table,
         (select format('%I', a.attname) from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           order by a.attnum limit 1) as col
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = any($1::text[]) and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`;
const DATA_SCHEMAS = ['tenant', 'tenant_part', 'platform', 'staff', 'auth'];

const list = async (conn: SqlRunner, text: string): Promise<string[]> =>
  (await conn.query(text)).map((r) => String(r.privilege)).sort();

describe('the dispatcher role erp_dispatch', () => {
  it('T02A attack 1: erp_dispatch cannot read or write any table of tenant, tenant_part, platform, staff or auth, runs no function of tenant_fn or platform_api, owns nothing and holds nothing but the queue', async () => {
    let tables = 0;
    for (const db of DBS) {
      // Holds exactly the queue, and owns nothing.
      await withConn('migrator', db.target, async (conn) => {
        const expected = await list(conn, QUEUE_ONLY);
        expect(expected, db.id).toContain('DELETE on jobs.due');
        expect(await list(conn, PRIVILEGES), db.id).toEqual(expected);
        expect(await conn.query(OWNED), db.id).toEqual([
          { owned: 0, superuser: false, bypassrls: false, member_of: 0 },
        ]);
        const [fns] = await conn.query(
          `select count(*)::int as all, count(*) filter (where
                  has_function_privilege('erp_dispatch', p.oid, 'EXECUTE'))::int as runnable
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('tenant_fn', 'platform_api')`,
        );
        expect(fns?.runnable, `${db.id}: functions erp_dispatch may run`).toBe(0);
        expect(Number(fns?.all), db.id).toBeGreaterThan(0);
      });
      // Every table of the data schemas, by every verb, as erp_dispatch itself.
      const found = await withConn('migrator', db.target, (c) => c.query(TABLES, [DATA_SCHEMAS]));
      expect(
        found.map((r) => r.name),
        db.id,
      ).toContain('tenant.jobs_done');
      const [platformApiHere] = await withConn('migrator', db.target, (c) =>
        c.query(
          `select exists (select 1 from pg_namespace where nspname = 'platform_api') as here`,
        ),
      );
      await withConn('dispatch', db.target, async (conn) => {
        for (const { name, table, col } of found) {
          const texts = [`select 1 from ${name} limit 1`];
          // The privilege check of the executor comes before any row is touched.
          if (table) {
            texts.push(
              `update ${name} set ${col} = ${col} where false`,
              `delete from ${name} where false`,
              `insert into ${name} default values`,
            );
          }
          for (const text of texts) {
            const code = await conn.query(text).then(
              () => 'ok',
              (e: { code?: string }) => e.code,
            );
            expect(code, `${db.id}: ${text}`).toBe(DENIED);
          }
          tables++;
        }
        const calls = ['select tenant_fn.purge_tenant($1::uuid)'];
        if (platformApiHere?.here) calls.push('select platform_api.tenant_runtime($1::uuid)');
        for (const fn of calls) {
          const code = await conn.query(fn, [newTenantId()]).then(
            () => 'ok',
            (e: { code?: string }) => e.code,
          );
          expect(code, `${db.id}: ${fn}`).toBe(DENIED);
        }
      });
    }
    // The platform database (the tenant database itself when there is one database): erp_dispatch
    // has no URL for it, and the catalog says it could do nothing there either.
    {
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select format('%I.%I', n.nspname, c.relname) as name,
                  has_table_privilege('erp_dispatch', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as any
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = any($1::text[]) and c.relkind in ('r', 'p', 'v', 'm', 'f')`,
          [DATA_SCHEMAS],
        ),
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((r) => r.any).map((r) => r.name)).toEqual([]);
      const [fns] = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select count(*) filter (where has_function_privilege('erp_dispatch', p.oid, 'EXECUTE'))::int as runnable
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('tenant_fn', 'platform_api')`,
        ),
      );
      expect(fns?.runnable).toBe(0);
    }
    expect(tables).toBeGreaterThan(10);
  }, 60_000);
});

describe('the app roles and the queue', () => {
  it('T02A attack 2: erp_client and erp_admin cannot select, update or delete jobs.due, cannot insert a pointer for another tenant or with no tenant set, and cannot read pgboss.*, jobs.failures, jobs.schedules or jobs.workers', async () => {
    for (const db of DBS) {
      const queueTables = (
        await withConn('migrator', db.target, (c) => c.query(TABLES, [['pgboss']]))
      ).map((r) => String(r.name));
      expect(queueTables, db.id).toContain('pgboss.job');
      const a = newTenantId();
      const b = newTenantId();
      for (const role of ['client', 'admin'] as const) {
        const as = (tenant: string | null, fn: (c: SqlRunner) => Promise<unknown>) =>
          attempt(role, db.target, tenant, fn);
        const where = `${db.id} ${role}`;
        // Control: the one thing allowed, a pointer of the tenant set.
        expect(await as(a, (c) => c.query(pointer(a))), `${where}: own tenant`).toBe('ok');
        expect(await as(a, (c) => c.query(pointer(b))), `${where}: other tenant`).toBe(DENIED);
        expect(await as(null, (c) => c.query(pointer(a))), `${where}: no tenant`).toBe(DENIED);
        expect(await as('', (c) => c.query(pointer(a))), `${where}: empty tenant`).toBe(DENIED);
        for (const text of [
          'select count(*) from jobs.due',
          `select count(*) from jobs.due where tenant_id = '${a}'`,
          'update jobs.due set run_at = now()',
          `update jobs.due set tenant_id = '${a}'`,
          'delete from jobs.due',
          `delete from jobs.due where tenant_id = '${a}'`,
          'select count(*) from jobs.failures',
          'select count(*) from jobs.schedules',
          'select count(*) from jobs.workers',
          ...queueTables.map((t) => `select count(*) from ${t}`),
        ]) {
          expect(await as(a, (c) => c.query(text)), `${where}: ${text}`).toBe(DENIED);
        }
      }
    }
  }, 60_000);
});

describe('a client and a staff process on a host with workers (TS6BS14c)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('only-workers: neither a client nor a staff process can become erp_dispatch', async () => {
    for (const db of DBS) {
      for (const role of ['client', 'admin'] as const) {
        for (const text of [
          'set role erp_dispatch',
          'set local role erp_dispatch',
          'set session authorization erp_dispatch',
          `select set_config('role', 'erp_dispatch', true)`,
        ]) {
          expect(
            await attempt(role, db.target, null, (c) => c.query(text)),
            `${db.id} ${role}: ${text}`,
          ).toBe(DENIED);
        }
      }
    }
    // The environment of a project after go-live; the next case adds a sealed `dispatch` row.
    const registered = `k1queue_${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.databases (id, region, kind, host, state, accepts_new)
         values ($1, 'eu', 'shared', 'local', 'active', false)`,
        [registered],
      ),
    );
    try {
      for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
        vi.stubEnv(name, undefined);
      }
      for (const role of ['client', 'admin'] as const) {
        setDbRole(role);
        for (const databaseId of ['main', registered]) {
          await expect(openQueue({ databaseId }), `${role} ${databaseId}`).rejects.toThrow(
            /^DISPATCH_\w+ is not set$/,
          );
        }
      }
    } finally {
      setDbRole('client');
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.databases where id = $1', [registered]),
      );
    }
  });
});

describe('a sealed dispatch credential and a process without its ring (TS6BS14d)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    setDbRole('client');
  });

  it('only-workers: with a sealed dispatch row and DATABASE_SECRET_KEYS neither a client nor a staff process can become erp_dispatch', async () => {
    // A server that counts who comes and answers none: the sealed URL leads there.
    let connections = 0;
    const trap = createServer((socket) => {
      connections++;
      socket.destroy();
    });
    await new Promise<void>((resolve) => trap.listen(0, '127.0.0.1', resolve));
    const { port } = trap.address() as { port: number };
    const ring = () => `k1:${randomBytes(32).toString('base64')}`;
    const DATABASE_SECRET_KEYS = ring();
    const operator = {
      ...process.env,
      DATABASE_SECRET_KEYS,
      DATABASE_DISPATCH_SECRET_KEYS: ring(),
    };
    const write = () => {};
    const command = async (args: string[], stdin = '') => {
      const io = { stdin: Readable.from([stdin]), stdout: { write }, stderr: { write } };
      expect(await databasesCommand(args, io, operator), args[0]).toBe(0);
    };
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation(() => {});
    }
    const ids = { eu: `k1seal_eu_${port}`, na: `k1seal_na_${port}` };
    try {
      for (const [region, id] of Object.entries(ids)) {
        const add = ['add', '--id', id, '--kind', 'shared', '--region', region, '--host', 'local'];
        await command(add);
        await command(
          ['set-credential', '--id', id, '--role', 'dispatch'],
          `postgres://erp_dispatch:trap@127.0.0.1:${port}/trap`,
        );
        await withConn('migrator', 'platform', (c) =>
          c.query(`update platform.databases set state = 'active' where id = $1`, [id]),
        );
      }
      for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
        vi.stubEnv(name, undefined);
      }
      vi.stubEnv('DATABASE_SECRET_KEYS', DATABASE_SECRET_KEYS);
      vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', undefined);
      for (const region of ['eu', 'na'] as const) {
        vi.stubEnv('APP_REGION', region);
        for (const role of ['client', 'admin'] as const) {
          setDbRole(role);
          const where = `${region} ${role}`;
          for (const databaseId of Object.values(ids)) {
            await expect(databaseUrl(databaseId, 'dispatch'), where).rejects.toThrow();
            await expect(openQueue({ databaseId }), where).rejects.toThrow();
          }
          const pass = drainOnce({
            budgetMs: 10_000,
            role,
            kind: role === 'client' ? 'worker' : 'staff',
            queues: [role === 'client' ? 'bulk' : 'staff'],
            dispatch: false,
          });
          // Without any dispatch URL the pass of the control plane is refused before it begins.
          if (region === 'eu') await expect(pass, where).rejects.toThrow(/is not set$/);
          else expect(await pass, where).toMatchObject({ ran: false, jobs: 0 });
          expect(connections, `${where}: connections as erp_dispatch`).toBe(0);
        }
      }
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        const all = Object.values(ids);
        await c.query('delete from platform.database_credentials where database_id = any($1)', [
          all,
        ]);
        await c.query('delete from platform.databases where id = any($1)', [all]);
      });
      await new Promise((resolve) => trap.close(resolve));
    }
  }, 30_000);
});

describe('the APIs without the key ring of the queue (TS6BS14d)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('start and answer without it, and with a malformed one', async () => {
    for (const value of [undefined, 'k1:broken']) {
      vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', value);
      const health = await testApp().fetch(new Request(`https://anything.erp.test/api/health`));
      expect(health.status, `client, ${value}`).toBe(200);
      const staff = createAdminApp({
        fleetTick: false,
        lifecycleTick: false,
        rolloutTick: false,
        staffTasks: false,
      });
      const answer = await staff.fetch(new Request(`https://${ADMIN_TEST_HOST}/api/health`));
      expect(answer.status, `staff, ${value}`).toBe(200);
    }
  });
});

describe('the cron route of the admin API', () => {
  const SECRET = 'k1-cron-secret';
  const cron = (headers: Record<string, string> = {}, method = 'POST') =>
    new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, { method, headers });
  const owner = { staffId: newId(), roleKey: 'owner', secondFactor: true as const };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('T02A attack 8: the cron route of the admin API answers 401 without the secret and never takes a session', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    // Were the secret taken, the drain would reach a scratch queue and a tenant without jobs only.
    const scratch = await scratchQueue({ retryDelay: 0 });
    const cronDrainSeams = {
      now: new Date(Date.now() + 60 * 60 * 1000),
      workerIds: [],
      schema: scratch.schema,
      databaseIds: ['main'],
      tenantIds: [newTenantId()],
      superviseIntervalSeconds: 1,
    };
    const drainRows = () =>
      withConn('dispatch', 'tenant', (c) =>
        c.query<{ id: string }>(`select id::text from jobs.workers where kind = 'drain'`),
      ).then((rows) => rows.map((r) => r.id));
    const drainsBefore = await drainRows();
    const reader = vi.fn(async () => owner);
    const app = createAdminApp({
      getStaffSession: reader,
      cronDrainSeams,
      fleetTick: false,
      // The real lifecycle tick would run its hourly parts on the shared database (T11FS06).
      lifecycleTick: false,
      staffTasks: false,
      rolloutTick: false,
    });
    const refused = async (request: Request) => {
      const res = await app.fetch(request);
      expect(res.status, `${request.method} ${[...request.headers.keys()].join(',')}`).toBe(401);
      const body = (await res.json()) as { json?: { code?: string }; drain?: unknown };
      expect(body.json?.code).toBe('UNAUTHENTICATED');
      expect(body.drain).toBeUndefined();
    };
    const cookie = 'erp_staff.session_token=a-valid-looking-session';
    await refused(cron());
    await refused(cron({}, 'GET'));
    await refused(cron({ cookie }));
    await refused(cron({ cookie }, 'GET'));
    await refused(cron({ 'x-cron-secret': 'wrong', cookie }));
    await refused(cron({ 'x-cron-secret': `${SECRET}x` }));
    await refused(cron({ authorization: `Bearer ${SECRET.slice(1)}`, cookie }, 'GET'));
    await refused(cron({ authorization: SECRET }));
    // An unset or empty secret opens it for nobody.
    vi.stubEnv('CRON_SECRET', '');
    await refused(cron({ 'x-cron-secret': '' }));
    await refused(cron({ authorization: 'Bearer ' }, 'GET'));
    // The staff session the app would see is never asked for, refused or not.
    expect(reader).not.toHaveBeenCalled();
    // A test app that hands every request an owner session: the route does not take it either.
    const withSession = adminTestApp({ session: owner, cronDrainSeams, rolloutTick: false });
    expect((await withSession.fetch(cron({ cookie }))).status).toBe(401);
    // Control: with the secret the route answers and drains; still no session is read.
    vi.stubEnv('CRON_SECRET', SECRET);
    try {
      const opened = await app.fetch(cron({ 'x-cron-secret': SECRET, cookie }));
      expect(opened.status).toBe(200);
      expect(await opened.json()).toEqual({
        drain: { ran: true, jobs: 0, failed: 0 },
        fleet: null,
        rollouts: null,
        reach: expect.any(Object),
      });
      expect(reader).not.toHaveBeenCalled();
    } finally {
      // The drain's heartbeat of this process, and the scratch queue.
      const added = (await drainRows()).filter((id) => !drainsBefore.includes(id));
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.workers where id = any($1::uuid[])', [added]),
      );
      await scratch.drop();
    }
  }, 30_000);
});

describe('staff jobs and the client role', () => {
  let plan: string;
  let a: TestTenant;

  beforeAll(async () => {
    plan = `k1queueplan${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    a = await createTestTenant({ planKey: plan });
  }, 30_000);

  afterAll(async () => {
    setDbRole('client');
    if (a) {
      await withConn('dispatch', a.target, (c) =>
        c.query('delete from jobs.due where tenant_id = $1::uuid', [a.tenantId]),
      );
      await purgeTenant(a.tenantId);
    }
  }, 30_000);

  const change = (apply: Parameters<typeof commitChange>[1]['apply'], topic = 'k1queue.noise') => ({
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'k1queue.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic, payload: {} }],
  });

  /** The outbox rows and pointers of tenant `a` of a topic, read as the migrator. */
  const rowsOf = async (topicLike: string) => {
    const outbox = await withConn('migrator', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const rows = await c.query<{ id: string }>(
        'select id::text from tenant.outbox where tenant_id = $1::uuid and topic like $2',
        [a.tenantId, topicLike],
      );
      await c.query('rollback');
      return rows.map((r) => r.id);
    });
    const due = await withConn('dispatch', a.target, (c) =>
      c.query<{ outbox_id: string }>(
        'select outbox_id::text from jobs.due where tenant_id = $1::uuid and topic like $2',
        [a.tenantId, topicLike],
      ),
    );
    return { outbox, due: due.map((r) => r.outbox_id) };
  };

  it('T02A attack 10: the client role cannot start a staff job: the pointer, enqueueJob, an event of that topic and the rebuild are all refused', async () => {
    // The database refuses erp_client the pointer `job.staff.x`, and allows it erp_admin.
    expect(
      await attempt('client', a.target, a.tenantId, (c) =>
        c.query(pointer(a.tenantId, STAFF_TOPIC)),
      ),
    ).toBe(DENIED);
    expect(
      await attempt('admin', a.target, a.tenantId, (c) =>
        c.query(pointer(a.tenantId, STAFF_TOPIC)),
      ),
    ).toBe('ok');

    // In a client-role process: `jobEvent` and `enqueueJob` refuse the staff job by name.
    setDbRole('client');
    expect(() => jobEvent('staff.x', {})).toThrow(InvalidChangeError);
    const db = getTenantDb(a.tenantId);
    await expect(
      commitChange(
        db,
        change((tx) => enqueueJob(tx, 'staff.x', {})),
      ),
    ).rejects.toThrow(InvalidChangeError);
    // An event of that topic, written in `apply` or named by `events`: the pointer is refused,
    // and the whole change with it.
    await expect(
      commitChange(
        db,
        change((tx) => writeEvent(tx, { topic: STAFF_TOPIC, payload: {} })),
      ),
    ).rejects.toMatchObject({ code: DENIED });
    await expect(
      commitChange(
        db,
        change(async () => null, STAFF_TOPIC),
      ),
    ).rejects.toMatchObject({ code: DENIED });
    expect(await rowsOf('job.staff.%')).toEqual({ outbox: [], due: [] });

    // The rebuild as the client role: a staff row written by the admin role gets no pointer;
    // the client's own row does (the control).
    const staffRef = await commitChange(
      getTenantDb(a.tenantId, 'admin'),
      change((tx) => writeEvent(tx, { topic: STAFF_TOPIC, payload: {} })),
    );
    const clientRef = await commitChange(
      db,
      change((tx) => writeEvent(tx, { topic: 'k1queue.made', payload: {} })),
    );
    await withConn('dispatch', a.target, (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [a.tenantId]),
    );
    const rebuilt = await rebuildPointers({ tenantId: a.tenantId });
    expect(rebuilt.tenants).toBe(1);
    expect((await rowsOf('k1queue.made')).due).toEqual([clientRef]);
    expect(await rowsOf('job.staff.%')).toEqual({ outbox: [staffRef], due: [] });
  }, 60_000);
});
