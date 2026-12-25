// The rights of erp_ops in state A (T12HS02a, ops-reach.ts): the same as erp_admin's in a tenant
// database, in effect and in both directions, and on the platform side a fixed list of functions.
// When each run makes them so, whatever stops it, is order.test.ts.
//
// Everything happens in scratch databases, copies of the migrated template; what changes a role
// itself in a private cluster, because roles belong to the whole server.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkLines } from '../../../../tools/db/ops-reach.mjs';
import { warnsOnGitHub } from '../../src/migrate.ts';
import {
  formatReachDifference,
  PLATFORM_FUNCTIONS,
  plantedDefaults,
  reachDifference,
  reachPass,
  tablesWithoutPolicy,
} from '../../src/ops-reach.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';
import {
  differences,
  makeOps,
  on,
  platformRights,
  type RoleCluster,
  reachOf,
  roleCluster,
  run,
  tenantFiles,
  tenantRights,
  tenantUrl,
  written,
} from './support.ts';

const scratch = scratchDatabases('erp_t12h_reach_');
const files = tenantFiles();
const told = async (db: ScratchDb): Promise<string[]> =>
  (await differences(db.env)).map(formatReachDifference);

describe('in a migrated database', () => {
  let db: ScratchDb;
  beforeAll(async () => {
    db = await scratch.createMigrated();
  }, SCRATCH_TIMEOUT_MS);

  it('both roles hold the same in effect, and both ask it of themselves', async () => {
    const sql = db.connect();
    const admin = await reachOf(sql, 'erp_admin');
    expect(await reachOf(sql, 'erp_ops')).toEqual(admin);
    // What the comparison is worth: rights of each kind and schema are among them.
    expect(admin).toEqual(
      expect.arrayContaining([
        'USAGE on schema tenant',
        'USAGE on schema meta',
        'SELECT on meta.schema_migrations',
        'SELECT on tenant.records',
        'INSERT on jobs.due',
        'INSERT on feed.ticks',
        'SELECT on storage.defaults',
        'SELECT on lifecycle.settings',
        'EXECUTE on hosting.enter',
        'EXECUTE on staff_reach.state',
        'EXECUTE on tenant_fn.purge_tenant',
        'policy due_insert_admin on jobs.due',
        'policy ticks_insert on feed.ticks',
        'policy ticks_read on feed.ticks',
        'default SELECT on r in tenant',
      ]),
    );
    for (const role of ['OPS', 'ADMIN', 'MIGRATOR'] as const) {
      expect(await on(tenantUrl(db.env, role), reachDifference), role).toEqual([]);
    }
    expect(await tablesWithoutPolicy(sql)).toEqual([]);
  });

  it('erp_ops may not change the audit log, nor touch the restore stage or the record', async () => {
    const held = await tenantRights(db.connect(), 'erp_ops');
    const of = (table: string) => held.filter((r) => r.includes(` on ${table}`));
    expect(of('tenant.audit_log').filter((r) => /^(UPDATE|DELETE|TRUNCATE)/.test(r))).toEqual([]);
    expect(of('tenant.audit_log')).toContain('SELECT on tenant.audit_log');
    expect(of('tenant.restore_stage')).toEqual([]);
    expect(of('staff_reach.record')).toEqual([]);
  });

  it('on the platform side it holds usage on platform_api and exactly the list', async () => {
    expect(await platformRights(db.connect(), 'erp_ops')).toEqual([
      ...PLATFORM_FUNCTIONS.map((name) => `EXECUTE on platform_api.${name}`),
      'USAGE on schema platform_api',
    ]);
  });

  it('a second run writes nothing', async () => {
    const sql = db.connect();
    await run(db.env);
    const before = await written(sql);
    expect(before.length).toBeGreaterThan(200);
    const again = await run(db.env);
    expect(await written(sql)).toEqual(before);
    expect(again.lines).toEqual(['migrate: ok, 0 file(s) applied', 'env main: A']);
  });
});

describe('the shared databases of the run', () => {
  it.each(tenantDatabases())('$name was noted with its id and is in state A', async (d) => {
    const [row] = await withConn('ops', d.target, (c) =>
      c.query('select state, database_id from staff_reach.state()'),
    );
    expect(row).toEqual({ state: 'A', database_id: d.id });
  });
});

describe('a difference', () => {
  /** What is planted, how the comparison names it, in both directions and of every kind. */
  const PLANTED: { sql: string; line: string }[] = [
    // Beyond erp_admin.
    {
      sql: 'grant delete on tenant.audit_log to erp_ops',
      line: 'erp_ops holds beyond erp_admin: DELETE on table tenant.audit_log',
    },
    {
      sql: 'grant select (tenant_id) on tenant.restore_stage to erp_ops',
      line: 'erp_ops holds beyond erp_admin: SELECT (tenant_id) on table tenant.restore_stage',
    },
    {
      sql: 'grant select on staff_reach.record to erp_ops',
      line: 'erp_ops holds beyond erp_admin: SELECT on table staff_reach.record',
    },
    {
      sql: 'grant select on tenant.records to erp_ops with grant option',
      line: 'erp_ops holds beyond erp_admin: SELECT WITH GRANT OPTION on table tenant.records',
    },
    {
      sql: 'grant usage on schema tenant_time to erp_ops',
      line: 'erp_ops holds beyond erp_admin: USAGE on schema tenant_time',
    },
    {
      sql: 'create sequence lifecycle.s; grant usage on sequence lifecycle.s to erp_ops',
      line: 'erp_ops holds beyond erp_admin: USAGE on sequence lifecycle.s',
    },
    {
      sql: 'grant execute on function hosting.set_state(uuid, text, text) to erp_ops',
      line: 'erp_ops holds beyond erp_admin: EXECUTE on function hosting.set_state(uuid,text,text)',
    },
    {
      sql: 'grant execute on function platform_api.resolve_host(text) to erp_ops',
      line: 'erp_ops holds beyond erp_admin: EXECUTE on function platform_api.resolve_host(text)',
    },
    {
      sql: `alter default privileges for role erp_migrator in schema lifecycle
              grant select on tables to erp_ops`,
      line: 'erp_ops holds beyond erp_admin: default SELECT on tables in schema lifecycle',
    },
    {
      sql: 'create policy only_ops on tenant.records for select to erp_ops using (true)',
      line: 'erp_ops holds beyond erp_admin: policy only_ops on tenant.records',
    },
    // Lacking.
    { sql: 'revoke usage on schema feed from erp_ops', line: 'erp_ops lacks USAGE on schema feed' },
    {
      sql: 'revoke insert on jobs.due from erp_ops',
      line: 'erp_ops lacks INSERT on table jobs.due',
    },
    {
      sql: 'grant update (value) on hosting.settings to erp_admin',
      line: 'erp_ops lacks UPDATE (value) on table hosting.settings',
    },
    {
      sql: 'revoke execute on function tenant_fn.purge_tenant(uuid) from erp_ops',
      line: 'erp_ops lacks EXECUTE on function tenant_fn.purge_tenant(uuid)',
    },
    {
      sql: 'revoke execute on function platform_api.tenant_runtime(uuid) from erp_ops',
      line: 'erp_ops lacks EXECUTE on function platform_api.tenant_runtime(uuid)',
    },
    {
      sql: `alter default privileges for role erp_migrator in schema tenant
              revoke select on tables from erp_ops`,
      line: 'erp_ops lacks default SELECT on tables in schema tenant',
    },
    {
      sql: 'alter policy ticks_read on feed.ticks to erp_client, erp_admin, erp_migrator',
      line: 'erp_ops lacks policy ticks_read on feed.ticks',
    },
  ];

  it(
    'of every kind is named, a surplus as well, and the next run mends all and nothing of erp_admin',
    async () => {
      const db = await scratch.createMigrated();
      const sql = db.connect();
      for (const planted of PLANTED) await sql.unsafe(planted.sql).simple();
      const admin = await reachOf(sql, 'erp_admin');
      expect((await told(db)).sort()).toEqual(PLANTED.map((p) => p.line).sort());
      const { lines } = await run(db.env);
      expect(lines).toContain(`migrate: reach ${db.name}: erp_ops: 7 right(s) given, 10 taken`);
      expect(await told(db)).toEqual([]);
      expect(await reachOf(sql, 'erp_admin')).toEqual(admin);
      expect(await reachOf(sql, 'erp_ops')).toEqual(admin);
      // The policy that named erp_ops alone is gone; the others name whom they named.
      const policies = await sql.unsafe(
        `select polname as name, polroles::regrole[]::text as roles from pg_policy
          where polname in ('only_ops', 'ticks_read')`,
      );
      expect([...policies]).toEqual([
        { name: 'ticks_read', roles: '{erp_client,erp_admin,erp_migrator,erp_ops}' },
      ]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a right on the whole table beside one on a column of erp_admin: taken, and the column given',
    async () => {
      const db = await scratch.createMigrated();
      const sql = db.connect();
      await sql.unsafe('grant select (key) on hosting.settings to erp_admin');
      await sql.unsafe('grant select on hosting.settings to erp_ops');
      await reachPass(sql);
      const held = (await tenantRights(sql, 'erp_ops')).filter((r) =>
        r.includes('hosting.settings'),
      );
      expect(held).toEqual(['SELECT on hosting.settings.key']);
      expect(await told(db)).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a table with row security whose policies name neither erp_ops nor PUBLIC is found',
    async () => {
      const db = await scratch.createMigrated();
      const sql = db.connect();
      await sql
        .unsafe(`create table tenant.blind (a int);
        alter table tenant.blind enable row level security;
        create policy only_client on tenant.blind to erp_client using (true)`)
        .simple();
      expect(await tablesWithoutPolicy(sql)).toEqual(['tenant.blind']);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

it(
  'a new schema and a new policy that a later file makes for staff_role() reach erp_ops',
  async () => {
    const db = await scratch.createMigrated();
    const extraFiles = files({
      '9100_new_schema.sql': `
        create schema later;
        create table later.notes (id int primary key, body text);
        alter table later.notes enable row level security;
        create sequence later.numbers;
        create function later.count() returns bigint language sql as 'select count(*) from later.notes';
        do $do$
        declare r name := staff_reach.staff_role();
        begin
          execute format('grant usage on schema later to %I', r);
          execute format('grant select, insert on later.notes to %I', r);
          execute format('grant update (body) on later.notes to %I', r);
          execute format('grant usage on sequence later.numbers to %I', r);
          execute format('grant execute on function later.count() to %I', r);
          execute format('create policy staff on later.notes to %I using (true)', r);
          execute format('alter default privileges in schema later grant select on tables to %I', r);
        end
        $do$;`,
      '9101_by_default.sql': 'create table later.more (id int);',
    });
    await run(db.env, { extraFiles });
    expect((await reachOf(db.connect(), 'erp_ops')).filter((r) => r.includes('later'))).toEqual([
      'EXECUTE on later.count',
      'INSERT on later.notes',
      'SELECT on later.more',
      'SELECT on later.notes',
      'UPDATE on later.notes.body',
      'USAGE on later.numbers',
      'USAGE on schema later',
      'default SELECT on r in later',
      'policy staff on later.notes',
    ]);
    expect(await told(db)).toEqual([]);
    await on(tenantUrl(db.env, 'OPS'), async (ops) => {
      await ops.unsafe(`insert into later.notes values (1, 'a')`);
      expect([...(await ops.unsafe('select later.count()::int as n'))]).toEqual([{ n: 1 }]);
    });
  },
  SCRATCH_TIMEOUT_MS,
);

it(
  'without usage of erp_admin on tenant the run ends with an error and nothing is touched',
  async () => {
    const db = await scratch.createMigrated();
    const sql = db.connect();
    await run(db.env);
    await sql.unsafe('revoke usage on schema tenant from erp_admin');
    // A difference beside it, which a pass would mend.
    await sql.unsafe('revoke select on lifecycle.settings from erp_ops');
    const before = await written(sql);
    await expect(run(db.env)).rejects.toThrow(/^erp_admin has no usage on schema tenant /);
    expect(await written(sql)).toEqual(before);
    // Nor does the transaction of a file take the usage from erp_ops.
    const extraFiles = files({ '9110_nothing.sql': 'select 1;' });
    await expect(run(db.env, { extraFiles })).rejects.toThrow(/no usage on schema tenant /);
    expect((await tenantRights(sql, 'erp_ops')).includes('USAGE on schema tenant')).toBe(true);
  },
  SCRATCH_TIMEOUT_MS,
);

it("a warning is the GitHub job's too only for databases whose addresses the environment holds", () => {
  const urls = {
    MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://host/platform',
    MIGRATOR_TENANT_DATABASE_URL: 'postgres://host/tenant',
  };
  const job = { GITHUB_ACTIONS: 'true' };
  expect(warnsOnGitHub(undefined, { ...urls, ...job })).toBe(true);
  // Outside a job of GitHub.
  expect(warnsOnGitHub(undefined, urls)).toBe(false);
  // A named local target, whatever the environment holds.
  expect(warnsOnGitHub('test', { ...urls, ...job })).toBe(false);
  // No address at all: the run falls back to the local dev databases, as the two `pnpm db:migrate`
  // of `.github/workflows/ci.yml` do. They are nobody's news either.
  expect(warnsOnGitHub(undefined, job)).toBe(false);
});

describe('on a server of its own', () => {
  let cluster: RoleCluster | undefined;
  const own = () => {
    if (!cluster) throw new Error('no cluster');
    return cluster;
  };
  beforeAll(async () => {
    cluster = await roleCluster();
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => cluster?.stop(), SCRATCH_TIMEOUT_MS);

  // First: the cluster has no role erp_ops yet, as every hosted database today.
  it(
    'without the role the check names that alone, and calls it no superuser',
    async () => {
      const env = await own().migrated('norole');
      expect(await on(tenantUrl(env), checkLines)).toEqual(['the role erp_ops does not exist']);
      await own().sql('drop database norole');
    },
    SCRATCH_TIMEOUT_MS,
  );

  /** The same in the transaction of a file and in the pass: nothing, a warning, the run goes on. */
  const getsNothing = async (name: string, reason: string) => {
    const env = await own().migrated(name);
    const extraFiles = files({
      '9120_grants.sql': 'create table tenant.unsafe_role (tenant_id uuid primary key);',
    });
    const ran = await run(env, { extraFiles });
    expect(ran.applied.map((f) => f.name)).toEqual(['9120_grants.sql']);
    expect(ran.lines).toContain(
      `migrate: reach ${name}: warning: ${reason}: nothing was given to it`,
    );
    await on(tenantUrl(env), async (sql) => {
      expect(await tenantRights(sql, 'erp_ops')).toEqual([
        'CONNECT on database',
        'USAGE on schema public',
      ]);
      expect(await platformRights(sql, 'erp_ops')).toEqual([]);
    });
    return env;
  };

  it(
    'with a member that §1.1 refuses gets nothing, and everything once the member is gone',
    async () => {
      await own().sql(`${makeOps()}; create role somebody login; grant erp_ops to somebody`);
      const env = await getsNothing('member', 'erp_ops is not a safe role (has-member)');
      await own().sql('drop role somebody');
      await run(env);
      expect(await differences(env)).toEqual([]);
      await own().sql('drop database member', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'erp_admin with powers through a membership passes none of them on',
    async () => {
      await own().sql(`${makeOps()}; grant pg_read_all_data to erp_admin`);
      try {
        await getsNothing('powers', 'erp_admin is not a plain role (member-of-role)');
      } finally {
        await own().sql('revoke pg_read_all_data from erp_admin');
      }
      await own().sql('drop database powers', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );

  // Here and not in a scratch database: whoever sets a default privilege owns it, and the check of a
  // role counts what it owns in any database of the server.
  it(
    'a default privilege planted by erp_admin or erp_client changes no state and no right, and is told',
    async () => {
      await own().sql(makeOps());
      const env = await own().migrated('planted');
      await run(env);
      const rights = () =>
        on(tenantUrl(env), async (sql) => [
          await reachOf(sql, 'erp_ops'),
          await reachOf(sql, 'erp_admin'),
        ]);
      const before = await rights();
      await on(tenantUrl(env, 'ADMIN'), (admin) =>
        admin.unsafe('alter default privileges in schema tenant grant all on tables to erp_ops'),
      );
      await on(tenantUrl(env, 'CLIENT'), (client) =>
        client.unsafe('alter default privileges grant select on tables to erp_admin'),
      );
      const planted = [
        ...['DELETE', 'INSERT', 'REFERENCES', 'SELECT', 'TRIGGER', 'TRUNCATE', 'UPDATE'].map(
          (verb) => `role erp_admin set a default ${verb} for erp_ops in schema tenant`,
        ),
        'role erp_client set a default SELECT for erp_admin',
      ];
      expect(await on(tenantUrl(env), plantedDefaults)).toEqual(planted);
      const lines = planted.map((line) => `migrate: reach planted: warning: ${line}: ignored`);
      const ends = ['migrate: ok, 0 file(s) applied', 'env main: A'];
      expect((await run(env)).lines).toEqual([...lines, ...ends]);
      expect(await rights()).toEqual(before);
      // It is no difference, so nobody can stop the work of erp_ops by it.
      expect(await differences(env)).toEqual([]);

      // In a job of GitHub each warning, and the state, is a warning of the job as well.
      const onGitHub = await run({ ...env, GITHUB_ACTIONS: 'true' });
      expect(onGitHub.lines.filter((l) => l.startsWith('::'))).toEqual([
        ...planted.map((line) => `::warning::migrate: reach planted: ${line}: ignored`),
        '::warning::env main: A',
      ]);
      await own().sql('drop database planted', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );
});
